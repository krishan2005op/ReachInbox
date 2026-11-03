# ReachInbox email scheduler

This is a small email scheduler with a web dashboard. A user can choose a sender, upload a list of addresses, write a message, and schedule it for later. The API stores the campaign in PostgreSQL and uses BullMQ with Redis to hold the scheduled work. The worker sends through Ethereal, so messages can be inspected there but are not delivered to real inboxes.

## What is included

### Backend

- TypeScript API built with Express, with PostgreSQL access through Prisma.
- Scheduling endpoint that stores campaign, email, and outbox records together.
- BullMQ delayed jobs with deterministic IDs and Redis persistence. There is no cron scheduler.
- A separate worker process with configurable concurrency, minimum spacing between sends, and Redis-backed hourly limits per sender.
- Jobs that hit the hourly limit are moved to a later UTC hour instead of being discarded.
- Ethereal SMTP senders, with SMTP credentials encrypted before they are saved.
- Email outcomes for sent, failed, and ambiguous SMTP results. The app does not promise exactly-once delivery because an SMTP timeout can leave the result unclear.
- Google sign-in with Redis-backed HTTP-only sessions, protected user routes, and logout.
- Slack connect and disconnect. When a sender reaches its limit, the app can send a real Slack notification and deduplicates it per sender and UTC hour.
- Elasticsearch indexing and search scoped to the signed-in user.
- Bull Board at `/admin/queues`, protected with a token.

### Frontend

- React, TypeScript, and Tailwind dashboard.
- Google sign-in, user profile, and logout.
- Compose form for subject, message, sender, start time, send delay, and hourly limit.
- CSV and text lead upload with address parsing.
- Separate scheduled and sent email views, search, loading and error messages, and empty states.

### Local services and scripts

- Docker Compose starts PostgreSQL, Redis, and Elasticsearch for local development.
- `npm run test:integration` runs a small delivery-and-search check using Ethereal.
- `npm run test:load:schedule` creates future scheduled jobs to exercise the scheduling API. Use only a disposable database for that test.

## Architecture

```mermaid
flowchart LR
    User[User] --> UI[React dashboard<br/>Vercel or local Vite]
    UI -->|API requests| API[Express API<br/>Google OAuth and sessions]
    API -->|Save campaign, emails, outbox| DB[(PostgreSQL)]
    API <-->|Sessions and queue dashboard| Redis[(Redis<br/>BullMQ and persistence)]
    Worker[Worker process<br/>outbox dispatcher and email worker] -->|Claim outbox events| DB
    Worker -->|Publish delayed jobs| Redis
    Redis -->|Due jobs| Worker
    Worker -->|Send with Nodemailer| SMTP[Ethereal SMTP]
    Worker -->|Update delivery state| DB
    API -->|User-scoped search| ES[(Elasticsearch)]
    Worker -->|Index email records| ES
    API -->|OAuth connection| Slack[Slack]
    Worker -->|Rate-limit notification| Slack
```

For the hosted demo, Vercel serves the dashboard and forwards `/api/*` requests to the HTTPS API. AWS runs the API, worker, PostgreSQL, and Redis on the app instance; Elasticsearch runs on a separate instance and is reachable through the private network. Caddy handles HTTPS for the API hostname. The database, Redis, and Elasticsearch ports should stay private.

## Hosted demo

- Dashboard: <https://reachinbox-one-silk.vercel.app>
- API health: <https://reachinbox-demo-krishan.duckdns.org/health>
- Database readiness: <https://reachinbox-demo-krishan.duckdns.org/health/ready>

Email sending in this demo uses Ethereal. The messages can be previewed in Ethereal but are not delivered to recipients' real inboxes.

### Scheduling, persistence, and idempotency

`POST /api/schedules` commits a campaign, its emails, and one outbox event per email in one PostgreSQL transaction. The dispatcher publishes unpublished outbox events to BullMQ using a deterministic job ID, then records publication. If it crashes after Redis accepts a job but before PostgreSQL records publication, retrying uses the same job ID. The application does not copy every scheduled database row into Redis on startup.

BullMQ delayed jobs are persisted in Redis with AOF enabled in Compose. PostgreSQL remains the source of truth for email state. After a restart, Redis restores delayed jobs and the outbox dispatcher retries pending publications. Unique database constraints and idempotency keys prevent duplicate campaigns and recipients. SMTP itself cannot guarantee exactly-once delivery; an uncertain submission is marked `AMBIGUOUS` and is not automatically resent.

