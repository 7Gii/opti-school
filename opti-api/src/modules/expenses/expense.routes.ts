import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { amount } from '../fees/fee.routes.js';
import { PAYMENT_METHODS } from '../payments/payment.service.js';
import { createExpenseType, listExpenseTypes, updateExpenseType } from './expense-type.service.js';
import {
  cancelExpense,
  EXPENSE_STATUSES,
  expenseStats,
  listExpenses,
  recordExpense,
  updateExpense,
  validateExpenses,
} from './expense.service.js';

const accountCode = z.string().regex(/^[0-9]{2,12}$/);
const typeName = z.string().trim().min(1).max(120);
const description = z.string().trim().min(1).max(500);
const reason = z.string().trim().min(3).max(500);
const method = z.enum(PAYMENT_METHODS).nullable().optional();
const expenseBody = z.object({
  yearId: z.uuid(),
  expenseTypeId: z.uuid(),
  amount,
  spentOn: z.iso.date(),
  description,
  method,
});
const expenseChange = z
  .object({
    expenseTypeId: z.uuid().optional(),
    amount: amount.optional(),
    spentOn: z.iso.date().optional(),
    description: description.optional(),
    method,
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const filter = {
  yearId: z.uuid().optional(),
  status: z.enum(EXPENSE_STATUSES).optional(),
  expenseTypeId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().max(100).optional(),
};
const expenseQuery = z.object({
  ...filter,
  sort: z.enum(['spentOn', 'amount', 'type', 'status']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/** Expenses, their types, their validation and their analysis (US-27 to US-29). */
export const expenseRouter = Router();
const read = [requireSchoolUser, requirePermission('EXPENSE_READ')];
const manage = [requireSchoolUser, requirePermission('EXPENSE_MANAGE')];

expenseRouter.get('/expense-types', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listExpenseTypes(req.school) });
});

expenseRouter.post('/expense-types', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ accountCode, name: typeName }).parse(req.body);
  res.status(201).json(await createExpenseType(req.school, req.actor, body, req.correlationId));
});

expenseRouter.patch('/expense-types/:expenseTypeId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z
    .object({
      accountCode: accountCode.optional(),
      name: typeName.optional(),
      isActive: z.boolean().optional(),
    })
    .parse(req.body);
  res.json(
    await updateExpenseType(
      req.school,
      req.actor,
      z.uuid().parse(req.params.expenseTypeId),
      body,
      req.correlationId,
    ),
  );
});

expenseRouter.post('/expenses', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...body } = expenseBody.parse(req.body);
  res
    .status(201)
    .json(
      await recordExpense(
        req.school,
        req.actor,
        { ...body, schoolYearId: yearId },
        req.correlationId,
      ),
    );
});

// The text searched travels in the body, like every list of the application.
expenseRouter.post('/expenses/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, export: exportFormat, ...query } = expenseQuery.parse(req.body);
  res.json(
    await listExpenses(
      req.school,
      req.actor,
      { ...query, schoolYearId: yearId, exportFormat },
      req.correlationId,
    ),
  );
});

expenseRouter.post('/expenses/stats', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...query } = z.object(filter).parse(req.body);
  res.json(await expenseStats(req.school, { ...query, schoolYearId: yearId }));
});

expenseRouter.post(
  '/expenses/validate',
  requireSchoolUser,
  requirePermission('EXPENSE_VALIDATE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const { ids } = z.object({ ids: z.array(z.uuid()).min(1).max(500) }).parse(req.body);
    res.json(await validateExpenses(req.school, req.actor, ids, req.correlationId));
  },
);

expenseRouter.patch('/expenses/:expenseId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(
    await updateExpense(
      req.school,
      req.actor,
      z.uuid().parse(req.params.expenseId),
      expenseChange.parse(req.body),
      req.correlationId,
    ),
  );
});

// The service asks for EXPENSE_MANAGE before validation and EXPENSE_VALIDATE after it.
expenseRouter.post('/expenses/:expenseId/cancel', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ reason }).parse(req.body);
  res.json(
    await cancelExpense(
      req.school,
      req.actor,
      z.uuid().parse(req.params.expenseId),
      body.reason,
      req.correlationId,
    ),
  );
});
