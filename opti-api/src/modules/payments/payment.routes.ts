import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { amount } from '../fees/fee.routes.js';
import {
  cancelPayment,
  getReceipt,
  listPayments,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  recordPayment,
  validatePayments,
} from './payment.service.js';

const reason = z.string().trim().min(3).max(500);
const paymentBody = z.object({
  enrollmentId: z.uuid(),
  items: z
    .array(z.object({ feeTypeId: z.uuid(), amount }))
    .min(1)
    .max(30),
  method: z.enum(PAYMENT_METHODS).nullable().optional(),
  mobileOperator: z.string().trim().max(40).nullable().optional(),
  transactionReference: z.string().trim().max(80).nullable().optional(),
  paidOn: z.iso.date().nullable().optional(),
  backdateReason: z.string().trim().max(500).nullable().optional(),
});
// A name searched travels in the body, never in a URL (rules.md section 14).
const paymentQuery = z.object({
  yearId: z.uuid(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  enrollmentId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['receiptNumber', 'paidOn', 'amount', 'student', 'status']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/** Payments, receipts and their validation (US-20, US-21), under /api/v1. */
export const paymentRouter = Router();
const read = [requireSchoolUser, requirePermission('PAYMENT_READ')];

paymentRouter.post(
  '/payments',
  requireSchoolUser,
  requirePermission('PAYMENT_RECORD'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const receipt = await recordPayment(
      req.school,
      req.actor,
      paymentBody.parse(req.body),
      req.correlationId,
    );
    res.status(201).json(receipt);
  },
);

paymentRouter.post('/payments/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = paymentQuery.parse(req.body);
  res.json(
    await listPayments(
      req.school,
      req.actor,
      {
        schoolYearId: query.yearId,
        status: query.status,
        enrollmentId: query.enrollmentId,
        from: query.from,
        to: query.to,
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

paymentRouter.post(
  '/payments/validate',
  requireSchoolUser,
  requirePermission('PAYMENT_VALIDATE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const { ids } = z.object({ ids: z.array(z.uuid()).min(1).max(500) }).parse(req.body);
    res.json(await validatePayments(req.school, req.actor, ids, req.correlationId));
  },
);

paymentRouter.get('/payments/:paymentId', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getReceipt(req.school, z.uuid().parse(req.params.paymentId)));
});

// The service asks for PAYMENT_RECORD before validation and PAYMENT_REVERSE after it.
paymentRouter.post('/payments/:paymentId/cancel', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const paymentId = z.uuid().parse(req.params.paymentId);
  const body = z.object({ reason }).parse(req.body);
  res.json(await cancelPayment(req.school, req.actor, paymentId, body.reason, req.correlationId));
});
