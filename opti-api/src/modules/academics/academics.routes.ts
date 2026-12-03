import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { withTenant } from '../../db/tenant.js';
import {
  APPRECIATIONS,
  ASSESSMENT_KINDS,
  createAssessment,
  getGradeSheet,
  GRADE_STATUSES,
  listAssessments,
  removeAssessment,
  saveGrades,
} from './assessment.service.js';
import {
  excuseMark,
  getAttendanceSettings,
  HALF_DAYS,
  listAttendanceStats,
  MARK_STATUSES,
  openSession,
  saveMarks,
  setAttendanceSettings,
} from './attendance.service.js';
import { getAnnualResults, getPeriodAverages, setAnnualResult } from './average.service.js';
import {
  applyProposedGrading,
  changePeriodStatus,
  getGrading,
  listClassSubjects,
  listSubjects,
  saveSubject,
  setClassSubjects,
  setSectionGrading,
} from './grading.service.js';
import { generateReportCards, listReportCards, sendReportCards } from './report-card.service.js';
import { listReadableClasses } from './scope.js';
import { listTeachers, setTeacherAssignments } from './teaching.service.js';

/** A grade, a scale or a weight travels as a decimal string with two decimals at most. */
const decimal = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/);
const positive = decimal.refine((value) => Number(value) > 0);
const reason = z.string().trim().min(3).max(500);
const yearQuery = z.object({ yearId: z.uuid() });
const gradingBody = z
  .object({
    yearId: z.uuid(),
    sectionId: z.uuid(),
    scaleKind: z.enum(['NUMERIC', 'APPRECIATION']),
    scaleMax: positive.nullable(),
    homeworkWeight: decimal.nullable(),
    examWeight: decimal.nullable(),
    passThreshold: positive.nullable(),
    conditionalThreshold: positive.nullable(),
    periods: z
      .array(
        z.object({
          rank: z.number().int().min(1).max(6),
          name: z.string().trim().min(1).max(40),
          weight: positive,
          startsOn: z.iso.date(),
          endsOn: z.iso.date(),
        }),
      )
      .min(1)
      .max(6),
  })
  .refine((body) => {
    const figures = [
      body.scaleMax,
      body.homeworkWeight,
      body.examWeight,
      body.passThreshold,
      body.conditionalThreshold,
    ];
    if (body.scaleKind === 'APPRECIATION') return figures.every((value) => value === null);
    return (
      figures.every((value) => value !== null) &&
      Number(body.homeworkWeight) + Number(body.examWeight) === 100 &&
      Number(body.passThreshold) <= Number(body.scaleMax) &&
      Number(body.conditionalThreshold) <= Number(body.passThreshold)
    );
  });
const subjectBody = z.object({ name: z.string().trim().min(1).max(80) });
const subjectChange = z
  .object({ name: z.string().trim().min(1).max(80).optional(), isActive: z.boolean().optional() })
  .refine((body) => body.name !== undefined || body.isActive !== undefined);
const classSubjectsBody = z.object({
  classIds: z.array(z.uuid()).min(1).max(100),
  items: z
    .array(z.object({ subjectId: z.uuid(), coefficient: positive }))
    .max(40)
    .refine((items) => new Set(items.map((item) => item.subjectId)).size === items.length),
});
const assignmentsBody = z.object({
  yearId: z.uuid(),
  items: z.array(z.object({ classId: z.uuid(), subjectId: z.uuid() })).max(200),
});
const assessmentBody = z.object({
  classId: z.uuid(),
  subjectId: z.uuid(),
  gradingPeriodId: z.uuid(),
  kind: z.enum(ASSESSMENT_KINDS),
  title: z.string().trim().min(1).max(80),
  heldOn: z.iso.date(),
  scaleMax: positive.nullable().optional(),
  // Same bounds as ck_assessments_weight: the database never has to refuse it.
  weight: positive.refine((value) => Number(value) <= 10).optional(),
});
const assessmentQuery = z.object({
  classId: z.uuid(),
  periodId: z.uuid().optional(),
  subjectId: z.uuid().optional(),
});
const gradesBody = z.object({
  items: z
    .array(
      z.object({
        enrollmentId: z.uuid(),
        status: z.enum(GRADE_STATUSES),
        value: decimal.nullable().optional(),
        appreciation: z.enum(APPRECIATIONS).nullable().optional(),
        // The version read with the sheet, null for a line without a grade: always sent.
        version: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
          .nullable(),
      }),
    )
    .min(1)
    .max(300)
    .refine((items) => new Set(items.map((item) => item.enrollmentId)).size === items.length),
});
const annualBody = z.object({
  examOutcome: z.enum(['PASSED', 'FAILED']).nullable(),
  councilDecision: z.enum(['PASS', 'CONDITIONAL_PASS', 'REPEAT']).nullable(),
  reason: reason.nullable().optional(),
});

