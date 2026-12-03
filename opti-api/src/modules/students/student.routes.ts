import { Router } from 'express';
import { z } from 'zod';

import {
  getProposal,
  listConditionalPasses,
  reenroll,
  searchCandidates,
} from './reenrollment.service.js';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { IMPORT_ROW_LIMIT, importStudents } from './import.service.js';
import { listStudents } from './list.service.js';
import { readMultipart } from '../files/multipart.js';
import {
  findGuardianByPhone,
  updateStudent,
  getStudent,
  PHOTO_LINKS_LIMIT,
  registerStudent,
  removeStudentPhoto,
  setStudentPhoto,
  studentPhotoLink,
  studentPhotoLinks,
} from './student.service.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const relationship = z.enum(['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER']);
const today = (): string => new Date().toISOString().slice(0, 10);

const registrationBody = z.object({
  registrationNumber: z.string().trim().min(3).max(18).optional(),
  firstName: text(100),
  lastName: text(100),
  gender: z.enum(['MALE', 'FEMALE']),
  bornOn: z.iso.date().refine((date) => date >= '1950-01-01' && date < today()),
  birthPlace: text(120),
  fatherFirstName: text(100),
  motherFullName: text(200),
  neighborhood: optionalText(120),
  healthNotes: optionalText(1000),
  guardian: z.union([
    z.strictObject({ guardianId: z.uuid(), relationship }),
    z.strictObject({
      fullName: text(200),
      phone: z.string().trim().min(6).max(24),
      occupation: optionalText(120),
      neighborhood: optionalText(120),
      relationship,
    }),
  ]),
  classId: z.uuid(),
  isBoarding: z.boolean().optional(),
});

/** Students (US-08, US-13), under /api/v1. */
export const studentRouter = Router();
const read = [requireSchoolUser, requirePermission('STUDENT_READ')];
const manage = [requireSchoolUser, requirePermission('STUDENT_MANAGE')];

studentRouter.post('/students', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const saved = await registerStudent(
    req.school,
    req.actor,
    registrationBody.parse(req.body),
    req.correlationId,
  );
  res.status(201).json(saved);
});

