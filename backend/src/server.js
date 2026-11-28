import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { existsSync } from 'node:fs';
import { summarizeMeeting } from './summary.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// The React/Vite frontend is built into frontend/dist (npm run build).
const DIST = process.env.FRONTEND_DIST || path.resolve(here, '../../frontend/dist');
if (!existsSync(path.join(DIST, 'index.html'))) {
  console.warn(`Frontend build not found at ${DIST}. Run "npm run build" (or use "npm run dev" for development).`);
}
const PORT = Number(process.env.PORT) || 3000;
const ROOM_RE = /^[a-z0-9-]{3,40}$/;
const MAX_PEERS = 12; // full-mesh WebRTC: keep rooms small
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000; // keep transcript around so people can still get a summary
const REACTIONS = new Set(['👍', '❤️', '😂', '😮', '👏', '🎉', '🔥', '🤔', '🙌', '💯']);

// ICE servers sent to browsers. STUN is always included; TURN is added when configured,
// so people on strict corporate or mobile networks can still connect.
const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
if (process.env.TURN_URLS) {
  ICE_SERVERS.push({
    urls: process.env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean),
    username: process.env.TURN_USERNAME || undefined,
    credential: process.env.TURN_CREDENTIAL || undefined,
  });
}

// Simple in-memory rate limit for AI summaries, so a public deployment can't run up the API bill.
const SUMMARY_LIMIT = Number(process.env.SUMMARY_LIMIT_PER_HOUR) || 20;
const summaryHits = new Map(); // ip -> timestamps (ms)
function summaryAllowed(ip) {
  const now = Date.now();
  const recent = (summaryHits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= SUMMARY_LIMIT) {
    summaryHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  summaryHits.set(ip, recent);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, hits] of summaryHits) {
    if (!hits.some((t) => now - t < 3600_000)) summaryHits.delete(ip);
  }
}, 10 * 60_000).unref();

/** code -> room */
const rooms = new Map();

function getOrCreateRoom(code) {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      peers: new Map(),
      attendees: new Map(),
      chat: [],
      transcript: [],
      createdAt: Date.now(),
      recordingBy: null,
      cleanupTimer: null,
    };
    rooms.set(code, room);
  }
  clearTimeout(room.cleanupTimer);
  room.cleanupTimer = null;
  return room;
}

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const publicPeer = (p) => ({ id: p.id, name: p.name, audio: p.audio, video: p.video, hand: p.hand, screen: p.screen });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}
function broadcast(room, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const [id, peer] of room.peers) {
    if (id !== exceptId && peer.ws.readyState === peer.ws.OPEN) peer.ws.send(data);
  }
}

// ---------- HTTP ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // hosts put a proxy in front; use the real client IP
app.use(express.json({ limit: '64kb' }));
app.use(express.static(DIST));

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get('/api/config', (req, res) => res.json({ iceServers: ICE_SERVERS }));

app.get('/meet/:code', (req, res) => {
  res.sendFile(path.join(DIST, 'meet.html'));
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(String(req.params.code).toLowerCase());
  res.json({
    exists: Boolean(room),
    participants: room ? [...room.peers.values()].map((p) => p.name) : [],
  });
});

app.post('/api/rooms/:code/summary', async (req, res) => {
  const room = rooms.get(String(req.params.code).toLowerCase());
  if (!room) return res.status(404).json({ error: 'This meeting has ended or does not exist.' });
  if (!summaryAllowed(req.ip)) {
    return res.status(429).json({ error: 'Too many summaries requested. Please try again later.' });
  }
  try {
    const result = await summarizeMeeting({
      code: room.code,
      startedAt: room.createdAt,
      attendees: [...room.attendees.values()],
      transcript: room.transcript,
      chat: room.chat,
    });
    res.json(result);
  } catch (err) {
    console.error('[summary]', err);
    res.status(500).json({ error: 'Could not generate a summary.' });
  }
});

