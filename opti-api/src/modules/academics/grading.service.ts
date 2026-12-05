import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';
import { readableClass } from './scope.js';

export type ScaleKind = 'NUMERIC' | 'APPRECIATION';
export type PeriodStatus = 'OPEN' | 'CLOSED';

export interface GradingPeriod {
  gradingPeriodId: string;
  rank: number;
  name: string;
  weight: string;
  startsOn: string;
  endsOn: string;
  status: PeriodStatus;
}

export interface GradingRules {
  scaleKind: ScaleKind;
  scaleMax: string | null;
  homeworkWeight: string | null;
  examWeight: string | null;
  passThreshold: string | null;
  conditionalThreshold: string | null;
}

export interface SectionGrading {
  sectionId: string;
  sectionCode: string;
  /** Null until the rules of the section are set for the year. */
  rules: GradingRules | null;
  periods: GradingPeriod[];
  /** True once a period is closed: the rules and the coefficients no longer change (US-49). */
  isLocked: boolean;
}

interface Proposal extends GradingRules {
  periods: { name: string; weight: string }[];
}

const numeric = (scaleMax: string, pass: string, conditional: string) => ({
  scaleKind: 'NUMERIC' as const,
  scaleMax,
  homeworkWeight: '40.00',
  examWeight: '60.00',
  passThreshold: pass,
  conditionalThreshold: conditional,
});
const terms = (label: string, weights: string[]) =>
  weights.map((weight, index) => ({ name: `${label} ${index + 1}`, weight }));

/**
 * Rules proposed to a school that has set none (USR section 4.12, accepted by the client on
 * condition that each school may change them). The names are content shown to people.
 */
const PROPOSALS: Record<string, Proposal> = {
  KINDERGARTEN: {
    scaleKind: 'APPRECIATION',
    scaleMax: null,
    homeworkWeight: null,
    examWeight: null,
    passThreshold: null,
    conditionalThreshold: null,
    periods: terms('Trimestre', ['1.00', '1.00', '1.00']),
  },
  PRIMARY: {
    ...numeric('10.00', '5.00', '4.50'),
    periods: terms('Trimestre', ['1.00', '1.00', '1.00']),
  },
  MIDDLE_SCHOOL: {
    ...numeric('20.00', '10.00', '9.00'),
    periods: terms('Trimestre', ['1.00', '1.00', '2.00']),
  },
  HIGH_SCHOOL: {
    ...numeric('20.00', '10.00', '9.00'),
    periods: terms('Semestre', ['1.00', '2.00']),
  },
};
/** Learning domains of the kindergarten named by the USR. */
const KINDERGARTEN_DOMAINS = ['Langage', 'Motricité', 'Éveil', 'Vie sociale'];

const audit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

interface PeriodRow {
  grading_period_id: string;
  section_id: string;
  rank: number;
  name: string;
  weight: string;
  starts_on: string;
  ends_on: string;
  status: PeriodStatus;
}

const toPeriod = (row: PeriodRow): GradingPeriod => ({
  gradingPeriodId: row.grading_period_id,
  rank: row.rank,
  name: row.name,
  weight: row.weight,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  status: row.status,
});

const PERIOD_COLUMNS = `grading_period_id, section_id, rank, name, weight::text,
  to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on, status`;

export async function findPeriods(
  db: Db,
  schoolYearId: string,
  sectionId?: string,
): Promise<(GradingPeriod & { sectionId: string })[]> {
  const rows = await db.query<PeriodRow>(
    `SELECT ${PERIOD_COLUMNS} FROM grading_periods
      WHERE school_year_id = $1 AND is_active AND ($2::uuid IS NULL OR section_id = $2)
      ORDER BY section_id, rank`,
    [schoolYearId, sectionId ?? null],
  );
  return rows.rows.map((row) => ({ ...toPeriod(row), sectionId: row.section_id }));
}

export async function findRules(
  db: Db,
  schoolYearId: string,
  sectionId: string,
): Promise<GradingRules | null> {
  const found = await db.query<{
    scale_kind: ScaleKind;
    scale_max: string | null;
    homework_weight: string | null;
    exam_weight: string | null;
    pass_threshold: string | null;
    conditional_threshold: string | null;
  }>(
    `SELECT scale_kind, scale_max::text, homework_weight::text, exam_weight::text,
            pass_threshold::text, conditional_threshold::text
       FROM grading_settings WHERE school_year_id = $1 AND section_id = $2`,
    [schoolYearId, sectionId],
  );
  const row = found.rows[0];
  return row
    ? {
        scaleKind: row.scale_kind,
        scaleMax: row.scale_max,
        homeworkWeight: row.homework_weight,
        examWeight: row.exam_weight,
        passThreshold: row.pass_threshold,
        conditionalThreshold: row.conditional_threshold,
      }
    : null;
}

