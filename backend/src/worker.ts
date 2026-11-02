import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from './config/env.js';
import { prisma } from './infrastructure/database/prisma.js';
import { closeSenderTransports } from './infrastructure/mail/smtp-transport.js';
import { startOutboxDispatcher } from './infrastructure/queue/outbox-dispatcher.js';
import { closeEmailQueue, EMAIL_QUEUE_NAME, type EmailJobData } from './infrastructure/queue/queue.js';
import { closeSendSlotRedis } from './infrastructure/queue/send-slot.js';
import { markFinalQueueFailure, processEmailJob } from './infrastructure/queue/email-processor.js';

const connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
connection.on('error', () => console.error('Redis worker connection error'));

const worker = new Worker<EmailJobData>(EMAIL_QUEUE_NAME, processEmailJob, {
  connection,
  concurrency: env.workerConcurrency,
  lockDuration: 90_000,
  stalledInterval: 30_000,
});

const stopOutbox = startOutboxDispatcher();

worker.on('failed', (job, error) => {
  console.error(`Email job failed: ${job?.id ?? 'unknown'}`);
  void markFinalQueueFailure(job, error).catch(() => {
    console.error('Failed to persist final email job failure');
  });
});
worker.on('error', () => console.error('BullMQ worker error'));
worker.on('stalled', (jobId) => console.error(`Email job stalled: ${jobId}`));

console.log(`Email worker started with concurrency ${env.workerConcurrency}`);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; closing worker`);
  await stopOutbox();
  await worker.close();
  closeSenderTransports();
  await closeEmailQueue();
  await closeSendSlotRedis();
  await connection.quit();
  await prisma.$disconnect();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
