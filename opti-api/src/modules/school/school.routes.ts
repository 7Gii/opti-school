import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { readMultipart } from '../files/multipart.js';
import { getSchoolIndicators } from './indicators.service.js';
import {
  getProfile,
  logoLink,
  removeLogo,
  setBrandColor,
  setLogo,
  updateProfile,
} from './school.service.js';

const themeCode = z.string().regex(/^[a-z]{3,30}$/);
const profileBody = z
  .object({
    displayName: z.string().trim().min(2).max(200).optional(),
    defaultTheme: themeCode.optional(),
    allowedThemes: z.array(themeCode).max(30).optional(),
    registrationNumberMode: z.enum(['GENERATED', 'FREE']).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const brandBody = z.object({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  dryRun: z.boolean().optional(),
});

/** Identity of the school (US-45, US-46), under /api/v1. */
export const schoolRouter = Router();
const settings = [requireSchoolUser, requirePermission('SCHOOL_SETTINGS_MANAGE')];

// Indicators that need no school year: the home page shows them from the first day.
schoolRouter.get(
  '/dashboard/school',
  requireSchoolUser,
  requirePermission('DASHBOARD_READ'),
  async (req, res) => {
    if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
    res.json(await getSchoolIndicators(req.school));
  },
);

// Every account of the school shows the logo in its menu.
schoolRouter.get('/school/logo-url', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ logo: await logoLink(req.school, req.actor, req.correlationId) });
});

schoolRouter.get('/school', ...settings, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getProfile(req.school));
});

schoolRouter.patch('/school', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const change = profileBody.parse(req.body);
  res.json(await updateProfile(req.school, req.actor, change, req.correlationId));
});

schoolRouter.put('/school/brand', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const input = brandBody.parse(req.body);
  res.json(await setBrandColor(req.school, req.actor, input, req.correlationId));
});

schoolRouter.post('/school/logo', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const upload = await readMultipart(req);
  if (!upload.file) throw new AppError('VALIDATION_FAILED', 400, 'A file is required');
  res.status(201).json(await setLogo(req.school, req.actor, upload.file, req.correlationId));
});

schoolRouter.delete('/school/logo', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await removeLogo(req.school, req.actor, req.correlationId));
});
