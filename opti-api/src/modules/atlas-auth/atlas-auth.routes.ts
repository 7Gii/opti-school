import { type Request, type Response, Router } from 'express';
import { z } from 'zod';

import { requirePlatformUser } from '../../common/auth/authenticate.js';
import { PASSWORD_MAX_LENGTH } from '../../common/auth/password.js';
import {
  clearRefreshCookie,
  readRefreshCookie,
  type RefreshCookie,
  setRefreshCookie,
} from '../../common/auth/refresh-cookie.js';
import { AppError } from '../../common/errors/app-error.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import {
  acceptInvitation,
  type AtlasSession,
  getProfile,
  listTestAccounts,
  login,
  logout,
  refresh,
  type RequestContext,
  requestPasswordReset,
  resetPassword,
  testLogin,
  verifyMfa,
} from './atlas-auth.service.js';

const COOKIE: RefreshCookie = { name: 'opti_atlas_refresh', path: '/api/v1/atlas/auth' };

const contextOf = (req: Request): RequestContext => ({
  ip: req.ip ?? 'unknown',
  correlationId: req.correlationId,
});

/** The refresh token leaves in the cookie only; the body carries the access token. */
function sendSession(res: Response, session: AtlasSession): void {
  setRefreshCookie(res, COOKIE, session.refreshToken);
  res.json({ mfaRequired: false, accessToken: session.accessToken, user: session.user });
}

const loginBody = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
const mfaBody = z.object({
  challengeId: z.string().min(16).max(64),
  code: z.string().regex(/^\d{6}$/),
});
const linkPasswordBody = z.object({
  token: z.string().min(16).max(128),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
const forgotBody = z.object({ email: z.email().max(254) });
const testLoginBody = z.object({ email: z.email().max(254) });

/** Sign-in of the Atlas operators (USR US-56), under /api/v1/atlas. */
export const atlasAuthRouter = Router();

atlasAuthRouter.post('/auth/login', async (req, res) => {
  const result = await login(loginBody.parse(req.body), contextOf(req));
  if (result.mfaRequired) res.json(result);
  else sendSession(res, result);
});

atlasAuthRouter.post('/auth/mfa/verify', async (req, res) => {
  sendSession(res, await verifyMfa(mfaBody.parse(req.body), contextOf(req)));
});

atlasAuthRouter.post('/auth/refresh', async (req, res) => {
  const token = readRefreshCookie(req, COOKIE);
  if (!token) throw new AppError('UNAUTHENTICATED', 401);
  try {
    sendSession(res, await refresh(token));
  } catch (error) {
    clearRefreshCookie(res, COOKIE);
    throw error;
  }
});

atlasAuthRouter.post('/auth/logout', async (req, res) => {
  const token = readRefreshCookie(req, COOKIE);
  if (token) await logout(token);
  clearRefreshCookie(res, COOKIE);
  res.status(204).end();
});

atlasAuthRouter.post('/auth/invitation/accept', async (req, res) => {
  await acceptInvitation(linkPasswordBody.parse(req.body), contextOf(req));
  res.status(204).end();
});

// Forgotten password: the same 204 whether the e-mail has an account or not.
atlasAuthRouter.post('/auth/forgot-password', async (req, res) => {
  await requestPasswordReset(forgotBody.parse(req.body), contextOf(req));
  res.status(204).end();
});

atlasAuthRouter.post('/auth/reset-password', async (req, res) => {
  await resetPassword(linkPasswordBody.parse(req.body), contextOf(req));
  res.status(204).end();
});

// Emulation testAccounts: the routes do not exist in production (rules.md section 11).
if (emulationFor(env().APP_STAGE, env()).testAccounts) {
  atlasAuthRouter.get('/auth/test-accounts', async (_req, res) => {
    res.json({ items: await listTestAccounts() });
  });
  atlasAuthRouter.post('/auth/test-login', async (req, res) => {
    sendSession(res, await testLogin(testLoginBody.parse(req.body).email, contextOf(req)));
  });
}

atlasAuthRouter.get('/me', requirePlatformUser, async (req, res) => {
  if (!req.auth) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ user: await getProfile(req.auth.userId) });
});
