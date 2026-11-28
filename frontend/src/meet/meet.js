/* Vidora meeting client: WebSocket signaling + WebRTC mesh. */
import '../styles/base.css';
import '../styles/meet.css';
import { Vidora as V } from '../shared/common.js';

(() => {
  'use strict';

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  // Default STUN; replaced by the server's list (which may include TURN) from /api/config.
  let ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  fetch('/api/config')
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => { if (Array.isArray(cfg?.iceServers) && cfg.iceServers.length) ICE_SERVERS = cfg.iceServers; })
    .catch(() => {});
  const REACTIONS = ['👍', '❤️', '😂', '😮', '👏', '🎉', '🔥', '🤔', '🙌', '💯'];
  const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const VIDEO_CONSTRAINTS = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' };

  const code = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '').toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(code)) { location.replace('/'); return; }
  const meetingLink = `${location.origin}/meet/${code}`;

  const $ = (sel) => document.querySelector(sel);
  const els = {
    lobby: $('#lobby'), room: $('#room'), leftScreen: $('#leftScreen'),
    previewVideo: $('#previewVideo'), previewOff: $('#previewOff'), previewAvatar: $('#previewAvatar'), previewName: $('#previewName'),
    lobbyMic: $('#lobbyMic'), lobbyCam: $('#lobbyCam'), micLevel: $('#micLevel'), mediaError: $('#mediaError'),
    nameInput: $('#nameInput'), joinBtn: $('#joinBtn'), lobbyCode: $('#lobbyCode'), lobbyCopy: $('#lobbyCopy'), lobbyStatus: $('#lobbyStatus'),
    grid: $('#grid'), captions: $('#captions'), reactionLayer: $('#reactionLayer'), recBadge: $('#recBadge'), recLabel: $('#recLabel'),
    panel: $('#panel'), panelTitle: $('#panelTitle'), panelClose: $('#panelClose'),
    infoLink: $('#infoLink'), infoCopy: $('#infoCopy'), infoCode: $('#infoCode'), infoStarted: $('#infoStarted'),
    peopleList: $('#peopleList'), peopleCount: $('#peopleCount'), peopleCountLabel: $('#peopleCountLabel'),
    chatLog: $('#chatLog'), chatForm: $('#chatForm'), chatInput: $('#chatInput'), chatBadge: $('#chatBadge'),
    generateSummary: $('#generateSummary'), summaryOut: $('#summaryOut'), summaryActions: $('#summaryActions'),
    transcriptList: $('#transcriptList'), transcriptCount: $('#transcriptCount'),
    clock: $('#clock'), roomCode: $('#roomCode'),
    btnMic: $('#btnMic'), btnCam: $('#btnCam'), btnCaptions: $('#btnCaptions'), btnReact: $('#btnReact'), reactionPicker: $('#reactionPicker'),
    btnScreen: $('#btnScreen'), btnHand: $('#btnHand'), btnRecord: $('#btnRecord'), btnLeave: $('#btnLeave'),
    leftTitle: $('#leftTitle'), leftSub: $('#leftSub'), rejoinBtn: $('#rejoinBtn'), leftSummaryBtn: $('#leftSummaryBtn'), leftSummary: $('#leftSummary'),
  };

  const state = {
    myId: null,
    name: '',
    ws: null,
    joined: false,
    leaving: false,
    msidStream: new MediaStream(), // groups our outgoing tracks under one stream id
    micTrack: null,
    camTrack: null,
    screenTrack: null,
    audioOn: false,
    videoOn: false,
    hand: false,
    captionsOn: true,
    peers: new Map(),
    transcript: [],
    chatCount: 0,
    panel: null,
    recording: null,
    remoteRecorder: null,
    startedAt: Date.now(),
    lastSummaryMd: '',
  };

  // ======================================================================
  // Media
  // ======================================================================
  const currentVideoTrack = () => state.screenTrack || (state.videoOn ? state.camTrack : null);

  async function acquireInitialMedia() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showMediaError('Camera and microphone need a secure connection. Open Vidora via http://localhost or HTTPS.');
      return;
    }
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: VIDEO_CONSTRAINTS });
    } catch (err) {
      const fallbacks = [{ audio: AUDIO_CONSTRAINTS }, { video: VIDEO_CONSTRAINTS }];
      for (const c of fallbacks) {
        try { stream = await navigator.mediaDevices.getUserMedia(c); break; } catch { /* try next */ }
      }
      showMediaError(describeMediaError(err, stream));
    }
    state.micTrack = stream?.getAudioTracks()[0] ?? null;
    state.camTrack = stream?.getVideoTracks()[0] ?? null;
    state.audioOn = Boolean(state.micTrack);
    state.videoOn = Boolean(state.camTrack);
    if (state.micTrack) state.msidStream.addTrack(state.micTrack);
    refreshLocalVideo();
    attachMeter('local', state.micTrack);
    updateControls();
  }

  function describeMediaError(err, partial) {
    if (err?.name === 'NotAllowedError') return 'Camera/microphone permission was blocked. Allow access in your browser’s address bar to be seen and heard.';
    if (err?.name === 'NotFoundError') return partial ? 'Some devices were not found — joining with what is available.' : 'No camera or microphone was found. You can still join to watch, listen and chat.';
    if (err?.name === 'NotReadableError') return 'Your camera or microphone is in use by another app.';
    return 'Could not start camera or microphone.';
  }
  function showMediaError(msg) {
    els.mediaError.textContent = msg;
    els.mediaError.hidden = false;
  }

  function refreshLocalVideo() {
    const track = currentVideoTrack();
    const stream = track ? new MediaStream([track]) : null;
    els.previewVideo.srcObject = stream;
    els.previewOff.hidden = Boolean(track);
    const local = tiles.get('local');
    if (local) {
      local.video.srcObject = stream;
      updateLocalTile();
    }
  }

  async function setMic(on) {
    if (on && !state.micTrack) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
        state.micTrack = s.getAudioTracks()[0];
        state.msidStream.addTrack(state.micTrack);
        for (const peer of state.peers.values()) {
          if (peer.audioSender) await peer.audioSender.replaceTrack(state.micTrack);
          else peer.audioSender = peer.pc.addTrack(state.micTrack, state.msidStream);
        }
        attachMeter('local', state.micTrack);
        state.recording?.addAudio(state.micTrack);
      } catch {
        V.toast('Could not access your microphone.', 'mic_off');
        return;
      }
    }
    if (state.micTrack) state.micTrack.enabled = on;
    state.audioOn = on && Boolean(state.micTrack);
    afterLocalChange();
    updateRecognition();
  }

  async function setCamera(on) {
    if (on) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: VIDEO_CONSTRAINTS });
        state.camTrack?.stop();
        state.camTrack = s.getVideoTracks()[0];
        state.videoOn = true;
      } catch {
        V.toast('Could not access your camera.', 'videocam_off');
        return;
      }
    } else {
      state.camTrack?.stop(); // turns the camera light off
      state.camTrack = null;
      state.videoOn = false;
    }
    if (!state.screenTrack) await setOutgoingVideo(currentVideoTrack());
    refreshLocalVideo();
    afterLocalChange();
  }

  async function setOutgoingVideo(track) {
    for (const peer of state.peers.values()) {
      try {
        if (peer.videoSender) await peer.videoSender.replaceTrack(track);
        else if (track) peer.videoSender = peer.pc.addTrack(track, state.msidStream); // triggers renegotiation
      } catch (err) {
        console.error('replaceTrack failed', err);
      }
    }
  }

  async function toggleScreenShare() {
    if (state.screenTrack) return stopScreenShare();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (!window.isSecureContext) return V.toast('Screen sharing needs a secure connection. Open Vidora via http://localhost or HTTPS.', 'error');
      return V.toast('Screen sharing is not supported in this browser. Try Chrome, Edge or Firefox on a computer.', 'error');
    }
    const presenter = [...state.peers.values()].find((p) => p.screen);
    if (presenter) V.toast(`${presenter.name} is presenting — you'll take over.`, 'present_to_all');
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false });
      const track = s.getVideoTracks()[0];
      if (!track) throw new Error('No video track in screen capture');
      track.contentHint = 'detail';
      track.addEventListener('ended', stopScreenShare);
      state.screenTrack = track;
      await setOutgoingVideo(track);
      refreshLocalVideo();
      afterLocalChange();
      V.toast('You are presenting to everyone.', 'present_to_all');
    } catch (err) {
      console.error('getDisplayMedia failed', err);
      if (err?.name === 'NotAllowedError') {
        // Chrome reports an OS-level block as "Permission denied by system"; a cancelled picker is just "Permission denied".
        if (/system/i.test(err.message || '')) V.toast('Your system blocked screen capture. Allow screen recording for your browser in system settings, then try again.', 'error');
        else V.toast('Screen sharing was cancelled or blocked by the browser.', 'present_to_all');
      } else if (err?.name === 'NotReadableError' || err?.name === 'AbortError') {
        V.toast('Could not capture your screen. Another app may be blocking it, so try again or pick a different window.', 'error');
      } else {
        V.toast('Could not start screen sharing.', 'error');
      }
    }
  }

  async function stopScreenShare() {
    const track = state.screenTrack;
    if (!track) return;
    state.screenTrack = null;
    track.removeEventListener('ended', stopScreenShare);
    track.stop();
    await setOutgoingVideo(currentVideoTrack());
    refreshLocalVideo();
    afterLocalChange();
  }

  function afterLocalChange() {
    updateControls();
    updateLocalTile();
    renderPeople();
    layoutGrid();
    sendState();
  }

  // ======================================================================
  // Audio levels / active speaker
  // ======================================================================
  let audioCtx = null;
  const meters = new Map(); // id -> { source, analyser, data, trackId }
  function getAudioCtx() {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function attachMeter(id, track) {
    if (!track) return;
    const existing = meters.get(id);
    if (existing?.trackId === track.id) return;
    existing?.source.disconnect();
    try {
      const ctx = getAudioCtx();
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      meters.set(id, { source, analyser, data: new Uint8Array(analyser.fftSize), trackId: track.id });
    } catch (err) {
      console.warn('audio meter unavailable', err);
    }
  }
  function detachMeter(id) {
    meters.get(id)?.source.disconnect();
    meters.delete(id);
  }
  function levelOf(id) {
    const m = meters.get(id);
    if (!m) return 0;
    m.analyser.getByteTimeDomainData(m.data);
    let sum = 0;
    for (const v of m.data) { const x = (v - 128) / 128; sum += x * x; }
    return Math.sqrt(sum / m.data.length);
  }
  setInterval(() => {
    const localLevel = state.audioOn ? levelOf('local') : 0;
    if (!state.joined) {
      const bars = els.micLevel.children;
      for (let i = 0; i < bars.length; i++) bars[i].style.height = `${Math.min(24, 5 + localLevel * 160 * (1 - i * 0.2))}px`;
      return;
    }
    for (const [id, tile] of tiles) {
      const on = id === 'local' ? state.audioOn : state.peers.get(id)?.audio;
      const level = id === 'local' ? localLevel : levelOf(id);
      tile.el.classList.toggle('speaking', Boolean(on) && level > 0.035);
    }
  }, 150);

  // ======================================================================
  // Tiles & layout
  // ======================================================================
  const tiles = new Map(); // id -> { el, video, name }
  function createTile(id, name, isLocal) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.dataset.id = id;
    el.innerHTML = `
      <video autoplay playsinline></video>
      <div class="avatar"><span></span></div>
      <div class="tile-hand">✋</div>
      <div class="tile-badge">Presenting</div>
      <div class="tile-reaction"></div>
      <div class="tile-meta"><span class="icon tile-mic">mic_off</span><span class="tile-name"></span></div>`;
    const video = el.querySelector('video');
    if (isLocal) video.muted = true;
    el.classList.add('entering');
    el.addEventListener('animationend', (e) => { if (e.animationName === 'tileIn') el.classList.remove('entering'); });
    els.grid.append(el);
    const tile = { el, video, name };
    tiles.set(id, tile);
    setTileName(tile, name, isLocal);
    return tile;
  }
  function setTileName(tile, name, isLocal) {
    tile.name = name;
    tile.el.style.setProperty('--c', V.colorFor(name));
    tile.el.querySelector('.avatar span').textContent = V.initials(name);
    tile.el.querySelector('.tile-name').textContent = isLocal ? `${name} (You)` : name;
  }
  function updateLocalTile() {
    const tile = tiles.get('local');
    if (!tile) return;
    const hasVideo = Boolean(currentVideoTrack());
    tile.el.classList.toggle('has-video', hasVideo);
    tile.el.classList.toggle('mirror', hasVideo && !state.screenTrack);
    tile.el.classList.toggle('screen', Boolean(state.screenTrack));
    tile.el.classList.toggle('muted', !state.audioOn);
    tile.el.classList.toggle('hand', state.hand);
  }
  function updatePeerTile(peer) {
    const tile = tiles.get(peer.id);
    if (!tile) return;
    if (tile.name !== peer.name) setTileName(tile, peer.name, false);
    const hasVideoTrack = peer.stream.getVideoTracks().some((t) => t.readyState === 'live');
    tile.el.classList.toggle('has-video', hasVideoTrack && (peer.video || peer.screen));
    tile.el.classList.toggle('screen', Boolean(peer.screen));
    tile.el.classList.toggle('muted', !peer.audio);
    tile.el.classList.toggle('hand', Boolean(peer.hand));
  }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** FLIP: measure tiles, apply a layout change, then animate each tile from its old box to its new one. */
  function flip(mutate) {
    if (reduceMotion || !state.joined) return mutate();
    const first = new Map();
    for (const t of tiles.values()) {
      if (!t.el.classList.contains('entering')) first.set(t.el, t.el.getBoundingClientRect());
    }
    mutate();
    for (const [el, f] of first) {
      if (!el.isConnected) continue;
      const l = el.getBoundingClientRect();
      if (!l.width || !l.height) continue;
      const dx = f.left - l.left;
      const dy = f.top - l.top;
      const sx = f.width / l.width;
      const sy = f.height / l.height;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
      el.animate(
        [
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: 'top left', transform: 'none' },
        ],
        { duration: 560, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      );
    }
  }

  function layoutGrid(animate = true) {
    if (!state.joined) return;
    if (animate) flip(applyLayout);
    else applyLayout();
  }

  function applyLayout() {
    const n = tiles.size;
    let featured = null;
    if (state.screenTrack) featured = 'local';
    for (const p of state.peers.values()) if (p.screen) featured = p.id;
    for (const [id, t] of tiles) t.el.classList.toggle('featured', id === featured);
    const spotlight = Boolean(featured) && n > 1;
    els.grid.classList.toggle('spotlight', spotlight);
    if (spotlight) {
      els.grid.style.setProperty('--rows', String(Math.max(1, n - 1)));
      els.grid.style.gridTemplateRows = `repeat(${Math.max(1, n - 1)}, minmax(0, 1fr))`;
      if (window.matchMedia('(max-width: 1000px)').matches) els.grid.style.gridTemplateRows = '';
      // keep featured tile first
      const featuredEl = tiles.get(featured).el;
      if (els.grid.firstElementChild !== featuredEl) els.grid.prepend(featuredEl);
      return;
    }
    els.grid.style.gridTemplateRows = '';
    const wide = els.grid.clientWidth >= els.grid.clientHeight;
    let cols = n <= 1 ? 1 : n <= 2 ? (wide ? 2 : 1) : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    if (!wide && n > 2) cols = Math.min(cols, 2);
    const rows = Math.ceil(n / cols);
    els.grid.style.setProperty('--cols', String(cols));
    els.grid.style.setProperty('--rows', String(rows));
  }
  window.addEventListener('resize', () => state.joined && layoutGrid(false));

  // ======================================================================
  // Signaling
  // ======================================================================
  function send(msg) {
    if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
  }
  function sendState() {
    if (!state.joined) return;
    send({ type: 'state', audio: state.audioOn, video: Boolean(state.videoOn && state.camTrack), hand: state.hand, screen: Boolean(state.screenTrack) });
  }

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    state.ws = ws;
    ws.addEventListener('open', () => {
      send({ type: 'join', room: code, name: state.name, audio: state.audioOn, video: Boolean(state.videoOn && state.camTrack) });
    });
    ws.addEventListener('message', (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      handleMessage(msg);
    });
    ws.addEventListener('close', () => {
      if (state.leaving) return;
      if (!state.joined) {
        V.toast('Could not connect to the meeting server.', 'cloud_off');
        els.joinBtn.disabled = false;
        return;
      }
      leave({ title: 'You were disconnected', sub: 'The connection to the meeting was lost.' });
    });
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'welcome': return onWelcome(msg);
      case 'error':
        V.toast(msg.message, 'error');
        els.joinBtn.disabled = false;
        return;
      case 'peer-joined':
        addPeer(msg.peer);
        V.toast(`${msg.peer.name} joined`, 'person_add');
        return;
      case 'peer-left': {
        const p = state.peers.get(msg.id);
        if (p) V.toast(`${p.name} left`, 'person_remove');
        removePeer(msg.id);
        return;
      }
      case 'peer-state': {
        const p = state.peers.get(msg.id);
        if (!p) return;
        const raisedNow = msg.hand && !p.hand;
        const presentingNow = msg.screen && !p.screen;
        Object.assign(p, { name: msg.name, audio: msg.audio, video: msg.video, hand: msg.hand, screen: msg.screen });
        updatePeerTile(p);
        renderPeople();
        layoutGrid();
        if (raisedNow) V.toast(`${p.name} raised their hand`, 'back_hand');
        if (presentingNow) {
          V.toast(`${p.name} is presenting`, 'present_to_all');
          if (state.screenTrack) stopScreenShare();
        }
        return;
      }
      case 'signal': return handleSignal(msg.from, msg.data);
      case 'chat': return addChat(msg);
      case 'reaction': return showReaction(msg);
      case 'caption': return onCaption(msg);
      case 'recording':
        state.remoteRecorder = msg.active ? msg.name : null;
        updateRecBadge();
        V.toast(msg.active ? `${msg.name} started recording` : `${msg.name} stopped recording`, 'radio_button_checked');
        return;
    }
  }

  function onWelcome(msg) {
    state.myId = msg.id;
    state.joined = true;
    state.startedAt = msg.startedAt;
    state.remoteRecorder = msg.recordingBy;

    els.lobby.hidden = true;
    els.room.hidden = false;
    document.title = `Vidora · ${code}`;

    const local = createTile('local', state.name, true);
    local.video.srcObject = currentVideoTrack() ? new MediaStream([currentVideoTrack()]) : null;
    updateLocalTile();

    for (const p of msg.peers) addPeer(p);
    for (const c of msg.chat) addChat(c, true);
    for (const t of msg.transcript) addTranscript(t);

    els.infoStarted.textContent = new Date(msg.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    updateRecBadge();
    renderPeople();
    layoutGrid();
    updateControls();
    updateRecognition();
    if (!SpeechRecognition) V.toast('Live captions need Chrome or Edge — you can still see others’ captions.', 'closed_caption_disabled');
  }

  // ======================================================================
  // WebRTC peers (perfect negotiation)
  // ======================================================================
  function addPeer(info) {
    if (state.peers.has(info.id)) return;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = {
      ...info,
      pc,
      stream: new MediaStream(),
      polite: state.myId < info.id,
      makingOffer: false,
      ignoreOffer: false,
      audioSender: null,
      videoSender: null,
    };
    state.peers.set(info.id, peer);

    if (state.micTrack) peer.audioSender = pc.addTrack(state.micTrack, state.msidStream);
    const vt = currentVideoTrack();
    if (vt) peer.videoSender = pc.addTrack(vt, state.msidStream);

    pc.addEventListener('negotiationneeded', async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        send({ type: 'signal', to: peer.id, data: { description: pc.localDescription } });
      } catch (err) {
        console.error('negotiation failed', err);
      } finally {
        peer.makingOffer = false;
      }
    });
    pc.addEventListener('icecandidate', ({ candidate }) => {
      if (candidate) send({ type: 'signal', to: peer.id, data: { candidate } });
    });
    pc.addEventListener('track', ({ track }) => {
      for (const old of peer.stream.getTracks()) {
        if (old.kind === track.kind && old.id !== track.id) peer.stream.removeTrack(old);
      }
      peer.stream.addTrack(track);
      const tile = tiles.get(peer.id);
      tile.video.srcObject = peer.stream;
      tile.video.play().catch(() => {});
      track.addEventListener('unmute', () => updatePeerTile(peer));
      track.addEventListener('mute', () => updatePeerTile(peer));
      if (track.kind === 'audio') {
        attachMeter(peer.id, track);
        state.recording?.addAudio(track);
      }
      updatePeerTile(peer);
    });
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed') pc.restartIce();
    });

    createTile(peer.id, peer.name, false);
    updatePeerTile(peer);
    renderPeople();
    layoutGrid();
  }

  function removePeer(id) {
    const peer = state.peers.get(id);
    if (!peer) return;
    peer.pc.close();
    state.peers.delete(id);
    detachMeter(id);
    const tile = tiles.get(id);
    tiles.delete(id);
    captionLines.get(id)?.el.remove();
    captionLines.delete(id);
    renderPeople();
    if (!tile) return layoutGrid();
    if (reduceMotion || state.leaving) {
      tile.el.remove();
      return layoutGrid();
    }
    tile.el.classList.add('leaving');
    setTimeout(() => flip(() => { tile.el.remove(); applyLayout(); }), 240);
  }

  async function handleSignal(from, data) {
    const peer = state.peers.get(from);
    if (!peer || !data) return;
    const { pc } = peer;
    try {
      if (data.description) {
        const description = data.description;
        const collision = description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          send({ type: 'signal', to: from, data: { description: pc.localDescription } });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (err) {
          if (!peer.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      console.error('signal handling failed', err);
    }
  }

  // ======================================================================
  // People panel
  // ======================================================================
  function renderPeople() {
    const everyone = [
      { id: 'local', name: state.name, you: true, audio: state.audioOn, video: Boolean(state.videoOn && state.camTrack), hand: state.hand, screen: Boolean(state.screenTrack) },
      ...[...state.peers.values()],
    ].sort((a, b) => Number(Boolean(b.hand)) - Number(Boolean(a.hand)));
    els.peopleList.replaceChildren(...everyone.map((p) => {
      const li = document.createElement('li');
      const av = document.createElement('span');
      av.className = 'p-avatar';
      av.style.background = V.colorFor(p.name);
      av.textContent = V.initials(p.name);
      const name = document.createElement('span');
      name.className = 'p-name';
      name.textContent = p.name;
      if (p.you) { const s = document.createElement('small'); s.textContent = ' (You)'; name.append(s); }
      const icons = document.createElement('span');
      icons.className = 'p-icons';
      const add = (txt, cls) => { const i = document.createElement('span'); i.className = `icon ${cls || ''}`; i.textContent = txt; icons.append(i); };
      if (p.hand) add('back_hand', 'hand');
      if (p.screen) add('present_to_all');
      add(p.video ? 'videocam' : 'videocam_off', p.video ? '' : 'off');
      add(p.audio ? 'mic' : 'mic_off', p.audio ? '' : 'off');
      li.append(av, name, icons);
      return li;
    }));
    const count = String(everyone.length);
    els.peopleCount.textContent = count;
    els.peopleCountLabel.textContent = count;
  }

  // ======================================================================
  // Chat
  // ======================================================================
  let lastChat = null;
  function addChat(msg, silent = false) {
    els.chatLog.querySelector('.chat-empty')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg';
    if (msg.from === state.myId) wrap.classList.add('mine');
    if (lastChat && lastChat.from === msg.from && msg.ts - lastChat.ts < 120_000) wrap.classList.add('grouped');
    lastChat = msg;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const who = document.createElement('strong');
    who.textContent = msg.from === state.myId ? 'You' : msg.name;
    meta.append(who, document.createTextNode(new Date(msg.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    const body = document.createElement('div');
    body.className = 'body';
    body.textContent = msg.text;
    wrap.append(meta, body);
    els.chatLog.append(wrap);
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
    state.chatCount++;
    if (!silent && msg.from !== state.myId && state.panel !== 'chat') {
      els.chatBadge.hidden = false;
      V.toast(`${msg.name}: ${msg.text.slice(0, 80)}`, 'chat');
    }
  }
  function renderChatEmpty() {
    if (els.chatLog.children.length) return;
    const p = document.createElement('div');
    p.className = 'chat-empty';
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.textContent = 'forum';
    const text = document.createElement('span');
    text.textContent = 'No messages yet. Say hi 👋';
    p.append(icon, text);
    els.chatLog.append(p);
  }
  els.chatInput.addEventListener('input', () => {
    els.chatForm.classList.toggle('has-text', Boolean(els.chatInput.value.trim()));
  });
  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    send({ type: 'chat', text });
    els.chatInput.value = '';
    els.chatForm.classList.remove('has-text');
  });

  // ======================================================================
  // Reactions
  // ======================================================================
  for (const emoji of REACTIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.title = `React ${emoji}`;
    b.addEventListener('click', () => sendReaction(emoji));
    els.reactionPicker.append(b);
  }
  let lastReactionAt = 0;
  function sendReaction(emoji) {
    const now = Date.now();
    if (now - lastReactionAt < 300) return;
    lastReactionAt = now;
    send({ type: 'reaction', emoji });
  }
  function showReaction({ from, name, emoji }) {
    const el = document.createElement('div');
    el.className = 'float-reaction';
    el.style.left = `${4 + Math.random() * 28}%`;
    el.style.setProperty('--drift', `${Math.round(Math.random() * 120 - 60)}px`);
    const e = document.createElement('span');
    e.className = 'emoji';
    e.textContent = emoji;
    const w = document.createElement('span');
    w.className = 'who';
    w.textContent = from === state.myId ? 'You' : name;
    el.append(e, w);
    el.addEventListener('animationend', () => el.remove());
    els.reactionLayer.append(el);

    const tile = tiles.get(from === state.myId ? 'local' : from);
    if (tile) {
      const badge = tile.el.querySelector('.tile-reaction');
      badge.textContent = emoji;
      badge.classList.add('show');
      clearTimeout(badge._t);
      badge._t = setTimeout(() => badge.classList.remove('show'), 2500);
    }
  }

  // ======================================================================
  // Captions & transcript (Web Speech API)
  // ======================================================================
  let recognition = null;
  let lastInterimSent = 0;
  function updateRecognition() {
    const shouldRun = Boolean(SpeechRecognition) && state.joined && state.captionsOn && state.audioOn;
    if (shouldRun && !recognition) startRecognition();
    if (!shouldRun && recognition) stopRecognition();
  }
  function startRecognition() {
    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (!text) continue;
        if (result.isFinal) {
          send({ type: 'caption', text, final: true });
        } else if (Date.now() - lastInterimSent > 350) {
          lastInterimSent = Date.now();
          send({ type: 'caption', text, final: false });
        }
      }
    };
    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        V.toast('Speech recognition was blocked, so your captions are off.', 'closed_caption_disabled');
        state.captionsOn = false;
        updateControls();
        stopRecognition();
      }
    };
    rec.onend = () => {
      // Chrome ends recognition periodically; restart while it should be running.
      if (recognition === rec) {
        recognition = null;
        setTimeout(updateRecognition, 250);
      }
    };
    recognition = rec;
    try { rec.start(); } catch { recognition = null; }
  }
  function stopRecognition() {
    const rec = recognition;
    recognition = null;
    try { rec?.stop(); } catch { /* already stopped */ }
  }

  const captionLines = new Map(); // speakerId -> { el, timer }
  function onCaption(msg) {
    if (msg.final) addTranscript(msg);
    if (!state.captionsOn) return;
    let line = captionLines.get(msg.from);
    if (!line) {
      const el = document.createElement('div');
      el.className = 'caption-line';
      const who = document.createElement('strong');
      const text = document.createElement('span');
      text.className = 'ctext';
      el.append(who, text);
      els.captions.append(el);
      line = { el, timer: null };
      captionLines.set(msg.from, line);
      while (captionLines.size > 3) {
        const [oldId, old] = captionLines.entries().next().value;
        old.el.remove();
        captionLines.delete(oldId);
      }
    }
    line.el.querySelector('strong').textContent = msg.from === state.myId ? 'You' : msg.name;
    line.el.querySelector('.ctext').textContent = msg.text;
    line.el.classList.toggle('interim', !msg.final);
    clearTimeout(line.timer);
    line.timer = setTimeout(() => {
      line.el.remove();
      captionLines.delete(msg.from);
    }, msg.final ? 4500 : 7000);
  }
  function addTranscript(t) {
    state.transcript.push(t);
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = new Date(t.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const who = document.createElement('strong');
    who.textContent = `${t.name}:`;
    li.append(time, who, document.createTextNode(t.text));
    els.transcriptList.append(li);
    els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
    els.transcriptCount.textContent = String(state.transcript.length);
  }

  // ======================================================================
  // Recording (canvas compositor + mixed audio -> MediaRecorder)
  // ======================================================================
  function pickMimeType() {
    const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) ?? '';
  }

  function startRecording() {
    if (!window.MediaRecorder) return V.toast('Recording is not supported in this browser.', 'error');
    const W = 1280, H = 720;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const actx = getAudioCtx();
    const dest = actx.createMediaStreamDestination();
    const audioSources = new Map();
    const addAudio = (track) => {
      if (!track || audioSources.has(track.id)) return;
      const src = actx.createMediaStreamSource(new MediaStream([track]));
      src.connect(dest);
      audioSources.set(track.id, src);
    };
    addAudio(state.micTrack);
    for (const p of state.peers.values()) for (const t of p.stream.getAudioTracks()) addAudio(t);

    const draw = () => {
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(0, 0, W, H);
      const list = [...tiles.values()];
      const n = list.length;
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
      const rows = Math.ceil(n / cols);
      const gap = 8, top = 8, bottom = 8;
      const cw = (W - gap * (cols + 1)) / cols;
      const ch = (H - top - bottom - gap * (rows - 1)) / rows;
      list.forEach((tile, i) => {
        const x = gap + (i % cols) * (cw + gap);
        const y = top + Math.floor(i / cols) * (ch + gap);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, cw, ch, 14);
        ctx.clip();
        ctx.fillStyle = '#171a22';
        ctx.fillRect(x, y, cw, ch);
        const v = tile.video;
        const showVideo = tile.el.classList.contains('has-video') && v.readyState >= 2 && v.videoWidth;
        if (showVideo) {
          const contain = tile.el.classList.contains('screen');
          const scale = contain ? Math.min(cw / v.videoWidth, ch / v.videoHeight) : Math.max(cw / v.videoWidth, ch / v.videoHeight);
          const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
          const dx = x + (cw - dw) / 2, dy = y + (ch - dh) / 2;
          if (tile.el.classList.contains('mirror')) {
            ctx.translate(dx + dw, dy);
            ctx.scale(-1, 1);
            ctx.drawImage(v, 0, 0, dw, dh);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
          } else {
            ctx.drawImage(v, dx, dy, dw, dh);
          }
        } else {
          const r = Math.min(cw, ch) * 0.18;
          ctx.fillStyle = V.colorFor(tile.name);
          ctx.beginPath();
          ctx.arc(x + cw / 2, y + ch / 2, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0b0d12';
          ctx.font = `800 ${Math.round(r * 0.8)}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(V.initials(tile.name), x + cw / 2, y + ch / 2);
        }
        if (tile.el.classList.contains('speaking')) {
          ctx.strokeStyle = '#7c8cff';
          ctx.lineWidth = 6;
          ctx.strokeRect(x, y, cw, ch);
        }
        ctx.restore();
        // name label
        ctx.font = '600 16px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const label = tile.el.querySelector('.tile-name').textContent;
        const lw = ctx.measureText(label).width + 20;
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.beginPath();
        ctx.roundRect(x + 10, y + ch - 38, lw, 28, 14);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(label, x + 20, y + ch - 24);
      });
      // live caption burned into the recording
      const lastCaption = [...captionLines.values()].pop();
      if (lastCaption) {
        const text = lastCaption.el.textContent;
        ctx.font = '500 22px Inter, sans-serif';
        ctx.textAlign = 'center';
        const tw = Math.min(W - 80, ctx.measureText(text).width + 32);
        ctx.fillStyle = 'rgba(0,0,0,.72)';
        ctx.beginPath();
        ctx.roundRect((W - tw) / 2, H - 70, tw, 44, 10);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(text, W / 2, H - 48, W - 100);
      }
    };
    const timer = setInterval(draw, 1000 / 30);
    draw();

    const out = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mimeType = pickMimeType();
    let recorder;
    try {
      recorder = new MediaRecorder(out, { mimeType, videoBitsPerSecond: 2_500_000 });
    } catch {
      clearInterval(timer);
      return V.toast('Could not start recording.', 'error');
    }
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(timer);
      for (const src of audioSources.values()) src.disconnect();
      out.getTracks().forEach((t) => t.stop());
      const type = recorder.mimeType || 'video/webm';
      const blob = new Blob(chunks, { type });
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      downloadBlob(blob, `vidora-${code}-${stamp}.${ext}`);
      V.toast('Recording saved to your downloads.', 'download_done');
    };
    recorder.start(1000);
    state.recording = { recorder, addAudio, startedAt: Date.now() };
    send({ type: 'recording', active: true });
    V.toast('Recording started. Everyone has been notified.', 'radio_button_checked');
    updateRecBadge();
    updateControls();
  }

  function stopRecording() {
    const rec = state.recording;
    if (!rec) return;
    state.recording = null;
    if (rec.recorder.state !== 'inactive') rec.recorder.stop();
    send({ type: 'recording', active: false });
    updateRecBadge();
    updateControls();
  }

  function updateRecBadge() {
    const mine = state.recording;
    const other = state.remoteRecorder;
    els.recBadge.hidden = !mine && !other;
    if (mine) els.recLabel.textContent = `REC ${V.formatDuration(Date.now() - mine.startedAt)}`;
    else if (other) els.recLabel.textContent = `${other} is recording`;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // ======================================================================
  // AI summary
  // ======================================================================
  async function generateSummary(outEl, button) {
    outEl.hidden = false;
    outEl.innerHTML = '<div class="skeleton" style="width:60%"></div><div class="skeleton"></div><div class="skeleton" style="width:85%"></div><div class="skeleton" style="width:70%"></div>';
    if (button) button.disabled = true;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/summary`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      state.lastSummaryMd = data.summary;
      outEl.innerHTML = V.renderMarkdown(data.summary);
      const meta = document.createElement('div');
      meta.className = 'summary-meta';
      const icon = document.createElement('span');
      icon.className = 'icon';
      icon.style.fontSize = '16px';
      icon.textContent = data.source === 'ai' ? 'auto_awesome' : 'info';
      const text = document.createElement('span');
      text.textContent = data.source === 'ai' ? `Generated by Gemini${data.model ? ` (${data.model})` : ''}` : (data.note || 'Basic summary');
      meta.append(icon, text);
      outEl.append(meta);
      return true;
    } catch (err) {
      outEl.textContent = `Could not generate a summary: ${err.message}`;
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }
  els.generateSummary.addEventListener('click', async () => {
    const ok = await generateSummary(els.summaryOut, els.generateSummary);
    els.summaryActions.hidden = !ok;
    els.generateSummary.innerHTML = '<span class="icon">refresh</span> Regenerate summary';
  });
  els.summaryActions.querySelector('[data-summary-copy]').addEventListener('click', async () => {
    if (await V.copyText(state.lastSummaryMd)) V.toast('Summary copied', 'content_copy');
  });
  els.summaryActions.querySelector('[data-summary-download]').addEventListener('click', () => {
    const header = `# Meeting notes — ${code}\n_${new Date().toLocaleString()}_\n\n`;
    downloadBlob(new Blob([header + state.lastSummaryMd], { type: 'text/markdown' }), `vidora-${code}-summary.md`);
  });

  // ======================================================================
  // Panels
  // ======================================================================
  const PANEL_TITLES = { info: 'Details', people: 'People', chat: 'Chat', summary: 'AI notes' };
  const PANEL_ORDER = ['people', 'chat', 'summary', 'info'];
  const segmented = document.getElementById('segmented');
  const roomMain = document.getElementById('roomMain');

  function showPanelTab(name) {
    state.panel = name;
    els.panelTitle.textContent = PANEL_TITLES[name];
    segmented.style.setProperty('--i', String(PANEL_ORDER.indexOf(name)));
    for (const tab of segmented.querySelectorAll('[data-panel-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.panelTab === name));
    for (const body of els.panel.querySelectorAll('[data-panel]')) body.hidden = body.dataset.panel !== name;
    for (const b of document.querySelectorAll('[data-open-panel]')) b.classList.toggle('active', b.dataset.openPanel === name);
    if (name === 'chat') {
      els.chatBadge.hidden = true;
      renderChatEmpty();
      els.chatLog.scrollTop = els.chatLog.scrollHeight;
      if (window.matchMedia('(hover: hover)').matches) setTimeout(() => els.chatInput.focus(), 80);
    }
  }

  function openPanel(name) {
    const closing = !name || state.panel === name;
    if (closing) {
      state.panel = null;
      els.panel.classList.remove('open');
      els.panel.setAttribute('aria-hidden', 'true');
      els.panel.inert = true;
      for (const b of document.querySelectorAll('[data-open-panel]')) b.classList.remove('active');
      flip(() => { roomMain.classList.remove('panel-open'); applyLayout(); });
      return;
    }
    const wasOpen = Boolean(state.panel);
    showPanelTab(name);
    if (!wasOpen) {
      els.panel.inert = false;
      els.panel.setAttribute('aria-hidden', 'false');
      els.panel.classList.add('open');
      flip(() => { roomMain.classList.add('panel-open'); applyLayout(); });
    }
  }
  for (const b of document.querySelectorAll('[data-open-panel]')) b.addEventListener('click', () => openPanel(b.dataset.openPanel));
  for (const tab of segmented.querySelectorAll('[data-panel-tab]')) tab.addEventListener('click', () => showPanelTab(tab.dataset.panelTab));
  els.panelClose.addEventListener('click', () => openPanel(null));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (els.reactionPicker.classList.contains('open')) setPicker(false);
    else if (state.panel) openPanel(null);
  });

  // ======================================================================
  // Controls
  // ======================================================================
  function setBtn(btn, { icon, off, active, tip }) {
    btn.querySelector('.icon').textContent = icon;
    btn.classList.toggle('off', Boolean(off));
    btn.classList.toggle('active', Boolean(active));
    if (tip) btn.dataset.tip = tip;
  }
  function updateControls() {
    const camOn = Boolean(state.videoOn && state.camTrack);
    for (const b of [els.btnMic, els.lobbyMic]) setBtn(b, { icon: state.audioOn ? 'mic' : 'mic_off', off: !state.audioOn, tip: state.audioOn ? 'Turn off microphone (Ctrl+D)' : 'Turn on microphone (Ctrl+D)' });
    for (const b of [els.btnCam, els.lobbyCam]) setBtn(b, { icon: camOn ? 'videocam' : 'videocam_off', off: !camOn, tip: camOn ? 'Turn off camera (Ctrl+E)' : 'Turn on camera (Ctrl+E)' });
    setBtn(els.btnCaptions, { icon: state.captionsOn ? 'closed_caption' : 'closed_caption_disabled', active: state.captionsOn, tip: state.captionsOn ? 'Turn off captions' : 'Turn on captions' });
    setBtn(els.btnScreen, { icon: state.screenTrack ? 'cancel_presentation' : 'present_to_all', active: Boolean(state.screenTrack), tip: state.screenTrack ? 'Stop presenting' : 'Present screen' });
    setBtn(els.btnHand, { icon: 'back_hand', active: state.hand, tip: state.hand ? 'Lower hand' : 'Raise hand' });
    setBtn(els.btnRecord, { icon: state.recording ? 'stop_circle' : 'radio_button_checked', tip: state.recording ? 'Stop recording' : 'Record meeting' });
    els.btnRecord.classList.toggle('recording', Boolean(state.recording));
    els.previewAvatar.textContent = V.initials(state.name || els.nameInput.value || '?');
    els.previewAvatar.style.background = V.colorFor(state.name || els.nameInput.value || '?');
  }

  els.lobbyMic.addEventListener('click', () => setMic(!state.audioOn));
  els.lobbyCam.addEventListener('click', () => setCamera(!(state.videoOn && state.camTrack)));
  els.btnMic.addEventListener('click', () => setMic(!state.audioOn));
  els.btnCam.addEventListener('click', () => setCamera(!(state.videoOn && state.camTrack)));
  els.btnScreen.addEventListener('click', toggleScreenShare);
  els.btnHand.addEventListener('click', toggleHand);
  els.btnCaptions.addEventListener('click', () => {
    state.captionsOn = !state.captionsOn;
    if (!state.captionsOn) { for (const l of captionLines.values()) l.el.remove(); captionLines.clear(); }
    updateControls();
    updateRecognition();
  });
  els.btnRecord.addEventListener('click', () => (state.recording ? stopRecording() : startRecording()));
  function setPicker(open) {
    els.reactionPicker.classList.toggle('open', open);
    els.reactionPicker.setAttribute('aria-hidden', String(!open));
    els.btnReact.classList.toggle('active', open);
    els.btnReact.parentElement.classList.toggle('open', open);
  }
  els.btnReact.addEventListener('click', (e) => {
    e.stopPropagation();
    setPicker(!els.reactionPicker.classList.contains('open'));
  });
  document.addEventListener('click', (e) => {
    if (els.reactionPicker.classList.contains('open') && !e.target.closest('.react-wrap')) setPicker(false);
  });
  els.btnLeave.addEventListener('click', () => leave());

  function toggleHand() {
    state.hand = !state.hand;
    afterLocalChange();
  }

  document.addEventListener('keydown', (e) => {
    if (!state.joined) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.toLowerCase();
    if (key === 'd' && !e.altKey) { e.preventDefault(); setMic(!state.audioOn); }
    else if (key === 'e' && !e.altKey) { e.preventDefault(); setCamera(!(state.videoOn && state.camTrack)); }
    else if (key === 'h' && e.altKey) { e.preventDefault(); toggleHand(); }
    else if (key === 'c' && e.altKey) { e.preventDefault(); openPanel('chat'); }
  });

  // ======================================================================
  // Join / leave
  // ======================================================================
  function join() {
    const name = els.nameInput.value.trim();
    if (!name) {
      els.nameInput.focus();
      V.toast('Please enter your name first.', 'badge');
      return;
    }
    state.name = name.slice(0, 40);
    try { localStorage.setItem('vidora:name', state.name); } catch { /* storage unavailable */ }
    els.joinBtn.disabled = true;
    getAudioCtx(); // unlock audio during the user gesture
    connect();
  }
  els.joinBtn.addEventListener('click', join);
  els.nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  els.nameInput.addEventListener('input', () => {
    els.previewName.textContent = els.nameInput.value.trim();
    updateControls();
  });

  function leave({ title = 'You left the meeting', sub = 'Thanks for joining.' } = {}) {
    if (state.leaving) return;
    state.leaving = true;
    stopRecording();
    stopRecognition();
    for (const id of [...state.peers.keys()]) removePeer(id);
    state.screenTrack?.stop();
    state.camTrack?.stop();
    state.micTrack?.stop();
    try { state.ws?.close(); } catch { /* ignore */ }
    els.room.hidden = true;
    els.lobby.hidden = true;
    els.leftScreen.hidden = false;
    els.leftTitle.textContent = title;
    els.leftSub.textContent = sub;
    document.title = 'Vidora';
  }
  els.rejoinBtn.addEventListener('click', () => location.reload());
  els.leftSummaryBtn.addEventListener('click', () => generateSummary(els.leftSummary, els.leftSummaryBtn));

  window.addEventListener('beforeunload', (e) => {
    if (state.recording) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (state.recording) stopRecording(); });

  // ======================================================================
  // Boot
  // ======================================================================
  function tickClock() {
    els.clock.textContent = V.formatClock();
    if (state.recording) updateRecBadge();
  }
  setInterval(tickClock, 1000);
  tickClock();

  els.lobbyCode.textContent = code;
  els.roomCode.textContent = code;
  els.infoCode.textContent = code;
  els.infoLink.textContent = meetingLink;
  const copyLink = async () => { if (await V.copyText(meetingLink)) V.toast('Meeting link copied', 'content_copy'); };
  els.lobbyCopy.addEventListener('click', copyLink);
  els.infoCopy.addEventListener('click', copyLink);

  try { els.nameInput.value = localStorage.getItem('vidora:name') || ''; } catch { /* storage unavailable */ }
  els.previewName.textContent = els.nameInput.value;

  fetch(`/api/rooms/${encodeURIComponent(code)}`)
    .then((r) => r.json())
    .then(({ participants }) => {
      if (!participants.length) els.lobbyStatus.textContent = 'No one else is here yet';
      else if (participants.length === 1) els.lobbyStatus.textContent = `${participants[0]} is in this call`;
      else els.lobbyStatus.textContent = `${participants.slice(0, 2).join(', ')}${participants.length > 2 ? ` and ${participants.length - 2} more` : ''} are in this call`;
    })
    .catch(() => { els.lobbyStatus.textContent = 'Ready when you are'; });

  updateControls();
  acquireInitialMedia();
})();