### Concurrency, spacing, and hourly limits

`WORKER_CONCURRENCY` controls parallel processing within each worker process. `MIN_EMAIL_DELAY_MS` uses an atomic Redis operation keyed per sender, so spacing is coordinated across workers and API instances. The campaign hourly limit is capped by `MAX_EMAILS_PER_HOUR_PER_SENDER`; an atomic Redis UTC-hour counter coordinates the cap across instances. Once full, jobs are rescheduled for the next available hour and are not discarded. At 1,000 or more jobs scheduled together, PostgreSQL stores each record/outbox event, the dispatcher publishes jobs in bounded batches, and Redis keeps the due time for each BullMQ job. The sender spacing and hourly cap govern delivery throughput.

### SMTP ambiguity

Ethereal captures messages for inspection and does not deliver them to real recipients. `SENT` means the SMTP server accepted the message. If the process loses the SMTP response after submission, the outcome is ambiguous; the system records `AMBIGUOUS` to avoid an unsafe automatic resend. This is at-most-once retry behavior for uncertain submissions, not an exactly-once guarantee.

## Requirements

- Node.js 20.19+ (Node 24 supported) and npm 10+.
- Docker Desktop with Docker Compose v2.
- A Google OAuth web client for real sign-in.
- An Ethereal test SMTP account for sending previewable messages.
- A Slack app if you want to test Slack notifications.
- Elasticsearch runs in Compose for local development.

## Local setup

1. Clone the repository and run the commands from its root folder.
2. Create a `.env` file in the repository root. It is used by Docker Compose and the running API/worker. This checkout also ignores `.env.example`, as requested by the repository owner, so use the variable list below when making your own file. Never commit either file or put secrets in the frontend.
3. Put the local database URL in the root `.env`:

   ```env
   DATABASE_URL=postgresql://reachinbox:reachinbox_dev@localhost:5432/reachinbox_core?schema=public
   ```

   Prisma commands run from the backend workspace, so also create `backend/.env` with the same `DATABASE_URL`. Keep the two values in sync if you change the local database credentials. Both `.env` files are ignored by Git.

4. Generate the values used to protect saved integration credentials and Bull Board:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Use one generated 64-character hex value for `INTEGRATION_ENCRYPTION_KEY`, and use a different random value for `BULL_BOARD_TOKEN`. Production also needs its own `SESSION_SECRET` of at least 32 characters. Keep these values private and back them up safely. If the encryption key is lost, saved SMTP and Slack credentials can no longer be decrypted.

5. Install packages, start the local services, generate Prisma Client, and apply the checked-in migrations:

   ```powershell
   npm ci
   docker compose up -d
   npm run db:generate --workspace backend
   npm exec --workspace backend -- prisma migrate deploy
   ```

   If the migration command says `DATABASE_URL` is missing, check `backend/.env`; Prisma must be able to read it from that workspace. Don’t point this checkout at a database with an unknown migration history.

6. Start the API, worker, and frontend:

   ```powershell
   npm run dev
   ```

7. Open <http://localhost:5173>. API health is <http://localhost:4000/health>; database readiness is <http://localhost:4000/health/ready>.

Run API and worker separately when needed:

```powershell
npm run dev:backend
npm run dev:worker
npm run dev:frontend
```

## Environment variables

Create `.env` at the repository root. Values marked optional use the documented defaults when unset. Do not copy secrets into source code, screenshots, logs, or Git.

