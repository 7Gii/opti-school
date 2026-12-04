import sharp from 'sharp';

import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { normalizePhone } from '../../common/auth/identifier.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { detectFileType } from '../../common/storage/file-type.js';
import { type Db, withTenant } from '../../db/tenant.js';
import {
  type DownloadLink,
  downloadLink,
  downloadLinks,
  removeFile,
  uploadFile,
} from '../files/file.service.js';
import { assertYearWritable } from '../structure/year.service.js';
import {
  formatRegistrationNumber,
  normalizeRegistrationNumber,
  REGISTRATION_NUMBER,
  yearCode,
} from './registration-number.js';

export type Gender = 'MALE' | 'FEMALE';
export type Relationship = 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';

export interface StudentGuardian {
  guardianId: string;
  fullName: string;
  phone: string;
  occupation: string | null;
  neighborhood: string | null;
  relationship: Relationship;
  isPrimary: boolean;
}

export interface StudentEnrollment {
  enrollmentId: string;
  schoolYearId: string;
  schoolYearLabel: string;
  classId: string;
  className: string;
  kind: 'NEW' | 'RETURNING';
  status: 'ACTIVE' | 'INACTIVE';
  enrolledOn: string;
  isConditionalPass: boolean;
  isBoarding: boolean;
}

export interface Student {
  studentId: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string | null;
  healthNotes: string | null;
  hasPhoto: boolean;
  isActive: boolean;
  guardians: StudentGuardian[];
  /** Most recent school year first. */
  enrollments: StudentEnrollment[];
}

interface StudentRow {
  student_id: string;
  registration_number: string;
  first_name: string;
  last_name: string;
  gender: Gender;
  born_on: string;
  birth_place: string;
  father_first_name: string;
  mother_full_name: string;
  neighborhood: string | null;
  health_notes: string | null;
  has_photo: boolean;
  is_active: boolean;
}

async function findStudent(db: Db, studentId: string): Promise<Student> {
  const student = await db.query<StudentRow>(
    `SELECT student_id, registration_number, first_name, last_name, gender, born_on::text,
            birth_place, father_first_name, mother_full_name, neighborhood, health_notes,
            photo_attachment_id IS NOT NULL AS has_photo, is_active
       FROM students WHERE student_id = $1`,
    [studentId],
  );
  const row = student.rows[0];
  if (!row) throw notFound();
  const guardians = await db.query<{
    guardian_id: string;
    full_name: string;
    phone_e164: string;
    occupation: string | null;
    neighborhood: string | null;
    relationship: Relationship;
    is_primary: boolean;
  }>(
    `SELECT g.guardian_id, g.full_name, g.phone_e164, g.occupation, g.neighborhood,
            sg.relationship, sg.is_primary
       FROM student_guardians sg
       JOIN guardians g ON g.guardian_id = sg.guardian_id
      WHERE sg.student_id = $1 AND sg.is_active
      ORDER BY sg.is_primary DESC, sg.created_at`,
    [studentId],
  );
  const enrollments = await db.query<{
    enrollment_id: string;
    school_year_id: string;
    label: string;
    class_id: string;
    class_name: string;
    kind: 'NEW' | 'RETURNING';
    status: 'ACTIVE' | 'INACTIVE';
    enrolled_on: string;
    is_conditional_pass: boolean;
    is_boarding: boolean;
  }>(
    `SELECT e.enrollment_id, e.school_year_id, y.label, e.class_id, c.name AS class_name, e.kind,
            e.status, e.enrolled_on::text, e.is_conditional_pass, e.is_boarding
       FROM enrollments e
       JOIN school_years y ON y.school_year_id = e.school_year_id
       JOIN classes c ON c.class_id = e.class_id
      WHERE e.student_id = $1
      ORDER BY y.starts_on DESC`,
    [studentId],
  );
  return {
    studentId: row.student_id,
    registrationNumber: row.registration_number,
    firstName: row.first_name,
    lastName: row.last_name,
    gender: row.gender,
    bornOn: row.born_on,
    birthPlace: row.birth_place,
    fatherFirstName: row.father_first_name,
    motherFullName: row.mother_full_name,
    neighborhood: row.neighborhood,
    healthNotes: row.health_notes,
    hasPhoto: row.has_photo,
    isActive: row.is_active,
    guardians: guardians.rows.map((guardian) => ({
      guardianId: guardian.guardian_id,
      fullName: guardian.full_name,
      phone: guardian.phone_e164,
      occupation: guardian.occupation,
      neighborhood: guardian.neighborhood,
      relationship: guardian.relationship,
      isPrimary: guardian.is_primary,
    })),
    enrollments: enrollments.rows.map((enrollment) => ({
      enrollmentId: enrollment.enrollment_id,
      schoolYearId: enrollment.school_year_id,
      schoolYearLabel: enrollment.label,
      classId: enrollment.class_id,
      className: enrollment.class_name,
      kind: enrollment.kind,
      status: enrollment.status,
      enrolledOn: enrollment.enrolled_on,
      isConditionalPass: enrollment.is_conditional_pass,
      isBoarding: enrollment.is_boarding,
    })),
  };
}

