import { randomBytes } from 'node:crypto';

import { jwtVerify, SignJWT } from 'jose';

import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

export type AccountKind = 'SCHOOL_USER' | 'PLATFORM_USER';

export interface AccessClaims {
  kind: AccountKind;
  userId: string;
  /** School of the session; null for an Atlas account. */
  schoolId: string | null;
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = 'opti-api';

// Outside production a missing JWT_SECRET gives a secret of the process: the access tokens end
// with it, the refresh tokens (Redis) do not. Production refuses to start without one (env.ts).
let key: Uint8Array | undefined;
function secret(): Uint8Array {
  key ??= env().JWT_SECRET ? new TextEncoder().encode(env().JWT_SECRET) : randomBytes(32);
  return key;
}

export function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ kind: claims.kind, schoolId: claims.schoolId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secret());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, algorithms: ['HS256'] });
    const { kind, schoolId } = payload;
    if ((kind !== 'SCHOOL_USER' && kind !== 'PLATFORM_USER') || !payload.sub) throw new Error();
    return { kind, userId: payload.sub, schoolId: typeof schoolId === 'string' ? schoolId : null };
  } catch {
    throw new AppError('UNAUTHENTICATED', 401);
  }
}