const listBody = z.strictObject({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  kind: z.enum(['NEW', 'RETURNING']).optional(),
  gender: z.enum(['MALE', 'FEMALE']).optional(),
  boarding: z.boolean().optional(),
  incomplete: z.boolean().optional(),
  search: z.string().max(100).optional(),
  sort: z.enum(['name', 'registrationNumber', 'class', 'enrolledOn', 'bornOn']).optional(),
  direction: z.enum(['asc', 'desc']).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

// The list is asked for by POST: a name or a phone number searched never travels in a URL,
// which proxies and browsers keep.
studentRouter.post('/students/query', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const query = listBody.parse(req.body);
  res.json(
    await listStudents(
      req.school,
      req.actor,
      {
        schoolYearId: query.yearId,
        classId: query.classId,
        sectionId: query.sectionId,
        status: query.status,
        kind: query.kind,
        gender: query.gender,
        isBoarding: query.boarding,
        isIncomplete: query.incomplete,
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

const changeBody = z
  .strictObject({
    firstName: text(100).optional(),
    lastName: text(100).optional(),
    gender: z.enum(['MALE', 'FEMALE']).optional(),
    bornOn: z.iso
      .date()
      .refine((date) => date >= '1950-01-01' && date < today())
      .optional(),
    birthPlace: text(120).optional(),
    fatherFirstName: text(100).optional(),
    motherFullName: text(200).optional(),
    neighborhood: optionalText(120),
    healthNotes: optionalText(1000),
    guardian: z
      .strictObject({
        fullName: text(200).optional(),
        phone: z.string().trim().min(6).max(24).optional(),
        occupation: optionalText(120),
        relationship: relationship.optional(),
      })
      .optional(),
    enrollment: z
      .strictObject({
        yearId: z.uuid(),
        classId: z.uuid().optional(),
        status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
        isBoarding: z.boolean().optional(),
      })
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined));

studentRouter.patch('/students/:studentId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const studentId = z.uuid().parse(req.params.studentId);
  const { enrollment, ...change } = changeBody.parse(req.body);
  res.json(
    await updateStudent(
      req.school,
      req.actor,
      studentId,
      {
        ...change,
        ...(enrollment
          ? {
              enrollment: {
                schoolYearId: enrollment.yearId,
                classId: enrollment.classId,
                status: enrollment.status,
                isBoarding: enrollment.isBoarding,
              },
            }
          : {}),
      },
      req.correlationId,
    ),
  );
});

const importBody = z.object({
  yearId: z.uuid(),
  dryRun: z.boolean(),
  rows: z
    .array(z.object({ line: z.number().int().min(1).max(100_000), data: z.unknown() }))
    .min(1)
    .max(IMPORT_ROW_LIMIT),
});

studentRouter.post('/students/import', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = importBody.parse(req.body);
  res.json(
    await importStudents(
      req.school,
      req.actor,
      { schoolYearId: body.yearId, rows: body.rows, dryRun: body.dryRun },
      req.correlationId,
    ),
  );
});

studentRouter.get('/students/:studentId', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getStudent(req.school, z.uuid().parse(req.params.studentId)));
});

// Photos of one page of the list shown as cards. The identifiers travel in the body.
const photoLinksBody = z.object({ studentIds: z.array(z.uuid()).min(1).max(PHOTO_LINKS_LIMIT) });

studentRouter.post('/students/photo-urls', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { studentIds } = photoLinksBody.parse(req.body);
  res.json({
    items: await studentPhotoLinks(req.school, req.actor, studentIds, req.correlationId),
  });
});

studentRouter.get('/students/:studentId/photo-url', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const studentId = z.uuid().parse(req.params.studentId);
  res.json({ photo: await studentPhotoLink(req.school, req.actor, studentId, req.correlationId) });
});

studentRouter.post('/students/:studentId/photo', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const studentId = z.uuid().parse(req.params.studentId);
  const upload = await readMultipart(req);
  if (!upload.file) throw new AppError('VALIDATION_FAILED', 400, 'A file is required');
  res
    .status(201)
    .json(await setStudentPhoto(req.school, req.actor, studentId, upload.file, req.correlationId));
});

studentRouter.delete('/students/:studentId/photo', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const studentId = z.uuid().parse(req.params.studentId);
  res.json(await removeStudentPhoto(req.school, req.actor, studentId, req.correlationId));
});

// The phone number travels in the body: it never appears in a URL nor in an access log.
studentRouter.post('/guardians/lookup', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const { phone } = z.object({ phone: z.string().trim().min(6).max(24) }).parse(req.body);
  res.json({ guardian: await findGuardianByPhone(req.school, phone) });
});

// Re-enrollment (US-10) and conditional passes (US-11). A name searched travels in the body.
const searchBody = z.object({ yearId: z.uuid(), search: z.string().trim().min(2).max(80) });
const reenrollBody = z.object({
  studentId: z.uuid(),
  classId: z.uuid(),
  isConditionalPass: z.boolean().default(false),
  isBoarding: z.boolean().default(false),
});

studentRouter.post('/reenrollment/search', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const body = searchBody.parse(req.body);
  res.json({ items: await searchCandidates(req.school, body.yearId, body.search) });
});

studentRouter.get('/reenrollment/:studentId/proposal', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const studentId = z.uuid().parse(req.params.studentId);
  const { yearId } = z.object({ yearId: z.uuid() }).parse(req.query);
  res.json(await getProposal(req.school, studentId, yearId));
});

studentRouter.post('/enrollments', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = reenrollBody.parse(req.body);
  res.status(201).json(await reenroll(req.school, req.actor, body, req.correlationId));
});

studentRouter.post('/conditional-passes/query', ...read, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId } = z.object({ yearId: z.uuid() }).parse(req.body);
  res.json(await listConditionalPasses(req.school, yearId));
});
