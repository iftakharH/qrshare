<div align="center">

<img src="client/public/icons/icon-192.png" width="88" height="88" alt="QRShare" />

# QRShare

**Send files and text between your phone and computer with a QR code.**

Free · private · no account · no uploads

[![CI](https://github.com/iftakharH/qrshare/actions/workflows/ci.yml/badge.svg)](https://github.com/iftakharH/qrshare/actions)
![React](https://img.shields.io/badge/React-19-0A1B2A?style=flat-square&logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-1D55F5?style=flat-square&logo=vite&logoColor=white)
![Node](https://img.shields.io/badge/Node-20+-0A7258?style=flat-square&logo=node.js&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-installable-1D55F5?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-0A7258?style=flat-square)

[How it works](#how-it-works) · [Features](#features) · [Quick start](#quick-start) · [Deploy](#deploy) · [Privacy](#privacy--security)

</div>

![QRShare landing page](docs/landing.png)

## Why QRShare?

Moving a file between your phone and computer usually means messaging yourself, emailing
a file to yourself, or uploading it to a cloud drive. QRShare replaces all of that with one
scan.

- **No install, no account.** Open the site, scan the QR code with the other device, done.
- **Nothing is uploaded.** The two browsers send files straight to each other over an
  encrypted connection. The server only introduces them.
- **Works both ways.** Phone → PC and PC → phone, with the same QR code.
- **Built for real files.** Up to 2 GB per file, 100 files at once, progress with speed and
  time left, and resume if the connection drops.
- **Feels like an app.** Installable PWA, offline shell, share-menu support, camera
  scanning with a QR-screenshot fallback.

![QRShare app](docs/app.png)

## Features

| | |
| --- | --- |
| **One-scan rooms** | A QR code opens a room; either device can send files, links or messages. |
| **Large transfers** | 64 KiB chunks stream to disk where supported (Origin Private File System), no RAM blow-up. |
| **Resume on drops** | The receiver reports its byte offset; the sender continues from there. |
| **Saved devices** | Pair once after a transfer, then tap the device in *My Devices* to connect — no QR needed. |
| **Verification code** | Both devices show the same 6-digit code derived from the encrypted connection. |
| **Text & links** | Send a message over the connection, or turn short text into a QR code. |
| **Any-device scanner** | Phone camera, PC webcam, or upload a QR screenshot (works in Chrome, Edge, Firefox, Safari). |
| **PWA** | Installable, offline shell, and a share target on Chrome (Android / desktop). |
| **Local history** | Recent transfers stay on your device only, and can be cleared anytime. |
| **Hardened server** | Strict CSP, rate limits, fail-fast `JWT_SECRET`, server-side room/pair membership checks. |

## How it works

```mermaid
flowchart LR
  subgraph Devices["Your devices"]
    A["Browser A<br/>(phone)"]
    B["Browser B<br/>(computer)"]
  end

  A <== "Encrypted WebRTC DataChannel<br/>files & messages (never on the server)" ==> B
  A <-->|"Signaling + room token"| S["Express + Socket.IO server<br/>(in-memory rooms, 30-min TTL)"]
  B <-->|"Signaling + room token"| S
  S -.->|"optional"| T["TURN relay"]
```

1. A browser asks the server for a room (crypto-random UUID + short-lived signed token) and
   displays a QR code.
2. The other device scans it, joins the room, and the two browsers exchange connection
   details through the server.
3. Files and text travel over the encrypted peer-to-peer channel. The server never receives
   file bytes or message content.
4. Rooms live in server memory only and expire after 30 minutes of inactivity.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, Vite 6, Tailwind CSS 3, self-hosted fonts (Space Grotesk, JetBrains Mono) |
| PWA | Hand-rolled service worker, Web App Manifest, Web Share Target, Web Share API |
| QR | `qrcode` (generate), `jsqr` (lazy-loaded decode) |
| Backend | Node 20, Express 4, Socket.IO 4, `jsonwebtoken`, `helmet`, `express-rate-limit` |
| Transfer | WebRTC DataChannels (DTLS-encrypted), 64 KiB binary chunks + JSON control frames |
| Storage | None on the server · IndexedDB + Cache Storage on the device |
| Tests | Vitest (unit/integration), Playwright (two-browser E2E + responsive checks), ESLint |

## Quick start

**Requirements:** Node.js 20 or newer, npm.

```bash
git clone https://github.com/iftakharH/qrshare.git
cd qrshare
npm install

# development: API on :3000 + Vite dev server on :5173 (proxied)
npm run dev
# landing: http://localhost:5173     app: http://localhost:5173/app

# production build (served by Express on :3000)
npm run build
npm start
```

Copy `.env.example` to `.env` for local configuration. In production `JWT_SECRET` is
required — the server exits on startup if it is missing.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | Set to `production` on the server |
| `JWT_SECRET` | dev fallback | **Required in production.** Signs room-owner tokens |
| `TURN_PROVIDER` | `none` | `none` (STUN only) · `metered` · `coturn` |
| `METERED_DOMAIN` / `METERED_API_KEY` | — | Credentials for `TURN_PROVIDER=metered` |
| `TURN_URLS` | — | Comma-separated `turn:` / `turns:` URLs for `coturn` |
| `TURN_USERNAME` / `TURN_PASSWORD` | — | Static coturn credentials |
| `TURN_STATIC_SECRET` | — | Enables coturn REST auth (short-lived HMAC credentials) |
| `TURN_TTL_SECONDS` | `3600` | Credential lifetime for coturn REST auth |
| `CORS_ORIGIN` | same-origin | Optional comma-separated extra origins |
| `ROOM_CREATE_LIMIT` | `10` | Room creations per IP per hour |
| `TURN_CREDENTIAL_LIMIT` | `60` | TURN credential fetches per IP per hour |

### TURN is optional (and off by default)

Most home Wi-Fi networks connect directly using the free STUN servers. Some mobile
networks block direct connections and need a TURN relay. QRShare ships **STUN-only by
default** so there is no billing risk; when a direct connection fails, the app asks both
devices to join the same Wi-Fi. To enable a relay later, set `TURN_PROVIDER` and its
credentials — no code changes needed. Provider failures degrade back to STUN-only.

## Testing & quality

```bash
npm run lint          # ESLint — 0 problems
npm test              # 40 unit/integration tests (protocol, crypto, transfer/resume, API, signaling, TURN)
npm run build         # production build
npm run test:e2e      # 11 Playwright tests (builds first via pretest:e2e)
```

First E2E run only:

```bash
npx playwright install chromium
```

The E2E suite drives two real Chromium browsers through QR room connect, verification
code, multi-file transfer, downloads, text, pairing, one-tap device reconnect, the offline
`#t=` text route, the service-worker share target, QR-image decoding, landing interactions,
legal pages and responsive overflow checks at 360 / 390 / 768 / 1280 px.

`npm audit` reports **0 vulnerabilities**.

## Deploy

### Docker

```bash
docker build -t qr-share .
docker run -p 3000:3000 -e JWT_SECRET="your-long-random-secret" qr-share
```

The image is a two-stage build: Vite builds the PWA, then a slim Node runtime serves the
API and static files. The container listens on `$PORT` (default `3000`).

### Render free tier (stays awake for $0)

1. Create a **Web Service** from this repository (Docker runtime) and set `JWT_SECRET`.
2. Free services sleep after 15 idle minutes and wake in about a minute. Keep the service
   warm with a free uptime monitor (for example UptimeRobot or cron-job.org) hitting
   `https://<your-app>.onrender.com/api/health` every **5–10 minutes**. This repository
   also includes a GitHub Actions workflow (`.github/workflows/keep-alive.yml`) that pings
   `/api/health` every 10 minutes for free — a useful fallback, though GitHub schedules can
   be delayed and are disabled after 60 days without repository activity, so a dedicated
   monitor is the most reliable option. Do not ping `/robots.txt` — Render answers it
   without waking the service.
3. Render includes 750 instance-hours per workspace per month; one awake service uses
   720–744 hours, so keep exactly **one** free web service in that workspace.
4. The client handles cold starts: it shows “Waking up the server…” and retries room
   creation for up to a minute.

## Privacy & security

- The server never receives file bytes or message content. It only processes room IDs,
  signaling messages, opaque device-pair IDs (a SHA-256 hash of a device-local secret) and
  your IP address for rate limiting, in memory.
- Saved devices, history and settings live in IndexedDB on your device; the service
  worker cache only stores static app files.
- QR camera frames are decoded locally in the browser. No tracking, analytics or cookies.
- Full Terms of Service, Privacy Policy, Cookie & Storage Policy and Contact pages are
  served at `/terms`, `/privacy`, `/cookies` and `/contact` and linked in the footer.

**Limits:** 2 GB per file · 100 files per batch · 64 KB per message · ~600 bytes in a QR
text link · rooms expire after 30 minutes of inactivity.

## Project structure

```text
client/
  public/           manifest, service worker, icons
  src/lib/          protocol, transfer engine, crypto, sink (OPFS/Blob), storage, format
  src/hooks/        useWebRTC, useSocket, usePairing, useIceServers
  src/components/   TransferView, FileDropzone, QRDisplay, QrScanner, PairSession
  src/pages/        Landing, Home (/app), Join (/receive/:id), TextPage, Legal
server/
  app.js            Express + Socket.IO wiring, CSP, routes
  signaling.js      rooms + pair channels (in-memory)
  turn.js           optional TURN credential adapters
  rateLimit.js      per-IP rate limiters
tests/              Vitest suites + Playwright E2E and responsive tests
docs/               README screenshots
```

## License

[MIT](LICENSE) © 2027 Iftakhar Hossain
