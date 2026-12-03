import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import {
  applyFeeToClasses,
  copyClassFees,
  createFeeType,
  FEE_CATEGORIES,
  getFeeGrid,
  listFeeTypes,
  setClassFees,
  updateFeeType,
} from './fee.service.js';

/** An amount travels as a decimal string, never as a JavaScript number (rules.md section 16). */
export const amount = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const rate = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,2})?$/)
  .refine((value) => Number(value) > 0 && Number(value) <= 100);
const name = z.string().trim().min(1).max(80);
const schedule = {
  dueOn: z.iso.date().nullable().optional(),
  reminderDays: z.number().int().min(1).max(60).nullable().optional(),
  penaltyRate: rate.nullable().optional(),
};
const feeTypeBody = z.object({
  schoolYearId: z.uuid(),
  name,
  category: z.enum(FEE_CATEGORIES),
  sortOrder: z.number().int().min(0).max(999).optional(),
  ...schedule,
});
const feeTypeChange = z
  .object({
    name: name.optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
    ...schedule,
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const classFeesBody = z.object({
  items: z
    .array(z.object({ feeTypeId: z.uuid(), amount: amount.nullable() }))
    .min(1)
    .max(50),
});
const copyBody = z.object({ targetClassIds: z.array(z.uuid()).min(1).max(200) });
const applyBody = z.object({ amount, sectionId: z.uuid().optional() });
const yearQuery = z.object({
  yearId: z.uuid(),
  includeInactive: z.enum(['true', 'false']).optional(),
});

/** Fee types and fee grid (US-15, US-16), under /api/v1. */
export const feeRouter = Router();
const read = [requireSchoolUser, requirePermission('FEE_READ')];
const manage = [requireSchoolUser, requirePermission('FEE_MANAGE')];

feeRouter.get('/fee-types', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const query = yearQuery.parse(req.query);
  res.json({
    items: await listFeeTypes(req.school, query.yearId, query.includeInactive === 'true'),
  });
});

feeRouter.post('/fee-types', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const saved = await createFeeType(
    req.school,
    req.actor,
    feeTypeBody.parse(req.body),
    req.correlationId,
  );
  res.status(201).json(saved);
});

feeRouter.patch('/fee-types/:feeTypeId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const feeTypeId = z.uuid().parse(req.params.feeTypeId);
  res.json(
    await updateFeeType(
      req.school,
      req.actor,
      feeTypeId,
      feeTypeChange.parse(req.body),
      req.correlationId,
    ),
  );
});

feeRouter.post('/fee-types/:feeTypeId/apply', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const feeTypeId = z.uuid().parse(req.params.feeTypeId);
  res.json(
    await applyFeeToClasses(
      req.school,
      req.actor,
      feeTypeId,
      applyBody.parse(req.body),
      req.correlationId,
    ),
  );
});

feeRouter.get('/class-fees', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getFeeGrid(req.school, yearQuery.parse(req.query).yearId));
});

feeRouter.put('/classes/:classId/fees', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  const { items } = classFeesBody.parse(req.body);
  res.json({
    amounts: await setClassFees(req.school, req.actor, classId, items, req.correlationId),
  });
});

feeRouter.post('/classes/:classId/fees/copy', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  const { targetClassIds } = copyBody.parse(req.body);
  res.json(await copyClassFees(req.school, req.actor, classId, targetClassIds, req.correlationId));
});
