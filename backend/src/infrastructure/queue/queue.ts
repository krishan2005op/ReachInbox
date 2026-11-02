import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../config/env.js';

export const EMAIL_QUEUE_NAME = 'reachinbox-email-delivery';

export interface EmailJobData {
  emailId: string;
}

const connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
connection.on('error', () => console.error('Redis queue connection error'));

export const emailQueue = new Queue<EmailJobData>(EMAIL_QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { count: 1_000 },
    removeOnFail: { count: 5_000 },
  },
});

export async function closeEmailQueue() {
  await emailQueue.close();
  await connection.quit();
}