/** File of one student: identity, guardians and enrollments (US-13). */
export const getStudent = (school: SchoolContext, studentId: string): Promise<Student> =>
  withTenant(school, (db) => findStudent(db, studentId));

export interface KnownGuardian {
  guardianId: string;
  fullName: string;
  phone: string;
  occupation: string | null;
  neighborhood: string | null;
}

/**
 * Guardian already known under a phone number, so that brothers and sisters share one
 * guardian instead of a copy each. Null when the number is free or is not a phone number.
 */
export async function findGuardianByPhone(
  school: SchoolContext,
  rawPhone: string,
): Promise<KnownGuardian | null> {
  const phone = normalizePhone(rawPhone, school.callingCode);
  if (!phone) return null;
  return withTenant(school, async (db) => {
    const found = await db.query<{
      guardian_id: string;
      full_name: string;
      phone_e164: string;
      occupation: string | null;
      neighborhood: string | null;
    }>(
      `SELECT guardian_id, full_name, phone_e164, occupation, neighborhood
         FROM guardians WHERE phone_e164 = $1 AND is_active`,
      [phone],
    );
    const row = found.rows[0];
    if (!row) return null;
    return {
      guardianId: row.guardian_id,
      fullName: row.full_name,
      phone: row.phone_e164,
      occupation: row.occupation,
      neighborhood: row.neighborhood,
    };
  });
}

export type GuardianInput =
  | { guardianId: string; relationship: Relationship }
  | {
      fullName: string;
      phone: string;
      occupation?: string | null;
      neighborhood?: string | null;
      relationship: Relationship;
    };

export interface StudentRegistration {
  /** Typed when the school chose FREE numbers; refused otherwise. */
  registrationNumber?: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood?: string | null;
  healthNotes?: string | null;
  guardian: GuardianInput;
  classId: string;
  isBoarding?: boolean;
}

// A generated number can meet one typed while the school used FREE numbers: the next is tried.
const GENERATION_ATTEMPTS = 50;

export async function nextGeneratedNumber(db: Db, actor: Actor, startsOn: string): Promise<string> {
  const code = yearCode(startsOn);
  for (let attempt = 0; attempt < GENERATION_ATTEMPTS; attempt += 1) {
    const next = await db.query<{ last_value: number }>(
      `INSERT INTO registration_number_sequences (year_code, last_value, created_by, updated_by)
       VALUES ($1, 1, $2, $2)
       ON CONFLICT (year_code) DO UPDATE
         SET last_value = registration_number_sequences.last_value + 1, updated_at = now(),
             updated_by = $2
       RETURNING last_value`,
      [code, actor.userId],
    );
    const candidate = formatRegistrationNumber(code, next.rows[0]?.last_value ?? 0);
    const taken = await db.query('SELECT 1 FROM students WHERE registration_number = $1', [
      candidate,
    ]);
    if (!taken.rowCount) return candidate;
  }
  throw new AppError('REGISTRATION_NUMBER_UNAVAILABLE', 409, 'No free registration number');
}

