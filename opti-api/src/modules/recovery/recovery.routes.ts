import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { getCashSummary, listMovements } from '../cash/cash.service.js';
import { CHANNELS } from '../messaging/units.js';
import { sendFeeReminders } from './reminder.service.js';
import { getFinanceOverview, listRecoveryStudents, SITUATIONS } from './recovery.service.js';

const page = {
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  direction: z.enum(['asc', 'desc']).optional(),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
};
const overviewQuery = z.object({ yearId: z.uuid(), sectionId: z.uuid().optional() });
const movementQuery = z.object({
  yearId: z.uuid(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  flow: z.enum(['IN', 'OUT']).optional(),
  status: z.enum(['PENDING', 'VALIDATED', 'CANCELLED']).optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['occurredOn', 'amount', 'category', 'direction', 'status']).optional(),
  ...page,
});
// A name searched travels in the body, never in a URL (rules.md section 14).
const studentQuery = z.object({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  feeTypeId: z.uuid().optional(),
  situation: z.enum(SITUATIONS).optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['student', 'class', 'expected', 'paid', 'remaining']).optional(),
  ...page,
});
const reminderBody = z.object({
  yearId: z.uuid(),
  channel: z.enum(CHANNELS),
  classId: z.uuid().optional(),
  enrollmentIds: z.array(z.uuid()).min(1).max(500).optional(),
  feeTypeId: z.uuid().optional(),
  dryRun: z.boolean().default(false),
});

/** Cash register, recovery, reminders and finance dashboard (US-07, US-22 to US-26). */
export const recoveryRouter = Router();
const cash = [requireSchoolUser, requirePermission('PAYMENT_READ')];
const recovery = [requireSchoolUser, requirePermission('RECOVERY_READ')];

recoveryRouter.get('/cash/summary', ...cash, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(
    await getCashSummary(req.school, z.object({ yearId: z.uuid() }).parse(req.query).yearId),
  );
});

recoveryRouter.post('/cash/movements/query', ...cash, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = movementQuery.parse(req.body);
  res.json(
    await listMovements(
      req.school,
      req.actor,
      {
        schoolYearId: query.yearId,
        from: query.from,
        to: query.to,
        direction: query.flow,
        status: query.status,
        search: query.search,
        sort: query.sort,
        sortDirection: query.direction,
        page: query.page,
        pageSize: query.pageSize,
        exportFormat: query.export,
      },
      req.correlationId,
    ),
  );
});

recoveryRouter.get('/recovery/overview', ...recovery, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const query = overviewQuery.parse(req.query);
  res.json(await getFinanceOverview(req.school, query.yearId, query.sectionId));
});

recoveryRouter.post('/recovery/students/query', ...recovery, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = studentQuery.parse(req.body);
  res.json(
    await listRecoveryStudents(
      req.school,
      req.actor,
      {
        schoolYearId: query.yearId,
        classId: query.classId,
        sectionId: query.sectionId,
        feeTypeId: query.feeTypeId,
        situation: query.situation,
        search: query.search,
        sort: query.sort,
        direction: query.direction,
        page: query.page,
        pageSize: query.pageSize,
        exportFormat: query.export,
      },
      req.correlationId,
    ),
  );
});

recoveryRouter.post(
  '/recovery/reminders',
  requireSchoolUser,
  requirePermission('RECOVERY_REMIND'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const body = reminderBody.parse(req.body);
    res.json(
      await sendFeeReminders(
        req.school,
        req.actor,
        {
          schoolYearId: body.yearId,
          channel: body.channel,
          classId: body.classId,
          enrollmentIds: body.enrollmentIds,
          feeTypeId: body.feeTypeId,
          dryRun: body.dryRun,
        },
        req.correlationId,
      ),
    );
  },
);

// The dashboard shows aggregates only (US-07): no student is named.
recoveryRouter.get(
  '/dashboard/finance',
  requireSchoolUser,
  requirePermission('DASHBOARD_READ'),
  async (req, res) => {
    if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
    const query = overviewQuery.parse(req.query);
    res.json(await getFinanceOverview(req.school, query.yearId, query.sectionId));
  },
);
