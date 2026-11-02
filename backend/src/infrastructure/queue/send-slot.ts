import IORedis from 'ioredis';
import { env } from '../../config/env.js';

const redis = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
redis.on('error', () => console.error('Redis send coordinator connection error'));

const RESERVE_SLOT_SCRIPT = `
local now = tonumber(ARGV[1])
local minDelay = tonumber(ARGV[2])
local senderLimit = tonumber(ARGV[3])
local campaignLimit = tonumber(ARGV[4])
local nextHour = tonumber(ARGV[5])
local currentHour = math.floor(now / 3600000) * 3600000
local reservationHour = redis.call('GET', KEYS[4])
local nextSendAt = tonumber(redis.call('GET', KEYS[1]) or '0')

if nextSendAt > now then
  return {0, nextSendAt, 'spacing'}
end

if not reservationHour or tonumber(reservationHour) ~= currentHour then
  local senderCount = tonumber(redis.call('GET', KEYS[2]) or '0')
  local campaignCount = tonumber(redis.call('GET', KEYS[3]) or '0')
  if senderCount >= senderLimit or campaignCount >= campaignLimit then
    return {0, nextHour, 'hourly'}
  end

  senderCount = redis.call('INCR', KEYS[2])
  campaignCount = redis.call('INCR', KEYS[3])
  redis.call('PEXPIRE', KEYS[2], 90000000)
  redis.call('PEXPIRE', KEYS[3], 90000000)
  redis.call('SET', KEYS[4], currentHour, 'PX', 90000000)
end

redis.call('SET', KEYS[1], now + minDelay, 'PX', 86400000)
return {1, now, 'allowed'}
`;

export type SendSlot =
  | { allowed: true; at: number }
  | { allowed: false; at: number; reason: 'spacing' | 'hourly' };

export async function reserveSendSlot(input: {
  senderId: string;
  campaignId: string;
  emailId: string;
  campaignLimit: number;
  delayMs: number;
}): Promise<SendSlot> {
  const now = Date.now();
  const hourStart = Math.floor(now / 3_600_000) * 3_600_000;
  const nextHour = hourStart + 3_600_000;
  const senderWindow = `${input.senderId}:${hourStart}`;
  const campaignWindow = `${input.campaignId}:${hourStart}`;
  const result = await redis.eval(
    RESERVE_SLOT_SCRIPT,
    4,
    `reachinbox:send-next:${input.senderId}`,
    `reachinbox:rate:sender:${senderWindow}`,
    `reachinbox:rate:campaign:${campaignWindow}`,
    `reachinbox:admitted:${input.emailId}`,
    now,
    Math.max(env.minimumSendDelayMs, input.delayMs),
    env.maxEmailsPerHourPerSender,
    Math.min(input.campaignLimit, env.maxEmailsPerHourPerSender),
    nextHour,
  ) as [number | string, number | string, string];

  const [allowed, at, reason] = result;
  if (Number(allowed) === 1) return { allowed: true, at: Number(at) };
  return { allowed: false, at: Number(at), reason: reason as 'spacing' | 'hourly' };
}

export async function closeSendSlotRedis() {
  await redis.quit();
}