async function chooseRegistrationNumber(
  db: Db,
  actor: Actor,
  typed: string | undefined,
  startsOn: string,
): Promise<string> {
  // The row of the profile is locked: two enrollments of a school never draw the same number.
  const profile = await db.query<{ registration_number_mode: 'GENERATED' | 'FREE' }>(
    'SELECT registration_number_mode FROM school_profile FOR UPDATE',
  );
  if (profile.rows[0]?.registration_number_mode !== 'FREE') {
    if (typed)
      throw new AppError(
        'REGISTRATION_NUMBER_NOT_FREE',
        400,
        'The school generates its registration numbers',
      );
    return nextGeneratedNumber(db, actor, startsOn);
  }
  if (!typed)
    throw new AppError('REGISTRATION_NUMBER_REQUIRED', 400, 'The registration number is required');
  const number = normalizeRegistrationNumber(typed);
  if (!REGISTRATION_NUMBER.test(number))
    throw new AppError('REGISTRATION_NUMBER_INVALID', 400, 'Invalid registration number');
  const taken = await db.query('SELECT 1 FROM students WHERE registration_number = $1', [number]);
  if (taken.rowCount)
    throw new AppError('REGISTRATION_NUMBER_EXISTS', 409, 'The registration number is taken');
  return number;
}

async function resolveGuardian(
  db: Db,
  actor: Actor,
  input: GuardianInput,
  callingCode: string | null,
): Promise<{ guardianId: string; created: boolean }> {
  if ('guardianId' in input) {
    const known = await db.query(
      'SELECT 1 FROM guardians WHERE guardian_id = $1 AND is_active FOR SHARE',
      [input.guardianId],
    );
    if (!known.rowCount) throw new AppError('GUARDIAN_UNKNOWN', 400, 'Unknown guardian');
    return { guardianId: input.guardianId, created: false };
  }
  const phone = normalizePhone(input.phone, callingCode);
  if (!phone) throw new AppError('GUARDIAN_PHONE_INVALID', 400, 'Invalid phone number');
  // ON CONFLICT settles two enrollments that bring the same new phone number at once.
  const created = await db.query<{ guardian_id: string }>(
    `INSERT INTO guardians (full_name, phone_e164, occupation, neighborhood, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $5)
     ON CONFLICT (phone_e164) DO NOTHING
     RETURNING guardian_id`,
    [
      input.fullName.trim(),
      phone,
      input.occupation?.trim() || null,
      input.neighborhood?.trim() || null,
      actor.userId,
    ],
  );
  const guardianId = created.rows[0]?.guardian_id;
  if (!guardianId) {
    // The form then offers to attach the guardian already known under this number.
    const existing = await db.query<{ guardian_id: string }>(
      'SELECT guardian_id FROM guardians WHERE phone_e164 = $1',
      [phone],
    );
    throw new AppError('GUARDIAN_EXISTS', 409, 'A guardian has this phone number', {
      guardianId: existing.rows[0]?.guardian_id ?? null,
    });
  }
  return { guardianId, created: true };
}

export interface ClassTarget {
  classId: string;
  schoolYearId: string;
}

