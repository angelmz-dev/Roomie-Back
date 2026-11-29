# Roomie-Match — Backend API & Real-Time Server (`Roomie-Back`)

## Project Overview

**Roomie-Match** is a roommate matching platform designed for people looking to share housing in Querétaro, Mexico. This repository contains the backend REST API and real-time Socket.IO messaging server built with **Express**, **TypeScript**, **Clean Architecture**, **Prisma**, **PostgreSQL**, **Cloudinary**, and **Socket.IO**.

- Companion frontend repository: **Roomie-Front** (`../Roomie-Front` in a dual-repo workspace, or your GitHub `Roomie-Front` repository).

---

## Features

- **User Registration & JWT Authentication**: Password hashing with BCrypt (`10` salt rounds), strict registration validation (`8`–`72` bytes), and `HS256`-signed JWT issuance and verification.
- **Lifestyle Profile & Avatar Storage**: 1:1 user lifestyle profiles (monthly MXN budget range, preferred Querétaro zones, pet/smoking habits, optional bio) and avatar uploads validated by MIME type + binary magic bytes (`JPEG`, `PNG`, `WebP`, max `5 MB`) stored via Cloudinary.
- **Discovery Feed**: Paginated candidate feed filtered by overlapping preferred zones, budget compatibility, self-exclusion, and exclusion of previously evaluated users, returning only public candidate attributes.
- **Interaction & Reciprocal Match Engine**: Idempotent `LIKE` / `DISLIKE` recording with canonical-order reciprocal match creation (`upsert` concurrency-safe).
- **Matches Dashboard API**: Enriched match list projecting the other participant's public profile fields (`id`, `fullName`, `avatarUrl`, `minBudget`, `maxBudget`, `preferredZones`, `bio`) without exposing private credentials or email addresses.
- **Real-Time Private Chat**: Authenticated Socket.IO rooms scoped by `matchId`, active JWT expiration enforcement, explicit origin validation, acknowledgements (`ack`), per-user sliding-window rate limiting, and deterministic REST history pagination with composite cursor `(before, beforeId)`.

---

## Technology Stack

- **Runtime**: Node.js `22 LTS` (`>=22.12.0 <23.0.0`), ESM (`"type": "module"`)
- **Language**: TypeScript (strict mode, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`)
- **HTTP & Real-Time**: Express 5, Socket.IO 4, `cors`, `express-rate-limit`, `multer`
- **Database & ORM**: PostgreSQL 15+, Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`, `pg`)
- **Security & Media**: `jsonwebtoken`, `bcrypt`, Cloudinary (`cloudinary`)

---

## System Architecture

```mermaid
flowchart LR
  Client["Roomie-Front (React + Vite + Socket.IO Client)"]
  subgraph RoomieBack["Roomie-Back (HTTP + Socket.IO Server)"]
    HTTP["Express Routes & Controllers"]
    WS["Socket.IO Server (JWT + Room Auth)"]
    UC["Application Use Cases & DTOs"]
    DOM["Domain Entities & Repository Ports"]
    INFRA["Prisma Repositories · BCrypt · JWT · Cloudinary"]
  end
  DB[("PostgreSQL")]
  CDN["Cloudinary"]

  Client -->|REST JSON / Multipart| HTTP
  Client <-->|WebSocket / Polling| WS
  HTTP --> UC
  WS --> UC
  UC --> DOM
  INFRA -. implements .-> DOM
  INFRA --> DB
  INFRA --> CDN
```

---

## Project Structure

```text
Roomie-Back/
├── prisma/
│   ├── schema.prisma               # User, LifestyleProfile, Interaction, Match, ChatMessage
│   └── migrations/                 # Versioned SQL migrations
├── src/
│   ├── domain/
│   │   ├── entities/               # Domain entities & business invariants
│   │   └── repositories/           # Repository ports & read-model contracts
│   ├── application/
│   │   ├── dtos/                   # Internal application DTOs
│   │   ├── ports/                  # PasswordHasher, TokenService, ImageStorage ports
│   │   └── use-cases/              # Auth, Profile, Discovery, Interaction, Match, Chat use cases
│   ├── infrastructure/
│   │   ├── database/               # Prisma 7 + pg.Pool singleton, health check & graceful disconnect
│   │   ├── http/
│   │   │   ├── config/             # Fail-fast env & shared CORS origin configuration
│   │   │   ├── controllers/        # HTTP boundary validation & response formatting
│   │   │   ├── middlewares/        # JWT auth, Multer upload, rate limiters, global error handler
│   │   │   ├── routes/             # Module composition roots
│   │   │   └── utils/              # Image magic-byte validator & Prisma error sanitizer
│   │   ├── repositories/           # Prisma repository implementations
│   │   ├── services/               # BCrypt, JWT (HS256), Cloudinary adapters
│   │   └── websockets/             # Socket.IO server (JWT handshake, active exp timer, ACKs)
│   ├── app.ts                      # Express app setup
│   └── server.ts                   # HTTP + Socket.IO bootstrap & graceful shutdown
├── docker-compose.yml              # Local PostgreSQL 15 container
├── prisma.config.ts                # Prisma 7 datasource & migrations config
├── tsconfig.json                   # Strict ESM build (src -> dist)
└── .env.example                    # Environment variable template
```

