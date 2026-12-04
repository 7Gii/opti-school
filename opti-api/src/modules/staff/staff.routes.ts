import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import {
  createStaffMember,
  getStaffMember,
  listStaff,
  PAYROLL_GROUPS,
  STAFF_KINDS,
  updateStaffMember,
} from './staff.service.js';

const name = z.string().trim().min(1).max(100);
const fields = {
  kind: z.enum(STAFF_KINDS),
  firstName: name,
  lastName: name,
  jobTitle: z.string().trim().min(1).max(120),
  gender: z.enum(['FEMALE', 'MALE']),
  phone: z.string().trim().min(6).max(20),
  // Every sheet has its account, which signs in with this e-mail (decision of 04/12/2026).
  email: z.email().max(254),
  neighborhood: z.string().trim().max(120).nullable().optional(),
  sectionId: z.uuid().nullable().optional(),
  payrollGroup: z.enum(PAYROLL_GROUPS).optional(),
  hiredOn: z.iso.date().nullable().optional(),
  userId: z.uuid().nullable().optional(),
};
const staffBody = z.object(fields);
const staffChange = z.object({ ...fields, isActive: z.boolean() }).partial();
const staffQuery = z.object({
  kind: z.enum(STAFF_KINDS).optional(),
  payrollGroup: z.enum(PAYROLL_GROUPS).optional(),
  isActive: z.boolean().optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['name', 'staffNumber', 'jobTitle', 'kind']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/** Staff sheets (US-30), under /api/v1. */
export const staffRouter = Router();
const read = [requireSchoolUser, requirePermission('STAFF_READ')];
const manage = [requireSchoolUser, requirePermission('STAFF_MANAGE')];

staffRouter.post('/staff/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { export: exportFormat, ...query } = staffQuery.parse(req.body);
  res.json(await listStaff(req.school, req.actor, { ...query, exportFormat }, req.correlationId));
});

staffRouter.post('/staff', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res
    .status(201)
    .json(
      await createStaffMember(req.school, req.actor, staffBody.parse(req.body), req.correlationId),
    );
});

staffRouter.get('/staff/:staffMemberId', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getStaffMember(req.school, req.actor, z.uuid().parse(req.params.staffMemberId)));
});

staffRouter.patch('/staff/:staffMemberId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(
    await updateStaffMember(
      req.school,
      req.actor,
      z.uuid().parse(req.params.staffMemberId),
      staffChange.parse(req.body),
      req.correlationId,
    ),
  );
});