/** Writes the student, the link to the guardian, the enrollment of the year and their audit. */
export async function insertStudent(
  db: Db,
  actor: Actor,
  input: Omit<StudentRegistration, 'guardian' | 'classId' | 'registrationNumber'>,
  registrationNumber: string,
  guardian: { guardianId: string; created: boolean; relationship: Relationship },
  target: ClassTarget,
  correlationId: string,
): Promise<string> {
  const created = await db.query<{ student_id: string }>(
    `INSERT INTO students (registration_number, first_name, last_name, gender, born_on,
       birth_place, father_first_name, mother_full_name, neighborhood, health_notes,
       created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
     RETURNING student_id`,
    [
      registrationNumber,
      input.firstName.trim(),
      input.lastName.trim(),
      input.gender,
      input.bornOn,
      input.birthPlace.trim(),
      input.fatherFirstName.trim(),
      input.motherFullName.trim(),
      input.neighborhood?.trim() || null,
      input.healthNotes?.trim() || null,
      actor.userId,
    ],
  );
  const studentId = created.rows[0]?.student_id ?? '';
  await db.query(
    `INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary,
       created_by, updated_by)
     VALUES ($1, $2, $3, TRUE, $4, $4)`,
    [studentId, guardian.guardianId, guardian.relationship, actor.userId],
  );
  const enrollment = await db.query<{ enrollment_id: string }>(
    `INSERT INTO enrollments (student_id, school_year_id, class_id, kind, is_boarding,
       created_by, updated_by)
     VALUES ($1, $2, $3, 'NEW', $4, $5, $5)
     RETURNING enrollment_id`,
    [studentId, target.schoolYearId, target.classId, input.isBoarding ?? false, actor.userId],
  );
  // Identifiers only: the identity of a minor stays out of the audit log.
  await record(db, {
    action: 'CREATE',
    entity: 'students',
    entityId: studentId,
    actorId: actor.userId,
    actorKind: 'SCHOOL_USER',
    dataClass: 'D2_PERSONAL',
    description: 'Student enrolled (NEW)',
    afterState: {
      registrationNumber,
      enrollmentId: enrollment.rows[0]?.enrollment_id ?? null,
      schoolYearId: target.schoolYearId,
      classId: target.classId,
      guardianId: guardian.guardianId,
      guardianCreated: guardian.created,
    },
    correlationId,
  });
  return studentId;
}

/**
 * Enrolls a new student in a class (US-08): the student, the guardian (new or already known),
 * their link and the enrollment of the year are written together or not at all.
 */
export async function registerStudent(
  school: SchoolContext,
  actor: Actor,
  input: StudentRegistration,
  correlationId: string,
): Promise<Student> {
  return withTenant(school, async (db) => {
    const target = await db.query<{
      school_year_id: string;
      starts_on: string;
      is_active: boolean;
    }>(
      `SELECT c.school_year_id, y.starts_on::text, c.is_active
         FROM classes c JOIN school_years y ON y.school_year_id = c.school_year_id
        WHERE c.class_id = $1 FOR SHARE OF c`,
      [input.classId],
    );
    const schoolClass = target.rows[0];
    if (!schoolClass) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class');
    if (!schoolClass.is_active)
      throw new AppError('CLASS_INACTIVE', 409, 'The class is switched off');
    await assertYearWritable(db, schoolClass.school_year_id);

    const registrationNumber = await chooseRegistrationNumber(
      db,
      actor,
      input.registrationNumber,
      schoolClass.starts_on,
    );
    const guardian = await resolveGuardian(db, actor, input.guardian, school.callingCode);
    const studentId = await insertStudent(
      db,
      actor,
      input,
      registrationNumber,
      { ...guardian, relationship: input.guardian.relationship },
      { classId: input.classId, schoolYearId: schoolClass.school_year_id },
      correlationId,
    );
    return findStudent(db, studentId);
  });
}

export interface StudentChange {
  firstName?: string;
  lastName?: string;
  gender?: Gender;
  bornOn?: string;
  birthPlace?: string;
  fatherFirstName?: string;
  motherFullName?: string;
  neighborhood?: string | null;
  healthNotes?: string | null;
  /** Details of the primary guardian; a guardian is shared, so its brothers and sisters follow. */
  guardian?: {
    fullName?: string;
    phone?: string;
    occupation?: string | null;
    relationship?: Relationship;
  };
  /** Enrollment of one school year: class, status and boarding. */
  enrollment?: {
    schoolYearId: string;
    classId?: string;
    status?: 'ACTIVE' | 'INACTIVE';
    isBoarding?: boolean;
  };
}

