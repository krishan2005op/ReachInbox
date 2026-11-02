import { randomUUID } from 'node:crypto';

const baseUrl = (process.env.REACHINBOX_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const senderId = process.env.REACHINBOX_SENDER_ID;
const sessionCookie = process.env.REACHINBOX_SESSION_COOKIE;
const frontendOrigin = process.env.REACHINBOX_FRONTEND_ORIGIN ?? 'http://localhost:5173';
const timeoutMs = Number(process.env.REACHINBOX_SMOKE_TIMEOUT_MS ?? 90_000);

if (!senderId) {
  console.error('Set REACHINBOX_SENDER_ID to an enabled sender UUID before running this integration check.');
  process.exit(2);
}

const testId = randomUUID();
const recipient = `reachinbox-smoke-${testId}@example.test`;
const subject = `ReachInbox integration ${testId}`;
const idempotencyKey = `integration-smoke-${testId}`;

function headers(extra = {}) {
  return {
    ...(sessionCookie ? { cookie: sessionCookie } : {}),
    ...extra,
  };
}

async function request(path, init = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: headers(init.headers),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let payload;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
  if (!response.ok) {
    const message = payload?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`${init.method ?? 'GET'} ${path}: ${message}`);
  }
  return payload;
}

async function check(name, action) {
  process.stdout.write(`\n[ ] ${name} ... `);
  const result = await action();
  console.log('PASS');
  return result;
}

try {
  await check('API health and PostgreSQL readiness', async () => {
    const health = await request('/health');
    if (health?.status !== 'ok') throw new Error('Unexpected health response.');
    const readiness = await request('/health/ready');
    if (readiness?.status !== 'ready') throw new Error('Database is not ready.');
  });

  await check('Authentication, sender and email APIs', async () => {
    const auth = await request('/api/auth/me');
    if (!auth?.user?.id) throw new Error('No authenticated user was returned.');
    const senders = await request('/api/senders');
    if (!senders?.senders?.some((sender) => sender.id === senderId && sender.isEnabled)) {
      throw new Error('The configured sender is unavailable to this user. Check account and sender ID.');
    }
    const emails = await request('/api/emails?limit=1');
    if (!Array.isArray(emails?.emails)) throw new Error('Email list response is invalid.');
    const slack = await request('/api/integrations/slack/status');
    if (typeof slack?.connected !== 'boolean') throw new Error('Slack status response is invalid.');
  });

  await check('Authenticated scheduling API accepts a safe Ethereal test email', async () => {
    const response = await request('/api/schedules', {
      method: 'POST',
      headers: {
        origin: frontendOrigin,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({
        senderId,
        subject,
        body: `Automated integration check ${testId}. Ethereal captures this message; the recipient is not a real mailbox.`,
        recipients: [recipient],
        startAt: new Date(Date.now() + 3_000).toISOString(),
        delayBetweenMs: 1_000,
        hourlyLimit: 1,
      }),
    });
    if (response?.totalEmails !== 1 || !response?.campaignId) throw new Error('Schedule response did not contain the expected campaign.');
  });

  await check('Worker sends through Ethereal and persists the delivery result', async () => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const response = await request('/api/emails?limit=500');
      const email = response.emails.find((item) => item.recipient === recipient);
      if (email?.status === 'SENT') {
        if (!email.smtpPreviewUrl) throw new Error('Email is SENT but has no Ethereal preview URL.');
        console.log(`\nEthereal preview: ${email.smtpPreviewUrl}`);
        return;
      }
      if (email?.status === 'FAILED' || email?.status === 'AMBIGUOUS') {
        throw new Error(`Delivery ended in ${email.status}: ${email.failureReason ?? 'see API/worker logs'}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    throw new Error(`Delivery did not reach SENT within ${timeoutMs} ms. Check worker, Redis and SMTP logs.`);
  });

  await check('Elasticsearch indexes and returns the delivered record', async () => {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const results = await request(`/api/search?q=${encodeURIComponent(testId)}`);
      if (results.results.some((item) => item.recipient === recipient)) return;
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    throw new Error('Delivered email is not searchable yet. Check Elasticsearch and the outbox worker.');
  });

  await check('Bull Board is protected', async () => {
    const token = process.env.BULL_BOARD_TOKEN;
    const response = await fetch(`${baseUrl}/admin/queues`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    if (token && response.status !== 200) throw new Error(`Configured token did not authorize Bull Board (HTTP ${response.status}).`);
    if (!token && ![401, 503].includes(response.status)) throw new Error(`Bull Board protection returned HTTP ${response.status}.`);
  });

  console.log('\nIntegration smoke check passed for the authenticated user.');
} catch (error) {
  console.error(`\nIntegration smoke check failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exitCode = 1;
}
