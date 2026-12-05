import { type Request, type Response, Router } from 'express';
import { z } from 'zod';

import { requireSchoolUser } from '../../common/auth/authenticate.js';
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
import { normalizeSchoolCode } from '../../db/schema-names.js';
import {
  chooseSchool,
  findSchoolForSignIn,
  getMe,
  listTestAccounts,
  login,
  type LoginStep,
  logout,
  refresh,
  type RequestContext,
  requestPasswordReset,
  setPasswordFromLink,
  testLogin,
  updateMyAppearance,
  updateMyMenu,
  verifyMfa,
} from './auth.service.js';

const COOKIE: RefreshCookie = { name: 'opti_refresh', path: '/api/v1/auth' };

const contextOf = (req: Request): RequestContext => ({
  ip: req.ip ?? 'unknown',
  correlationId: req.correlationId,
});

/** A session leaves its refresh token in the cookie only; the other steps go as they are. */
function sendStep(res: Response, step: LoginStep): void {
  if (step.next !== 'SESSION') {
    res.json(step);
    return;
  }
  setRefreshCookie(res, COOKIE, step.refreshToken);
  res.json({ next: 'SESSION', accessToken: step.accessToken });
}

// Sign-in by e-mail only (decision of 04/12/2026): a phone number is a contact detail.
const loginBody = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  // Sign-in from the link of a school: only that school is tried.
  schoolCode: z.string().trim().max(20).optional(),
});
const schoolCodeParam = z.object({ code: z.string().trim().min(1).max(20) });
const chooseBody = z.object({ selectionToken: z.string().min(16).max(64), schoolId: z.uuid() });
const mfaBody = z.object({
  challengeId: z.string().min(16).max(64),
  code: z.string().regex(/^\d{6}$/),
});
const forgotBody = z.object({ email: z.email().max(254) });
const setPasswordBody = z.object({
  token: z.string().min(16).max(128),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
// A menu entry is known by its path in the web application.
const menuPath = z.string().regex(/^\/[a-z-]{0,39}$/);
const appearanceBody = z
  .object({
    themeCode: z
      .string()
      .regex(/^[a-z]{3,30}$/)
      .nullable()
      .optional(),
    displayMode: z.enum(['LIGHT', 'DARK', 'SYSTEM']).optional(),
    menu: z
      .object({
        order: z.array(menuPath).max(40),
        hidden: z.array(menuPath).max(40),
      })
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));

/** Sign-in of the school accounts and their profile (US-01, US-45), under /api/v1. */
export const authRouter = Router();

authRouter.post('/auth/login', async (req, res) => {
  sendStep(res, await login(loginBody.parse(req.body), contextOf(req)));
});

// Public: the sign-in page of a school shows its name (decision of 05/12/2026).
authRouter.get('/auth/schools/:code', async (req, res) => {
  const { code } = schoolCodeParam.parse(req.params);
  res.json(await findSchoolForSignIn(normalizeSchoolCode(code), req.ip ?? 'unknown'));
});

authRouter.post('/auth/choose-school', async (req, res) => {
  sendStep(res, await chooseSchool(chooseBody.parse(req.body), contextOf(req)));
});

authRouter.post('/auth/mfa/verify', async (req, res) => {
  sendStep(res, await verifyMfa(mfaBody.parse(req.body), contextOf(req)));
});

authRouter.post('/auth/refresh', async (req, res) => {
  const token = readRefreshCookie(req, COOKIE);
  if (!token) throw new AppError('UNAUTHENTICATED', 401);
  try {
    sendStep(res, await refresh(token));
  } catch (error) {
    clearRefreshCookie(res, COOKIE);
    throw error;
  }
});

authRouter.post('/auth/logout', async (req, res) => {
  const token = readRefreshCookie(req, COOKIE);
  if (token) await logout(token);
  clearRefreshCookie(res, COOKIE);
  res.status(204).end();
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  await requestPasswordReset(forgotBody.parse(req.body), contextOf(req));
  res.status(204).end();
});

authRouter.post('/auth/set-password', async (req, res) => {
  await setPasswordFromLink(setPasswordBody.parse(req.body), contextOf(req));
  res.status(204).end();
});

// Emulation testAccounts: the routes do not exist in production (rules.md section 11).
if (emulationFor(env().APP_STAGE, env()).testAccounts) {
  authRouter.get('/auth/test-accounts', async (_req, res) => {
    res.json({ items: await listTestAccounts() });
  });
  authRouter.post('/auth/test-login', async (req, res) => {
    const { email } = z.object({ email: z.email().max(254) }).parse(req.body);
    sendStep(res, await testLogin(email, contextOf(req)));
  });
}

authRouter.get('/me', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getMe(req.school, req.actor.userId));
});

authRouter.patch('/me', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { menu, ...appearance } = appearanceBody.parse(req.body);
  if (appearance.themeCode !== undefined || appearance.displayMode !== undefined)
    await updateMyAppearance(req.school, req.actor.userId, appearance, req.correlationId);
  if (menu) await updateMyMenu(req.school, req.actor.userId, menu, req.correlationId);
  res.json(await getMe(req.school, req.actor.userId));
});