const STUDENT_COLUMNS = {
  firstName: 'first_name',
  lastName: 'last_name',
  gender: 'gender',
  bornOn: 'born_on',
  birthPlace: 'birth_place',
  fatherFirstName: 'father_first_name',
  motherFullName: 'mother_full_name',
  neighborhood: 'neighborhood',
  healthNotes: 'health_notes',
} as const;

const cleaned = (value: string | null): string | null =>
  value === null ? null : value.trim() || null;

async function changeGuardian(
  db: Db,
  actor: Actor,
  studentId: string,
  change: NonNullable<StudentChange['guardian']>,
  callingCode: string | null,
): Promise<string[]> {
  const link = await db.query<{ student_guardian_id: string; guardian_id: string }>(
    `SELECT sg.student_guardian_id, sg.guardian_id FROM student_guardians sg
      WHERE sg.student_id = $1 AND sg.is_primary AND sg.is_active FOR UPDATE`,
    [studentId],
  );
  const primary = link.rows[0];
  if (!primary) throw new AppError('GUARDIAN_UNKNOWN', 400, 'The student has no primary guardian');
  const changed: string[] = [];
  let phone: string | null = null;
  if (change.phone !== undefined) {
    phone = normalizePhone(change.phone, callingCode);
    if (!phone) throw new AppError('GUARDIAN_PHONE_INVALID', 400, 'Invalid phone number');
    const other = await db.query(
      'SELECT 1 FROM guardians WHERE phone_e164 = $1 AND guardian_id <> $2',
      [phone, primary.guardian_id],
    );
    if (other.rowCount)
      throw new AppError('GUARDIAN_EXISTS', 409, 'A guardian has this phone number');
    changed.push('guardian.phone');
  }
  if (change.fullName !== undefined) changed.push('guardian.fullName');
  if (change.occupation !== undefined) changed.push('guardian.occupation');
  if (changed.length > 0)
    await db.query(
      `UPDATE guardians
          SET full_name = COALESCE($2::varchar, full_name), phone_e164 = COALESCE($3::varchar, phone_e164),
              occupation = CASE WHEN $4::boolean THEN $5::varchar ELSE occupation END,
              updated_at = now(), updated_by = $6
        WHERE guardian_id = $1`,
      [
        primary.guardian_id,
        change.fullName?.trim() ?? null,
        phone,
        change.occupation !== undefined,
        cleaned(change.occupation ?? null),
        actor.userId,
      ],
    );
  if (change.relationship !== undefined) {
    await db.query(
      `UPDATE student_guardians SET relationship = $2, updated_at = now(), updated_by = $3
        WHERE student_guardian_id = $1`,
      [primary.student_guardian_id, change.relationship, actor.userId],
    );
    changed.push('guardian.relationship');
  }
  return changed;
}