async function readGrading(db: Db, schoolYearId: string): Promise<SectionGrading[]> {
  const sections = await db.query<{ section_id: string; section_code: string }>(
    'SELECT section_id, section_code FROM sections WHERE is_active ORDER BY sort_order',
  );
  const periods = await findPeriods(db, schoolYearId);
  const result: SectionGrading[] = [];
  for (const section of sections.rows) {
    const own = periods.filter((period) => period.sectionId === section.section_id);
    result.push({
      sectionId: section.section_id,
      sectionCode: section.section_code,
      rules: await findRules(db, schoolYearId, section.section_id),
      periods: own.map(({ sectionId: _sectionId, ...period }) => period),
      isLocked: own.some((period) => period.status === 'CLOSED'),
    });
  }
  return result;
}

/** Grading rules and periods of every section taught, for a school year (US-49). */
export const getGrading = (
  school: SchoolContext,
  schoolYearId: string,
): Promise<SectionGrading[]> => withTenant(school, (db) => readGrading(db, schoolYearId));

export interface RulesInput extends GradingRules {
  periods: { rank: number; name: string; weight: string; startsOn: string; endsOn: string }[];
}

async function assertUnlocked(db: Db, schoolYearId: string, sectionId: string): Promise<void> {
  const closed = await db.query(
    `SELECT 1 FROM grading_periods
      WHERE school_year_id = $1 AND section_id = $2 AND is_active AND status = 'CLOSED' LIMIT 1`,
    [schoolYearId, sectionId],
  );
  if (closed.rowCount)
    throw new AppError('GRADING_LOCKED', 409, 'A period of the section is closed');
}

async function writeRules(
  db: Db,
  actor: Actor,
  schoolYearId: string,
  sectionId: string,
  input: RulesInput,
): Promise<void> {
  await db.query(
    `INSERT INTO grading_settings (school_year_id, section_id, scale_kind, scale_max,
       homework_weight, exam_weight, pass_threshold, conditional_threshold, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
     ON CONFLICT (school_year_id, section_id) DO UPDATE SET
       scale_kind = EXCLUDED.scale_kind, scale_max = EXCLUDED.scale_max,
       homework_weight = EXCLUDED.homework_weight, exam_weight = EXCLUDED.exam_weight,
       pass_threshold = EXCLUDED.pass_threshold,
       conditional_threshold = EXCLUDED.conditional_threshold,
       updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [
      schoolYearId,
      sectionId,
      input.scaleKind,
      input.scaleMax,
      input.homeworkWeight,
      input.examWeight,
      input.passThreshold,
      input.conditionalThreshold,
      actor.userId,
    ],
  );
  const ranks = input.periods.map((period) => period.rank);
  // A period left out is switched off, unless assessments already hang on it.
  const dropped = await db.query<{ grading_period_id: string; used: boolean }>(
    `SELECT p.grading_period_id,
            EXISTS (SELECT 1 FROM assessments a
                     WHERE a.grading_period_id = p.grading_period_id AND a.is_active) AS used
       FROM grading_periods p
      WHERE p.school_year_id = $1 AND p.section_id = $2 AND p.is_active
        AND NOT (p.rank = ANY($3::smallint[]))`,
    [schoolYearId, sectionId, ranks],
  );
  if (dropped.rows.some((row) => row.used))
    throw new AppError('PERIOD_IN_USE', 409, 'A period removed has assessments');
  if (dropped.rowCount)
    await db.query(
      `UPDATE grading_periods SET is_active = FALSE, updated_at = now(), updated_by = $2
        WHERE grading_period_id = ANY($1::uuid[])`,
      [dropped.rows.map((row) => row.grading_period_id), actor.userId],
    );
  for (const period of input.periods) {
    const updated = await db.query(
      `UPDATE grading_periods SET name = $4, weight = $5, starts_on = $6, ends_on = $7,
              updated_at = now(), updated_by = $8
        WHERE school_year_id = $1 AND section_id = $2 AND rank = $3 AND is_active`,
      [
        schoolYearId,
        sectionId,
        period.rank,
        period.name.trim(),
        period.weight,
        period.startsOn,
        period.endsOn,
        actor.userId,
      ],
    );
    if (!updated.rowCount)
      await db.query(
        `INSERT INTO grading_periods (school_year_id, section_id, rank, name, weight, starts_on,
           ends_on, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
        [
          schoolYearId,
          sectionId,
          period.rank,
          period.name.trim(),
          period.weight,
          period.startsOn,
          period.endsOn,
          actor.userId,
        ],
      );
  }
}