---

## Prerequisites

- **Node.js**: `>=22.12.0 <23.0.0` (Node 22 LTS)
- **PostgreSQL**: Local PostgreSQL 15+ (via Docker Compose or local install)
- **Cloudinary Account**: Cloud name, API key, and API secret for avatar uploads

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your local values. **Never commit `.env` or real secrets.**

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | No | `development` | `development` or `production` |
| `PORT` | No | `3000` | HTTP & Socket.IO listening port (`1`–`65535`) |
| `TRUST_PROXY_HOPS` | No | `0` (dev) / `1` (prod) | Trusted reverse-proxy hop count (`0`–`5`, use `1` behind Railway) |
| `FRONTEND_URL` | **Prod** | `http://localhost:5173` (dev) | Comma-separated allowed frontend origins (no `*` in production) |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection string |
| `JWT_SECRET` | **Yes** | — | Secret for `HS256` JWT signing (≥ 32 chars required in production) |
| `JWT_EXPIRES_IN` | No | `1h` | Token lifetime (e.g. `1h`, `30m`, `7d`) |
| `CLOUDINARY_CLOUD_NAME` | **Yes** | — | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | **Yes** | — | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | **Yes** | — | Cloudinary API secret |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` / `DB_PORT` | Local Docker | — | Used by `docker-compose.yml` for local PostgreSQL |

Generate a cryptographically strong `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

---

## Database Setup & Local Development

1. Start local PostgreSQL with Docker Compose (optional if using a local PostgreSQL instance):
   ```bash
   docker compose up -d
   ```
2. Install dependencies, generate Prisma Client, and apply migrations:
   ```bash
   npm install
   npm run prisma:generate
   npm run prisma:migrate:deploy
   ```
3. Run the development server (HTTP + Socket.IO on port `3000`):
   ```bash
   npm run dev
   ```

---

## Production Build & Scripts

```bash
npm run typecheck             # Strict TypeScript check without emitting files
npm run build                 # Generates Prisma Client and compiles src/ -> dist/
npm run prisma:migrate:deploy # Applies pending migrations safely (no destructive reset)
npm start                     # Runs compiled dist/server.js binding 0.0.0.0:$PORT
```

---

## API Endpoints

All private endpoints require `Authorization: Bearer <token>`.

