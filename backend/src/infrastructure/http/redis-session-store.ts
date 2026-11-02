import session from 'express-session';
import IORedis from 'ioredis';
import { env } from '../../config/env.js';

const redis = new IORedis(env.redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
redis.on('error', () => console.error('Redis session store connection error'));
void redis.connect().catch(() => console.error('Redis session store could not connect'));

export class RedisSessionStore extends session.Store {
  private readonly prefix = 'reachinbox:session:';

  get(sid: string, callback: (error: unknown, session?: session.SessionData | null) => void) {
    void redis.get(`${this.prefix}${sid}`).then((stored) => {
      callback(null, stored ? JSON.parse(stored) as session.SessionData : null);
    }).catch(callback);
  }

  set(sid: string, value: session.SessionData, callback?: (error?: unknown) => void) {
    const expiry = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    const ttlSeconds = Math.max(1, Math.ceil((expiry - Date.now()) / 1000));
    void redis.set(`${this.prefix}${sid}`, JSON.stringify(value), 'EX', ttlSeconds)
      .then(() => callback?.()).catch((error) => callback?.(error));
  }

  destroy(sid: string, callback?: (error?: unknown) => void) {
    void redis.del(`${this.prefix}${sid}`).then(() => callback?.()).catch((error) => callback?.(error));
  }

  touch(sid: string, value: session.SessionData, callback?: () => void) {
    const expiry = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    const ttlSeconds = Math.max(1, Math.ceil((expiry - Date.now()) / 1000));
    void redis.expire(`${this.prefix}${sid}`, ttlSeconds).then(() => callback?.()).catch(() => callback?.());
  }
}

export async function closeRedisSessionStore() {
  await redis.quit();
}
