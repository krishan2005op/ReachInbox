import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotEnv } from 'dotenv';

const cwd = process.cwd();
const parent = resolve(cwd, '..');
const repositoryRoot = existsSync(resolve(cwd, 'backend', 'package.json'))
  ? cwd
  : existsSync(resolve(parent, 'backend', 'package.json'))
    ? parent
    : cwd;
loadDotEnv({ path: resolve(repositoryRoot, '.env') });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function integer(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: integer('PORT', 4000),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: required('DATABASE_URL'),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  integrationEncryptionKey: process.env.INTEGRATION_ENCRYPTION_KEY ?? '',
  devUserEmail: process.env.DEV_USER_EMAIL ?? 'developer@localhost',
  workerConcurrency: integer('WORKER_CONCURRENCY', 5),
  minimumSendDelayMs: integer('MIN_EMAIL_DELAY_MS', 2_000),
  maxEmailsPerHourPerSender: integer('MAX_EMAILS_PER_HOUR_PER_SENDER', 200),
  outboxPollIntervalMs: integer('OUTBOX_POLL_INTERVAL_MS', 1_000),
  outboxBatchSize: integer('OUTBOX_BATCH_SIZE', 100),
  smtpConnectionTimeoutMs: integer('SMTP_CONNECTION_TIMEOUT_MS', 30_000),
  bullBoardToken: process.env.BULL_BOARD_TOKEN ?? '',
  allowedSmtpHosts: (process.env.ALLOWED_SMTP_HOSTS ?? 'smtp.ethereal.email')
    .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean),
};
