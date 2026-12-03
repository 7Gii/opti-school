import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { PAYROLL_GROUPS } from '../staff/staff.service.js';
import {
  clockHistory,
  clockQr,
  enterClock,
  HISTORY_SITUATIONS,
  justifyAbsence,
  listClockStaff,
  myClock,
  scanClock,
} from './clock.service.js';

const date = z.iso.date();
const reason = z.string().trim().min(3).max(500);
const manualBody = z.object({
  staffMemberId: z.uuid(),
  workedOn: date,
  kind: z.enum(['ARRIVAL', 'DEPARTURE']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  reason,
});
const justificationBody = z.object({
  yearId: z.uuid(),
  staffMemberId: z.uuid(),
  absentOn: date,
  kind: z.enum(['SICK', 'OTHER']),
  note: reason,
});
const historyBody = z.object({
  yearId: z.uuid(),
  from: date,
  to: date,
  staffMemberId: z.uuid().optional(),
  payrollGroup: z.enum(PAYROLL_GROUPS).optional(),
  situation: z.enum(HISTORY_SITUATIONS).optional(),
  search: z.string().max(100).optional(),
  view: z.enum(['SUMMARY', 'DAILY']).default('SUMMARY'),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/** Clocking of the staff (US-36), under /api/v1. */
export const clockRouter = Router();
const self = [requireSchoolUser, requirePermission('CLOCK_SELF')];
const read = [requireSchoolUser, requirePermission('CLOCK_READ')];
const manage = [requireSchoolUser, requirePermission('CLOCK_MANAGE')];

clockRouter.get('/clock/me', ...self, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId } = z.object({ yearId: z.uuid() }).parse(req.query);
  res.json(await myClock(req.school, req.actor, yearId));
});

// A scan needs the session of the person: the QR code alone never clocks anybody in.
clockRouter.post('/clock/scan', ...self, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.body);
  res.status(201).json(await scanClock(req.school, req.actor, token, req.correlationId));
});

clockRouter.get('/clock/qr', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.set('Cache-Control', 'no-store');
  res.json(await clockQr(req.school));
});

clockRouter.post('/clock', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res
    .status(201)
    .json(await enterClock(req.school, req.actor, manualBody.parse(req.body), req.correlationId));
});

clockRouter.post('/clock/justifications', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...body } = justificationBody.parse(req.body);
  res
    .status(201)
    .json(
      await justifyAbsence(
        req.school,
        req.actor,
        { ...body, schoolYearId: yearId },
        req.correlationId,
      ),
    );
});

clockRouter.get('/clock/staff', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listClockStaff(req.school) });
});

// The history names people: its filters travel in the body, never in a URL.
clockRouter.post('/clock/history/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, export: exportFormat, ...query } = historyBody.parse(req.body);
  res.json(
    await clockHistory(
      req.school,
      req.actor,
      { ...query, schoolYearId: yearId, exportFormat },
      req.correlationId,
    ),
  );
});
