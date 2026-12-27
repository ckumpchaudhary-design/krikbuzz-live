# Krikbuzz Live — Final Project Report

> **Important Note on Live Data & Deployment Status**: The built-in `demo` fixture is **simulated cricket data** produced by the backend `BallSimulatorService`, not a feed from an external cricket board. At the time of this report, the application is verified locally with automated test suites, production builds, smoke checks, and Playwright browser checks. Live deployment to Vercel, Render, and MongoDB Atlas has **not** yet been executed because cloud credentials (`MONGODB_URI`, `GEMINI_API_KEY`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`) are not configured in this workspace.

---

## 1. Project Overview

**Krikbuzz Live** is a full-stack real-time cricket match centre featuring a dark navy sports dashboard, an automated T20 ball-by-ball simulator (`matchId: "demo"`), room-isolated WebSocket streaming with missed-ball replay recovery, over-by-over fan predictions with a live leaderboard, AI-moderated fan chat, Gemini-powered commentary/Ask the Match/innings summaries, role-based authentication (`fan` / `admin`), and a dedicated Admin Control Room with security audit logging.

---

## 2. Architecture

```text
React + TypeScript + Vite SPA (Vercel)
   ├── REST API (Axios, HttpOnly cookies, withCredentials: true)
   └── Native WebSocket (/ws?matchId=<id>&since=<seq>)
                     │
                     ▼
Node.js + Express + TypeScript Server (Render)
   ├── Middleware: Security Headers, CORS Allowlist, Body Caps, NoSQL/Prototype Key Filter, Rate Limiter, JWT + DB Role Guard
   ├── REST Controllers: Health, Auth, Matches, Predictions, Chat, AI (Ask/Summaries), Admin
   ├── BallSimulatorService (singleton timer for permanent `demo` match, EventEmitter)
   ├── PredictionService (auto-lock & exact/adjacent/miss scoring on over transitions)
   ├── ChatService + GeminiModerationService (fail-closed moderation)
   ├── AiCommentaryService (async non-blocking commentary, Ask the Match, innings summaries)
   ├── MatchWebSocketHub (atomic replay + live buffer, heartbeat, optional Redis Pub/Sub bridge)
   └── AdminAuditService + AdminSystemService (redacted audit trail + minimal-projection inspection)
                     │
                     ▼
MongoDB Atlas (Mongoose) + Optional Redis Pub/Sub + Gemini API (server-side only)
```

---

## 3. Technology Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router DOM 7, Axios, Lucide React
- **Backend**: Node.js, Express 4, TypeScript 5.8, Mongoose 9 (MongoDB), `ws` (WebSocket), `bcryptjs`, `jsonwebtoken`, `express-validator`, `cors`, `dotenv`, `redis` (optional horizontal Pub/Sub), `@google/genai` (server-side Interactions API)
- **Testing**: `node:test` via `tsx`, TypeScript compiler (`tsc --noEmit`), Playwright CLI (`playwright-cli`)

---

## 4. Implemented Features (M1–M10)

| Requirement | Status | Summary |
|---|---|---|
| M1. Authentication & Roles | Complete | Signup/Login/Logout/Me, bcrypt (12 rounds), `HS256` JWT + `HttpOnly` cookie, `fan`/`admin` RBAC enforced from DB, public signup locked to `fan`, admin provisioning via `seed:admin` script only. |
| M2. Live Cricket Feed | Complete | Permanent `demo` T20 match simulator (default 3s interval), valid legal/extra delivery rules (wides, no-balls, wickets, overs, run rate), monotonic `seq`, MongoDB persistence, archive & restart cycles. |
| M3. WebSocket Real-Time Updates | Complete | `/ws?matchId=<id>&since=<seq>` with room isolation, atomic replay+live buffer deduplication, heartbeat cleanup, connection limits, invalid-frame closing, and optional Redis Pub/Sub bridge. |
| M4. Predictions & Leaderboard | Complete | Over-run buckets (`0-5`, `6-10`, `11+`), unique index per `(userId, matchId, innings, over)`, auto-lock, scoring (exact 10 / adjacent 3 / miss 0), live match leaderboard. |
| M5. Fan Chat & AI Moderation | Complete | Fan-only chat submissions, per-user rate limit (5 / 10s), fail-closed Gemini moderation (`503` if key missing), cursor pagination, real-time `chat_message` broadcast. |
| M6. Gemini AI Commentary & Ask the Match | Complete | Non-blocking async ball commentary (`ai`/`fallback`/`pending`), strictly grounded `POST /api/matches/:id/ask`, stored one-per-innings summaries with 3 highlights, real-time `commentary` and `innings_summary` WS events. |
| M7. Responsive Frontend & Accessibility | Complete | Desktop & mobile layouts verified (`1440×900`, `390×844`), zero horizontal overflow, semantic `h1` headings, loading/empty/offline/error states, mobile bottom navigation bar. |
| Admin Dashboard & Security | Complete | Multi-tab Admin Control Room (Overview, Match Management, System Records, System Activity), `AccessDeniedPage`, `AdminAuditLog` with secret redaction, security headers, NoSQL/prototype injection filter. |
| Database Persistence | Complete | Full Mongoose schemas & unique/compound indexes across 7 collections, Atlas pooling/timeout/retry configuration, graceful disconnect handling. |
| Production Deployment Readiness | Complete | `vercel.json`, `render.yaml`, `.env.example`, `server/.env.example`, `DEPLOYMENT_GUIDE.md`, `0.0.0.0` binding, `process.env.PORT`, `uncaughtException`/`unhandledRejection` safety, graceful shutdown timeout. |

---

## 5. API Documentation

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` (`200`). |
| `POST` | `/api/auth/signup` | Public (rate-limited) | Creates a `fan` user (ignores client `role`). |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticates user, sets `HttpOnly` cookie, logs `admin_login` for admins. |
| `POST` | `/api/auth/logout` | Public | Clears auth cookie. |
| `GET` | `/api/auth/me` | Auth | Returns safe current user DTO. |
| `GET` | `/api/matches` | Public | Lists matches (optional `status` filter). |
| `GET` | `/api/matches/:id` | Public | Gets authoritative match state. |
| `GET` | `/api/matches/:id/balls?since=0` | Public | Returns ordered deliveries strictly after `since`. |
| `POST` | `/api/matches/:id/simulate` | Admin | Controls `demo` simulator (`start`, `stop`, `step`, `restart`) and writes audit log. |
| `GET` | `/api/matches/:id/predictions/state` | Public | Returns current open/locked over prediction window. |
| `GET` | `/api/matches/:id/predictions/me` | Auth | Returns authenticated user's prediction history for the match. |
| `POST` | `/api/matches/:id/predictions` | Auth (`fan`) | Submits prediction bucket (`0-5`, `6-10`, `11+`). |
| `GET` | `/api/matches/:id/leaderboard` | Public | Returns ranked prediction leaderboard. |
| `GET` | `/api/matches/:id/chat` | Public | Cursor-paginated approved chat messages (no `userId`/email). |
| `POST` | `/api/matches/:id/chat` | Auth (`fan`, rate-limited) | AI-moderated fan chat submission. |
| `POST` | `/api/matches/:id/ask` | Public (4kb cap) | Match-grounded Q&A via Gemini using verified DB stats only. |
| `GET` | `/api/matches/:id/summaries` | Public | Returns stored innings summaries. |
| `GET` | `/api/admin/overview` | Admin | Real DB counts, commentary breakdown, demo match, simulator status, recent audit logs. |
| `GET` | `/api/admin/matches` | Admin | Lists matches with simulator status. |
| `GET` | `/api/admin/matches/:id/balls` | Admin | Recent deliveries and commentary source for inspection. |
| `GET` | `/api/admin/predictions` | Admin | Minimal-projection prediction records. |
| `GET` | `/api/admin/chat` | Admin | Minimal-projection chat moderation records. |
| `GET` | `/api/admin/summaries` | Admin | Stored innings summaries. |
| `GET` | `/api/admin/commentary` | Admin | Commentary status counts and filtered deliveries. |
| `GET` | `/api/admin/audit-logs` | Admin | Security & admin audit trail (filtered by `action`, `limit`). |

---

## 6. Database Models (Mongoose)

1. **`User`** (`server/src/models/User.ts`): `name`, unique `email`, `password` (`select: false`), `role` (`fan` | `admin`), `avatar`, `totalPoints`, `createdAt`.
2. **`Match`** (`server/src/models/Match.ts`): unique `matchId`, `teamA`, `teamB`, `status`, `innings`, `runs`, `wickets`, `legalBalls`, `runRate`, `target`, `striker`, `nonStriker`, `currentBowler`, `firstInnings`, `winner`, `resultSummary`, `lastSeq`, `cycleNumber`.
3. **`Ball`** (`server/src/models/Ball.ts`): unique `(matchId, seq)`, `innings`, `over`, `ball`, `batter`, `bowler`, `runs`, `extras`, `extraType`, `isLegal`, `wickets`, `dismissalType`, `commentary`, `aiCommentary`, `commentarySource`, `commentaryGeneratedAt`.
4. **`Prediction`** (`server/src/models/Prediction.ts`): unique `(userId, matchId, innings, over)`, `bucket`, `points`, `status`, `actualRuns`, `scoredAt`.
5. **`ChatMessage`** (`server/src/models/ChatMessage.ts`): `userId`, `matchId`, `username`, `text`, `moderationStatus`, `createdAt`.
6. **`InningsSummary`** (`server/src/models/InningsSummary.ts`): unique `(matchId, innings)`, `battingTeam`, `bowlingTeam`, `runs`, `wickets`, `overs`, `summary`, `highlights` (1–5), `source`.
7. **`AdminAuditLog`** (`server/src/models/AdminAuditLog.ts`): `adminId`, `action`, `target`, sanitized `metadata`, `timestamp` (indexed on `timestamp`, `(adminId, timestamp)`, `(action, timestamp)`).

---

## 7. WebSocket Architecture

- Endpoint: `/ws?matchId=<id>&since=<seq>` (validated regex + non-negative integer).
- Events preserved & emitted: `connected`, `ball`, `match`, `chat_message`, `predictions_locked`, `leaderboard`, `commentary`, `innings_summary`, `pong`, `error`.
- **Reliability**: Clients enter their room in `replaying` state before reading DB history; concurrent live balls buffer in memory and drain synchronously with DB results sorted by `seq` and deduplicated.
- **Security**: Origin allowlist on HTTP upgrade (`403`), `maxPayload: 2048`, global/per-IP connection limits, ping/pong heartbeat cleanup, binary/malformed/spoofed server-event rejection, and auto-close (`1008`) after 5 invalid frames.
- **Scaling Note**: An optional Redis Pub/Sub bridge (`REDIS_URL`) relays events across instances. **No claim is made for 100,000 concurrent users** — formal load testing has not been performed.

---

## 8. AI Integration (Gemini)

- Strictly server-side via `@google/genai` Interactions API (`server/src/services/geminiClient.ts`) using configurable models (`GEMINI_MODEL`, `GEMINI_COMMENTARY_MODEL`, `GEMINI_ASK_MODEL`, `GEMINI_SUMMARY_MODEL`, `GEMINI_MODERATION_MODEL`), timeouts, and bounded retries.
- **Anti-hallucination**: `matchFacts.ts` derives verified statistics solely from stored match/ball records; commentary and summaries use only supplied ball/innings facts and fall back cleanly to neutral templates when Gemini fails or is unconfigured.
- **Non-blocking**: Ball commentary and innings summaries run asynchronously and never block simulator ticks or WebSocket score delivery.
- **Moderation**: Fan chat fails closed with `503` when `GEMINI_API_KEY` is missing or upstream fails.

---

## 9. Security Implementation

- `bcrypt` password hashing (12 salt rounds); `password` field has `select: false` and is stripped from DTOs/JSON.
- `HS256`-pinned JWT signing & verification; `HttpOnly` cookies (`Secure; SameSite=None; Partitioned` in production) with Origin / `X-Requested-With: KrikbuzzLive` CSRF check on cookie mutations.
- DB-authoritative role checks on every protected route (`401` unauthenticated, `403` wrong role).
- Production startup rejects missing/short `JWT_SECRET` (< 16 chars) and wildcard `CORS_ORIGIN="*"` with credentials.
- Recursive input sanitizer (`rejectUnsafeInput`) blocks `$`-prefixed, dotted, and prototype-pollution keys (`400 INVALID_INPUT`).
- Hardened HTTP headers (`nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Permissions-Policy`, production `HSTS`, `x-powered-by` disabled).
- Body limits (`4kb` on `/chat` and `/ask`, `100kb` general), IP & per-user chat rate limits, production error masking (no stack traces or secrets returned).
- `.gitignore` excludes `.env*` (preserving `.env.example`). No API keys (`AIza...`, `sk-...`) or MongoDB URIs were found in the built frontend bundle (`dist/`).

---

## 10. Actual Verification & Test Results

- **Backend Build** (`npm --prefix server run build`): Passed (exit code `0`).
- **Backend Lint** (`npm --prefix server run lint` / `tsc --noEmit`): Passed (exit code `0`).
- **Backend Test Suite** (`npm --prefix server test`): **22/22 passed**, **0 failed** (covers AI commentary/summaries/Ask, auth & RBAC, Fan Chat & moderation fail-closed, Predictions & Leaderboard, Security/JWT/NoSQL/CORS/Audit/Simulator/WS hardening, Scoring engine & Simulator persistence, WebSocket 10/50-client broadcast + replay + Redis bridge, and utility tests).
- **Frontend Build** (`compile_applet` / `vite build`): Passed.
- **Frontend Lint** (`lint_applet` / `tsc --noEmit`): Passed.
- **Frontend Unit Tests** (`npx --yes tsx --test src/utils/cricketMath.test.ts`): **6/6 passed**, **0 failed**.
- **Compiled Production Server Smoke Check** (`NODE_ENV=production node server/dist/server.js`):
  - `GET /api/health` → `200 { "status": "ok" }`
  - Headers verified: `x-content-type-options: nosniff`, `x-frame-options: DENY`, `strict-transport-security: max-age=31536000; includeSubDomains`, `content-security-policy: default-src 'none'; frame-ancestors 'none'`, `x-powered-by: null`
  - Allowed CORS origin → `200`, disallowed CORS origin → `403`
  - `GET /api/admin/overview` (unauth) → `401`
  - `GET /api/matches` (no MongoDB) → `503`
  - `POST /api/matches/demo/ask` (no MongoDB/Gemini) → `503`
  - Graceful `SIGTERM` shutdown verified.
- **Playwright Browser Verification**:
  - Verified `/`, `/matches`, `/predictions`, `/leaderboard`, `/login`, `/signup`, and `/admin` at both `1440×900` (desktop) and `390×844` (mobile).
  - All routes rendered an `h1`, had `overflow=false`, and `/admin` redirected unauthenticated visitors cleanly to `/login`.
- **Health Check**: `GET /api/health` returns `200 { "status": "ok", "database": "connected" | "disconnected" }`.
- **Bundle Check (`dist/`)**: Zero hardcoded `localhost:5000`, Gemini/OpenAI keys, or MongoDB SRV strings. Frontend strictly validates `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` and displays a clear configuration error instead of falling back to `localhost`.

---

## 11. Deployment Instructions

Complete step-by-step setup instructions for **MongoDB Atlas**, **Render** (`render.yaml`), and **Vercel** (`vercel.json`) — including required environment variables, admin seeding (`npm --prefix server run seed:admin`), WebSocket verification, and smoke checklist — are documented in **`DEPLOYMENT_GUIDE.md`**.

---

## 12. Known Limitations

- **Live external services not yet connected in this environment**: `MONGODB_URI` and `GEMINI_API_KEY` are unset here, so live Atlas persistence, live Gemini generation, and authenticated live-DB admin/fan walkthroughs could not be executed against real cloud instances in this session.
- **Simulated cricket data**: The `demo` match is a backend simulator, not an official live sports feed.
- **In-memory rate limiting & WS counters**: Current API rate limits and WS connection counts are stored per process; multi-instance production deployments should move these counters to Redis.
- **No formal high-scale load testing**: WebSocket tests verified up to 50 local concurrent clients, not 100k production traffic.
- **Optional preview fallback data**: Home/Matches UI displays static preview match cards only when the backend API is unreachable (Predictions, Leaderboard, Chat, and Ask the Match honestly show offline states with zero fabricated records).

---

## 13. Future Improvements

- Add Redis-backed distributed rate limiting and shared WebSocket connection metrics for multi-instance Render scaling.
- Integrate a licensed live cricket data provider adapter behind `MatchRepository` / `BallSimulatorService` when moving beyond simulated demo matches.
- Add end-to-end Playwright CI tests running against an ephemeral MongoDB container (`mongodb-memory-server` or Docker MongoDB) covering full authenticated admin and fan user journeys.
- Add admin CSV/JSON audit log export and configurable alert thresholds for failed login attempts and moderation rejections.
- Add password reset and email verification flows with short-lived single-use tokens.