/** Checks what the constraints cannot say with a clear code: ranks, dates inside the year. */
async function assertPeriods(db: Db, schoolYearId: string, input: RulesInput): Promise<void> {
  const year = await db.query<{ starts_on: string; ends_on: string }>(
    `SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
       FROM school_years WHERE school_year_id = $1`,
    [schoolYearId],
  );
  const bounds = year.rows[0];
  if (!bounds) throw new AppError('SCHOOL_YEAR_UNKNOWN', 400, 'Unknown school year');
  const sorted = [...input.periods].sort((a, b) => a.rank - b.rank);
  const isOrdered = sorted.every(
    (period, index) =>
      period.rank === index + 1 &&
      period.startsOn <= period.endsOn &&
      period.startsOn >= bounds.starts_on &&
      period.endsOn <= bounds.ends_on &&
      (index === 0 || period.startsOn > (sorted[index - 1]?.endsOn ?? '')),
  );
  if (!isOrdered)
    throw new AppError('PERIOD_DATES_INVALID', 400, 'Periods must follow each other in the year');
}

/** Sets the rules and the periods of a section for a year; refused once a period is closed. */
export async function setSectionGrading(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  sectionId: string,
  input: RulesInput,
  correlationId: string,
): Promise<SectionGrading[]> {
  return withTenant(school, async (db) => {
    await assertYearWritable(db, schoolYearId);
    const section = await db.query('SELECT 1 FROM sections WHERE section_id = $1 AND is_active', [
      sectionId,
    ]);
    if (!section.rowCount) throw new AppError('SECTION_UNKNOWN', 400, 'Unknown section');
    await assertUnlocked(db, schoolYearId, sectionId);
    await assertPeriods(db, schoolYearId, input);
    const before = (await readGrading(db, schoolYearId)).find(
      (item) => item.sectionId === sectionId,
    );
    await writeRules(db, actor, schoolYearId, sectionId, input);
    const all = await readGrading(db, schoolYearId);
    // The before and after states are the history of the change asked by US-49.
    await record(db, {
      ...audit(actor, correlationId),
      action: 'CONFIG_PUBLISH',
      entity: 'grading_settings',
      entityId: sectionId,
      description: 'Grading rules of a section set for the year',
      beforeState: before ? { rules: before.rules, periods: before.periods } : null,
      afterState: all.find((item) => item.sectionId === sectionId),
    });
    return all;
  });
}

const DAY = 86_400_000;
const iso = (time: number): string => new Date(time).toISOString().slice(0, 10);

/**
 * Applies the proposed rules to every section that has none yet for the year: periods share the
 * year in equal parts, and the kindergarten classes receive the domains named by the USR.
 */
export async function applyProposedGrading(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
  correlationId: string,
): Promise<SectionGrading[]> {
  return withTenant(school, async (db) => {
    await assertYearWritable(db, schoolYearId);
    const year = await db.query<{ starts_on: string; ends_on: string }>(
      `SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
         FROM school_years WHERE school_year_id = $1`,
      [schoolYearId],
    );
    const bounds = year.rows[0];
    if (!bounds) throw new AppError('SCHOOL_YEAR_UNKNOWN', 400, 'Unknown school year');
    const start = Date.parse(`${bounds.starts_on}T00:00:00Z`);
    const days = Math.round((Date.parse(`${bounds.ends_on}T00:00:00Z`) - start) / DAY) + 1;
    const applied: string[] = [];
    for (const section of await readGrading(db, schoolYearId)) {
      const proposal = PROPOSALS[section.sectionCode];
      if (section.rules || !proposal) continue;
      const count = proposal.periods.length;
      await writeRules(db, actor, schoolYearId, section.sectionId, {
        ...proposal,
        periods: proposal.periods.map((period, index) => ({
          ...period,
          rank: index + 1,
          startsOn: iso(start + Math.floor((days * index) / count) * DAY),
          endsOn: iso(start + (Math.floor((days * (index + 1)) / count) - 1) * DAY),
        })),
      });
      applied.push(section.sectionCode);
      if (section.sectionCode === 'KINDERGARTEN')
        await addKindergartenDomains(db, actor, schoolYearId, section.sectionId);
    }
    await record(db, {
      ...audit(actor, correlationId),
      action: 'CONFIG_PUBLISH',
      entity: 'grading_settings',
      entityId: schoolYearId,
      description: 'Proposed grading rules applied to the sections without rules',
      afterState: { sections: applied },
    });
    return readGrading(db, schoolYearId);
  });
}