const channel = z.enum(['SMS', 'WHATSAPP']);
const sessionBody = z.object({
  classId: z.uuid(),
  heldOn: z.iso.date(),
  halfDay: z.enum(HALF_DAYS),
});
const marksBody = z.object({
  items: z
    .array(z.object({ enrollmentId: z.uuid(), status: z.enum(MARK_STATUSES) }))
    .min(1)
    .max(200),
});
const excuseBody = z
  .object({ isExcused: z.boolean(), reason: reason.nullable().optional() })
  .refine((body) => !body.isExcused || Boolean(body.reason));
const attendanceQueryBody = z.object({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().trim().max(80).optional(),
  sort: z.enum(['student', 'class', 'absences', 'unexcused', 'lates']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});
const attendanceSettingsBody = z.object({
  absenceAlertEnabled: z.boolean(),
  absenceAlertChannel: channel,
});
const cardsBody = z.object({ classId: z.uuid(), periodId: z.uuid() });
const sendCardsBody = cardsBody.extend({ channel, dryRun: z.boolean().default(false) });

/**
 * Academics (US-31, US-49 to US-51), under /api/v1. Reading asks for ACADEMICS_READ and the
 * services narrow a teacher to the classes taught; the rules ask for ACADEMICS_MANAGE.
 */
export const academicsRouter = Router();
const read = [requireSchoolUser, requirePermission('ACADEMICS_READ')];
const manage = [requireSchoolUser, requirePermission('ACADEMICS_MANAGE')];
const oversee = [requireSchoolUser, requirePermission('ACADEMICS_OVERSEE')];

academicsRouter.get('/academics/classes', ...read, async (req, res) => {
  const { school, actor } = req;
  if (!school || !actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId } = yearQuery.parse(req.query);
  res.json({ items: await withTenant(school, (db) => listReadableClasses(db, actor, yearId)) });
});

academicsRouter.get('/grading/settings', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ sections: await getGrading(req.school, yearQuery.parse(req.query).yearId) });
});

academicsRouter.post('/grading/settings/propose', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId } = yearQuery.parse(req.body);
  res.json({
    sections: await applyProposedGrading(req.school, req.actor, yearId, req.correlationId),
  });
});

academicsRouter.put('/grading/settings', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, sectionId, ...rules } = gradingBody.parse(req.body);
  res.json({
    sections: await setSectionGrading(
      req.school,
      req.actor,
      yearId,
      sectionId,
      rules,
      req.correlationId,
    ),
  });
});

academicsRouter.post('/grading/periods/:periodId/close', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const periodId = z.uuid().parse(req.params.periodId);
  res.json(
    await changePeriodStatus(req.school, req.actor, periodId, 'CLOSED', null, req.correlationId),
  );
});

academicsRouter.post('/grading/periods/:periodId/reopen', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const periodId = z.uuid().parse(req.params.periodId);
  const body = z.object({ reason }).parse(req.body);
  res.json(
    await changePeriodStatus(
      req.school,
      req.actor,
      periodId,
      'OPEN',
      body.reason,
      req.correlationId,
    ),
  );
});

academicsRouter.get('/subjects', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listSubjects(req.school) });
});

academicsRouter.post('/subjects', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = subjectBody.parse(req.body);
  res.status(201).json(await saveSubject(req.school, req.actor, body, req.correlationId));
});

academicsRouter.patch('/subjects/:subjectId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const subjectId = z.uuid().parse(req.params.subjectId);
  const body = subjectChange.parse(req.body);
  res.json(await saveSubject(req.school, req.actor, { subjectId, ...body }, req.correlationId));
});

academicsRouter.get('/classes/:classId/subjects', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  res.json({ items: await listClassSubjects(req.school, req.actor, classId) });
});

academicsRouter.put('/class-subjects', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = classSubjectsBody.parse(req.body);
  await setClassSubjects(req.school, req.actor, body.classIds, body.items, req.correlationId);
  res.status(204).end();
});

// The list carries the phone of each teacher: it is for those who oversee the school.
academicsRouter.get('/teachers', ...oversee, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listTeachers(req.school, yearQuery.parse(req.query).yearId) });
});

academicsRouter.put('/teachers/:userId/assignments', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const userId = z.uuid().parse(req.params.userId);
  const body = assignmentsBody.parse(req.body);
  res.json(
    await setTeacherAssignments(
      req.school,
      req.actor,
      { userId, schoolYearId: body.yearId, items: body.items },
      req.correlationId,
    ),
  );
});

