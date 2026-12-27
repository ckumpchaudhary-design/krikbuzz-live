# Krikbuzz Live – System Architecture

This document describes the verified technical architecture of **Krikbuzz Live – Real-Time Cricket Match Centre with AI**, reflecting the actual implementation across `/` (React + Vite frontend) and `/server` (Node.js + Express + MongoDB + WebSocket + Gemini backend).

---

## Table of Contents

1. [System Architecture Overview](#1-system-architecture-overview)
2. [High-Level Architecture Diagram](#2-high-level-architecture-diagram)
3. [Frontend Architecture](#3-frontend-architecture)
4. [Backend Architecture](#4-backend-architecture)
5. [Database Architecture & MongoDB Models](#5-database-architecture--mongodb-models)
6. [REST API Architecture](#6-rest-api-architecture)
7. [WebSocket Communication Flow](#7-websocket-communication-flow)
8. [Authentication & Authorization Flow](#8-authentication--authorization-flow)
9. [Match Simulation & Ball-Scoring Flow](#9-match-simulation--ball-scoring-flow)
10. [Prediction Scoring System](#10-prediction-scoring-system)
11. [AI Integration & Gemini Workflow](#11-ai-integration--gemini-workflow)
12. [Chat Moderation Workflow](#12-chat-moderation-workflow)
13. [Error Handling & Security Architecture](#13-error-handling--security-architecture)
14. [Deployment Architecture](#14-deployment-architecture)
15. [End-to-End Data Flow](#15-end-to-end-data-flow)
16. [Important Technical Decisions & Reasoning](#16-important-technical-decisions--reasoning)

---

## 1. System Architecture Overview

Krikbuzz Live uses a decoupled client-server architecture:

- **Client (SPA)**: React 19 + TypeScript + Vite 8 + Tailwind CSS 4 deployed independently as static assets (`dist/`). Communicates exclusively over HTTPS REST (`VITE_API_BASE_URL`) and WSS/WS (`VITE_WS_BASE_URL`). Never holds secrets or database credentials.
- **Backend API & Real-Time Server**: Express 4 + TypeScript server listening on `0.0.0.0:${PORT}` with an attached `ws` WebSocket hub (`/ws`). Enforces authentication, RBAC, input sanitization, rate limits, moderation, and audit logging.
- **Database Layer**: MongoDB Atlas accessed via Mongoose 9 (`server/src/config/database.ts`), providing persistent storage with compound unique indexes for sequence safety, idempotent predictions, and efficient replay/chat queries.
- **AI Layer**: Server-side Google Gemini integration (`@google/genai` Interactions API) wrapped with timeouts, bounded retries, error classification, strict grounding, fallbacks, and fail-closed moderation.
- **Optional Scaling Layer**: Redis Pub/Sub bridge (`server/src/services/redisBridge.ts`) allowing multiple backend instances to share match broadcast events when `REDIS_URL` is configured.

---

## 2. High-Level Architecture Diagram

```mermaid
flowchart TB
  subgraph Client["Frontend SPA (React 19 + Vite + Tailwind v4)"]
    UI["Pages & Components\n(Home, Matches, Predictions,\nLeaderboard, Admin, AskTheMatch)"]
    AuthCtx["AuthContext\n(Session & Role State)"]
    ApiClient["Axios apiClient\n+ apiConfig Validator"]
    WsHook["useMatchWebSocket\n(Reconnect & seq Replay)"]
  end

  subgraph Backend["Backend Server (Node.js + Express + TypeScript)"]
    App["Express App\n(Headers, CORS, Caps, Sanitizer, Rate Limiters)"]
    Routes["REST Routers\n(/health, /auth, /matches, /admin)"]
    Controllers["Controllers\n(auth, match, prediction, chat, ai, admin, health)"]
    Services["Domain Services\n(auth, match, scoring, simulator,\nprediction, chat, ai, audit, adminSystem)"]
    WsHub["WebSocket Hub (/ws)\n(Origin Check, Replay Buffer, Heartbeat)"]
    GeminiClient["geminiClient\n(Interactions API, Retry, Timeout)"]
  end

  subgraph Data["Data & External Services"]
    Mongo[("MongoDB Atlas\n(7 Mongoose Collections)")]
    Gemini["Google Gemini API\n(Commentary, Summaries,\nAsk the Match, Moderation)"]
    Redis[("Redis Pub/Sub\n(Optional Multi-Instance)")]
  end

  UI --> AuthCtx
  UI --> ApiClient
  UI --> WsHook

  ApiClient -->|HTTPS REST + Cookies/Bearer| App
  WsHook <-->|WS/WSS JSON Frames| WsHub

  App --> Routes --> Controllers --> Services
  Services --> Mongo
  Services --> WsHub
  Services --> GeminiClient --> Gemini
  WsHub <-->|Optional REDIS_URL| Redis
```

---

## 3. Frontend Architecture

Organized cleanly under `src/`:

- **Entry & Routing (`src/main.tsx`, `src/App.tsx`)**: React Router DOM 7 manages `/`, `/matches`, `/matches/:matchId`, `/predictions`, `/leaderboard`, `/login`, `/signup`, `/admin` (wrapped in `<ProtectedRoute requireAdmin>`), and fallback `*` (404). Persistent layout wraps `<Navbar />`, `<BackendConfigNotice />`, `<Footer />`, and `<AskTheMatchWidget />`.
- **Environment Configuration (`src/services/apiConfig.ts`, `src/vite-env.d.ts`)**: Validates `VITE_API_BASE_URL` (required HTTP/HTTPS origin) and optional `VITE_WS_BASE_URL` (WS/WSS URL; derived from API origin if omitted). No hardcoded `localhost` fallback exists. Missing/invalid config triggers `BackendConfigError` in Axios interceptors and displays `BackendConfigNotice`.
- **API Service Modules (`src/services/`)**: Domain-scoped wrappers around `apiClient.ts` (`authService.ts`, `matchService.ts`, `predictionApi.ts`, `chatApi.ts`, `aiApi.ts`, `adminApi.ts`).
- **Real-Time Hook (`src/hooks/useMatchWebSocket.ts`)**: Manages WebSocket connection lifecycle, reconnect backoff, `?since=<lastSeq>` catch-up, and event dispatch into page state.
- **State & Auth (`src/context/AuthContext.tsx`)**: Hydrates the authenticated user via `/api/auth/me` and coordinates login/signup/logout without storing privileged role decisions solely on the client.
- **Presentation (`src/components/`, `src/pages/`)**: Reusable UI components (`LiveScoreboard`, `ScorecardTable`, `CommentaryList`, `FanChat`, `AskTheMatchWidget`, `MatchCard`, `MatchInfoPanel`, `TeamBadge`, `StateViews`, `ProtectedRoute`) and views (`HomePage`, `MatchesPage`, `PredictionsPage`, `LeaderboardPage`, `LoginPage`, `SignupPage`, `AdminDashboardPage`, `AccessDeniedPage`).
- **Utilities & Unit Tests (`src/utils/`)**: Pure cricket formatting/math helpers (`cricketMath.ts`) verified by `cricketMath.test.ts` and `apiConfig.test.ts`.

---

## 4. Backend Architecture

The server (`server/src/`) follows a layered, dependency-injected architecture so every module can be unit-tested with in-memory fakes without requiring live MongoDB or Gemini credentials:

1. **Bootstrap (`server.ts`, `config/env.ts`, `config/database.ts`)**:
   - `env.ts` loads `server/.env` via `path.resolve(__dirname, '../../.env')`, validates production rules (`CORS_ORIGIN` cannot be `*`; `JWT_SECRET >= 16` chars), and parses numeric limits.
   - `database.ts` manages MongoDB connection pooling, timeouts, retries, reconnect listeners, and error sanitization (`sanitizeDbErrorMessage`) so credentials are never leaked in logs.
   - `server.ts` attaches `wsHub` to the Node HTTP server, binds `0.0.0.0:${PORT}`, auto-starts the `demo` simulator once MongoDB connects (and safely on reconnect), handles `uncaughtException` / `unhandledRejection`, and enforces a 10-second graceful shutdown on termination signals.
2. **Express Composition (`app.ts`)**: Configures security headers, allowlist CORS, payload size caps, NoSQL/prototype sanitizer, general `/api` rate limiter, API router, 404 handler, and centralized error handler. Factory function `createApp(options)` accepts injected services for testing.
3. **Routes (`routes/`)**: `index.ts` mounts `/health`, `/auth`, `/admin`, and `/matches` with `express-validator` chains (`validateRequest.ts`), auth guards, and per-feature rate limiters.
4. **Controllers (`controllers/`)**: Thin HTTP adapters that read validated input, call services, manage cookies/audit events, and forward errors via `next(error)`.
5. **Services (`services/`)**: Business logic split from persistence repositories (`userRepository`, `matchRepository`, `simulatorRepository`, `predictionRepository`, `chatRepository`, `aiRepository`), pure logic (`scoringEngine`, `predictionScoring`, `matchFacts`, `runRate`), and external integrations (`geminiClient`, `moderationService`, `wsHub`, `redisBridge`).
6. **Provisioning Script (`scripts/seedAdmin.ts`)**: CLI-only idempotent admin account creator driven by `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.

---

## 5. Database Architecture & MongoDB Models

All 7 Mongoose schemas live under `server/src/models/`.

| Model | Key Fields | Indexes & Constraints | Purpose |
| --- | --- | --- | --- |
| `User` | `name`, `email`, `password` (`select: false`, bcrypt 12 rounds), `role` (`'fan' \| 'admin'`), `avatar?`, `totalPoints`, `createdAt` | Unique `email` | Account credentials, RBAC role, aggregate points |
| `Match` | `matchId`, `teamA`, `teamB`, `matchType`, `oversLimit` (default `20`), `status` (`'upcoming' \| 'live' \| 'completed'`), `innings`, `battingTeam`, `bowlingTeam`, `runs`, `wickets`, `legalBalls`, `runRate`, `target`, `striker`, `nonStriker`, `currentBowler`, `firstInnings`, `winner`, `resultSummary`, `lastSeq`, `cycleNumber`, `createdAt`, `updatedAt` | Unique `matchId`, index on `status` | Authoritative match snapshot and sequence cursor |
| `Ball` | `matchId`, `seq`, `innings`, `over` (**0-indexed**), `ball` (`1–6`), `batter`, `bowler`, `runs`, `extras`, `extraType` (`'none' \| 'wide' \| 'no-ball'`), `isLegal`, `wickets`, `dismissalType`, `commentary`, `aiCommentary`, `commentarySource` (`'pending' \| 'ai' \| 'fallback'`), `commentaryGeneratedAt`, `createdAt` | Unique `(matchId, seq)` | Immutable delivery log and AI commentary state |
| `Prediction` | `userId`, `matchId`, `innings`, `over` (**1-indexed**), `bucket` (`'0-5' \| '6-10' \| '11+'`), `points` (`0 \| 3 \| 10`), `status` (`'open' \| 'locked' \| 'scored'`), `actualRuns`, `createdAt`, `scoredAt` | Unique `(userId, matchId, innings, over)` | Over predictions; prevents duplicate submissions |
| `ChatMessage` | `userId`, `matchId`, `username`, `text` (max `500`), `moderationStatus` (`'approved' \| 'rejected'`), `createdAt` | `{ matchId: 1, moderationStatus: 1, createdAt: -1, _id: -1 }`, `{ userId: 1, createdAt: -1 }` | Persisted chat history; public DTO omits `userId` |
| `InningsSummary` | `matchId`, `innings`, `battingTeam`, `bowlingTeam`, `runs`, `wickets`, `overs`, `summary`, `highlights` (`1–5`), `source` (`'ai' \| 'fallback'`), `createdAt` | Unique `(matchId, innings)` | Stored post-innings summary and highlights |
| `AdminAuditLog` | `adminId`, `action`, `target`, sanitized `metadata`, `timestamp` | `{ timestamp: -1 }`, `{ adminId: 1, timestamp: -1 }`, `{ action: 1, timestamp: -1 }` | Tamper-evident record of admin actions |

---

## 6. REST API Architecture

- Mounted under `/api` via `createApiRouter()`.
- **Validation**: `express-validator` chains enforce types, bounds, enum values, and safe `matchId` regexes (`/^[a-zA-Z0-9_-]{1,80}$/`).
- **Body Limits**: `100kb` default JSON cap; stricter `4kb` cap on `/api/matches/:id/chat` and `/api/matches/:id/ask`.
- **Rate Limiting**: Global `/api` limiter (`120 / 60s`), stricter `/api/auth` limiter (`20 / 15m`), and per-user chat limiter (`5 / 10s`).
- **Response Conventions**: Structured JSON payloads and consistent error envelope handled by `errorHandler.ts` using `AppError` status codes and machine-readable error codes (e.g., `UNAUTHORIZED`, `FORBIDDEN`, `CSRF_ORIGIN_MISMATCH`, `CORS_ORIGIN_DENIED`, `MODERATION_UNAVAILABLE`, `DATABASE_UNAVAILABLE`).
- **Health Resilience**: `GET /api/health` returns `{ status: 'ok', database: 'connected' | 'disconnected' }`.

---

## 7. WebSocket Communication Flow

`server/src/services/wsHub.ts` runs alongside Express on the same HTTP server (`/ws`):

- Validates upgrade `Origin` header against `env.corsOrigins` (`403` on rejection).
- Enforces `WS_MAX_CONNECTIONS` (default `500`), `WS_MAX_CONNECTIONS_PER_IP` (default `100`), `maxPayload: 2048` bytes, and ping/pong heartbeat cadence (`WS_HEARTBEAT_MS`, default `30000ms`).
- Tracks invalid frames and attempts to send reserved server-only event types (`ball`, `match`, `connected`, `chat_message`, `predictions_locked`, `leaderboard`, `commentary`, `innings_summary`, `admin`, `simulator`); closes connection with code `1008` after **5** violations.
- Supports optional cross-instance fan-out via `redisBridge.ts` when `REDIS_URL` is set.

### Atomic Catch-Up Replay & Live Buffer Sequence

```mermaid
sequenceDiagram
  participant Client as Frontend (useMatchWebSocket)
  participant Hub as wsHub (/ws)
  participant DB as MongoDB (Ball & Match)
  participant Sim as ballSimulator

  Client->>Hub: Upgrade WS (?matchId=demo&since=42)
  Hub->>Hub: Validate Origin & connection caps
  Hub->>Hub: Attach client in "buffering" mode
  Hub->>DB: Fetch match snapshot + balls with seq > 42
  Note over Hub,Sim: If a live ball (seq 45) arrives during replay:
  Sim-->>Hub: Broadcast ball (seq 45)
  Hub->>Hub: Queue seq 45 in client's live buffer
  DB-->>Hub: Return missed balls [seq 43, 44]
  Hub-->>Client: connected { lastSeq: 44, replayedCount: 2, match }
  Hub-->>Client: ball (seq 43), ball (seq 44)
  Hub->>Hub: Drain buffer (skip <= 44, emit seq 45)
  Hub-->>Client: ball (seq 45)
  Hub->>Hub: Switch client to "live" mode
```

---

## 8. Authentication & Authorization Flow

- Passwords hashed with `bcryptjs` (12 salt rounds).
- Tokens signed with `HS256` JWT (`jsonwebtoken`).
- Returned both in JSON body (`{ token, user }`) and as an `HttpOnly` cookie (`AUTH_COOKIE_NAME`, default `kb_auth`; `Secure`, `SameSite=None`, `Partitioned` in cross-origin HTTPS setups).
- `authMiddleware.ts` extracts either `Authorization: Bearer <token>` or the `HttpOnly` cookie.
- For cookie-authenticated mutations (`POST`, `PUT`, `PATCH`, `DELETE`), CSRF protection requires either an allowlisted `Origin` header **or** `X-Requested-With: KrikbuzzLive`.
- **Crucial invariant**: `authMiddleware` always reloads the user document and authoritative `role` from MongoDB (`service.getUserById(payload.sub)`) so revoked or downgraded privileges take effect immediately.

```mermaid
sequenceDiagram
  participant Client as Frontend SPA
  participant Auth as /api/auth/*
  participant MW as authMiddleware + Role Guard
  participant DB as MongoDB (User & AuditLog)

  Client->>Auth: POST /api/auth/signup { name, email, password, (ignored role) }
  Auth->>DB: Store user with hardcoded role: "fan" & bcrypt hash
  Auth-->>Client: 201 { token, user } + Set-Cookie (HttpOnly)

  Client->>MW: Request /api/admin/overview (Cookie or Bearer)
  MW->>MW: Verify CSRF Origin / X-Requested-With (if cookie mutation)
  MW->>MW: Verify HS256 JWT signature & expiration
  MW->>DB: Fetch user by payload.sub
  DB-->>MW: SafeUserDto { id, name, email, role }
  alt role !== "admin"
    MW-->>Client: 403 FORBIDDEN
  else role === "admin"
    MW-->>Client: 200 Admin Overview Payload
  end
```

---

## 9. Match Simulation & Ball-Scoring Flow

`ballSimulator.ts` executes an interval loop (`3000ms` by default for `demo`) when MongoDB is connected, and can also be controlled (`start`, `stop`, `step`, `restart`) by an admin via `POST /api/matches/:id/simulate` (recorded in `AdminAuditLog`).

```mermaid
flowchart LR
  Tick["Simulator Tick / Admin Step"] --> Engine["scoringEngine\n(Generate runs, extras, wicket)"]
  Engine --> Persist["simulatorRepository\n(Save Ball + update Match.lastSeq)"]
  Persist --> Broadcast["wsHub Broadcast\n(ball + match snapshot)"]
  Persist --> PredLock{"New over started?\n(incl. wide/no-ball)"}
  PredLock -->|Yes| LockEvt["Lock Predictions\n+ Broadcast predictions_locked"]
  Persist --> OverDone{"Over completed?"}
  OverDone -->|Yes| ScorePred["Score Predictions\n(10 / 3 / 0 pts)\n+ Broadcast leaderboard"]
  Persist --> AsyncAI["Async AI Commentary\n(Non-blocking)"]
  AsyncAI --> CommEvt["Save ai/fallback\n+ Broadcast commentary"]
  Persist --> InningsDone{"Innings ended?"}
  InningsDone -->|Yes| SummAI["Generate Innings Summary\n+ Save + Broadcast innings_summary"]
```

Live scoreboard updates never wait on Gemini network calls.

---

## 10. Prediction Scoring System

Implemented as pure logic in `server/src/services/predictionScoring.ts`:

- **Buckets**: `0-5`, `6-10`, `11+`.
- **Over numbering**: Balls are stored **0-indexed** (`over: 0` is the 1st over); predictions are stored **1-indexed** (`over: 1` is the 1st over).
- **Run calculation**: Sums batter runs **plus** extras (`wide`, `no-ball`). Wickets contribute `0` runs.
- **Locking rule**: `computeMatchOverState()` locks an over as soon as its first delivery (including an illegal delivery) is recorded.
- **Points matrix**:
  - **Exact bucket match**: `10` points
  - **Adjacent bucket** (`0-5` ↔ `6-10`, `6-10` ↔ `11+`): `3` points
  - **Non-adjacent miss** (`0-5` ↔ `11+`): `0` points

---

## 11. AI Integration & Gemini Workflow

All Gemini calls pass through `server/src/services/geminiClient.ts` using the `@google/genai` **Interactions API** (`ai.interactions.create`):

- **Key isolation**: `GEMINI_API_KEY` is read strictly on the backend from `process.env`; never sent to the frontend bundle.
- **Per-feature model aliases**: `GEMINI_MODEL`, `GEMINI_COMMENTARY_MODEL`, `GEMINI_ASK_MODEL`, `GEMINI_SUMMARY_MODEL`, `GEMINI_MODERATION_MODEL`.
- **Error classification**: Maps SDK/network failures to `missing_key`, `invalid_key`, `rate_limited`, `timeout`, or `upstream_error`.
- **Timeouts & Retries**: Uses `GEMINI_TIMEOUT_MS` and bounded retries (`GEMINI_MAX_RETRIES`, clamped `0–3`, default `1`).
- **Four AI workflows**:
  1. **Ball Commentary (`aiCommentaryService.ts`)**: Async post-broadcast generation using only supplied delivery data. Falls back to neutral deterministic text (`commentarySource: 'fallback'`).
  2. **Innings Summaries (`aiCommentaryService.ts`)**: Persisted in `InningsSummary` with `1–5` highlights and `source: 'ai' | 'fallback'`.
  3. **Ask the Match (`matchFacts.ts` + `aiController.ts`)**: Builds a compact factual snapshot from MongoDB and constrains Gemini to answer strictly from those facts.
  4. **Fan Chat Moderation (`moderationService.ts`)**: Structured JSON schema classification; **fails closed** (see Section 12).

---

## 12. Chat Moderation Workflow

Fan Chat is restricted to authenticated `fan` accounts (`fanMiddleware`) and uses fail-closed AI safety moderation:

```mermaid
flowchart TD
  Submit["POST /api/matches/:id/chat\n(4KB body limit)"] --> AuthCheck{"JWT valid &\nrole === 'fan'?"}
  AuthCheck -->|No| RejectAuth["401 / 403"]
  AuthCheck -->|Yes| Validate["express-validator\n(non-empty, <= 500 chars)"]
  Validate --> Rate{"<= 5 msgs / 10s\nfor this user?"}
  Rate -->|No| Reject429["429 Too Many Requests"]
  Rate -->|Yes| Mod["Gemini Moderation\n(JSON schema, 8s timeout)"]
  Mod -->|Key missing / Timeout / Error| FailClosed["503 MODERATION_UNAVAILABLE\n(Fail Closed)"]
  Mod -->|allowed: false| RejectMod["Store as rejected (audit)\n& Return 400/422"]
  Mod -->|allowed: true| Approve["Save as approved in MongoDB"]
  Approve --> Emit["Broadcast chat_message\n(PublicChatMessageDto — no userId)"]
```

---

## 13. Error Handling & Security Architecture

- **HTTP Security Headers (`app.ts`)**:
  - `x-powered-by` disabled
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Strict-Transport-Security` enabled in production (`max-age=31536000; includeSubDomains`)
- **CORS & CSRF**: Exact origin allowlist (`credentials: true`, `*` rejected in production) plus `Origin` / `X-Requested-With: KrikbuzzLive` verification on cookie mutations.
- **Injection Protection (`sanitizeInput.ts`)**: Rejects MongoDB operator keys (`$gt`, `$ne`, dotted keys) and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) in request payloads.
- **Audit Logging (`adminAuditService.ts`)**: Redacts any metadata keys matching `password`, `secret`, `token`, `jwt`, `apiKey`, `authorization`, `cookie`, `credential`, `hash`, or `privateKey` with `'[redacted]'`, truncates strings (`240` chars) and recursion depth (`3`). Audit write failures fail soft so gameplay/login are never blocked.
- **Secrets Hygiene**: `server/.env` and `.env` are gitignored (root `.gitignore` and `server/.gitignore`). DB error messages are sanitized before logging (`sanitizeDbErrorMessage`).
- **Centralized Error Handler (`errorHandler.ts`)**: Distinguishes operational `AppError` instances from unexpected errors, hiding internal stack traces in production.

---

## 14. Deployment Architecture

Prepared via `vercel.json` (frontend) and `render.yaml` (backend):

```mermaid
flowchart LR
  User["User Browser"] -->|HTTPS| Vercel["Vercel\n(Static Vite SPA: dist/\nSecurity headers + SPA rewrites)"]
  Vercel -->|VITE_API_BASE_URL\nHTTPS REST| Render["Render Web Service\n(Node.js Express + ws\nrootDir: server\nHealth: /api/health)"]
  Vercel -->|VITE_WS_BASE_URL\nWSS /ws| Render
  Render -->|MONGODB_URI\nTLS| Atlas["MongoDB Atlas"]
  Render -->|GEMINI_API_KEY\nServer-side HTTPS| Gemini["Google Gemini API"]
  Render -.->|Optional REDIS_URL| Redis["Redis Pub/Sub"]
```

- **Vercel** serves `dist/` with SPA fallback rewrites to `/index.html` and security headers.
- **Render** runs `npm install && npm run build` and `npm start` inside `server/`, probing `GET /api/health`.
- Live cloud deployments have not yet been published; manifests are ready for provisioning.

---

## 15. End-to-End Data Flow

1. **User Action (Frontend)**: Component calls a service module (e.g., `predictionApi.submitPrediction`) using Axios (`apiClient.ts`).
2. **Pre-Flight Check**: `apiConfig.ts` verifies `VITE_API_BASE_URL` is valid; credentials (`withCredentials: true`) and `X-Requested-With: KrikbuzzLive` header attach automatically.
3. **API Pipeline (Backend)**: Express applies security headers → CORS → payload cap → `rejectUnsafeInput` → rate limiter → route validation → `authMiddleware` (JWT + DB user reload) → role guard → controller.
4. **Persistence (MongoDB)**: Controller delegates to a service, which persists changes through a Mongoose repository with unique indexes and returns a sanitized DTO (never exposing `password` hashes or internal `userId` in public chat).
5. **Real-Time Propagation**: State-changing events broadcast via `wsHub` (and Redis if configured) to subscribed room clients.
6. **UI Reconciliation**: `useMatchWebSocket` receives events, deduplicates by `seq`, and updates React components instantaneously without polling.

---

## 16. Important Technical Decisions & Reasoning

| Decision | Reasoning |
| --- | --- |
| **Separate `/server` Express backend from Vite frontend** | Keeps secrets (`MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`), WebSocket state, and the match simulator cleanly isolated from browser bundles and allows independent scaling/deployment (Vercel + Render). |
| **Fail-fast `apiConfig.ts` with no `localhost` fallback** | Prevents silent misconfiguration where a production build accidentally targets `localhost:5000`; surfaces an explicit `BackendConfigNotice` immediately. |
| **MongoDB + Mongoose with compound unique indexes** | Enforces ball sequence integrity `(matchId, seq)`, idempotent predictions `(userId, matchId, innings, over)`, and unique innings summaries `(matchId, innings)` at the database layer. |
| **Monotonic `seq` + atomic replay/live buffer** | Eliminates race conditions between fetching missed history and receiving new live balls during WebSocket reconnects. |
| **Async non-blocking AI commentary with fallback templates** | Ensures external LLM latency, rate limits, or missing keys never stall live cricket scoring. |
| **Fail-closed Gemini moderation (`503`) for Fan Chat** | Prioritizes community safety: if moderation cannot confirm a message is safe, it is rejected rather than published unmoderated. |
| **DB-backed role lookup on every authenticated request** | Avoids stale JWT role claims and ensures privilege changes take effect immediately. |
| **Dependency-injected services & `createApp(options)`** | Enables fast, deterministic `node:test` suites (`22/22` backend tests) using in-memory fakes without requiring live cloud infrastructure. |
| **Optional Redis Pub/Sub bridge** | Keeps single-instance local development zero-dependency while providing a clear path to horizontal WebSocket scaling in production. |