async function addKindergartenDomains(
  db: Db,
  actor: Actor,
  schoolYearId: string,
  sectionId: string,
): Promise<void> {
  for (const name of KINDERGARTEN_DOMAINS)
    await db.query(
      `INSERT INTO subjects (name, created_by, updated_by) VALUES ($1, $2, $2)
       ON CONFLICT (lower(name)) DO NOTHING`,
      [name, actor.userId],
    );
  await db.query(
    `INSERT INTO class_subjects (school_year_id, class_id, subject_id, created_by, updated_by)
     SELECT c.school_year_id, c.class_id, s.subject_id, $3, $3
       FROM classes c
       JOIN levels l ON l.level_id = c.level_id
       JOIN subjects s ON lower(s.name) = ANY($4::text[]) AND s.is_active
      WHERE c.school_year_id = $1 AND l.section_id = $2 AND c.is_active
     ON CONFLICT (class_id, subject_id) DO NOTHING`,
    [schoolYearId, sectionId, actor.userId, KINDERGARTEN_DOMAINS.map((name) => name.toLowerCase())],
  );
}

/** Period under lock, with its year; the transitions of a period go through here. */
async function lockPeriod(
  db: Db,
  gradingPeriodId: string,
): Promise<PeriodRow & { school_year_id: string }> {
  const found = await db.query<PeriodRow & { school_year_id: string }>(
    `SELECT ${PERIOD_COLUMNS}, school_year_id FROM grading_periods
      WHERE grading_period_id = $1 AND is_active FOR UPDATE`,
    [gradingPeriodId],
  );
  const row = found.rows[0];
  if (!row) throw notFound();
  return row;
}

/**
 * Closes a period (its grades freeze, US-50) or reopens it with a reason. The only two
 * transitions of a period: OPEN to CLOSED, CLOSED to OPEN.
 */
export async function changePeriodStatus(
  school: SchoolContext,
  actor: Actor,
  gradingPeriodId: string,
  target: PeriodStatus,
  reason: string | null,
  correlationId: string,
): Promise<GradingPeriod> {
  return withTenant(school, async (db) => {
    const period = await lockPeriod(db, gradingPeriodId);
    await assertYearWritable(db, period.school_year_id);
    if (period.status === target)
      throw new AppError('TRANSITION_NOT_ALLOWED', 409, 'The period is already in this state');
    if (target === 'OPEN' && !reason?.trim())
      throw new AppError('REASON_REQUIRED', 400, 'Reopening a period needs a reason');
    const updated = await db.query<PeriodRow>(
      `UPDATE grading_periods
          SET status = $2::text, closed_at = CASE WHEN $2::text = 'CLOSED' THEN now() END,
              closed_by = CASE WHEN $2::text = 'CLOSED' THEN $3::uuid END,
              updated_at = now(), updated_by = $3::uuid
        WHERE grading_period_id = $1 RETURNING ${PERIOD_COLUMNS}`,
      [gradingPeriodId, target, actor.userId],
    );
    await record(db, {
      ...audit(actor, correlationId),
      action: 'STATUS_CHANGE',
      entity: 'grading_periods',
      entityId: gradingPeriodId,
      description: target === 'CLOSED' ? 'Grading period closed' : 'Grading period reopened',
      reason: reason?.trim() ?? null,
      beforeState: { status: period.status },
      afterState: { status: target },
    });
    return toPeriod(updated.rows[0] as PeriodRow);
  });
}

export interface Subject {
  subjectId: string;
  name: string;
  isActive: boolean;
}

export const listSubjects = (school: SchoolContext): Promise<Subject[]> =>
  withTenant(school, async (db) => {
    const rows = await db.query<{ subject_id: string; name: string; is_active: boolean }>(
      'SELECT subject_id, name, is_active FROM subjects ORDER BY lower(name)',
    );
    return rows.rows.map((row) => ({
      subjectId: row.subject_id,
      name: row.name,
      isActive: row.is_active,
    }));
  });

