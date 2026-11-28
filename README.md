# Vidora

Video meetings in the browser. WebSockets carry signaling and in-call events, and WebRTC carries peer-to-peer audio and video.

## Features

- **HD video and audio** between participants (WebRTC mesh, up to 12 people), with echo cancellation and noise suppression
- **Live emoji reactions** that float across everyone's screen
- **Meeting recording**: every tile, all audio and live captions combined into one `.webm` download
- **AI meeting summary**: overview, key points, decisions, action items and open questions, written by Google Gemini from the transcript and chat
- **Live captions** with a shared transcript (Web Speech API)
- Screen sharing (spotlight layout), chat, raise hand, active-speaker highlight, participant list
- Lobby with camera preview and mic level meter, shareable meeting links, keyboard shortcuts

## Tech stack

- **Frontend:** React 19 (landing page), vanilla JS (meeting app), Vite 8
- **Backend:** Node.js, Express 5, `ws` WebSockets, Google Gen AI SDK (Gemini)
- **Real-time:** WebRTC (peer-to-peer media), Web Speech API, MediaRecorder

## Project structure

```
vidora/
├── backend/                  Node + Express + WebSocket server
│   └── src/
│       ├── server.js         HTTP API, signaling, rooms; serves frontend/dist
│       └── summary.js        Gemini meeting summary + basic fallback
├── frontend/                 Vite app
│   ├── index.html            Landing page shell (React mounts here)
│   ├── meet.html             Meeting page
│   ├── public/               Static files (favicon)
│   ├── src/
│   │   ├── landing/          React landing page
│   │   │   ├── App.jsx
│   │   │   ├── components/   Nav, Hero, Features, HowItWorks, Privacy, Faq, Cta, Footer
│   │   │   └── hooks/        useReveal
│   │   ├── meet/meet.js      Meeting app: lobby, WebRTC, captions, recording, UI
│   │   ├── shared/common.js  Helpers shared by both pages (toast, markdown, ...)
│   │   └── styles/           base.css, site.css, meet.css
│   └── vite.config.js
├── package.json              npm workspaces + root scripts
├── Dockerfile, render.yaml   Deployment
└── .env.example
```

## Run it

```bash
cd vidora
npm install
cp .env.example .env   # then set GEMINI_API_KEY for AI summaries
```

- **Development:** `npm run dev` starts the backend on :3000 and Vite on http://localhost:5173 (hot reload; `/api` and `/ws` are proxied to the backend).
- **Production:** `npm run build` then `npm start`, and open http://localhost:3000.

Click **New meeting** and share the link. To test alone, open the same link in a second browser window.

## Deploy

Vidora needs a host that runs a long-lived Node server with WebSockets over HTTPS (Render, Railway, Fly.io or a VPS; not Vercel or Netlify). Run **one instance only**: meetings live in memory.

- **Render:** New > Blueprint, pick the repo. `render.yaml` sets everything up; paste `GEMINI_API_KEY` when asked.
- **Railway / Fly.io / VPS:** deploy with the included `Dockerfile` and set the env vars below.

| Variable | Needed for |
|---|---|
| `GEMINI_API_KEY` | AI summaries (otherwise a basic fallback summary) |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Optional TURN server for strict networks |
| `GEMINI_MODEL` | Optional, preferred Gemini model (tried first) |
| `SUMMARY_LIMIT_PER_HOUR` | Optional, AI summaries per IP per hour (default 20) |

The host sets `PORT` itself. Check `/healthz` after deploying.

## How it works

```
Browser A ──WebSocket──► backend ◄──WebSocket── Browser B
   │       (join, signal, chat, reaction,              │
   │        state, caption, recording)                 │
   └──────────── WebRTC media (peer-to-peer) ──────────┘
```

| Piece | File |
|---|---|
| HTTP and WebSocket server, rooms, message relay | `backend/src/server.js` |
| Gemini summary, plus a basic fallback summary | `backend/src/summary.js` |
| Landing page (React) | `frontend/index.html`, `frontend/src/landing/` |
| Meeting app (lobby, WebRTC, captions, recording, UI) | `frontend/meet.html`, `frontend/src/meet/meet.js` |
| Styles: design tokens and shared parts / website / meeting | `frontend/src/styles/` |

- **Signaling:** the server only relays SDP and ICE messages. Peers use the WebRTC "perfect negotiation" pattern, so either side can renegotiate (camera on or off, screen share) without conflicts.
- **Captions:** each browser transcribes its own microphone with the Web Speech API and sends final lines to the server, which keeps the room transcript.
- **Summary:** `POST /api/rooms/:code/summary` sends the transcript and chat to Google Gemini (`gemini-4-hydrogen`, falling back to `gemini-3.8-flash` and `gemini-3.5-flash-lite` if a model is busy; set `GEMINI_MODEL` to prefer another). Without an API key, Vidora returns a basic summary built from keywords instead. Rooms are kept for 30 minutes after the last person leaves, so you can still get a summary from the "You left" screen.
- **Recording:** happens in the recorder's browser. A canvas draws all tiles, the audio streams are mixed through the Web Audio API, and `MediaRecorder` saves the result. Everyone sees a REC indicator while it runs.

## Notes and limits

- **Use HTTPS on a network.** Browsers allow camera and microphone only on `localhost` or HTTPS. To join from other devices, put the app behind HTTPS, for example with a tunnel such as `cloudflared` or `ngrok`, or a reverse proxy.
- **Live captions need Chrome or Edge.** Other browsers still show everyone else's captions. In Chrome, speech recognition audio is processed by Google's speech service.
- **NAT traversal:** public STUN servers are used by default. Some strict corporate or mobile networks need a TURN server; set `TURN_URLS`, `TURN_USERNAME` and `TURN_CREDENTIAL` (see Deploy).
- **Room size:** in a mesh, each person uploads one stream per other participant, so it works best with about 2–8 people. Larger rooms need an SFU such as mediasoup or LiveKit.
- **Storage:** rooms, chat and transcripts live in memory, so they reset when the server restarts.

## Author

Built by **Sahaj Vaid**: [GitHub](https://github.com/sahaj162) · [LinkedIn](https://www.linkedin.com/in/sahaj-vaid-47582b292)
