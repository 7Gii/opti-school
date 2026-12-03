import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { AppError } from '../errors/app-error.js';
import { redis } from '../redis.js';
import { sha256 } from './sessions.js';

export const MFA_CODE_TTL_SECONDS = 10 * 60;
export const INVITATION_TTL_SECONDS = 3 * 24 * 60 * 60;
const MFA_MAX_TRIES = 5;

const challengeKey = (id: string): string => `opti:mfa:${id}`;
const linkKey = (purpose: string, token: string): string => `opti:link:${purpose}:${sha256(token)}`;

interface Challenge {
  userId: string;
  codeHash: string;
  tries: number;
}

/** Second factor: a 6-digit code valid 10 minutes, kept hashed, tied to one sign-in attempt. */
export async function createMfaChallenge(
  userId: string,
): Promise<{ challengeId: string; code: string }> {
  const challengeId = randomBytes(24).toString('base64url');
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const challenge: Challenge = { userId, codeHash: sha256(`${challengeId}:${code}`), tries: 0 };
  await redis().set(
    challengeKey(challengeId),
    JSON.stringify(challenge),
    'EX',
    MFA_CODE_TTL_SECONDS,
  );
  return { challengeId, code };
}

/** Returns the account of a right code and ends the challenge; 5 wrong codes end it too. */
export async function verifyMfaChallenge(challengeId: string, code: string): Promise<string> {
  const name = challengeKey(challengeId);
  const stored = await redis().get(name);
  if (!stored) throw new AppError('MFA_CODE_INVALID', 401);
  const challenge = JSON.parse(stored) as Challenge;
  const expected = Buffer.from(challenge.codeHash);
  const actual = Buffer.from(sha256(`${challengeId}:${code}`));
  if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
    await redis().del(name);
    return challenge.userId;
  }
  challenge.tries += 1;
  if (challenge.tries >= MFA_MAX_TRIES) await redis().del(name);
  else await redis().set(name, JSON.stringify(challenge), 'KEEPTTL');
  throw new AppError('MFA_CODE_INVALID', 401);
}

/** One-time link (invitation, later the forgotten password): the token is kept hashed. */
export async function createLinkToken(
  purpose: string,
  userId: string,
  ttlSeconds: number,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await redis().set(linkKey(purpose, token), userId, 'EX', ttlSeconds);
  return token;
}

export async function consumeLinkToken(purpose: string, token: string): Promise<string> {
  const userId = await redis().getdel(linkKey(purpose, token));
  if (!userId) throw new AppError('LINK_INVALID', 400, 'Link expired or already used');
  return userId;
}
