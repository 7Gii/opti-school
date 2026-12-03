import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { amount } from '../fees/fee.routes.js';
import { PAYMENT_METHODS } from '../payments/payment.service.js';
import { PAYROLL_GROUPS, setSalary } from '../staff/staff.service.js';
import {
  cancelAdvance,
  cancelPayrollPayment,
  getPayroll,
  grantAdvance,
  listAdvances,
  payStaffMember,
} from './payroll.service.js';

const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const reason = z.string().trim().min(3).max(500);
const method = z.enum(PAYMENT_METHODS).nullable().optional();
const payBody = z.object({
  yearId: z.uuid(),
  staffMemberId: z.uuid(),
  absenceDays: z.number().min(0).max(31).multipleOf(0.5).default(0),
  workingDays: z.number().int().min(1).max(31).optional(),
  method,
});
const advanceBody = z.object({
  yearId: z.uuid(),
  staffMemberId: z.uuid(),
  amount,
  payrollMonth: month,
  reason: z.string().trim().max(500).nullable().optional(),
  method,
});
const advanceQuery = z.object({
  month: month.optional(),
  staffMemberId: z.uuid().optional(),
  status: z.enum(['GRANTED', 'DEDUCTED', 'CANCELLED']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
});

/** Monthly pay and salary advances (US-32, US-33), under /api/v1. */
export const payrollRouter = Router();
const read = [requireSchoolUser, requirePermission('PAYROLL_READ')];
const manage = [requireSchoolUser, requirePermission('PAYROLL_MANAGE')];

payrollRouter.get('/payroll', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const query = z
    .object({ month, group: z.enum(PAYROLL_GROUPS).optional(), yearId: z.uuid().optional() })
    .parse(req.query);
  res.json(await getPayroll(req.school, query.month, query.group, query.yearId));
});

payrollRouter.post('/payroll/:month/pay', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...body } = payBody.parse(req.body);
  res
    .status(201)
    .json(
      await payStaffMember(
        req.school,
        req.actor,
        month.parse(req.params.month),
        { ...body, schoolYearId: yearId },
        req.correlationId,
      ),
    );
});

payrollRouter.post('/payroll/payments/:payrollPaymentId/cancel', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ reason }).parse(req.body);
  res.json(
    await cancelPayrollPayment(
      req.school,
      req.actor,
      z.uuid().parse(req.params.payrollPaymentId),
      body.reason,
      req.correlationId,
    ),
  );
});

// The salary belongs to the payroll, not to who keeps the staff sheets.
payrollRouter.put('/payroll/staff/:staffMemberId/salary', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ baseSalary: amount }).parse(req.body);
  const member = await setSalary(
    req.school,
    req.actor,
    z.uuid().parse(req.params.staffMemberId),
    body.baseSalary,
    req.correlationId,
  );
  res.json({ staffMemberId: member.staffMemberId, baseSalary: member.baseSalary });
});

payrollRouter.post('/salary-advances/query', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await listAdvances(req.school, advanceQuery.parse(req.body)));
});

payrollRouter.post('/salary-advances', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...body } = advanceBody.parse(req.body);
  res
    .status(201)
    .json(
      await grantAdvance(
        req.school,
        req.actor,
        { ...body, schoolYearId: yearId },
        req.correlationId,
      ),
    );
});

payrollRouter.post('/salary-advances/:salaryAdvanceId/cancel', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ reason }).parse(req.body);
  res.json(
    await cancelAdvance(
      req.school,
      req.actor,
      z.uuid().parse(req.params.salaryAdvanceId),
      body.reason,
      req.correlationId,
    ),
  );
});
