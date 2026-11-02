import { env } from './config/env.js';
import { createApp } from './app.js';
import { closeEmailQueue } from './infrastructure/queue/queue.js';
import { closeRedisSessionStore } from './infrastructure/http/redis-session-store.js';

const app = createApp(env.frontendOrigin);
const server = app.listen(env.port, () => {
  console.log(`ReachInbox API listening on http://localhost:${env.port}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received; closing API and database connection`);
  server.close(async () => {
    const { prisma } = await import('./infrastructure/database/prisma.js');
    await closeEmailQueue();
      await closeRedisSessionStore();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
