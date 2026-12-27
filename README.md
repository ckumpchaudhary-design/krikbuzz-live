# Krikbuzz Live – Real-Time Cricket Match Centre with AI

**Krikbuzz Live** is a full-stack real-time cricket match centre combining a React + TypeScript + Tailwind CSS frontend with a Node.js + Express + TypeScript + MongoDB (Mongoose) + WebSocket (`ws`) backend powered by the Google Gemini Interactions API (`@google/genai`).

It delivers live simulated ball-by-ball scoring, real-time WebSocket updates with replay safety, over-by-over predictions with automatic scoring and leaderboards, AI-moderated fan chat, asynchronous AI commentary, grounded **Ask the Match** Q&A, innings summaries, and a role-protected Admin Dashboard with audit logging.

> **Important Note on Match Data:** The live `demo` match is driven by a server-side cricket ball simulator (`server/src/services/ballSimulator.ts`) persisted in MongoDB. It does not consume an official third-party live cricket broadcast feed.

---

## Table of Contents

1. [Project Overview & Purpose](#1-project-overview--purpose)
2. [Problems This Project Solves](#2-problems-this-project-solves)
3. [Main Features](#3-main-features)
4. [How the Platform Works](#4-how-the-platform-works)
5. [User Roles & Permissions](#5-user-roles--permissions)
6. [Live Match Experience](#6-live-match-experience)
7. [Ball-by-Ball Scoring & Commentary](#7-ball-by-ball-scoring--commentary)
8. [Match Predictions & Leaderboard](#8-match-predictions--leaderboard)
9. [Fan Chat & Moderation](#9-fan-chat--moderation)
10. [AI Commentary & Ask the Match AI](#10-ai-commentary--ask-the-match-ai)
11. [Tech Stack](#11-tech-stack)
12. [Project Folder Structure](#12-project-folder-structure)
13. [Installation & Local Setup](#13-installation--local-setup)
14. [Environment Variables](#14-environment-variables)
15. [API Endpoint Documentation](#15-api-endpoint-documentation)
16. [WebSocket Functionality](#16-websocket-functionality)
17. [Testing Instructions & Results](#17-testing-instructions--results)
18. [Deployment Information](#18-deployment-information)
19. [Future Improvements](#19-future-improvements)
20. [Screenshots](#20-screenshots)

---

## 1. Project Overview & Purpose

Krikbuzz Live is built to simulate and operate a production-style real-time sports web platform with strict backend security, persistent MongoDB storage, resilient WebSocket broadcasting, and server-side AI features.

The application runs as two decoupled services:

- **Frontend (`/`)**: React 19 Single Page Application built with Vite 8 and Tailwind CSS 4.
- **Backend (`/server`)**: Express 4 + TypeScript API server with a `ws` WebSocket hub, Mongoose 9 ODM, optional Redis Pub/Sub bridge, and `@google/genai` server-side integration.

---

## 2. Problems This Project Solves

- **Stale scoreboards and missed events**: Uses persistent WebSockets with sequence numbers (`seq`) and atomic replay + live-buffer deduplication so clients recover cleanly from disconnects without missing or duplicating deliveries.
- **Latency from AI calls**: Decouples AI commentary generation from scoreboard updates so live ball broadcasts are never delayed by LLM response times or upstream outages.
- **Hallucinated sports Q&A**: Grounds **Ask the Match** responses strictly in structured match facts read from MongoDB rather than open-ended generation.
- **Unmoderated fan chat**: Enforces server-side, fail-closed Gemini moderation and per-user rate limits before storing or broadcasting messages.
- **Unsafe privilege escalation**: Public signup strictly assigns `role: "fan"` and ignores any client-supplied role field; all admin routes verify JWT signatures and reload authoritative roles from MongoDB.
- **Hardcoded backend URLs**: Requires explicit `VITE_API_BASE_URL` (and optional `VITE_WS_BASE_URL`) configuration with fail-fast validation and a visible configuration notice (`BackendConfigNotice.tsx`) when missing or invalid.

---

## 3. Main Features

- Live scoreboard with team scores, wickets, overs, run rate, target, striker/non-striker, current bowler, and match status.
- Real-time ball-by-ball commentary stream with sequence-ordered WebSocket delivery and catch-up replay.
- Asynchronous AI-generated ball commentary with neutral deterministic fallbacks when Gemini is unavailable or unconfigured.
- Stored AI innings summaries with key highlights generated after innings transitions.
- Floating **Ask the Match** AI widget answered strictly from current MongoDB match state.
- Over-by-over run predictions (`0-5`, `6-10`, `11+`) with automatic over locking and real-time scoring.
- Live match leaderboard ranked by earned prediction points.
- Fan-only live chat with Gemini safety moderation (fail-closed) and per-user sliding-window rate limiting.
- Admin Dashboard displaying real database counts, matches, ball logs, predictions, chat moderation logs, commentary status, innings summaries, simulation controls, and redacted audit logs.
- Hardened authentication (bcrypt 12 rounds, `HS256` JWT + `HttpOnly` cookie, CSRF origin verification, input sanitization, rate limiting, security headers).
- Optional Redis Pub/Sub bridge for horizontal multi-instance WebSocket scaling.

---

## 4. How the Platform Works

1. The Express backend loads configuration from `server/.env`, connects to MongoDB Atlas via `MONGODB_URI`, and initializes the WebSocket hub on `/ws`.
2. When MongoDB is connected, the server starts the `demo` match simulator (`interval = 3000ms`), generating cricket deliveries (dot balls, singles, doubles, threes, boundaries, sixes, wides, no-balls, and wickets).
3. Each delivery updates match totals atomically with a monotonic sequence number (`lastSeq`), locks predictions for the active over when it begins, scores completed overs, and broadcasts structured events over WebSocket.
4. Asynchronous AI workers generate concise delivery commentary and innings summaries without blocking live score broadcasts.
5. The React frontend connects via Axios (REST) and `useMatchWebSocket` (WebSocket) to keep the scoreboard, commentary feed, prediction state, leaderboard, and fan chat synchronized in real time.

---

## 5. User Roles & Permissions

Only two roles exist and are enforced strictly on the backend:

| Capability | Unauthenticated Visitor | `fan` | `admin` |
| --- | :---: | :---: | :---: |
| View matches, scoreboard, balls, commentary, summaries, leaderboard | Yes | Yes | Yes |
| View approved Fan Chat history | Yes | Yes | Yes |
| Use Ask the Match AI | Yes | Yes | Yes |
| Sign up (always assigned `fan`) | Yes | — | — |
| Submit over predictions & view own predictions | No (`401`) | Yes | Yes |
| Post messages in Fan Chat (AI-moderated) | No (`401`) | Yes | No (`403`) |
| Control match simulator (`POST /api/matches/:id/simulate`) | No (`401`) | No (`403`) | Yes |
| Access `/admin` UI and `/api/admin/*` endpoints | No (`401`) | No (`403`) | Yes |

- Public `POST /api/auth/signup` explicitly picks only `{ name, email, password }` and never allows selecting `admin`.
- Admins are provisioned exclusively through the CLI seed script (`npm --prefix server run seed:admin`) using `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
- Every protected request reloads the user and authoritative role from MongoDB rather than trusting client claims.

---

## 6. Live Match Experience

- **Routes (`src/App.tsx`)**:
  - `/` — Home page with hero stadium view and live match overview (`HomePage.tsx`)
  - `/matches` & `/matches/:matchId` — Full live match centre with scoreboard, scorecard table, commentary feed, match info panel, and fan chat (`MatchesPage.tsx`)
  - `/predictions` — Over prediction selector and personal prediction history (`PredictionsPage.tsx`)
  - `/leaderboard` — Live match prediction rankings (`LeaderboardPage.tsx`)
  - `/login` & `/signup` — Authentication pages (`LoginPage.tsx`, `SignupPage.tsx`)
  - `/admin` — Role-protected Admin Dashboard (`ProtectedRoute` with `requireAdmin`, `AdminDashboardPage.tsx`, `AccessDeniedPage.tsx`)
  - `*` — 404 fixtures page (`NotFoundPage`)
- The floating `AskTheMatchWidget` stays accessible across pages and tracks the currently active match.
- On the backend config side, if `VITE_API_BASE_URL` or `VITE_WS_BASE_URL` is missing or malformed, `BackendConfigNotice` renders a clear configuration notice and API calls fail fast with `BackendConfigError` rather than falling back to `localhost`.

---

## 7. Ball-by-Ball Scoring & Commentary

- The backend simulator (`server/src/services/ballSimulator.ts`) and scoring engine (`server/src/services/scoringEngine.ts`) track:
  - Innings (`1` or `2`), 0-indexed `over` (`0`..`oversLimit - 1`), `ball` (`1`–`6`), legal ball count, formatted overs, and run rate.
  - Batter, non-striker, bowler, runs off the bat, extras (`wide` / `no-ball`), legality flag (`isLegal`), wickets, and dismissal types.
  - Monotonic sequence numbers (`seq` unique per `matchId`) supporting gapless catch-up via `GET /api/matches/:id/balls?since=<seq>` and WebSocket replay.
- Each ball starts with deterministic baseline commentary and `commentarySource: 'pending'`.
- The backend asynchronously requests a short Gemini commentary line; if successful it stores `aiCommentary` with `commentarySource: 'ai'`, or falls back to a neutral template with `commentarySource: 'fallback'`. Both updates broadcast over WebSocket as a `commentary` event.

---

## 8. Match Predictions & Leaderboard

- Users predict total runs scored in an upcoming **1-indexed** over (`over >= 1`) using three buckets (`server/src/services/predictionScoring.ts`):
  - `0-5`
  - `6-10`
  - `11+`
- **Locking**: As soon as any delivery (including wides or no-balls) begins an over, predictions for that over lock automatically (`computeMatchOverState`) and a `predictions_locked` event is broadcast.
- **Scoring**: When an over completes, all locked predictions for that over are scored using batter runs + extras (wickets do not count as runs):
  - **Exact bucket match**: `10` points
  - **Adjacent bucket** (e.g., predicted `0-5`, actual `6-10`; or predicted `6-10`, actual `0-5` or `11+`): `3` points
  - **Non-adjacent miss** (e.g., predicted `0-5`, actual `11+`): `0` points
- Uniqueness is enforced at the MongoDB level via a compound unique index on `(userId, matchId, innings, over)`.
- Completing an over triggers a `leaderboard` WebSocket broadcast with updated rankings.

---

## 9. Fan Chat & Moderation

- Fan Chat allows authenticated `fan` accounts (`fanMiddleware`) to submit messages (max 500 characters, 4KB JSON payload cap).
- Rate limiting enforces a default of **5 messages per 10 seconds per user** (`CHAT_RATE_LIMIT_WINDOW_MS` / `CHAT_RATE_LIMIT_MAX_MESSAGES`).
- Every message passes through **server-side Gemini moderation** (`server/src/services/moderationService.ts`) returning a structured JSON decision:
  - `allowed`: boolean
  - `category`: `'safe' | 'abusive_language' | 'hate_speech' | 'harassment' | 'threat'`
  - `reason`: concise explanation
- **Fail-closed design**: If `GEMINI_API_KEY` is missing or the moderation call fails/times out, the endpoint rejects the message with HTTP `503 MODERATION_UNAVAILABLE` rather than allowing unmoderated text through.
- Approved messages are stored in MongoDB, broadcast to room subscribers via `chat_message`, and exposed without `userId` in the public DTO.

---

## 10. AI Commentary & Ask the Match AI

All Gemini requests execute exclusively on the backend via `@google/genai` **Interactions API** (`ai.interactions.create`) inside `server/src/services/geminiClient.ts`:

- **Configurable models per feature**: `GEMINI_MODEL`, `GEMINI_COMMENTARY_MODEL`, `GEMINI_ASK_MODEL`, `GEMINI_SUMMARY_MODEL`, and `GEMINI_MODERATION_MODEL`.
- **Resilience**: Enforces `GEMINI_TIMEOUT_MS`, bounded retries (`GEMINI_MAX_RETRIES`, default `1`), and error classification (`missing_key`, `invalid_key`, `rate_limited`, `timeout`, `upstream_error`).
- **Async Ball Commentary**: Never blocks live scoreboard updates; falls back to neutral commentary if Gemini fails.
- **Innings Summaries**: Stored in `InningsSummary` with `1–5` highlights and `source: 'ai' | 'fallback'`, broadcast over WebSocket as `innings_summary`, and served via `GET /api/matches/:id/summaries`.
- **Ask the Match (`POST /api/matches/:id/ask`)**: Reads live facts strictly from MongoDB via `matchFacts.ts` (4KB request cap) and answers questions without inventing players, statistics, or events.

---

## 11. Tech Stack

Verified directly from `/package.json` and `/server/package.json`:

### Frontend (`/`)
- **Framework**: React `^19.0.1`, React DOM `^19.0.1`
- **Routing**: React Router DOM `^7.18.8`
- **Language & Build**: TypeScript `^7.0.2`, Vite `^8.3.0` (`@vitejs/plugin-react` `^6.1.1`)
- **Styling**: Tailwind CSS `^4.3.3` (`@tailwindcss/vite` `^4.3.3`)
- **HTTP Client**: Axios `^1.23.0`
- **Icons**: Lucide React `^0.546.0`
- **Test Runner**: `tsx` `^4.21.0` (Node built-in `node:test`)

> *Note:* The root workspace `package.json` also contains template dependencies (`@google/genai`, `dotenv`, `express`), though runtime AI and Express execution live strictly in `/server`.

### Backend (`/server`)
- **Runtime & Framework**: Node.js, Express `^4.21.2`, TypeScript `^5.8.3`
- **Database & ODM**: MongoDB / MongoDB Atlas with Mongoose `^9.13.6`
- **Real-Time**: `ws` `^8.23.4` (optional Redis Pub/Sub via `redis` `^6.4.0`)
- **AI SDK**: `@google/genai` `^2.4.0` (Interactions API)
- **Authentication & Security**: `bcryptjs` `^3.0.2`, `jsonwebtoken` `^9.0.2`, `express-validator` `^7.2.1`, `cors` `^2.8.5`
- **Config**: `dotenv` `^17.2.3`
- **Dev / Test**: `tsx` `^4.21.0`

---

## 12. Project Folder Structure

```text
.
├── .env.example
├── .gitignore
├── DEPLOYMENT_GUIDE.md
├── FINAL_PROJECT_REPORT.md
├── ARCHITECTURE.md
├── README.md
├── index.html
├── metadata.json
├── package.json
├── render.yaml
├── tsconfig.json
├── vercel.json
├── vite.config.ts
├── src/
│   ├── App.tsx
│   ├── index.css
│   ├── main.tsx
│   ├── vite-env.d.ts
│   ├── assets/images/
│   │   ├── cricket_match_action_1798225625644.jpg
│   │   ├── hero_cricket_stadium_1798225625506.jpg
│   │   └── pitch_closeup_banner_1798225625142.jpg
│   ├── components/
│   │   ├── AskTheMatchWidget.tsx
│   │   ├── BackendConfigNotice.tsx
│   │   ├── CommentaryList.tsx
│   │   ├── FanChat.tsx
│   │   ├── Footer.tsx
│   │   ├── LiveScoreboard.tsx
│   │   ├── MatchCard.tsx
│   │   ├── MatchInfoPanel.tsx
│   │   ├── Navbar.tsx
│   │   ├── ProtectedRoute.tsx
│   │   ├── ScorecardTable.tsx
│   │   ├── StateViews.tsx
│   │   └── TeamBadge.tsx
│   ├── context/AuthContext.tsx
│   ├── data/previewData.ts
│   ├── hooks/useMatchWebSocket.ts
│   ├── pages/
│   │   ├── AccessDeniedPage.tsx
│   │   ├── AdminDashboardPage.tsx
│   │   ├── HomePage.tsx
│   │   ├── LeaderboardPage.tsx
│   │   ├── LoginPage.tsx
│   │   ├── MatchesPage.tsx
│   │   ├── PredictionsPage.tsx
│   │   └── SignupPage.tsx
│   ├── services/
│   │   ├── adminApi.ts
│   │   ├── aiApi.ts
│   │   ├── apiClient.ts
│   │   ├── apiConfig.ts
│   │   ├── authService.ts
│   │   ├── chatApi.ts
│   │   ├── matchService.ts
│   │   └── predictionApi.ts
│   ├── types/
│   │   ├── auth.ts
│   │   └── cricket.ts
│   └── utils/
│       ├── apiConfig.test.ts
│       ├── cricketMath.test.ts
│       └── cricketMath.ts
└── server/
    ├── .env.example
    ├── .gitignore
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── app.ts
        ├── server.ts
        ├── config/
        │   ├── database.ts
        │   └── env.ts
        ├── controllers/
        │   ├── adminController.ts
        │   ├── aiController.ts
        │   ├── authController.ts
        │   ├── chatController.ts
        │   ├── healthController.ts
        │   ├── matchController.ts
        │   └── predictionController.ts
        ├── middleware/
        │   ├── authMiddleware.ts
        │   ├── chatRateLimiter.ts
        │   ├── errorHandler.ts
        │   ├── rateLimiter.ts
        │   ├── sanitizeInput.ts
        │   └── validateRequest.ts
        ├── models/
        │   ├── AdminAuditLog.ts
        │   ├── Ball.ts
        │   ├── ChatMessage.ts
        │   ├── InningsSummary.ts
        │   ├── Match.ts
        │   ├── Prediction.ts
        │   └── User.ts
        ├── routes/
        │   ├── adminRoutes.ts
        │   ├── authRoutes.ts
        │   ├── healthRoutes.ts
        │   ├── index.ts
        │   └── matchRoutes.ts
        ├── scripts/
        │   └── seedAdmin.ts
        ├── services/
        │   ├── adminAuditService.ts
        │   ├── adminSystemService.ts
        │   ├── aiCommentaryService.ts
        │   ├── aiRepository.ts
        │   ├── authService.ts
        │   ├── ballSimulator.ts
        │   ├── chatRepository.ts
        │   ├── chatService.ts
        │   ├── geminiClient.ts
        │   ├── matchFacts.ts
        │   ├── matchRepository.ts
        │   ├── matchService.ts
        │   ├── moderationService.ts
        │   ├── predictionRepository.ts
        │   ├── predictionScoring.ts
        │   ├── predictionService.ts
        │   ├── redisBridge.ts
        │   ├── scoringEngine.ts
        │   ├── simulatorRepository.ts
        │   ├── userRepository.ts
        │   └── wsHub.ts
        ├── tests/
        │   ├── ai.test.ts
        │   ├── auth.test.ts
        │   ├── chat.test.ts
        │   ├── predictions.test.ts
        │   ├── security.test.ts
        │   ├── simulator.test.ts
        │   └── websocket.test.ts
        └── utils/
            ├── errors.ts
            ├── jwt.ts
            ├── runRate.test.ts
            └── runRate.ts
```

---

## 13. Installation & Local Setup

### Prerequisites
- Node.js (v18+ recommended; tested with `tsx` / `node:test`)
- npm
- A MongoDB Atlas cluster (or local MongoDB instance)
- Optional: A Google Gemini API key (required for live AI commentary, Ask the Match AI, and Fan Chat moderation)
- Optional: Redis instance (only needed for multi-instance WebSocket scaling)

### 1. Install dependencies

```bash
# Install frontend dependencies (root)
npm install

# Install backend dependencies (/server)
npm --prefix server install
```

### 2. Configure environment files

```bash
# Frontend env (safe placeholders only — never put secrets here)
cp .env.example .env

# Backend env
cp server/.env.example server/.env
```

Fill in `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGIN`, and (optionally) `GEMINI_API_KEY` inside `server/.env`. Set `VITE_API_BASE_URL` (and optionally `VITE_WS_BASE_URL`) inside `.env`.

### 3. Provision an administrator account (optional, recommended)

With `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `MONGODB_URI` set in `server/.env`:

```bash
npm --prefix server run seed:admin
```

### 4. Start backend and frontend

```bash
# Terminal 1 — Backend API & WebSocket server (default port 5000)
npm --prefix server run dev

# Terminal 2 — Frontend Vite dev server (port 3000)
npm run dev
```

### 5. Verify health

```bash
curl http://localhost:5000/api/health
# Expected when MongoDB is connected: {"status":"ok","database":"connected"}
```

---

## 14. Environment Variables

> Never commit real `.env` or `server/.env` files. Both are ignored by `.gitignore` and `server/.gitignore`.

### Frontend (`.env.example`)

| Variable | Required | Description | Example Placeholder |
| --- | :---: | --- | --- |
| `VITE_API_BASE_URL` | Yes | Backend REST API origin (no trailing slash). | `https://<your-backend-origin>` |
| `VITE_WS_BASE_URL` | Recommended | Backend WebSocket base URL. Derived from `VITE_API_BASE_URL` if omitted. | `wss://<your-backend-origin>/ws` |

### Backend (`server/.env.example`)

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `PORT` | No | `5000` | HTTP/WebSocket listen port (cloud hosts inject this automatically). |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test`. |
| `MONGODB_URI` | Yes (for persistence) | — | MongoDB Atlas connection string (`mongodb+srv://<db_user>:<db_password>@<cluster-host>/krikbuzz_live?retryWrites=true&w=majority`). |
| `CORS_ORIGIN` | Yes (in prod) | — | Comma-separated allowed frontend origin(s), no trailing slash, `*` rejected in production. |
| `RATE_LIMIT_WINDOW_MS` | No | `60000` | General `/api` rate limit window in ms. |
| `RATE_LIMIT_MAX_REQUESTS` | No | `120` | Max general `/api` requests per window. |
| `AUTH_RATE_LIMIT_WINDOW_MS` | No | `900000` | Auth route rate limit window (15 min). |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | No | `20` | Max signup/login attempts per window. |
| `JWT_SECRET` | Yes (in prod) | — | Signing secret (`>= 16` chars required in production; `>= 32` chars recommended). |
| `JWT_EXPIRES_IN` | No | `7d` | JWT expiration duration. |
| `AUTH_COOKIE_NAME` | No | `kb_auth` | `HttpOnly` auth cookie name. |
| `AUTH_COOKIE_MAX_AGE_MS` | No | `604800000` | Cookie max age in ms (7 days). |
| `ADMIN_NAME` | For `seed:admin` | `Krikbuzz Admin` | Initial admin display name. |
| `ADMIN_EMAIL` | For `seed:admin` | — | Initial admin email address. |
| `ADMIN_PASSWORD` | For `seed:admin` | — | Initial admin password. |
| `REDIS_URL` | No | — | Optional Redis URL for multi-instance WebSocket Pub/Sub. |
| `REDIS_CHANNEL` | No | `krikbuzz:match-events` | Redis Pub/Sub channel name. |
| `WS_MAX_CONNECTIONS` | No | `500` | Max concurrent WebSocket connections. |
| `WS_MAX_CONNECTIONS_PER_IP` | No | `100` | Max concurrent WebSocket connections per IP. |
| `WS_HEARTBEAT_MS` | No | `30000` | WebSocket ping/pong heartbeat interval in ms. |
| `GEMINI_API_KEY` | For AI features | — | Server-side Google Gemini API key. |
| `GEMINI_MODEL` | No | `gemini-helium` | Default Gemini model alias. |
| `GEMINI_MODERATION_MODEL` | No | `gemini-helium` | Model used for Fan Chat moderation. |
| `GEMINI_COMMENTARY_MODEL` | No | `gemini-helium` | Model used for ball-by-ball AI commentary. |
| `GEMINI_ASK_MODEL` | No | `gemini-helium` | Model used for Ask the Match AI. |
| `GEMINI_SUMMARY_MODEL` | No | `gemini-helium` | Model used for innings summaries. |
| `GEMINI_TIMEOUT_MS` | No | `10000` | Upstream Gemini request timeout in ms. |
| `GEMINI_MAX_RETRIES` | No | `1` | Bounded Gemini retries (0–3). |
| `CHAT_MODERATION_TIMEOUT_MS` | No | `8000` | Moderation-specific timeout in ms. |
| `CHAT_RATE_LIMIT_WINDOW_MS` | No | `10000` | Fan Chat per-user rate limit window in ms. |
| `CHAT_RATE_LIMIT_MAX_MESSAGES` | No | `5` | Max Fan Chat messages per user per window. |

---

## 15. API Endpoint Documentation

All REST routes are mounted under `/api` in `server/src/routes/index.ts`.

### Health
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ status: 'ok', database: 'connected' \| 'disconnected' }`. |

### Authentication (`/api/auth`)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | Public (auth rate limit) | Registers a new user (always `role: 'fan'`), sets `HttpOnly` cookie, returns `{ token, user }`. |
| `POST` | `/api/auth/login` | Public (auth rate limit) | Authenticates user, sets cookie, records `admin_login` audit event for admins, returns `{ token, user }`. |
| `POST` | `/api/auth/logout` | Public | Clears the authentication cookie. |
| `GET` | `/api/auth/me` | Authenticated | Returns the authoritative DB-loaded user profile. |

### Matches, Predictions, Chat & AI (`/api/matches`)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/matches` | Public | Lists matches with optional query filtering. |
| `GET` | `/api/matches/:id` | Public | Returns a single match snapshot by `matchId`. |
| `GET` | `/api/matches/:id/balls?since=0` | Public | Returns ball deliveries after sequence `since`. |
| `POST` | `/api/matches/:id/simulate` | Admin | Controls simulator (`start`, `stop`, `step`, `restart`); recorded in `AdminAuditLog`. |
| `GET` | `/api/matches/:id/predictions/state` | Public | Returns open/locked over prediction state for the match. |
| `GET` | `/api/matches/:id/predictions/me` | Authenticated | Returns the current user's predictions for the match. |
| `POST` | `/api/matches/:id/predictions` | Authenticated | Submits a prediction (`innings`, 1-indexed `over`, `bucket`: `'0-5' \| '6-10' \| '11+'`). |
| `GET` | `/api/matches/:id/leaderboard` | Public | Returns match prediction leaderboard rankings. |
| `GET` | `/api/matches/:id/chat` | Public | Lists approved Fan Chat messages (omits `userId`). |
| `POST` | `/api/matches/:id/chat` | Fan only | Submits message (4KB cap, 5 msgs/10s/user, fail-closed Gemini moderation). |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Ask the Match Q&A (4KB cap). |
| `GET` | `/api/matches/:id/summaries` | Public | Returns stored AI/fallback innings summaries. |

### Admin (`/api/admin` — requires `authMiddleware` + `adminMiddleware`)
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/admin/overview` | Real DB counts, database status, simulator status, and summary metrics. |
| `GET` | `/api/admin/matches` | Paginated match records. |
| `GET` | `/api/admin/matches/:id/balls` | Paginated ball records for a match. |
| `GET` | `/api/admin/predictions` | Paginated prediction records. |
| `GET` | `/api/admin/chat` | Paginated chat messages including moderation status. |
| `GET` | `/api/admin/summaries` | Stored innings summaries. |
| `GET` | `/api/admin/commentary` | AI commentary generation status/records. |
| `GET` | `/api/admin/audit-logs` | Redacted admin audit logs filterable by `action` and `limit`. |

---

## 16. WebSocket Functionality

The WebSocket server attaches to the HTTP server (`server/src/services/wsHub.ts`) on `/ws` with Origin allowlist checking (`403` on disallowed origin), `maxPayload: 2048` bytes, connection limits (`WS_MAX_CONNECTIONS`, `WS_MAX_CONNECTIONS_PER_IP`), ping/pong heartbeats (`WS_HEARTBEAT_MS`), and automatic close (`1008`) after `5` invalid or spoofed reserved-event frames.

### Server-to-Client Events
- `connected`: Handshake confirmation with `matchId`, `since`, `lastSeq`, `replayedCount`, and current `match` snapshot.
- `ball`: New ball delivery with monotonic `seq`, scoring details, baseline commentary, and optional `match` snapshot.
- `match`: Updated match snapshot (supports `resetSequence` when demo cycles restart).
- `commentary`: Asynchronous AI or fallback commentary update bound to `(matchId, seq)`.
- `innings_summary`: Generated innings summary with highlights and source (`'ai' | 'fallback'`).
- `predictions_locked`: Notification when predictions close for the active over.
- `leaderboard`: Updated match prediction rankings after over completion.
- `chat_message`: Newly approved and persisted Fan Chat message (`PublicChatMessageDto`).
- `pong` / `error`: Heartbeat response and structured validation error frames.

### Replay Safety
Clients reconnect with their last seen `seq`. The hub replays missed balls from MongoDB while buffering any concurrent live events, then drains the buffer deduplicated by `seq` before switching to direct broadcast.

---

## 17. Testing Instructions & Results

### Commands

```bash
# Backend type-check, build, and automated test suite (node:test via tsx)
npm --prefix server run lint
npm --prefix server run build
npm --prefix server test

# Frontend type-check, production build, and unit tests
npm run lint
npm run build
npx tsx --test src/utils/*.test.ts
```

### Latest Verified Results
- **Backend tests (`npm --prefix server test`)**: **22 / 22 passed**, `0` failed (`ai.test.ts`, `auth.test.ts`, `chat.test.ts`, `predictions.test.ts`, `security.test.ts`, `simulator.test.ts`, `websocket.test.ts`, `runRate.test.ts`).
- **Backend build & lint**: `tsc` and `tsc --noEmit` succeeded; `npm audit` in `server/` reported `0` vulnerabilities.
- **Frontend tests (`src/utils/cricketMath.test.ts`, `src/utils/apiConfig.test.ts`)**: **10 / 10 passed**, `0` failed.
- **Frontend build & lint**: `vite build` and `tsc --noEmit` succeeded.
- **MongoDB Atlas connection check**: Verified live connection using `server/.env` — server logged database connection success, started the `demo` simulator (`interval=3000ms`), and `GET /api/health` returned `200 {"status":"ok","database":"connected"}`.

### What Is Not Yet Verified
- Live calls against a production `GEMINI_API_KEY` (AI unit tests validate wiring, fallbacks, timeouts, and error classification with test doubles).
- Live cloud deployments on Vercel and Render (deployment configs are prepared, not yet published).
- Full authenticated end-to-end Playwright suite against a live Atlas deployment.
- High-scale WebSocket load testing beyond local testing limits.

---

## 18. Deployment Information

Deployment manifests are included in the repository (no live cloud URLs have been provisioned yet):

- **Frontend (`vercel.json`)**: Builds Vite SPA (`npm run build` → `dist/`), rewrites non-asset paths to `/index.html`, and adds `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` headers. Configure `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` in Vercel project settings.
- **Backend (`render.yaml`)**: Node web service rooted at `server/`, runs `npm install && npm run build` and `npm start`, health check on `/api/health`, injects `NODE_ENV=production`, `PORT=10000`, generated `JWT_SECRET`, and Gemini model aliases. Set `MONGODB_URI`, `CORS_ORIGIN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GEMINI_API_KEY`, and optional `REDIS_URL` in Render.
- See [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) for step-by-step deployment instructions and [`FINAL_PROJECT_REPORT.md`](./FINAL_PROJECT_REPORT.md) for the Part 10 audit report.

---

## 19. Future Improvements

- Integrate an authorized external live cricket data feed adapter alongside the `demo` simulator.
- Add full live-key Gemini integration smoke tests and automated CI workflows (lint, build, tests).
- Add persistent distributed rate limiting backed by Redis when running multiple API replicas.
- Capture and embed automated end-to-end Playwright tests against a staging Atlas environment.
- Expand match analytics (worm chart, run-rate progression, player-level career stats).
- Add user profile customization and avatar upload support.

---

## 20. Screenshots

Stadium and match artwork assets are included under `src/assets/images/` (`hero_cricket_stadium_1798225625506.jpg`, `cricket_match_action_1798225625644.jpg`, `pitch_closeup_banner_1798225625142.jpg`), though captured application UI screenshots are not yet committed to the repository.

- _Placeholder:_ Home Page (`/` — Hero & Featured Live Match)
- _Placeholder:_ Live Match Centre (`/matches/:matchId` — Scoreboard, Ball-by-Ball Commentary, Scorecard & Fan Chat)
- _Placeholder:_ Predictions & Leaderboard (`/predictions`, `/leaderboard`)
- _Placeholder:_ Ask the Match AI Widget
- _Placeholder:_ Admin Dashboard (`/admin`)