async function changeEnrollment(
  db: Db,
  actor: Actor,
  studentId: string,
  change: NonNullable<StudentChange['enrollment']>,
): Promise<{ changed: string[]; before: unknown; after: unknown }> {
  await assertYearWritable(db, change.schoolYearId);
  const found = await db.query<{
    enrollment_id: string;
    class_id: string;
    status: 'ACTIVE' | 'INACTIVE';
    is_boarding: boolean;
  }>(
    `SELECT enrollment_id, class_id, status, is_boarding FROM enrollments
      WHERE student_id = $1 AND school_year_id = $2 FOR UPDATE`,
    [studentId, change.schoolYearId],
  );
  const before = found.rows[0];
  if (!before) throw new AppError('ENROLLMENT_UNKNOWN', 400, 'No enrollment for this year');
  const next = {
    classId: change.classId ?? before.class_id,
    status: change.status ?? before.status,
    isBoarding: change.isBoarding ?? before.is_boarding,
  };
  if (next.classId !== before.class_id) {
    const target = await db.query<{ is_active: boolean }>(
      'SELECT is_active FROM classes WHERE class_id = $1 AND school_year_id = $2 FOR SHARE',
      [next.classId, change.schoolYearId],
    );
    if (!target.rows[0]) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class for this year');
    if (!target.rows[0].is_active)
      throw new AppError('CLASS_INACTIVE', 409, 'The class is switched off');
  }
  await db.query(
    `UPDATE enrollments SET class_id = $2, status = $3, is_boarding = $4, updated_at = now(),
            updated_by = $5 WHERE enrollment_id = $1`,
    [before.enrollment_id, next.classId, next.status, next.isBoarding, actor.userId],
  );
  const changed = [
    ...(next.classId !== before.class_id ? ['enrollment.classId'] : []),
    ...(next.status !== before.status ? ['enrollment.status'] : []),
    ...(next.isBoarding !== before.is_boarding ? ['enrollment.isBoarding'] : []),
  ];
  return {
    changed,
    before: { classId: before.class_id, status: before.status, isBoarding: before.is_boarding },
    after: next,
  };
}

/**
 * Changes the file of a student (US-13): identity, parents, health, the details of the primary
 * guardian, and the class, status or boarding of one school year. The audit names the fields
 * changed, never their personal content.
 */
export async function updateStudent(
  school: SchoolContext,
  actor: Actor,
  studentId: string,
  change: StudentChange,
  correlationId: string,
): Promise<Student> {
  return withTenant(school, async (db) => {
    const locked = await db.query('SELECT 1 FROM students WHERE student_id = $1 FOR UPDATE', [
      studentId,
    ]);
    if (!locked.rowCount) throw notFound();
    const changed: string[] = [];
    const sets: string[] = [];
    const values: unknown[] = [studentId, actor.userId];
    for (const [field, column] of Object.entries(STUDENT_COLUMNS)) {
      const value = change[field as keyof typeof STUDENT_COLUMNS];
      if (value === undefined) continue;
      values.push(typeof value === 'string' ? value.trim() || null : value);
      sets.push(`${column} = $${values.length}`);
      changed.push(field);
    }
    if (sets.length > 0)
      await db.query(
        `UPDATE students SET ${sets.join(', ')}, updated_at = now(), updated_by = $2
          WHERE student_id = $1`,
        values,
      );
    if (change.guardian)
      changed.push(
        ...(await changeGuardian(db, actor, studentId, change.guardian, school.callingCode)),
      );
    const enrollment = change.enrollment
      ? await changeEnrollment(db, actor, studentId, change.enrollment)
      : null;
    if (enrollment) changed.push(...enrollment.changed);
    if (changed.length > 0)
      await record(db, {
        action: 'UPDATE',
        entity: 'students',
        entityId: studentId,
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D2_PERSONAL',
        description: 'File of the student changed',
        beforeState: enrollment?.changed.length ? { enrollment: enrollment.before } : undefined,
        afterState: {
          changedFields: changed,
          ...(enrollment?.changed.length ? { enrollment: enrollment.after } : {}),
        },
        correlationId,
      });
    return findStudent(db, studentId);
  });
}

export const PHOTO_SIZE = 512;
// A picture larger than this is refused before it is decoded (decompression bomb).
const MAX_PIXELS = 40_000_000;