| Variable | Required | Default / purpose |
| --- | --- | --- |
| `NODE_ENV` | No | `development`; use `production` to require Google session auth and secure cookies. |
| `PORT` | No | `4000`, API listen port. |
| `FRONTEND_ORIGIN` | No | `http://localhost:5173`, CORS and OAuth return target. |
| `DATABASE_URL` | Yes | Prisma PostgreSQL URL; local example is shown above. |
| `POSTGRES_USER` | No | Compose-only local default `reachinbox`; must match the PostgreSQL URL. |
| `POSTGRES_PASSWORD` | No | Compose-only local development default `reachinbox_dev`; choose a private value outside local development. |
| `POSTGRES_DB` | No | Compose-only local default `reachinbox_core`; must match the PostgreSQL URL. |
| `POSTGRES_HOST_PORT` | No | Compose host port `5432`; change to run an isolated second stack. |
| `REDIS_HOST_PORT` | No | Compose host port `6379`; change to run an isolated second stack. |
| `ELASTICSEARCH_HOST_PORT` | No | Compose host port `9200`; change to run an isolated second stack. |
| `REDIS_URL` | No | `redis://localhost:6379`, BullMQ and session store. |
| `ELASTICSEARCH_URL` | No | `http://localhost:9200`. |
| `ELASTICSEARCH_USERNAME` / `ELASTICSEARCH_PASSWORD` | No | Elasticsearch basic authentication when enabled. |
| `INTEGRATION_ENCRYPTION_KEY` | For sender/Slack storage | 32-byte key encoded as 64 hex characters. |
| `BULL_BOARD_TOKEN` | Recommended | Token protecting `/admin/queues`; route returns 503 if unset. |
| `WORKER_CONCURRENCY` | No | `5`, concurrent jobs per worker process. |
| `MIN_EMAIL_DELAY_MS` | No | `2000`, minimum spacing per sender across workers. |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | No | `200`, hard cap for each campaign's per-sender hourly limit. |
| `OUTBOX_POLL_INTERVAL_MS` | No | `1000`, outbox polling interval. |
| `OUTBOX_BATCH_SIZE` | No | `100`, maximum events claimed per dispatch batch. |
| `SMTP_CONNECTION_TIMEOUT_MS` | No | `30000`, SMTP connection/greeting/socket timeout. |
| `DEV_USER_EMAIL` | No | `developer@localhost`, local development identity. |
| `ALLOWED_SMTP_HOSTS` | No | `smtp.ethereal.email`, comma-separated SMTP host allowlist. |
| `SESSION_SECRET` | Production | Must be at least 32 characters in production. Development has a local-only fallback. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | For Google OAuth | Google Cloud OAuth web application credentials. |
| `GOOGLE_REDIRECT_URI` | No | `http://localhost:4000/api/auth/google/callback`. |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` | For Slack OAuth | Slack app credentials. |
| `SLACK_REDIRECT_URI` | No | `http://localhost:4000/api/integrations/slack/callback`. |

## External integrations

### Google OAuth

In Google Cloud Console create an OAuth client with application type **Web application**. For local development, add `http://localhost:4000/api/auth/google/callback` as an authorized redirect URI. For the hosted demo, the redirect URI is `https://reachinbox-one-silk.vercel.app/api/auth/google/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server's `.env`; set `GOOGLE_REDIRECT_URI` to the callback for the environment you are running. The API validates OAuth state and keeps the session in Redis behind an HTTP-only cookie. `GET /api/auth/me` returns public profile fields, and `POST /api/auth/logout` ends the session. Local `NODE_ENV=development` also provides the configured developer identity for local API testing.

### Ethereal SMTP sender

Create a test account at [Ethereal Email](https://ethereal.email/). In the dashboard, use **Compose → Add sender** and enter the Ethereal account's email, exact SMTP **Username**, and exact SMTP **Password**. Host and port are `smtp.ethereal.email:587` using STARTTLS. Sender creation verifies SMTP connectivity and stores the password encrypted. Use a separate sender per account to test multiple senders. Messages appear in the Ethereal mailbox/preview and are not sent to real recipients.

### Slack OAuth and notifications

Create a Slack app and add `http://localhost:4000/api/integrations/slack/callback` for local development. For the hosted demo, add `https://reachinbox-one-silk.vercel.app/api/integrations/slack/callback`. Configure the `chat:write` and `incoming-webhook` scopes, install the app to a test workspace, set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` in the server's `.env`, and connect from the dashboard profile menu. The app stores the connection credentials encrypted and lets the user disconnect or reconnect. When a sender reaches its hourly limit, Slack receives one notification per sender and UTC hour. If Slack is not connected, email delivery continues without a notification.

## API overview