| Method | Path | Auth | Description |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/health` | Public | Server & PostgreSQL connectivity health check (`200` / `503`) |
| `POST` | `/api/users/register` | Public | Register user (`email`, `fullName`, `password`; rate-limited `5/h/IP`) |
| `POST` | `/api/users/login` | Public | Authenticate user and receive JWT + user summary (rate-limited `10` failed/`15m/IP`) |
| `GET` | `/api/profiles/me` | JWT | Fetch authenticated user's Lifestyle Profile (`404` if onboarding pending) |
| `POST` | `/api/profiles` | JWT | Create Lifestyle Profile (`minBudget`, `maxBudget`, `preferredZones`, 4 booleans, optional `bio`) |
| `PATCH` | `/api/profiles/me` | JWT | Update editable Lifestyle Profile fields (`bio` accepts `null`) |
| `PATCH` | `/api/profiles/me/avatar` | JWT | Upload avatar (`multipart/form-data`, field `avatar`, JPEG/PNG/WebP ≤ `5 MB`, rate-limited `10/h/user`) |
| `GET` | `/api/discovery/feed` | JWT | Paginated compatible candidates (`?page=1&limit=10`, max `50`, includes `fullName`, excludes private fields) |
| `POST` | `/api/interactions` | JWT | Record `LIKE` or `DISLIKE` (`{ toUserId, type }`, rate-limited `60/min/user`, returns `isMatch` & `match`) |
| `GET` | `/api/interactions/matches/me` | JWT | List reciprocal matches ordered by `createdAt DESC` with public matched-user summary |
| `GET` | `/api/chat/:matchId/messages` | JWT | Fetch conversation history (`?page=1&limit=20` or composite cursor `?before=<ISO>&beforeId=<UUID>&limit=20`) |

---

## Socket.IO Events

Connect to the base HTTP/HTTPS server origin (without `/api`) passing `{ auth: { token } }`.

- **Client → Server** *(optional acknowledgement callback `{ ok: true, data } | { ok: false, error, code }`)*:
  - `join_match_room(matchId, ack?)`: Authorizes match membership, leaves previous room, joins `matchId`.
  - `leave_match_room(matchId, ack?)`: Leaves `matchId` and cancels stale in-flight joins.
  - `send_message({ matchId, content }, ack?)`: Validates payload (`1`–`1000` chars), enforces per-user rate limit (`30/min`), persists message in PostgreSQL using server-verified `senderId`, broadcasts `receive_message`, and acknowledges with the persisted record.
- **Server → Client**:
  - `joined_room`: `{ matchId }`
  - `receive_message`: Persisted `ChatMessage` object
  - `chat_error`: `{ message, code }` (`TOKEN_EXPIRED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_PAYLOAD`, `STALE_OPERATION`, `RATE_LIMITED`, `SEND_FAILED`)

---

## Security Considerations

- **No hardcoded secrets**: `JWT_SECRET` is required at startup (fail-fast) and enforced to ≥ `32` characters in production.
- **Explicit JWT algorithm**: Tokens are signed and verified strictly with `HS256`. Active WebSocket connections enforce JWT expiration via server-side timers and per-event checks.
- **Strict origin validation**: Express CORS and Socket.IO `allowRequest` share `FRONTEND_URL` validation (no `*` wildcard in production).
- **Rate limiting**: `express-rate-limit` protects auth, avatar uploads, interactions, and the general API; Socket.IO enforces a per-authenticated-user sliding window persisted across reconnections.
- **Image validation**: Multer enforces `5 MB` max size and MIME filtering; `validateImageSignature` verifies JPEG/PNG/WebP magic bytes and coherence with declared MIME before Cloudinary processing.
- **Error sanitization**: Global Express error middleware and repository error guards prevent raw Prisma errors, SQL details, or stack traces from reaching clients.

---

## Deployment Guide (Railway + PostgreSQL + Cloudinary)

> This guide prepares `Roomie-Back` for cloud deployment. No public deployment is active by default.

1. Provision a **PostgreSQL** database service in Railway and copy its `DATABASE_URL`.
2. Create a Railway service connected to the `Roomie-Back` repository (`release/v1.0.0` or `main`).
3. Configure production environment variables:
   - `NODE_ENV=production`
   - `TRUST_PROXY_HOPS=1`
   - `FRONTEND_URL=https://<your-vercel-app>.vercel.app`
   - `DATABASE_URL=<railway-postgres-url>`
   - `JWT_SECRET=<cryptographically-secure-32+-char-secret>`
   - `JWT_EXPIRES_IN=1h`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
4. Configure build and start commands:
   - **Build command**: `npm run build`
   - **Pre-deploy / release command**: `npm run prisma:migrate:deploy`
   - **Start command**: `npm start`
   - **Health check path**: `/api/health`

---

## Known Limitations (`v1.0.0`)

- **In-memory rate limiting**: Suitable for a single Railway instance; horizontal scaling requires shared storage (e.g., Redis) and the Socket.IO Redis Adapter.
- **No persistent message idempotency key**: Manual retries after an uncertain send timeout do not have a database-level `clientMessageId` deduplication column in v1.0.0.
- **No refresh tokens / token revocation list**: Sessions rely on short-lived JWTs (`1h` default).
- **Prisma CLI devDependency advisory**: `npm audit` reports a transitive advisory in `effect` via `@prisma/config` (`prisma@7.10.1`, devDependency CLI only; `npm audit --omit=dev` reports `0` runtime vulnerabilities). Do not downgrade Prisma 7 to Prisma 6.

## Future Improvements

- Redis-backed rate limiting and Socket.IO Redis Adapter for multi-instance deployments.
- Persistent `clientMessageId` for end-to-end message idempotency.
- Read receipts (`isRead` updates), password reset flow, and automated CI test pipelines.

