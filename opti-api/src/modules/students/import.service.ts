import { z } from 'zod';

import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { normalizePhone } from '../../common/auth/identifier.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';
import { normalizeRegistrationNumber, REGISTRATION_NUMBER } from './registration-number.js';
import { insertStudent, nextGeneratedNumber } from './student.service.js';

export const IMPORT_ROW_LIMIT = 1000;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
const today = (): string => new Date().toISOString().slice(0, 10);

const rowSchema = z.object({
  registrationNumber: optionalText(18),
  firstName: text(100),
  lastName: text(100),
  gender: z.enum(['MALE', 'FEMALE']),
  bornOn: z.iso.date().refine((date) => date >= '1950-01-01' && date < today()),
  birthPlace: text(120),
  fatherFirstName: text(100),
  motherFullName: text(200),
  neighborhood: optionalText(120),
  guardianName: text(200),
  guardianPhone: z.string().trim().min(1).max(24),
  guardianOccupation: optionalText(120),
  relationship: z.enum(['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER']).default('GUARDIAN'),
  className: text(60),
  isBoarding: z.boolean().default(false),
});
type Row = z.infer<typeof rowSchema>;

export interface ImportLineError {
  /** Field of the row the error is about; null when it concerns the whole row. */
  field: string | null;
  code: string;
}

export interface ImportLine {
  /** Line of the file, as the sender numbered it. */
  line: number;
  errors: ImportLineError[];
  /** Set once the student is created. */
  registrationNumber: string | null;
}

export interface ImportReport {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  created: number;
  lines: ImportLine[];
}

interface Checked {
  line: number;
  errors: ImportLineError[];
  row: Row | null;
  number: string | null;
  phone: string | null;
  classId: string | null;
}

const identity = (row: Pick<Row, 'firstName' | 'lastName' | 'bornOn'>): string =>
  `${row.lastName.trim().toLowerCase()}|${row.firstName.trim().toLowerCase()}|${row.bornOn}`;

/**
 * Import of students from a file read by the client (US-09). Every row is checked first; with
 * dryRun nothing is written and the report says what would happen. Otherwise the valid rows are
 * created in one transaction and the others are reported with their reasons. A guardian known
 * under a phone number, in the school or earlier in the file, is shared.
 */
