import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import {
  createClass,
  createLevel,
  listClasses,
  listSections,
  setSectionActive,
  updateClass,
  updateLevel,
} from './class.service.js';
import { copyClasses, duplicateClass, previewClassCopy } from './class-copy.service.js';
import { closeYear, closingCheck } from './year-closing.service.js';
import { changeYearStatus, createYear, listYears } from './year.service.js';

const name = z.string().trim().min(1).max(60);
const yearBody = z.object({
  label: z.string().trim().min(4).max(20),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
});
const closeBody = z.object({ reason: z.string().trim().min(3).max(500) });
const levelBody = z.object({
  sectionId: z.uuid(),
  name,
  sortOrder: z.number().int().min(0).max(999).optional(),
});
const levelChange = z
  .object({
    name: name.optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const capacity = z.number().int().min(1).max(500).nullable();
const classBody = z.object({
  schoolYearId: z.uuid(),
  levelId: z.uuid(),
  name,
  capacity: capacity.optional(),
});
const duplicateBody = z.object({ name, capacity: capacity.optional() });
const classChange = z
  .object({
    levelId: z.uuid().optional(),
    name: name.optional(),
    capacity: capacity.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));
const classQuery = z.object({
  yearId: z.uuid(),
  sectionId: z.uuid().optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['name', 'level', 'section', 'capacity']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  includeInactive: z.enum(['true', 'false']).optional(),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/**
 * Structure of the school (US-02), under /api/v1: every account reads the years (the top bar
 * of every screen filters on one); the sections and the classes are read with CLASS_READ, which
 * a driver or a non-teaching employee does not hold; whoever manages the settings changes them.
 */
export const structureRouter = Router();
const read = [requireSchoolUser, requirePermission('CLASS_READ')];
const manage = [requireSchoolUser, requirePermission('SCHOOL_SETTINGS_MANAGE')];

structureRouter.get('/years', requireSchoolUser, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listYears(req.school) });
});

structureRouter.post('/years', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const year = await createYear(req.school, req.actor, yearBody.parse(req.body), req.correlationId);
  res.status(201).json(year);
});

structureRouter.post('/years/:yearId/open', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const yearId = z.uuid().parse(req.params.yearId);
  res.json(
    await changeYearStatus(req.school, req.actor, yearId, { to: 'OPEN' }, req.correlationId),
  );
});

// What the year still leaves open, for the screen that prepares its closing (step 7.4).
structureRouter.get('/years/:yearId/closing-check', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await closingCheck(req.school, z.uuid().parse(req.params.yearId)));
});

structureRouter.post('/years/:yearId/close', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const yearId = z.uuid().parse(req.params.yearId);
  const { reason } = closeBody.parse(req.body);
  // The closing is refused while a receipt, an expense or a grading period is still open.
  res.json(await closeYear(req.school, req.actor, yearId, reason, req.correlationId));
});

// Copy of the classes of the previous year (decision of 01/12/2026): the plan first, then the
// classes the user kept, with their subjects and their fees.
const classCopyBody = z.object({
  sourceYearId: z.uuid(),
  classIds: z.array(z.uuid()).min(1).max(500),
});

structureRouter.get('/years/:yearId/class-copy', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await previewClassCopy(req.school, req.actor, z.uuid().parse(req.params.yearId)));
});

structureRouter.post('/years/:yearId/class-copy', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const yearId = z.uuid().parse(req.params.yearId);
  const body = classCopyBody.parse(req.body);
  res.json(await copyClasses(req.school, req.actor, yearId, body, req.correlationId));
});

structureRouter.get('/sections', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listSections(req.school) });
});

structureRouter.patch('/sections/:sectionId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const sectionId = z.uuid().parse(req.params.sectionId);
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  await setSectionActive(req.school, req.actor, sectionId, isActive, req.correlationId);
  res.json({ items: await listSections(req.school) });
});

structureRouter.post('/levels', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  await createLevel(req.school, req.actor, levelBody.parse(req.body), req.correlationId);
  res.status(201).json({ items: await listSections(req.school) });
});

structureRouter.patch('/levels/:levelId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const levelId = z.uuid().parse(req.params.levelId);
  await updateLevel(req.school, req.actor, levelId, levelChange.parse(req.body), req.correlationId);
  res.json({ items: await listSections(req.school) });
});

structureRouter.get('/classes', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = classQuery.parse(req.query);
  res.json(
    await listClasses(
      req.school,
      req.actor,
      {
        schoolYearId: query.yearId,
        sectionId: query.sectionId,
        search: query.search,
        sort: query.sort,
        direction: query.direction,
        page: query.page,
        pageSize: query.pageSize,
        includeInactive: query.includeInactive === 'true',
        exportFormat: query.export,
      },
      req.correlationId,
    ),
  );
});

structureRouter.post('/classes', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const saved = await createClass(
    req.school,
    req.actor,
    classBody.parse(req.body),
    req.correlationId,
  );
  res.status(201).json(saved);
});

// A copy of a class within its year: level, capacity, subjects and fees (decision of 05/12/2026).
structureRouter.post('/classes/:classId/duplicate', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  res
    .status(201)
    .json(
      await duplicateClass(
        req.school,
        req.actor,
        classId,
        duplicateBody.parse(req.body),
        req.correlationId,
      ),
    );
});

structureRouter.patch('/classes/:classId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const classId = z.uuid().parse(req.params.classId);
  res.json(
    await updateClass(
      req.school,
      req.actor,
      classId,
      classChange.parse(req.body),
      req.correlationId,
    ),
  );
});