academicsRouter.get('/assessments', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = assessmentQuery.parse(req.query);
  res.json({
    items: await listAssessments(req.school, req.actor, {
      classId: query.classId,
      gradingPeriodId: query.periodId,
      subjectId: query.subjectId,
    }),
  });
});

// The service asks for GRADE_ENTER on a class and subject taught, or ACADEMICS_MANAGE.
academicsRouter.post('/assessments', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = assessmentBody.parse(req.body);
  res.status(201).json(await createAssessment(req.school, req.actor, body, req.correlationId));
});

academicsRouter.delete('/assessments/:assessmentId', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const assessmentId = z.uuid().parse(req.params.assessmentId);
  await removeAssessment(req.school, req.actor, assessmentId, req.correlationId);
  res.status(204).end();
});

academicsRouter.get('/assessments/:assessmentId/grades', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getGradeSheet(req.school, req.actor, z.uuid().parse(req.params.assessmentId)));
});

academicsRouter.put('/assessments/:assessmentId/grades', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const assessmentId = z.uuid().parse(req.params.assessmentId);
  const body = gradesBody.parse(req.body);
  res.json(await saveGrades(req.school, req.actor, assessmentId, body.items, req.correlationId));
});

academicsRouter.get('/classes/:classId/averages', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  const { periodId } = z.object({ periodId: z.uuid() }).parse(req.query);
  res.json(await getPeriodAverages(req.school, req.actor, classId, periodId));
});

academicsRouter.get('/classes/:classId/annual-results', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getAnnualResults(req.school, req.actor, z.uuid().parse(req.params.classId)));
});

academicsRouter.put('/enrollments/:enrollmentId/annual-result', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const enrollmentId = z.uuid().parse(req.params.enrollmentId);
  const body = annualBody.parse(req.body);
  await setAnnualResult(
    req.school,
    req.actor,
    enrollmentId,
    {
      examOutcome: body.examOutcome,
      councilDecision: body.councilDecision,
      reason: body.reason ?? null,
    },
    req.correlationId,
  );
  res.status(204).end();
});

// Attendance (US-53, US-54). The service asks for ATTENDANCE_ENTER on a class taught, or
// ACADEMICS_MANAGE.
academicsRouter.post('/attendance/sessions', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = sessionBody.parse(req.body);
  res.json(await openSession(req.school, req.actor, body, req.correlationId));
});

academicsRouter.put('/attendance/sessions/:sessionId/marks', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const sessionId = z.uuid().parse(req.params.sessionId);
  const body = marksBody.parse(req.body);
  res.json(await saveMarks(req.school, req.actor, sessionId, body.items, req.correlationId));
});

academicsRouter.patch(
  '/attendance/marks/:markId',
  requireSchoolUser,
  requirePermission('ATTENDANCE_EXCUSE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const markId = z.uuid().parse(req.params.markId);
    const body = excuseBody.parse(req.body);
    await excuseMark(
      req.school,
      req.actor,
      markId,
      { isExcused: body.isExcused, reason: body.isExcused ? (body.reason ?? null) : null },
      req.correlationId,
    );
    res.status(204).end();
  },
);

// Asked for by POST: a student name searched never travels in a URL.
academicsRouter.post('/attendance/stats/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, export: exportFormat, ...query } = attendanceQueryBody.parse(req.body);
  res.json(
    await listAttendanceStats(
      req.school,
      req.actor,
      { schoolYearId: yearId, exportFormat, ...query },
      req.correlationId,
    ),
  );
});

academicsRouter.get('/attendance/settings', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getAttendanceSettings(req.school));
});

academicsRouter.put('/attendance/settings', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = attendanceSettingsBody.parse(req.body);
  res.json(await setAttendanceSettings(req.school, req.actor, body, req.correlationId));
});

// Report cards (US-52).
academicsRouter.get('/report-cards', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = cardsBody.parse(req.query);
  res.json(await listReportCards(req.school, req.actor, query.classId, query.periodId));
});

academicsRouter.post('/report-cards/generate', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = cardsBody.parse(req.body);
  res.json(
    await generateReportCards(
      req.school,
      req.actor,
      body.classId,
      body.periodId,
      req.correlationId,
    ),
  );
});

academicsRouter.post('/report-cards/send', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = sendCardsBody.parse(req.body);
  res.json(
    await sendReportCards(
      req.school,
      req.actor,
      {
        classId: body.classId,
        gradingPeriodId: body.periodId,
        channel: body.channel,
        dryRun: body.dryRun,
      },
      req.correlationId,
    ),
  );
});
