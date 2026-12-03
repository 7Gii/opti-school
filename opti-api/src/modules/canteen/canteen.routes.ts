import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { amount } from '../fees/fee.routes.js';
import {
  createCanteenCategory,
  getCanteenSettings,
  setClassCategories,
  setDaycareBrackets,
  updateCanteenCategory,
} from './canteen.service.js';
import { pointCanteen, pointDaycare, serviceDay } from './checkin.service.js';
import {
  closeParentReport,
  createParentReport,
  listParentReports,
  REPORT_CHANNELS,
  REPORT_KINDS,
} from './parent-report.service.js';

const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const yearQuery = z.object({ yearId: z.uuid() });
const categoryFields = {
  name: z.string().trim().min(1).max(80),
  dayAmount: amount,
  weekAmount: amount,
  monthAmount: amount,
};
const pageSize = z
  .number()
  .int()
  .refine((size) => [10, 25, 50, 100].includes(size))
  .default(25);

/** Canteen, daycare and reports of the parents (US-38 to US-40), under /api/v1. */
export const canteenRouter = Router();
const read = [requireSchoolUser, requirePermission('CANTEEN_READ')];
const manage = [requireSchoolUser, requirePermission('CANTEEN_MANAGE')];

canteenRouter.get('/canteen/settings', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getCanteenSettings(req.school, yearQuery.parse(req.query).yearId));
});

canteenRouter.post('/canteen/categories', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...input } = yearQuery.extend(categoryFields).parse(req.body);
  res
    .status(201)
    .json(await createCanteenCategory(req.school, req.actor, yearId, input, req.correlationId));
});

canteenRouter.patch('/canteen/categories/:canteenCategoryId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const change = z
    .object({ ...categoryFields, isActive: z.boolean() })
    .partial()
    .parse(req.body);
  res.json(
    await updateCanteenCategory(
      req.school,
      req.actor,
      z.uuid().parse(req.params.canteenCategoryId),
      change,
      req.correlationId,
    ),
  );
});

canteenRouter.put('/canteen/classes', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery
    .extend({
      assignments: z
        .array(z.object({ classId: z.uuid(), canteenCategoryId: z.uuid().nullable() }))
        .max(200),
    })
    .parse(req.body);
  res.json(
    await setClassCategories(
      req.school,
      req.actor,
      body.yearId,
      body.assignments,
      req.correlationId,
    ),
  );
});

canteenRouter.put('/daycare/brackets', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery
    .extend({ brackets: z.array(z.object({ pickedUpBefore: time, amount })).max(24) })
    .parse(req.body);
  res.json(
    await setDaycareBrackets(req.school, req.actor, body.yearId, body.brackets, req.correlationId),
  );
});

// The list names children: its filters travel in the body.
canteenRouter.post('/canteen/day/query', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery
    .extend({ service: z.enum(['CANTEEN', 'DAYCARE']), date, classId: z.uuid().optional() })
    .parse(req.body);
  res.json(
    await serviceDay(req.school, {
      schoolYearId: body.yearId,
      service: body.service,
      date: body.date,
      classId: body.classId,
    }),
  );
});

canteenRouter.put('/canteen/checkins', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z
    .object({
      date,
      marks: z
        .array(z.object({ enrollmentId: z.uuid(), isPresent: z.boolean() }))
        .min(1)
        .max(500),
    })
    .parse(req.body);
  res.json(await pointCanteen(req.school, req.actor, body, req.correlationId));
});

canteenRouter.put('/daycare/checkins', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z
    .object({
      date,
      marks: z
        .array(z.object({ enrollmentId: z.uuid(), pickedUpAt: time.nullable() }))
        .min(1)
        .max(500),
    })
    .parse(req.body);
  res.json(await pointDaycare(req.school, req.actor, body, req.correlationId));
});

canteenRouter.post('/parent-reports/query', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery
    .extend({
      isActive: z.boolean().optional(),
      page: z.number().int().min(1).default(1),
      pageSize,
    })
    .parse(req.body);
  res.json(await listParentReports(req.school, { ...body, schoolYearId: body.yearId }));
});

canteenRouter.post('/parent-reports', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...body } = yearQuery
    .extend({
      studentId: z.uuid(),
      kind: z.enum(REPORT_KINDS),
      channel: z.enum(REPORT_CHANNELS),
      startsOn: date,
      endsOn: date.nullable().optional(),
      note: z.string().trim().min(3).max(500),
    })
    .parse(req.body);
  res
    .status(201)
    .json(
      await createParentReport(
        req.school,
        req.actor,
        { ...body, schoolYearId: yearId },
        req.correlationId,
      ),
    );
});

canteenRouter.post('/parent-reports/:parentReportId/close', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery.extend({ reason: z.string().trim().min(3).max(500) }).parse(req.body);
  res.json(
    await closeParentReport(
      req.school,
      req.actor,
      body.yearId,
      z.uuid().parse(req.params.parentReportId),
      body.reason,
      req.correlationId,
    ),
  );
});
