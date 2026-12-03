import { type CookieOptions, type Request, type Response } from 'express';

import { env } from '../../config/env.js';
import { REFRESH_TOKEN_TTL_SECONDS } from './sessions.js';

/** Where a refresh token travels: one cookie per population, limited to its auth routes. */
export interface RefreshCookie {
  name: string;
  path: string;
}

// HttpOnly, SameSite=Strict and limited to the auth routes; Secure everywhere but on the
// developer's machine, which has no TLS (rules.md section 6).
const options = (cookie: RefreshCookie): CookieOptions => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: env().APP_STAGE !== 'development',
  path: cookie.path,
});

export function readRefreshCookie(req: Request, cookie: RefreshCookie): string | null {
  for (const part of (req.get('cookie') ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === cookie.name) return decodeURIComponent(value.join('='));
  }
  return null;
}

export function setRefreshCookie(res: Response, cookie: RefreshCookie, token: string): void {
  res.cookie(cookie.name, token, { ...options(cookie), maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000 });
}

export function clearRefreshCookie(res: Response, cookie: RefreshCookie): void {
  res.clearCookie(cookie.name, options(cookie));
}
