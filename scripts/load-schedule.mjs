import { randomUUID } from 'node:crypto';

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const value = process.argv[index];
  if (value === '--confirm') args.set('confirm', 'true');
  else if (value?.startsWith('--')) args.set(value.slice(2), process.argv[++index]);
}

const baseUrl = (process.env.REACHINBOX_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const senderId = args.get('sender-id') ?? process.env.REACHINBOX_SENDER_ID;
const count = Number(args.get('count') ?? process.env.REACHINBOX_LOAD_COUNT ?? 1_000);
const batchSize = Number(args.get('batch-size') ?? 100);
const startInMinutes = Number(args.get('start-in-minutes') ?? 10_080);
const hourlyLimit = Number(args.get('hourly-limit') ?? 100);
const delayBetweenMs = Number(args.get('delay-ms') ?? 2_000);
const runId = (args.get('run-id') ?? randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
const sessionCookie = process.env.REACHINBOX_SESSION_COOKIE;
const frontendOrigin = process.env.REACHINBOX_FRONTEND_ORIGIN ?? 'http://localhost:5173';

if (args.get('confirm') !== 'true') {
  console.error('This creates persistent scheduled email records and BullMQ jobs. Run against a disposable test database only.');
  console.error('Re-run with --confirm after reviewing README.md#load-test.');
  process.exit(2);
}
if (!senderId) {
  console.error('Set REACHINBOX_SENDER_ID or pass --sender-id with an enabled sender UUID.');
  process.exit(2);
}
if (!Number.isInteger(count) || count < 1 || count > 10_000) throw new Error('--count must be between 1 and 10000.');
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 250) throw new Error('--batch-size must be between 1 and 250.');
if (!Number.isInteger(startInMinutes) || startInMinutes < 10) throw new Error('--start-in-minutes must be at least 10 to avoid starting delivery during the run.');
if (!Number.isInteger(hourlyLimit) || hourlyLimit < 1) throw new Error('--hourly-limit must be positive.');
if (!Number.isInteger(delayBetweenMs) || delayBetweenMs < 1) throw new Error('--delay-ms must be positive.');

const headers = {
  ...(sessionCookie ? { cookie: sessionCookie } : {}),
  origin: frontendOrigin,
  'content-type': 'application/json',
};
const health = await fetch(`${baseUrl}/health/ready`, { headers, signal: AbortSignal.timeout(10_000) });
if (!health.ok) throw new Error(`API/database readiness check failed (HTTP ${health.status}).`);

const startAt = new Date(Date.now() + startInMinutes * 60_000).toISOString();
const latencies = [];
let scheduled = 0;
let reused = 0;
const started = Date.now();

console.log(`Load run ${runId}: scheduling ${count} future email jobs in batches of ${batchSize}.`);
console.log(`They are scheduled for ${startAt}; this run does not wait for or send them.`);

for (let offset = 0; offset < count; offset += batchSize) {
  const batchNumber = Math.floor(offset / batchSize);
  const size = Math.min(batchSize, count - offset);
  const recipients = Array.from({ length: size }, (_unused, index) =>
    `load-${runId}-${String(offset + index + 1).padStart(5, '0')}@example.test`,
  );
  const requestStarted = Date.now();
  const response = await fetch(`${baseUrl}/api/schedules`, {
    method: 'POST',
    headers: { ...headers, 'idempotency-key': `load-${runId}-${batchNumber}` },
    body: JSON.stringify({
      senderId,
      subject: `ReachInbox load run ${runId} batch ${batchNumber + 1}`,
      body: `Synthetic scheduled-load test. Run ID: ${runId}. These recipients use the reserved example.test domain.`,
      recipients,
      startAt,
      delayBetweenMs,
      hourlyLimit,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  latencies.push(Date.now() - requestStarted);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Batch ${batchNumber + 1} failed (HTTP ${response.status}): ${payload?.error?.message ?? 'request failed'}`);
  scheduled += payload.totalEmails ?? 0;
  if (payload.reused) reused += 1;
  console.log(`Batch ${batchNumber + 1}: ${payload.totalEmails} email(s), campaign ${payload.campaignId}${payload.reused ? ' (idempotent replay)' : ''}`);
}

latencies.sort((a, b) => a - b);
const percentile = (fraction) => latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * fraction) - 1)] ?? 0;
console.log('\nLoad scheduling run completed.');
console.log(JSON.stringify({
  runId,
  requestedEmails: count,
  acceptedEmails: scheduled,
  reusedBatches: reused,
  batchCount: latencies.length,
  elapsedMs: Date.now() - started,
  requestLatencyMs: { p50: percentile(0.5), p95: percentile(0.95), max: latencies.at(-1) ?? 0 },
  scheduledFor: startAt,
}, null, 2));