Authenticated user context is required for application endpoints. Development mode has a local developer identity; production requires a Google OAuth session.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API process health. |
| `GET` | `/health/ready` | PostgreSQL readiness. |
| `GET` | `/api/auth/google` | Begin Google OAuth. |
| `GET` | `/api/auth/me` | Current public user profile. |
| `POST` | `/api/auth/logout` | Destroy session. |
| `GET`, `POST` | `/api/senders` | List or verify and store an Ethereal sender. |
| `POST` | `/api/schedules` | Create a campaign; send `Idempotency-Key`. |
| `GET` | `/api/emails?status=SENT&limit=100` | List current user's email records. |
| `GET` | `/api/search?q=phrase` | Search current user's indexed emails (2–200 characters). |
| `POST` | `/api/search/reindex` | Queue a deduplicated current-user index backfill (up to 50,000 records). |
| `GET` | `/api/integrations/slack/connect` | Begin Slack OAuth. |
| `GET` | `/api/integrations/slack/status` | Read connection metadata. |
| `POST` | `/api/integrations/slack/disconnect` | Revoke and remove Slack connection. |
| `GET` | `/admin/queues` | Bull Board; Bearer token or Basic username `reachinbox`, password token. |

Example schedule request (replace the sender ID and future timestamp):

```powershell
$body = @{
  senderId = 'SENDER_UUID'
  subject = 'ReachInbox test'
  body = 'Captured by Ethereal for testing.'
  recipients = @('recipient@example.test')
  startAt = (Get-Date).ToUniversalTime().AddMinutes(2).ToString('o')
  delayBetweenMs = 2000
  hourlyLimit = 100
} | ConvertTo-Json

Invoke-RestMethod -Uri http://localhost:4000/api/schedules -Method Post `
  -ContentType 'application/json' -Headers @{ 'Idempotency-Key' = 'my-demo-campaign-001' } -Body $body
```

## Queue and data inspection

Open `http://localhost:4000/admin/queues` and enter username `reachinbox` plus the value of `BULL_BOARD_TOKEN` when the browser asks for credentials. Queue states include waiting, delayed, active, completed, and failed. Do not expose this dashboard publicly without authentication and network controls.

PowerShell database inspection:

```powershell
docker compose exec -T postgres psql -U reachinbox -d reachinbox_core -c 'SELECT status,count(*) FROM public."Email" GROUP BY status ORDER BY status;'
docker compose exec -T postgres psql -U reachinbox -d reachinbox_core -c 'SELECT status,count(*) FROM public."OutboxEvent" GROUP BY status ORDER BY status;'
```

Inspect Redis availability and AOF setting:

```powershell
docker compose exec redis redis-cli PING
docker compose exec redis redis-cli INFO persistence
```

Compose named volumes retain PostgreSQL, Redis, and Elasticsearch data across normal restarts. `docker compose down -v` deletes those volumes and all local test data; use only when you intentionally want a clean local environment.

## Testing and verification

### Build and static checks

```powershell
npm run typecheck
npm run build
```

### Integration smoke test

This test creates one synthetic email, sends it through the actual worker to Ethereal, waits for a `SENT` database record and an Elasticsearch search result, checks Slack status, and checks Bull Board authentication. It does **not** deliver to a real mailbox. Use an enabled Ethereal sender owned by the active local user.

```powershell
$env:REACHINBOX_SENDER_ID = 'SENDER_UUID'
# Optional for Google-authenticated/production mode; use the session cookie from your own browser session.
# $env:REACHINBOX_SESSION_COOKIE = 'reachinbox.sid=YOUR_SESSION_COOKIE'
npm run test:integration
Remove-Item Env:REACHINBOX_SENDER_ID
Remove-Item Env:REACHINBOX_SESSION_COOKIE -ErrorAction SilentlyContinue
```

Expected: each check prints `PASS`, then the script prints an Ethereal preview URL and reports the email is searchable. For `BULL_BOARD_TOKEN` verification, set that environment variable in the PowerShell session before running; the token is not printed by the script. If a check fails, inspect `npm run dev` API/worker output and `docker compose logs postgres redis elasticsearch`.

### Scheduling load test

The load script creates up to 10,000 persistent database email records/outbox events and future BullMQ delayed jobs in batches. It reports accepted job count and request p50/p95 latency. It does not wait for or send the messages. The default due time is seven days in the future, but jobs will eventually become eligible. Run this only against a **disposable local test database and Redis volume**, never production or a database with data you need.

For isolation from your normal local data, open a dedicated PowerShell window and start a second Compose project on alternate host ports:

```powershell
$env:POSTGRES_HOST_PORT = '55432'
$env:REDIS_HOST_PORT = '56379'
$env:ELASTICSEARCH_HOST_PORT = '59200'
docker compose -p reachinbox-loadtest up -d
$env:DATABASE_URL = 'postgresql://reachinbox:reachinbox_dev@localhost:55432/reachinbox_core?schema=public'
$env:REDIS_URL = 'redis://localhost:56379'
$env:ELASTICSEARCH_URL = 'http://localhost:59200'
$env:PORT = '4400'
npm run db:generate --workspace backend
npm run db:migrate --workspace backend
```

