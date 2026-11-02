import type { OutboxEvent } from '../../../generated/prisma-client/index.js';
import { env } from '../../config/env.js';
import { prisma } from '../database/prisma.js';
import { emailQueue } from './queue.js';
import { emailIndexService } from '../../application/search/email-index.service.js';

async function claimOutboxBatch(): Promise<OutboxEvent[]> {
  const now = new Date();
  const staleLock = new Date(now.getTime() - 60_000);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "OutboxEvent"
      WHERE ("status" = 'PENDING' AND "availableAt" <= ${now})
         OR ("status" = 'PROCESSING' AND "lockedAt" <= ${staleLock})
      ORDER BY "availableAt" ASC, "createdAt" ASC
      LIMIT ${env.outboxBatchSize}
      FOR UPDATE SKIP LOCKED
    `;
    if (rows.length === 0) return [];

    const ids = rows.map((row) => row.id);
    await tx.outboxEvent.updateMany({
      where: { id: { in: ids } },
      data: { status: 'PROCESSING', lockedAt: now, attempts: { increment: 1 } },
    });
    return tx.outboxEvent.findMany({ where: { id: { in: ids } } });
  });
}

async function markOutboxFailure(event: OutboxEvent, error: unknown) {
  const waitMs = Math.min(60_000, 1_000 * 2 ** Math.min(event.attempts, 6));
  const message = error instanceof Error ? error.message.slice(0, 1_000) : 'Queue dispatch failed';
  await prisma.outboxEvent.update({
    where: { id: event.id },
    data: {
      status: 'PENDING',
      lockedAt: null,
      availableAt: new Date(Date.now() + waitMs),
      lastError: message,
    },
  });
}

async function publish(event: OutboxEvent) {
  const payload = event.payload as { emailId?: unknown };
  if (event.eventType === 'email.index' && typeof payload.emailId === 'string') {
    await emailIndexService.index(payload.emailId);
    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { status: 'PUBLISHED', lockedAt: null, publishedAt: new Date(), lastError: null },
    });
    return;
  }
  if (event.eventType !== 'email.schedule' || typeof payload.emailId !== 'string') {
    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { status: 'FAILED', lockedAt: null, lastError: 'Unsupported outbox event' },
    });
    return;
  }

  const email = await prisma.email.findUnique({
    where: { id: payload.emailId },
    select: { id: true, userId: true, scheduledAt: true, status: true },
  });
  if (!email) {
    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { status: 'FAILED', lockedAt: null, lastError: 'Scheduled email no longer exists' },
    });
    return;
  }

  const jobId = `email-${email.id}`;
  await emailQueue.add('deliver-email', { emailId: email.id }, {
    jobId,
    delay: Math.max(0, email.scheduledAt.getTime() - Date.now()),
  });

  await prisma.$transaction([
    prisma.outboxEvent.update({
      where: { id: event.id },
      data: { status: 'PUBLISHED', lockedAt: null, publishedAt: new Date(), lastError: null },
    }),
    prisma.email.updateMany({
      where: { id: email.id, status: 'SCHEDULED' },
      data: { status: 'QUEUED', queueJobId: jobId },
    }),
    prisma.outboxEvent.createMany({
      data: [{
        userId: email.userId,
        aggregateId: email.id,
        eventType: 'email.index',
        dedupeKey: `email:${email.id}:index:queued`,
        payload: { emailId: email.id },
      }],
      skipDuplicates: true,
    }),
  ]);
}

let timer: NodeJS.Timeout | undefined;
let inFlight: Promise<void> | undefined;

export function startOutboxDispatcher() {
  const tick = () => {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const events = await claimOutboxBatch();
        for (const event of events) {
          try {
            await publish(event);
          } catch (error) {
            console.error('Outbox publish failed; event will be retried');
            await markOutboxFailure(event, error);
          }
        }
      } catch {
        console.error('Outbox poll failed; dispatcher will retry');
      }
    })().finally(() => { inFlight = undefined; });
    return inFlight;
  };

  void tick();
  timer = setInterval(() => void tick(), env.outboxPollIntervalMs);
  timer.unref();
  return async () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    await inFlight;
  };
}