async function findPhoto(db: Db, studentId: string, lock = false): Promise<string | null> {
  const found = await db.query<{ photo_attachment_id: string | null }>(
    `SELECT photo_attachment_id FROM students WHERE student_id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [studentId],
  );
  if (!found.rows[0]) throw notFound();
  return found.rows[0].photo_attachment_id;
}

async function setPhotoAttachment(
  db: Db,
  actor: Actor,
  studentId: string,
  attachmentId: string | null,
  correlationId: string,
): Promise<void> {
  await db.query(
    `UPDATE students SET photo_attachment_id = $2, updated_at = now(), updated_by = $3
      WHERE student_id = $1`,
    [studentId, attachmentId, actor.userId],
  );
  await record(db, {
    action: 'UPDATE',
    entity: 'students',
    entityId: studentId,
    actorId: actor.userId,
    actorKind: 'SCHOOL_USER',
    dataClass: 'D2_PERSONAL',
    description: attachmentId ? 'Photo of the student replaced' : 'Photo of the student removed',
    correlationId,
  });
}

/** Photo of a student: a PNG or JPEG picture, reduced to 512 px and stored as JPEG (US-08). */
export async function setStudentPhoto(
  school: SchoolContext,
  actor: Actor,
  studentId: string,
  file: { name: string; content: Buffer },
  correlationId: string,
): Promise<Student> {
  const type = detectFileType(file.content);
  if (!type || !type.contentType.startsWith('image/'))
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The photo must be a PNG or JPEG picture');
  let reduced: Buffer;
  try {
    // The metadata of the camera (place, device) are not kept.
    reduced = await sharp(file.content, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The picture could not be read');
  }
  const before = await withTenant(school, (db) => findPhoto(db, studentId));
  const attachment = await uploadFile(
    school,
    actor,
    {
      dataClass: 'students',
      entity: 'students',
      entityId: studentId,
      originalName: 'photo.jpg',
      content: reduced,
    },
    correlationId,
  );
  await withTenant(school, (db) =>
    setPhotoAttachment(db, actor, studentId, attachment.attachmentId, correlationId),
  );
  if (before) await removeFile(school, actor, before, correlationId);
  return getStudent(school, studentId);
}

export async function removeStudentPhoto(
  school: SchoolContext,
  actor: Actor,
  studentId: string,
  correlationId: string,
): Promise<Student> {
  const before = await withTenant(school, async (db) => {
    const attachmentId = await findPhoto(db, studentId, true);
    if (attachmentId) await setPhotoAttachment(db, actor, studentId, null, correlationId);
    return attachmentId;
  });
  if (before) await removeFile(school, actor, before, correlationId);
  return getStudent(school, studentId);
}

/** Signed link to the photo of a student; null when there is none. */
export async function studentPhotoLink(
  school: SchoolContext,
  actor: Actor,
  studentId: string,
  correlationId: string,
): Promise<DownloadLink | null> {
  const attachmentId = await withTenant(school, (db) => findPhoto(db, studentId));
  if (!attachmentId) return null;
  return downloadLink(school, actor, attachmentId, correlationId);
}

/** Photos asked at once for one page of a list: more is refused at the route. */
export const PHOTO_LINKS_LIMIT = 100;

/**
 * Signed links to the photos of several students, for a list shown as cards: one request and
 * one audit entry for the page instead of one per student. A student without a photo, or
 * unknown, is simply left out.
 */
export async function studentPhotoLinks(
  school: SchoolContext,
  actor: Actor,
  studentIds: readonly string[],
  correlationId: string,
): Promise<{ studentId: string; url: string }[]> {
  const photos = await withTenant(school, async (db) => {
    const found = await db.query<{ student_id: string; photo_attachment_id: string }>(
      `SELECT student_id, photo_attachment_id FROM students
        WHERE student_id = ANY($1::uuid[]) AND photo_attachment_id IS NOT NULL`,
      [studentIds],
    );
    return found.rows;
  });
  const links = await downloadLinks(
    school,
    actor,
    'students',
    photos.map((photo) => photo.photo_attachment_id),
    correlationId,
  );
  return photos.flatMap((photo) => {
    const link = links.get(photo.photo_attachment_id);
    return link ? [{ studentId: photo.student_id, url: link.url }] : [];
  });
}
