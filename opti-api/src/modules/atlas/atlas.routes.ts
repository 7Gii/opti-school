import { type Request, Router } from 'express';
import { z } from 'zod';

import { requirePlatformUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { SCHOOL_CODE_PATTERN } from '../../db/schema-names.js';
import { listRates, setRate, topUp } from '../messaging/credit.service.js';
import { CHANNELS } from '../messaging/units.js';
import { knownCountries } from '../registration/countries.js';
import {
  getSchoolDetails,
  listModules,
  listSchoolsForAtlas,
  listThemes,
  openSchool,
  setThemeActive,
  updateSchool,
} from './atlas-schools.service.js';

const moduleCode = z.string().regex(/^[A-Z][A-Z_]{1,39}$/);
const listQuery = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['PROVISIONING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
});
const newSchoolBody = z.object({
  code: z.string().regex(SCHOOL_CODE_PATTERN),
  name: z.string().trim().min(2).max(200),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  enabledModules: z.array(moduleCode).max(40).default([]),
  director: z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.email().max(254),
  }),
});
const schoolChangeBody = z
  .object({
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    enabledModules: z.array(moduleCode).max(40).optional(),
    expenseEditEnabled: z.boolean().optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .refine(
    (body) =>
      body.status !== undefined ||
      body.enabledModules !== undefined ||
      body.expenseEditEnabled !== undefined,
  );
const themeChangeBody = z.object({ isActive: z.boolean() });
const amount = z.number().positive().max(999_999_999).multipleOf(0.01);
const creditBody = z.object({ amount, reference: z.string().trim().min(3).max(100) });
const rateBody = z.object({
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  channel: z.enum(CHANNELS),
  unitPrice: amount,
});

function operatorOf(req: Request): { userId: string; correlationId: string } {
  if (!req.auth) throw new AppError('UNAUTHENTICATED', 401);
  return { userId: req.auth.userId, correlationId: req.correlationId };
}

/**
 * Atlas console (US-43, US-44, US-56), under /api/v1/atlas. Every route requires the token of
 * an Atlas account: the token of a school account is refused whatever its role.
 */
export const atlasRouter = Router();
atlasRouter.use(
  ['/schools', '/modules', '/themes', '/countries', '/message-rates'],
  requirePlatformUser,
);

atlasRouter.get('/schools', async (req, res) => {
  res.json(await listSchoolsForAtlas(listQuery.parse(req.query)));
});

atlasRouter.post('/schools', async (req, res) => {
  res.status(201).json(await openSchool(newSchoolBody.parse(req.body), operatorOf(req)));
});

atlasRouter.get('/schools/:schoolId', async (req, res) => {
  res.json(await getSchoolDetails(z.uuid().parse(req.params.schoolId)));
});

atlasRouter.patch('/schools/:schoolId', async (req, res) => {
  const schoolId = z.uuid().parse(req.params.schoolId);
  res.json(await updateSchool(schoolId, schoolChangeBody.parse(req.body), operatorOf(req)));
});

atlasRouter.get('/modules', async (_req, res) => {
  res.json({ items: await listModules() });
});

atlasRouter.get('/countries', (_req, res) => {
  res.json({ items: knownCountries() });
});

atlasRouter.get('/themes', async (_req, res) => {
  res.json({ items: await listThemes(), defaultTheme: env().DEFAULT_THEME });
});

atlasRouter.patch('/themes/:themeCode', async (req, res) => {
  const themeCode = z
    .string()
    .regex(/^[a-z]{3,30}$/)
    .parse(req.params.themeCode);
  const { isActive } = themeChangeBody.parse(req.body);
  const items = await setThemeActive(themeCode, isActive, env().DEFAULT_THEME, operatorOf(req));
  res.json({ items, defaultTheme: env().DEFAULT_THEME });
});

/** Credits the message account of a school after its payment (US-56). */
atlasRouter.post('/schools/:schoolId/credits', async (req, res) => {
  const schoolId = z.uuid().parse(req.params.schoolId);
  res.status(201).json(await topUp(schoolId, creditBody.parse(req.body), operatorOf(req)));
});

atlasRouter.get('/message-rates', async (_req, res) => {
  res.json({ items: await listRates() });
});

atlasRouter.put('/message-rates', async (req, res) => {
  res.json({ items: await setRate(rateBody.parse(req.body), operatorOf(req)) });
});
