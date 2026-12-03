import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { getEnrollmentDues } from './dues.service.js';
import { amount } from './fee.routes.js';
import {
  assignProrata,
  createProrataType,
  grantWaiver,
  listProrataTypes,
  listWaivers,
  revokeWaiver,
  updateProrataType,
  WAIVER_KINDS,
} from './waiver.service.js';

const reason = z.string().trim().min(3).max(500);
const optionalReason = z.string().trim().max(500).nullable().optional();
const prorataBody = z.object({
  name: z.string().trim().min(1).max(80),
  rate: z
    .string()
    .regex(/^\d{1,2}(\.\d{1,2})?$/)
    .refine((value) => Number(value) > 0),
});
const prorataChange = z
  .object({ name: z.string().trim().min(1).max(80).optional(), isActive: z.boolean().optional() })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const grantBody = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('SCHOLARSHIP'),
    enrollmentId: z.uuid(),
    feeTypeIds: z.array(z.uuid()).max(20).optional(),
    reason: optionalReason,
  }),
  z.object({
    kind: z.literal('DISCOUNT'),
    enrollmentId: z.uuid(),
    feeTypeId: z.uuid(),
    amount: amount.refine((value) => Number(value) > 0),
    reason: optionalReason,
  }),
  z.object({
    kind: z.literal('PROTECTED_REGISTRATION'),
    enrollmentId: z.uuid(),
    reason: optionalReason,
  }),
]);
const assignBody = z.object({
  prorataTypeId: z.uuid(),
  enrollmentIds: z.array(z.uuid()).min(1).max(500),
});
const waiverQuery = z.object({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  enrollmentId: z.uuid().optional(),
  kind: z.enum(WAIVER_KINDS).optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
});

/** Waivers, prorata and what an enrollment owes (US-17, US-18, US-20), under /api/v1. */
export const waiverRouter = Router();
const read = [requireSchoolUser, requirePermission('FEE_READ')];
const manage = [requireSchoolUser, requirePermission('FEE_MANAGE')];

waiverRouter.get('/prorata-types', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listProrataTypes(req.school) });
});

waiverRouter.post('/prorata-types', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const saved = await createProrataType(
    req.school,
    req.actor,
    prorataBody.parse(req.body),
    req.correlationId,
  );
  res.status(201).json(saved);
});

waiverRouter.patch('/prorata-types/:prorataTypeId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const prorataTypeId = z.uuid().parse(req.params.prorataTypeId);
  res.json(
    await updateProrataType(
      req.school,
      req.actor,
      prorataTypeId,
      prorataChange.parse(req.body),
      req.correlationId,
    ),
  );
});

waiverRouter.post('/prorata-types/assign', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(
    await assignProrata(req.school, req.actor, assignBody.parse(req.body), req.correlationId),
  );
});

waiverRouter.get('/waivers', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const query = waiverQuery.parse(req.query);
  res.json({
    items: await listWaivers(req.school, {
      schoolYearId: query.yearId,
      classId: query.classId,
      enrollmentId: query.enrollmentId,
      kind: query.kind,
      activeOnly: query.activeOnly === 'true',
    }),
  });
});

waiverRouter.post(
  '/waivers',
  requireSchoolUser,
  requirePermission('WAIVER_GRANT'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const saved = await grantWaiver(
      req.school,
      req.actor,
      grantBody.parse(req.body),
      req.correlationId,
    );
    res.status(201).json(saved);
  },
);

// The service asks for the permission that fits the kind of the waiver.
waiverRouter.post('/waivers/:waiverId/revoke', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const waiverId = z.uuid().parse(req.params.waiverId);
  const body = z.object({ reason }).parse(req.body);
  await revokeWaiver(req.school, req.actor, waiverId, body.reason, req.correlationId);
  res.status(204).end();
});

waiverRouter.get(
  '/enrollments/:enrollmentId/dues',
  requireSchoolUser,
  requirePermission('PAYMENT_READ'),
  async (req, res) => {
    if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
    res.json(await getEnrollmentDues(req.school, z.uuid().parse(req.params.enrollmentId)));
  },
);