export async function importStudents(
  school: SchoolContext,
  actor: Actor,
  input: { schoolYearId: string; rows: { line: number; data: unknown }[]; dryRun: boolean },
  correlationId: string,
): Promise<ImportReport> {
  return withTenant(school, async (db) => {
    await assertYearWritable(db, input.schoolYearId);
    // Locked as for a single enrollment: no other enrollment draws a number meanwhile.
    const profile = await db.query<{ registration_number_mode: 'GENERATED' | 'FREE' }>(
      'SELECT registration_number_mode FROM school_profile FOR UPDATE',
    );
    const isFree = profile.rows[0]?.registration_number_mode === 'FREE';
    const year = await db.query<{ starts_on: string }>(
      'SELECT starts_on::text FROM school_years WHERE school_year_id = $1',
      [input.schoolYearId],
    );
    const startsOn = year.rows[0]?.starts_on ?? '';
    const classes = await db.query<{ class_id: string; name: string; is_active: boolean }>(
      'SELECT class_id, lower(name) AS name, is_active FROM classes WHERE school_year_id = $1',
      [input.schoolYearId],
    );
    const classByName = new Map(classes.rows.map((item) => [item.name, item]));

    const checked: Checked[] = input.rows.map(({ line, data }) => {
      const parsed = rowSchema.safeParse(data);
      if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
        return {
          line,
          errors: fields.map((field) => ({ field, code: 'FIELD_INVALID' })),
          row: null,
          number: null,
          phone: null,
          classId: null,
        };
      }
      const row = parsed.data;
      const errors: ImportLineError[] = [];
      const schoolClass = classByName.get(row.className.toLowerCase());
      if (!schoolClass) errors.push({ field: 'className', code: 'CLASS_UNKNOWN' });
      else if (!schoolClass.is_active) errors.push({ field: 'className', code: 'CLASS_INACTIVE' });
      const phone = normalizePhone(row.guardianPhone, school.callingCode);
      if (!phone) errors.push({ field: 'guardianPhone', code: 'GUARDIAN_PHONE_INVALID' });
      let number: string | null = null;
      if (isFree) {
        number = row.registrationNumber ? normalizeRegistrationNumber(row.registrationNumber) : '';
        if (!number)
          errors.push({ field: 'registrationNumber', code: 'REGISTRATION_NUMBER_REQUIRED' });
        else if (!REGISTRATION_NUMBER.test(number))
          errors.push({ field: 'registrationNumber', code: 'REGISTRATION_NUMBER_INVALID' });
      } else if (row.registrationNumber) {
        errors.push({ field: 'registrationNumber', code: 'REGISTRATION_NUMBER_NOT_FREE' });
      }
      return { line, errors, row, number, phone, classId: schoolClass?.class_id ?? null };
    });

    // What the school already holds: numbers taken, students of the same identity, guardians.
    const numbers = checked.flatMap((item) => (item.number ? [item.number] : []));
    const taken = await db.query<{ registration_number: string }>(
      'SELECT registration_number FROM students WHERE registration_number = ANY($1::varchar[])',
      [numbers],
    );
    const takenNumbers = new Set(taken.rows.map((item) => item.registration_number));
    const known = await db.query<{ identity: string }>(
      `SELECT lower(last_name) || '|' || lower(first_name) || '|' || born_on::text AS identity
         FROM students
        WHERE (lower(last_name), lower(first_name), born_on) IN (
          SELECT lower(l), lower(f), b::date
            FROM unnest($1::varchar[], $2::varchar[], $3::varchar[]) AS t(l, f, b))`,
      [
        checked.map((item) => item.row?.lastName ?? ''),
        checked.map((item) => item.row?.firstName ?? ''),
        checked.map((item) => item.row?.bornOn ?? '1950-01-01'),
      ],
    );
    const knownStudents = new Set(known.rows.map((item) => item.identity));
    const seenNumbers = new Set<string>();
    const seenStudents = new Set<string>();
    for (const item of checked) {
      if (!item.row) continue;
      if (item.number && REGISTRATION_NUMBER.test(item.number)) {
        if (takenNumbers.has(item.number))
          item.errors.push({ field: 'registrationNumber', code: 'REGISTRATION_NUMBER_EXISTS' });
        else if (seenNumbers.has(item.number))
          item.errors.push({ field: 'registrationNumber', code: 'REGISTRATION_NUMBER_REPEATED' });
        seenNumbers.add(item.number);
      }
      const who = identity(item.row);
      if (knownStudents.has(who)) item.errors.push({ field: null, code: 'STUDENT_EXISTS' });
      else if (seenStudents.has(who)) item.errors.push({ field: null, code: 'STUDENT_REPEATED' });
      seenStudents.add(who);
    }

    const valid = checked.filter((item) => item.errors.length === 0);
    const lines: ImportLine[] = checked.map((item) => ({
      line: item.line,
      errors: item.errors,
      registrationNumber: null,
    }));
    const report: ImportReport = {
      dryRun: input.dryRun,
      total: checked.length,
      valid: valid.length,
      invalid: checked.length - valid.length,
      created: 0,
      lines,
    };
    if (input.dryRun || valid.length === 0) return report;

    const guardians = await db.query<{ guardian_id: string; phone_e164: string }>(
      'SELECT guardian_id, phone_e164 FROM guardians WHERE phone_e164 = ANY($1::varchar[])',
      [valid.map((item) => item.phone)],
    );
    const guardianByPhone = new Map(
      guardians.rows.map((item) => [item.phone_e164, item.guardian_id]),
    );
    for (const item of valid) {
      const { row, phone, classId } = item;
      if (!row || !phone || !classId) continue;
      let guardianId = guardianByPhone.get(phone);
      const guardianCreated = !guardianId;
      if (!guardianId) {
        const created = await db.query<{ guardian_id: string }>(
          `INSERT INTO guardians (full_name, phone_e164, occupation, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $4) RETURNING guardian_id`,
          [row.guardianName, phone, row.guardianOccupation, actor.userId],
        );
        guardianId = created.rows[0]?.guardian_id ?? '';
        guardianByPhone.set(phone, guardianId);
      }
      const number = isFree ? (item.number ?? '') : await nextGeneratedNumber(db, actor, startsOn);
      await insertStudent(
        db,
        actor,
        row,
        number,
        { guardianId, created: guardianCreated, relationship: row.relationship },
        { classId, schoolYearId: input.schoolYearId },
        correlationId,
      );
      const line = lines.find((entry) => entry.line === item.line);
      if (line) line.registrationNumber = number;
      report.created += 1;
    }
    await record(db, {
      action: 'CREATE',
      entity: 'students',
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Students imported from a file',
      afterState: {
        schoolYearId: input.schoolYearId,
        total: report.total,
        created: report.created,
        invalid: report.invalid,
      },
      correlationId,
    });
    return report;
  });
}
