import { createHash, randomBytes } from 'node:crypto';

import { AppError } from '../errors/app-error.js';
import { redis } from '../redis.js';
import { type AccessClaims } from './tokens.js';

export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const tokenKey = (token: string): string => `opti:refresh:${sha256(token)}`;
const accountKey = (claims: Pick<AccessClaims, 'kind' | 'userId'>): string =>
  `opti:sessions:${claims.kind}:${claims.userId}`;

/** Opaque refresh token; Redis keeps its hash only, so a dump of Redis opens no session. */
export async function openSession(claims: AccessClaims): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await redis()
    .multi()
    .set(tokenKey(token), JSON.stringify(claims), 'EX', REFRESH_TOKEN_TTL_SECONDS)
    .sadd(accountKey(claims), tokenKey(token))
    .expire(accountKey(claims), REFRESH_TOKEN_TTL_SECONDS)
    .exec();
  return token;
}

/** One use: the token is taken out, a new one replaces it. A replayed token is refused. */
export async function rotateSession(
  token: string,
): Promise<{ claims: AccessClaims; token: string }> {
  const stored = await redis().getdel(tokenKey(token));
  if (!stored) throw new AppError('UNAUTHENTICATED', 401);
  const claims = JSON.parse(stored) as AccessClaims;
  await redis().srem(accountKey(claims), tokenKey(token));
  return { claims, token: await openSession(claims) };
}

export async function closeSession(token: string): Promise<void> {
  const stored = await redis().getdel(tokenKey(token));
  if (stored) await redis().srem(accountKey(JSON.parse(stored) as AccessClaims), tokenKey(token));
}

/** Disabled account or new password: every session of the account ends (rules.md section 6). */
export async function closeAllSessions(
  claims: Pick<AccessClaims, 'kind' | 'userId'>,
): Promise<void> {
  const keys = await redis().smembers(accountKey(claims));
  await redis().del(accountKey(claims), ...keys);
}
