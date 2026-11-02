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

## Module 3: scheduling and delivery pipeline

### Processes

Run `npm run dev` to start the API, the BullMQ worker/outbox dispatcher, and the web shell. The worker can also be started independently with `npm run dev:worker --workspace backend`. BullMQ stores delayed jobs in Redis with append-only persistence enabled by Compose. On startup, the worker drains only durable unpublished outbox records and uses deterministic job IDs; it does not rebuild the queue by copying all scheduled database rows.

Before creating a sender, set `INTEGRATION_ENCRYPTION_KEY` in the root `.env` to a locally generated 32-byte hex value. Set `BULL_BOARD_TOKEN` to a separate random secret before opening the queue dashboard. Configure `WORKER_CONCURRENCY`, `MIN_EMAIL_DELAY_MS`, and `MAX_EMAILS_PER_HOUR_PER_SENDER` there to change local worker behavior.

`POST /api/schedules` creates the campaign, recipient emails, and outbox events in one PostgreSQL transaction. The dispatcher publishes each outbox event to BullMQ and marks it published after Redis acknowledges the job. If a process fails between those steps, the dispatcher retries the same event and deterministic job ID. SMTP is sent by a separate worker process through each sender's verified Nodemailer SMTP configuration.

The worker uses configurable concurrency (`WORKER_CONCURRENCY`, default 5), a Redis Lua script for cross-worker sender spacing (`MIN_EMAIL_DELAY_MS`, default 2000 ms), and atomic UTC-hour counters per sender and campaign. The effective hourly limit is the lower of the campaign setting and `MAX_EMAILS_PER_HOUR_PER_SENDER` (default 200). A full window moves the job to the next UTC hour; it does not drop or permanently fail it. A hit is persisted once per sender/hour so the Slack integration in Module 4 can notify from that record.

SMTP cannot provide exactly-once delivery. If a worker stops while an SMTP submission outcome is uncertain, the email is marked `AMBIGUOUS` and is not automatically resent. Explicit transient SMTP 4xx responses are retried with BullMQ backoff; explicit 5xx responses are recorded as failures.

The Bull Board UI is served at `/admin/queues` and requires `BULL_BOARD_TOKEN`. Use HTTP Basic authentication in a browser (username `reachinbox`, password the token), or send `Authorization: Bearer <BULL_BOARD_TOKEN>` from a command line. If no token is configured, the route returns 503. Generate a token locally with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Until Google OAuth is added in Module 4, schedule/sender APIs use a fixed local developer identity only when `NODE_ENV=development`; they refuse requests in other environments.

### Scheduling API

Create a sender with verified Ethereal SMTP credentials:

```http
POST http://localhost:4000/api/senders
Content-Type: application/json

{
  "email": "sender@ethereal.email",
  "displayName": "ReachInbox Demo",
  "smtpHost": "smtp.ethereal.email",
  "smtpPort": 587,
  "smtpSecure": false,
  "smtpUsername": "YOUR_ETHEREAL_USER",
  "smtpPassword": "YOUR_ETHEREAL_PASSWORD"
}
```

Create a schedule (use the returned sender ID):

```http
POST http://localhost:4000/api/schedules
Content-Type: application/json
Idempotency-Key: demo-campaign-001

{
  "senderId": "SENDER_UUID",
  "subject": "A ReachInbox demo",
  "body": "Hello from the scheduler.",
  "recipients": ["first@example.com", "second@example.com"],
  "startAt": "2030-01-01T10:00:00.000Z",
  "delayBetweenMs": 2000,
  "hourlyLimit": 100
}
```

List records with `GET /api/emails?status=QUEUED&limit=100`. Valid statuses are `SCHEDULED`, `QUEUED`, `SENDING`, `SENT`, `FAILED`, and `AMBIGUOUS`.

For Ethereal sends, successful email records include `smtpPreviewUrl`; open that URL to inspect the captured message. Ethereal captures test messages and does not deliver them to real recipients. See the [Ethereal SMTP settings](https://ethereal.email/help) and [Ethereal overview](https://ethereal.email/) for account setup and preview behavior.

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

## Module 4: authentication, Slack and email search

### Google sign-in and sessions

The API uses Google's OAuth authorization-code flow and verifies Google's signed identity token and verified email before creating or refreshing the local user. OAuth state is kept in a Redis-backed, HTTP-only session. Production sessions require `SESSION_SECRET` with at least 32 characters and set secure, same-site cookies. In local development, API requests use the configured developer identity so scheduling can be exercised without OAuth; production requires a Google session.

Create a Google OAuth client of type **Web application** and set its authorized redirect URI to `http://localhost:4000/api/auth/google/callback`. Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the root `.env`; the redirect URI can be overridden with `GOOGLE_REDIRECT_URI`. Routes:

- `GET /api/auth/google` starts sign-in.
- `GET /api/auth/me` returns the current user's public profile and whether the session is Google-backed or local development.
- `POST /api/auth/logout` destroys the server-side session.

The frontend Vite server proxies `/api` to the backend, and its sign-in and logout controls use the session cookie. OAuth secrets stay on the backend.

### Slack notifications

Create a Slack app and add `http://localhost:4000/api/integrations/slack/callback` as an OAuth redirect URL. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` in `.env`; override the callback with `SLACK_REDIRECT_URI` if needed. The app requests `chat:write` and `incoming-webhook`; the Slack authorization page lets the user choose a notification channel. The access token and incoming webhook URL are encrypted with `INTEGRATION_ENCRYPTION_KEY` and are never returned by the API. Disconnect revokes the Slack token and deletes the local connection; reconnect replaces it.

The worker records one rate-limit notification per sender and UTC hour. Only the process that creates that unique record sends the Slack webhook message, which prevents notification spam across workers. A missing Slack connection is recorded as a failed notification and does not interrupt email scheduling or delivery. Later connected rate-limit events can notify without a redeploy.

Routes:

- `GET /api/integrations/slack/connect` starts Slack OAuth.
- `GET /api/integrations/slack/status` returns connection metadata only.
- `GET /api/integrations/slack/callback` completes authorization.
- `POST /api/integrations/slack/disconnect` revokes and removes the integration.

### Elasticsearch indexing and search

The outbox dispatcher indexes email documents after queue publication and after delivery status changes. Documents use the email UUID as their deterministic Elasticsearch `_id`; retries overwrite that same document. Historical emails can be indexed for the current user with `POST /api/search/reindex`. Search uses a mandatory exact `userId` filter before matching recipient, subject, or body, so another user's records are not returned. Configure `ELASTICSEARCH_URL` (and optional `ELASTICSEARCH_USERNAME` / `ELASTICSEARCH_PASSWORD`) in `.env`. The local Compose Elasticsearch has security disabled for development only.

- `POST /api/search/reindex` queues a backfill for the authenticated user's records; it is idempotent and limited to 50,000 records per request.
- `GET /api/search?q=term` returns matching records for the authenticated user.

Elasticsearch is eventually consistent: database/outbox writes commit first, and the worker retries indexing failures with backoff. SMTP delivery does not wait on search indexing.
