import { Redis } from 'ioredis';

import { env } from '../config/env.js';

let client: Redis | undefined;

/** Single Redis connection of the process: sessions, limiter, one-time codes and links. */
export function redis(): Redis {
  client ??= new Redis(env().REDIS_URL, { maxRetriesPerRequest: 2 });
  return client;
}

export async function closeRedis(): Promise<void> {
  if (!client) return;
  const closing = client;
  client = undefined;
  await closing.quit();
}