const subjectExists = (): AppError =>
  new AppError('SUBJECT_EXISTS', 409, 'A subject has this name');

export async function saveSubject(
  school: SchoolContext,
  actor: Actor,
  input: { subjectId?: string; name?: string; isActive?: boolean },
  correlationId: string,
): Promise<Subject> {
  try {
    return await withTenant(school, async (db) => {
      const saved = input.subjectId
        ? await db.query<{ subject_id: string; name: string; is_active: boolean }>(
            `UPDATE subjects SET name = COALESCE($2, name), is_active = COALESCE($3, is_active),
                    updated_at = now(), updated_by = $4
              WHERE subject_id = $1 RETURNING subject_id, name, is_active`,
            [input.subjectId, input.name?.trim() ?? null, input.isActive ?? null, actor.userId],
          )
        : await db.query<{ subject_id: string; name: string; is_active: boolean }>(
            `INSERT INTO subjects (name, created_by, updated_by) VALUES ($1, $2, $2)
             RETURNING subject_id, name, is_active`,
            [input.name?.trim(), actor.userId],
          );
      const row = saved.rows[0];
      if (!row) throw notFound();
      const subject = { subjectId: row.subject_id, name: row.name, isActive: row.is_active };
      await record(db, {
        ...audit(actor, correlationId),
        action: input.subjectId ? 'UPDATE' : 'CREATE',
        entity: 'subjects',
        entityId: subject.subjectId,
        description: input.subjectId ? 'Subject changed' : 'Subject created',
        afterState: subject,
      });
      return subject;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw subjectExists();
    throw error;
  }
}

export interface ClassSubject {
  subjectId: string;
  name: string;
  coefficient: string;
  /** Teachers of the subject in the class, by their account (US-31). */
  teacherIds: string[];
}

export async function findClassSubjects(db: Db, classId: string): Promise<ClassSubject[]> {
  const rows = await db.query<{
    subject_id: string;
    name: string;
    coefficient: string;
    teacher_ids: string[];
  }>(
    `SELECT cs.subject_id, s.name, cs.coefficient::text,
            COALESCE(array_agg(t.user_id ORDER BY t.user_id)
                     FILTER (WHERE t.user_id IS NOT NULL), '{}') AS teacher_ids
       FROM class_subjects cs
       JOIN subjects s ON s.subject_id = cs.subject_id
       LEFT JOIN teaching_assignments t
         ON t.class_id = cs.class_id AND t.subject_id = cs.subject_id AND t.is_active
      WHERE cs.class_id = $1 AND cs.is_active
      GROUP BY cs.subject_id, s.name, cs.coefficient
      ORDER BY lower(s.name)`,
    [classId],
  );
  return rows.rows.map((row) => ({
    subjectId: row.subject_id,
    name: row.name,
    coefficient: row.coefficient,
    teacherIds: row.teacher_ids,
  }));
}

export const listClassSubjects = (
  school: SchoolContext,
  actor: Actor,
  classId: string,
): Promise<ClassSubject[]> =>
  withTenant(school, async (db) => {
    await readableClass(db, actor, classId);
    return findClassSubjects(db, classId);
  });

/**
 * Sets the subjects of classes of the same year and their coefficients (US-49): the list given
 * replaces the active subjects of each class. Refused once a period of the section is closed.
 */
export async function setClassSubjects(
  school: SchoolContext,
  actor: Actor,
  classIds: string[],
  items: { subjectId: string; coefficient: string }[],
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const classes = await db.query<{
      class_id: string;
      school_year_id: string;
      section_id: string;
    }>(
      `SELECT c.class_id, c.school_year_id, l.section_id FROM classes c
         JOIN levels l ON l.level_id = c.level_id WHERE c.class_id = ANY($1::uuid[])`,
      [classIds],
    );
    if (classes.rowCount !== new Set(classIds).size)
      throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class');
    const subjects = await db.query(
      'SELECT 1 FROM subjects WHERE subject_id = ANY($1::uuid[]) AND is_active',
      [items.map((item) => item.subjectId)],
    );
    if (subjects.rowCount !== new Set(items.map((item) => item.subjectId)).size)
      throw new AppError('SUBJECT_UNKNOWN', 400, 'Unknown subject');
    for (const target of classes.rows) {
      await assertYearWritable(db, target.school_year_id);
      await assertUnlocked(db, target.school_year_id, target.section_id);
      await db.query(
        `UPDATE class_subjects SET is_active = FALSE, updated_at = now(), updated_by = $3
          WHERE class_id = $1 AND is_active AND NOT (subject_id = ANY($2::uuid[]))`,
        [target.class_id, items.map((item) => item.subjectId), actor.userId],
      );
      for (const item of items)
        await db.query(
          `INSERT INTO class_subjects (school_year_id, class_id, subject_id, coefficient,
             created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $5)
           ON CONFLICT (class_id, subject_id) DO UPDATE SET
             coefficient = EXCLUDED.coefficient, is_active = TRUE,
             updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [target.school_year_id, target.class_id, item.subjectId, item.coefficient, actor.userId],
        );
      await record(db, {
        ...audit(actor, correlationId),
        action: 'CONFIG_PUBLISH',
        entity: 'class_subjects',
        entityId: target.class_id,
        description: 'Subjects and coefficients of a class set',
        afterState: { items },
      });
    }
  });
}

export interface SubjectLine {
  subjectId: string;
  coefficient: string;
}

/** Active subjects of classes and their coefficient, on active subjects only. */
export async function subjectsOfClasses(
  db: Db,
  classIds: string[],
): Promise<Map<string, SubjectLine[]>> {
  const rows = await db.query<{ class_id: string; subject_id: string; coefficient: string }>(
    `SELECT cs.class_id, cs.subject_id, cs.coefficient::text AS coefficient
       FROM class_subjects cs
       JOIN subjects s ON s.subject_id = cs.subject_id AND s.is_active
      WHERE cs.class_id = ANY($1::uuid[]) AND cs.is_active
      ORDER BY lower(s.name)`,
    [classIds],
  );
  const lines = new Map<string, SubjectLine[]>();
  for (const row of rows.rows)
    lines.set(row.class_id, [
      ...(lines.get(row.class_id) ?? []),
      { subjectId: row.subject_id, coefficient: row.coefficient },
    ]);
  return lines;
}

/** Sections of a year whose subjects and coefficients a closed period freezes (US-49). */
export async function lockedSections(db: Db, schoolYearId: string): Promise<Set<string>> {
  const rows = await db.query<{ section_id: string }>(
    `SELECT DISTINCT section_id FROM grading_periods
      WHERE school_year_id = $1 AND is_active AND status = 'CLOSED'`,
    [schoolYearId],
  );
  return new Set(rows.rows.map((row) => row.section_id));
}

/**
 * Gives a class copied from a previous year the subjects and coefficients of the class it comes
 * from. The caller has checked that its section is not frozen; runs in its transaction.
 */
export async function copyClassSubjects(
  db: Db,
  actor: Actor,
  target: {
    classId: string;
    schoolYearId: string;
    copiedFromClassId: string;
    /** A duplicate of a class of the same year, rather than a class of the previous year. */
    isSameYear?: boolean;
  },
  items: SubjectLine[],
  correlationId: string,
): Promise<void> {
  if (!items.length) return;
  for (const item of items)
    await db.query(
      `INSERT INTO class_subjects (school_year_id, class_id, subject_id, coefficient,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING class_subject_id`,
      [target.schoolYearId, target.classId, item.subjectId, item.coefficient, actor.userId],
    );
  await record(db, {
    ...audit(actor, correlationId),
    action: 'CONFIG_PUBLISH',
    entity: 'class_subjects',
    entityId: target.classId,
    description: target.isSameYear
      ? 'Subjects and coefficients of a class copied from a class of the same year'
      : 'Subjects and coefficients of a class copied from a previous school year',
    afterState: { items, copiedFromClassId: target.copiedFromClassId },
  });
}

/**
 * Grading periods of a year still open: their grades would freeze unchecked at the closing.
 * Only a period that can hold grades counts, and only such a period can be closed from the
 * results of a class: an active period of a section with an active class in the year. A period
 * removed from the rules (inactive, never closed) or of a section the school does not teach that
 * year would otherwise block the closing for good.
 */
export async function countOpenPeriods(db: Db, schoolYearId: string): Promise<number> {
  const found = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM grading_periods p
      WHERE p.school_year_id = $1 AND p.status = 'OPEN' AND p.is_active
        AND EXISTS (SELECT 1 FROM classes c
                      JOIN levels l ON l.level_id = c.level_id
                     WHERE c.school_year_id = p.school_year_id AND c.is_active
                       AND l.section_id = p.section_id)`,
    [schoolYearId],
  );
  return found.rows[0]?.count ?? 0;
}
