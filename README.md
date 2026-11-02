# ReachInbox

Email scheduling service and dashboard. This repository is being implemented in six verified modules.

## Module 1: local foundation

### Prerequisites
- Node.js 20.19+ (Node 24 is supported)
- npm 10+
- Docker Desktop with Docker Compose

### Setup
1. If `.env` does not exist, copy `.env.example` to `.env`. If it already exists, update only the needed values; do not overwrite your existing configuration.
2. Run `npm install` from the repository root.
3. Start infrastructure with `docker compose up -d`.
4. Start both applications with `npm run dev`.
5. Open the dashboard at <http://localhost:5173>; the API health endpoint is <http://localhost:4000/health>.

The database, Redis, and Elasticsearch data use named Docker volumes. Redis enables append-only persistence for subsequent queue work. These local development credentials are not production secrets. Never commit `.env`.

`.env.example` is excluded from Git at the project owner's request. Keep a local copy for this checkout, and use the variable list above when configuring a fresh clone.

Useful commands:
- `docker compose ps` — service health
- `docker compose logs -f postgres redis elasticsearch` — service logs
- `docker compose down` — stop services (retains named volumes)
- `docker compose down -v` — remove local data volumes
- `npm run build` — compile both apps
- `npm run typecheck` — check both apps

## Module 2: database and backend foundations

### Database and data ownership

Prisma models define users, isolated senders, campaigns, scheduled emails, transactional outbox events, delivery attempts, Slack connections, and rate-limit notification deduplication. Records are associated with a user; repository reads require a `userId` so later API routes can keep one user's records separate from another's. Unique constraints cover campaign/email idempotency keys, campaign-recipient pairs, queue job IDs, and one notification per sender/hour window.

SMTP passwords and integration access tokens are stored as ciphertext plus the IV and authentication tag required by AES-256-GCM. Set `INTEGRATION_ENCRYPTION_KEY` to a randomly generated 32-byte hex key before storing credentials. Generate one with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep the key secret and back it up securely. Losing it makes stored integration credentials unreadable. Do not use a sample key for real credentials.

### Prisma commands

The Module 2 schema is migrated against the isolated `reachinbox_core` database. The pre-existing `reachinbox` database and its data were left untouched because its migration history was not present in this checkout.

```powershell
npm run db:generate --workspace backend
npm run db:status --workspace backend
npm run db:migrate --workspace backend -- --name describe_your_change
```

Set `DATABASE_URL` in `.env` to `postgresql://reachinbox:reachinbox_dev@localhost:5432/reachinbox_core?schema=public` for this checkout. For migrations in your own environment, use your own database credentials.

The API exposes `GET /health/ready`, which returns HTTP 200 only when PostgreSQL responds to a query. The general `GET /health` route remains a process health check. Centralized API errors use a stable `{ error: { code, message } }` response shape.
