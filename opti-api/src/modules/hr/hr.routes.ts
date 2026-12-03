import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { FINE_KINDS, HR_MODES, MISSED_EXIT_CREDITS } from './hr-rules.js';
import { getRules, listRuleChanges, resetRules, saveRules } from './hr-rules.service.js';
import { listSchedules, setSchedule } from './schedule.service.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fine = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const count = z.number().int().min(0).max(31);

export const hrRulesShape = z.object({
  mode: z.enum(HR_MODES),
  workStartsAt: time,
  workEndsAt: time,
  workingWeekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  fineKind: z.enum(FINE_KINDS),
  missedExitCredit: z.enum(MISSED_EXIT_CREDITS),
  missedExitCreditPercent: z.number().int().min(1).max(99).nullable(),
  missedExitFine: fine,
  missedExitFreePerMonth: count,
  missedExitSurchargeFrom: count.min(1),
  missedExitSurchargedFine: fine,
  absenceJustificationHours: z.number().int().min(0).max(720),
  isSickLeavePaid: z.boolean(),
  secondAbsenceFine: fine,
  furtherAbsenceFine: fine,
  lateToleranceMinutes: z.number().int().min(0).max(240),
  lateMajorMinutes: z.number().int().min(1).max(480),
  lateFine: fine,
  lateCountBeforeSurcharge: count,
  lateSurchargedFine: fine,
  isEarlyDepartureLate: z.boolean(),
});

const yearQuery = z.object({ yearId: z.uuid() });
const version = z.number().int().min(0);
const scheduleBody = z.object({
  days: z
    .array(z.object({ weekday: z.number().int().min(1).max(7), startsAt: time, endsAt: time }))
    .max(7),
});

/** HR rules and schedules (US-34, US-35), under /api/v1. */
export const hrRouter = Router();
const read = [requireSchoolUser, requirePermission('HR_RULES_READ')];
const manage = [requireSchoolUser, requirePermission('HR_RULES_MANAGE')];

hrRouter.get('/hr/rules', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getRules(req.school, yearQuery.parse(req.query).yearId));
});

hrRouter.put('/hr/rules', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery.extend({ version, rules: hrRulesShape }).parse(req.body);
  res.json(
    await saveRules(
      req.school,
      req.actor,
      { schoolYearId: body.yearId, version: body.version, rules: body.rules },
      req.correlationId,
    ),
  );
});

hrRouter.post('/hr/rules/reset', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = yearQuery.extend({ version }).parse(req.body);
  res.json(
    await resetRules(
      req.school,
      req.actor,
      { schoolYearId: body.yearId, version: body.version },
      req.correlationId,
    ),
  );
});

hrRouter.get('/hr/changes', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listRuleChanges(req.school, yearQuery.parse(req.query).yearId) });
});

hrRouter.get('/hr/schedules', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listSchedules(req.school) });
});

hrRouter.put('/staff/:staffMemberId/schedule', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(
    await setSchedule(
      req.school,
      req.actor,
      z.uuid().parse(req.params.staffMemberId),
      scheduleBody.parse(req.body).days,
      req.correlationId,
    ),
  );
});