Stop any current `npm run dev` processes so the ports are free. In one PowerShell window, keep the service environment overrides set and start the isolated API, worker, and frontend:

```powershell
$env:DATABASE_URL = 'postgresql://reachinbox:reachinbox_dev@localhost:55432/reachinbox_core?schema=public'
$env:REDIS_URL = 'redis://localhost:56379'
$env:ELASTICSEARCH_URL = 'http://localhost:59200'
$env:PORT = '4000'
npm run dev
```

Open `http://localhost:4000/health/ready` to confirm API/database readiness, then use the dashboard at `http://localhost:5173`. Add an Ethereal sender to the isolated developer account through the dashboard and note its UUID. In a second PowerShell window, set `REACHINBOX_SENDER_ID` and run the load command below against `http://localhost:4000`. The test also requires `INTEGRATION_ENCRYPTION_KEY` from your local `.env`; the backend loads it without printing it. When finished, stop the app and remove only the isolated stack:

```powershell
docker compose -p reachinbox-loadtest down -v
```

This deletes the isolated test stack's volumes, not the regular `reachinbox` project volumes.

```powershell
$env:REACHINBOX_SENDER_ID = 'SENDER_UUID'
npm run test:load:schedule -- --confirm --count 1000 --batch-size 100 --start-in-minutes 10080 --hourly-limit 100
```

Expected: ten batches are accepted for 1,000 records and the final JSON reports `acceptedEmails: 1000`. Save the printed `runId`. Re-run with the same `--run-id` to check idempotent replay without creating another set of campaigns. Inspect records/outbox counts using the SQL commands above and delayed jobs in Bull Board. To discard this disposable test environment after the load test, stop the app and explicitly remove its volumes with `docker compose down -v`; this deletes **all** local database, queue, and search data.

### Restart recovery

On a disposable environment, schedule an email at least two minutes in the future. Confirm it appears as delayed in Bull Board. Stop API and worker with Ctrl+C, restart them using `npm run dev`, and confirm the same scheduled email remains and later reaches `SENT` in PostgreSQL/Ethereal. The expected behavior is continuation from persisted Redis/PostgreSQL state, not recreation from scratch. Avoid testing this with load-test jobs unless you want them to eventually send to Ethereal.

### Rate-limit, concurrency, and Slack test

For a controlled integration test, set a low `MAX_EMAILS_PER_HOUR_PER_SENDER` and `WORKER_CONCURRENCY` in `.env`, restart the worker, connect Slack, and schedule multiple test recipients for one sender at the same time with a small campaign hourly limit. Verify the first allowed messages progress, remaining jobs become delayed for the next UTC-hour window, and Slack receives one notification for that sender/hour. Use a disposable local environment: queued jobs and UTC-hour Redis counters persist. Restore your normal configuration afterwards. For concurrency behavior, compare `WORKER_CONCURRENCY` with active jobs in Bull Board; Redis sender spacing still applies across parallel jobs.

### Search and frontend checks

Sign in at <http://localhost:5173>, switch between **Scheduled** and **Sent**, and search for a recipient or subject. Search supports a prefix on the last word, so `Deployin` should find a subject containing `Deploying`. Results are limited to the signed-in user. Open a row, then use **Compose** to upload a `.csv` or `.txt` lead list. Verify the Ethereal preview link opens the captured message. You can check empty states with a new local user; for an error state, temporarily stop a local dependency and restore it after the check.

## GitHub submission checklist

- [ ] Run `npm run typecheck`, `npm run build`, integration smoke test, and (on disposable volumes) scheduling load test.
- [ ] Verify Google OAuth, Ethereal send, Slack notification, Elasticsearch results, restart recovery, and user isolation with configured accounts.
- [ ] Confirm `.env` and all credentials are untracked. `.env.example` is ignored by this checkout per repository owner instruction; this README documents the variables required for setup.
- [ ] Review `git status` and commit only intended project files.
- [ ] Create a **private** GitHub repository, push only with the owner's approval, and grant access to `Mitrajit` and `Yadav036`.

No repository is pushed or made public by these instructions.
