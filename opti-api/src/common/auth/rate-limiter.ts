import { AppError } from '../errors/app-error.js';
import { redis } from '../redis.js';

export const ATTEMPT_LIMIT = 5;
export const ATTEMPT_WINDOW_SECONDS = 15 * 60;

const key = (scope: string, subject: string): string => `opti:limit:${scope}:${subject}`;

/**
 * Counts one attempt for each subject (IP, account) and refuses beyond the limit (5 unless
 * told otherwise) per 15 minutes with TOO_MANY_ATTEMPTS; the error handler turns
 * retryAfterSeconds into the Retry-After header.
 */
export async function consumeAttempt(
  scope: string,
  subjects: string[],
  limit = ATTEMPT_LIMIT,
): Promise<void> {
  let retryAfter = 0;
  for (const subject of subjects) {
    const name = key(scope, subject);
    const count = await redis().incr(name);
    if (count === 1) await redis().expire(name, ATTEMPT_WINDOW_SECONDS);
    if (count > limit) retryAfter = Math.max(retryAfter, await redis().ttl(name), 1);
  }
  if (retryAfter > 0)
    throw new AppError('TOO_MANY_ATTEMPTS', 429, 'Too many attempts', {
      retryAfterSeconds: retryAfter,
    });
}

/** A success clears the count of the account; the count of the IP runs to its end. */
export async function clearAttempts(scope: string, subject: string): Promise<void> {
  await redis().del(key(scope, subject));
}