// ---------- WebSocket signaling ----------
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  let room = null;
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'join') {
      if (room) return;
      const code = clean(msg.room, 40).toLowerCase();
      if (!ROOM_RE.test(code)) return send(ws, { type: 'error', message: 'Invalid meeting code.' });
      const target = getOrCreateRoom(code);
      if (target.peers.size >= MAX_PEERS) {
        send(ws, { type: 'error', message: `This meeting is full (max ${MAX_PEERS} people).` });
        return ws.close();
      }
      room = target;
      me = {
        id: randomUUID(),
        ws,
        name: clean(msg.name, 40) || 'Guest',
        audio: Boolean(msg.audio),
        video: Boolean(msg.video),
        hand: false,
        screen: false,
      };
      send(ws, {
        type: 'welcome',
        id: me.id,
        peers: [...room.peers.values()].map(publicPeer),
        chat: room.chat.slice(-100),
        transcript: room.transcript.slice(-500),
        recordingBy: room.recordingBy?.name ?? null,
        startedAt: room.createdAt,
      });
      room.peers.set(me.id, me);
      room.attendees.set(me.id, { name: me.name, joinedAt: Date.now() });
      broadcast(room, { type: 'peer-joined', peer: publicPeer(me) }, me.id);
      return;
    }

    if (!room || !me) return;

    switch (msg.type) {
      case 'signal': {
        const target = room.peers.get(msg.to);
        if (target && msg.data && typeof msg.data === 'object') {
          send(target.ws, { type: 'signal', from: me.id, data: msg.data });
        }
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').trim().slice(0, 1000);
        if (!text) return;
        const entry = { id: randomUUID(), from: me.id, name: me.name, text, ts: Date.now() };
        room.chat.push(entry);
        if (room.chat.length > 500) room.chat.shift();
        broadcast(room, { type: 'chat', ...entry });
        break;
      }
      case 'reaction': {
        if (!REACTIONS.has(msg.emoji)) return;
        broadcast(room, { type: 'reaction', from: me.id, name: me.name, emoji: msg.emoji });
        break;
      }
      case 'state': {
        for (const key of ['audio', 'video', 'hand', 'screen']) {
          if (typeof msg[key] === 'boolean') me[key] = msg[key];
        }
        broadcast(room, { type: 'peer-state', ...publicPeer(me) }, me.id);
        break;
      }
      case 'caption': {
        const text = clean(msg.text, 500);
        if (!text) return;
        const final = Boolean(msg.final);
        const ts = Date.now();
        if (final) {
          room.transcript.push({ from: me.id, name: me.name, text, ts });
          if (room.transcript.length > 5000) room.transcript.shift();
        }
        broadcast(room, { type: 'caption', from: me.id, name: me.name, text, final, ts });
        break;
      }
      case 'recording': {
        const active = Boolean(msg.active);
        if (active) room.recordingBy = { id: me.id, name: me.name };
        else if (room.recordingBy?.id === me.id) room.recordingBy = null;
        broadcast(room, { type: 'recording', active, from: me.id, name: me.name }, me.id);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!room || !me) return;
    const r = room;
    r.peers.delete(me.id);
    const attendee = r.attendees.get(me.id);
    if (attendee) attendee.leftAt = Date.now();
    if (r.recordingBy?.id === me.id) {
      r.recordingBy = null;
      broadcast(r, { type: 'recording', active: false, from: me.id, name: me.name });
    }
    broadcast(r, { type: 'peer-left', id: me.id });
    if (r.peers.size === 0) {
      r.cleanupTimer = setTimeout(() => rooms.delete(r.code), EMPTY_ROOM_TTL_MS);
      r.cleanupTimer.unref();
    }
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`Vidora running at http://localhost:${PORT}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn('GEMINI_API_KEY is not set: AI summaries will use the basic local fallback.');
  }
});

// Hosts send SIGTERM on redeploy; close cleanly.
process.on('SIGTERM', () => {
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});
