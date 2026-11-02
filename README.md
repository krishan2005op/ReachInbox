# ReachInbox

Email scheduling service and dashboard. This repository is being implemented in six verified modules.

## Module 1: local foundation

### Prerequisites
- Node.js 20.19+ (Node 24 is supported)
- npm 10+
- Docker Desktop with Docker Compose

### Setup
1. Copy `.env.example` to `.env` and adjust values only if your local ports or services differ.
2. Run `npm install` from the repository root.
3. Start infrastructure with `docker compose up -d`.
4. Start both applications with `npm run dev`.
5. Open the dashboard at <http://localhost:5173>; the API health endpoint is <http://localhost:4000/health>.

The database, Redis, and Elasticsearch data use named Docker volumes. Redis enables append-only persistence for subsequent queue work. These local development credentials are not production secrets. Never commit `.env`.

Useful commands:
- `docker compose ps` — service health
- `docker compose logs -f postgres redis elasticsearch` — service logs
- `docker compose down` — stop services (retains named volumes)
- `docker compose down -v` — remove local data volumes
- `npm run build` — compile both apps
- `npm run typecheck` — check both apps
