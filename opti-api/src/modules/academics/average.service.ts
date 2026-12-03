import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';
import { type Appreciation } from './assessment.service.js';
import {
  annualAverage,
  type AssessmentKind,
  type Decision,
  decisionOf,
  finalDecision,
  generalAverage,
  type GradeEntry,
  type GradeStatus,
  isOnHonorRoll,
  type Mention,
  mentionOf,
  ranks,
  round2,
  type Rules,
  subjectAverage,
} from './averages.js';
import {
  type ClassSubject,
  findClassSubjects,
  findPeriods,
  findRules,
  type GradingPeriod,
  type GradingRules,
} from './grading.service.js';
import { type ClassRef, readableClass } from './scope.js';

export interface RosterStudent {
  enrollmentId: string;
  studentId: string;
  firstName: string;
  lastName: string;
  registrationNumber: string;
  gender: 'MALE' | 'FEMALE';
}

export interface PeriodLine {
  /** Average by subject, in the scale of the section; null when nothing counts. */
  subjects: Record<string, number | null>;
  /** Last appreciation by subject, in a section graded without figures. */
  appreciations: Record<string, Appreciation | null>;
  average: number | null;
  rank: number | null;
}

export interface ClassComputation {
  target: ClassRef;
  rules: GradingRules | null;
  numeric: Rules | null;
  periods: GradingPeriod[];
  subjects: ClassSubject[];
  roster: RosterStudent[];
  /** Period id, then enrollment id. */
  lines: Map<string, Map<string, PeriodLine>>;
  /** Grades not entered yet, by period: an assessment without a line for an active student. */
  missing: Map<string, number>;
  assessmentCounts: Map<string, number>;
}

const toRules = (rules: GradingRules | null): Rules | null =>
  rules?.scaleKind === 'NUMERIC'
    ? {
        scaleMax: Number(rules.scaleMax),
        homeworkWeight: Number(rules.homeworkWeight),
        examWeight: Number(rules.examWeight),
        passThreshold: Number(rules.passThreshold),
        conditionalThreshold: Number(rules.conditionalThreshold),
      }
    : null;

interface GradeRow {
  grading_period_id: string;
  subject_id: string;
  enrollment_id: string | null;
  assessment_id: string;
  kind: AssessmentKind;
  scale_max: string | null;
  weight: string;
  held_on: string;
  status: GradeStatus | null;
  value: string | null;
  appreciation: Appreciation | null;
}

/**
 * Everything the averages of a class come from, computed once: rules, periods, subjects, the
 * active students and, for each period, their averages and ranks. Nothing is stored (US-51).
 * A student named in alsoEnrollmentId is computed even when no longer active.
 */
export async function computeClass(
  db: Db,
  target: ClassRef,
  alsoEnrollmentId?: string,
): Promise<ClassComputation> {
  const rules = await findRules(db, target.schoolYearId, target.sectionId);
  const numeric = toRules(rules);
  const periods = await findPeriods(db, target.schoolYearId, target.sectionId);
  const subjects = await findClassSubjects(db, target.classId);
  const students = await db.query<{
    enrollment_id: string;
    student_id: string;
    first_name: string;
    last_name: string;
    registration_number: string;
    gender: 'MALE' | 'FEMALE';
  }>(
    `SELECT e.enrollment_id, st.student_id, st.first_name, st.last_name, st.registration_number,
            st.gender
       FROM enrollments e JOIN students st ON st.student_id = e.student_id
      WHERE e.class_id = $1 AND (e.status = 'ACTIVE' OR e.enrollment_id = $2)
      ORDER BY lower(st.last_name), lower(st.first_name), st.registration_number`,
    [target.classId, alsoEnrollmentId ?? null],
  );
  const roster = students.rows.map((row) => ({
    enrollmentId: row.enrollment_id,
    studentId: row.student_id,
    firstName: row.first_name,
    lastName: row.last_name,
    registrationNumber: row.registration_number,
    gender: row.gender,
  }));
  const grades = await db.query<GradeRow>(
    `SELECT a.grading_period_id, a.subject_id, g.enrollment_id, a.assessment_id, a.kind,
            a.scale_max::text, a.weight::text, to_char(a.held_on, 'YYYY-MM-DD') AS held_on,
            g.status, g.value::text, g.appreciation
       FROM assessments a
       LEFT JOIN grades g ON g.assessment_id = a.assessment_id
      WHERE a.class_id = $1 AND a.is_active
      ORDER BY a.held_on, a.assessment_id`,
    [target.classId],
  );
  const taught = new Set(subjects.map((subject) => subject.subjectId));
  const rows = grades.rows.filter((row) => taught.has(row.subject_id));
  const lines = new Map<string, Map<string, PeriodLine>>();
  const missing = new Map<string, number>();
  const assessmentCounts = new Map<string, number>();
  for (const period of periods) {
    const own = rows.filter((row) => row.grading_period_id === period.gradingPeriodId);
    const assessmentIds = new Set(own.map((row) => row.assessment_id));
    assessmentCounts.set(period.gradingPeriodId, assessmentIds.size);
    const entered = own.filter(
      (row) => row.enrollment_id && roster.some((s) => s.enrollmentId === row.enrollment_id),
    ).length;
    missing.set(period.gradingPeriodId, assessmentIds.size * roster.length - entered);
    const byStudent = new Map<string, PeriodLine>();
    for (const student of roster) {
      const mine = own.filter((row) => row.enrollment_id === student.enrollmentId);
      const averages: Record<string, number | null> = {};
      const appreciations: Record<string, Appreciation | null> = {};
      for (const subject of subjects) {
        const inSubject = mine.filter((row) => row.subject_id === subject.subjectId);
        appreciations[subject.subjectId] =
          inSubject.filter((row) => row.appreciation).at(-1)?.appreciation ?? null;
        const entries: GradeEntry[] = inSubject
          .filter((row) => row.status !== null && row.scale_max !== null)
          .map((row) => ({
            kind: row.kind,
            scaleMax: Number(row.scale_max),
            weight: Number(row.weight),
            status: row.status as GradeStatus,
            value: row.value === null ? null : Number(row.value),
          }));
        averages[subject.subjectId] = numeric ? subjectAverage(entries, numeric) : null;
      }
      byStudent.set(student.enrollmentId, {
        subjects: averages,
        appreciations,
        average: generalAverage(
          subjects.map((subject) => ({
            average: averages[subject.subjectId] ?? null,
            coefficient: Number(subject.coefficient),
          })),
        ),
        rank: null,
      });
    }
    const ordered = roster.map((student) => byStudent.get(student.enrollmentId) as PeriodLine);
    ranks(ordered.map((line) => line.average)).forEach((rank, index) => {
      (ordered[index] as PeriodLine).rank = rank;
    });
    lines.set(period.gradingPeriodId, byStudent);
  }
  return { target, rules, numeric, periods, subjects, roster, lines, missing, assessmentCounts };
}

const mean = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? round2(known.reduce((sum, value) => sum + value, 0) / known.length) : null;
};

export interface PeriodAverages {
  classId: string;
  className: string;
  scaleKind: 'NUMERIC' | 'APPRECIATION' | null;
  scaleMax: string | null;
  period: GradingPeriod;
  subjects: { subjectId: string; name: string; coefficient: string; classAverage: number | null }[];
  students: {
    enrollmentId: string;
    studentId: string;
    studentName: string;
    registrationNumber: string;
    subjects: Record<string, number | null>;
    appreciations: Record<string, Appreciation | null>;
    average: number | null;
    rank: number | null;
    mention: Mention | null;
    isOnHonorRoll: boolean;
  }[];
  classAverage: number | null;
  assessmentCount: number;
  missingGradeCount: number;
}

export function buildPeriodAverages(
  computed: ClassComputation,
  gradingPeriodId: string,
): PeriodAverages {
  const period = computed.periods.find((item) => item.gradingPeriodId === gradingPeriodId);
  const lines = computed.lines.get(gradingPeriodId);
  if (!period || !lines) throw new AppError('PERIOD_UNKNOWN', 400, 'Unknown period for this class');
  const scaleMax = computed.numeric?.scaleMax ?? null;
  const students = computed.roster.map((student) => {
    const line = lines.get(student.enrollmentId) as PeriodLine;
    return {
      enrollmentId: student.enrollmentId,
      studentId: student.studentId,
      studentName: `${student.lastName} ${student.firstName}`,
      registrationNumber: student.registrationNumber,
      subjects: line.subjects,
      appreciations: line.appreciations,
      average: line.average,
      rank: line.rank,
      mention: scaleMax === null ? null : mentionOf(line.average, scaleMax),
      isOnHonorRoll: scaleMax !== null && isOnHonorRoll(line.average, scaleMax),
    };
  });
  return {
    classId: computed.target.classId,
    className: computed.target.className,
    scaleKind: computed.rules?.scaleKind ?? null,
    scaleMax: computed.rules?.scaleMax ?? null,
    period,
    subjects: computed.subjects.map((subject) => ({
      subjectId: subject.subjectId,
      name: subject.name,
      coefficient: subject.coefficient,
      classAverage: mean(students.map((student) => student.subjects[subject.subjectId] ?? null)),
    })),
    students,
    classAverage: mean(students.map((student) => student.average)),
    assessmentCount: computed.assessmentCounts.get(gradingPeriodId) ?? 0,
    missingGradeCount: computed.missing.get(gradingPeriodId) ?? 0,
  };
}

/** Averages, ranks and mentions of a class for a period (US-51). */
export function getPeriodAverages(
  school: SchoolContext,
  actor: Actor,
  classId: string,
  gradingPeriodId: string,
): Promise<PeriodAverages> {
  return withTenant(school, async (db) => {
    const target = await readableClass(db, actor, classId);
    return buildPeriodAverages(await computeClass(db, target), gradingPeriodId);
  });
}

export interface AnnualLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  gender: 'MALE' | 'FEMALE';
  periodAverages: Record<string, number | null>;
  annualAverage: number | null;
  rank: number | null;
  computedDecision: Decision | null;
  examOutcome: 'PASSED' | 'FAILED' | null;
  councilDecision: Decision | null;
  councilReason: string | null;
  decision: Decision | null;
}

export interface AnnualResults {
  classId: string;
  className: string;
  scaleKind: 'NUMERIC' | 'APPRECIATION' | null;
  scaleMax: string | null;
  passThreshold: string | null;
  conditionalThreshold: string | null;
  periods: GradingPeriod[];
  /** True once every period is closed: the outcome no longer moves with a grade. */
  isFinal: boolean;
  students: AnnualLine[];
}

export async function buildAnnualResults(
  db: Db,
  computed: ClassComputation,
): Promise<AnnualResults> {
  const overrides = await db.query<{
    enrollment_id: string;
    exam_outcome: 'PASSED' | 'FAILED' | null;
    council_decision: Decision | null;
    reason: string | null;
  }>(
    `SELECT enrollment_id, exam_outcome, council_decision, reason FROM annual_results
      WHERE enrollment_id = ANY($1::uuid[])`,
    [computed.roster.map((student) => student.enrollmentId)],
  );
  const students = computed.roster.map((student) => {
    const periodAverages: Record<string, number | null> = {};
    for (const period of computed.periods)
      periodAverages[period.gradingPeriodId] =
        computed.lines.get(period.gradingPeriodId)?.get(student.enrollmentId)?.average ?? null;
    const annual = annualAverage(
      computed.periods.map((period) => ({
        average: periodAverages[period.gradingPeriodId] ?? null,
        weight: Number(period.weight),
      })),
    );
    const override = overrides.rows.find((row) => row.enrollment_id === student.enrollmentId);
    // Without figures (kindergarten) the pass is automatic, unless the council says otherwise.
    const computedDecision = computed.numeric
      ? decisionOf(annual, computed.numeric)
      : computed.rules
        ? ('PASS' as const)
        : null;
    return {
      enrollmentId: student.enrollmentId,
      studentId: student.studentId,
      studentName: `${student.lastName} ${student.firstName}`,
      registrationNumber: student.registrationNumber,
      gender: student.gender,
      periodAverages,
      annualAverage: annual,
      rank: null as number | null,
      computedDecision,
      examOutcome: override?.exam_outcome ?? null,
      councilDecision: override?.council_decision ?? null,
      councilReason: override?.reason ?? null,
      decision: finalDecision(
        computedDecision,
        override?.exam_outcome ?? null,
        override?.council_decision ?? null,
      ),
    };
  });
  ranks(students.map((student) => student.annualAverage)).forEach((rank, index) => {
    (students[index] as AnnualLine).rank = rank;
  });
  return {
    classId: computed.target.classId,
    className: computed.target.className,
    scaleKind: computed.rules?.scaleKind ?? null,
    scaleMax: computed.rules?.scaleMax ?? null,
    passThreshold: computed.rules?.passThreshold ?? null,
    conditionalThreshold: computed.rules?.conditionalThreshold ?? null,
    periods: computed.periods,
    isFinal:
      computed.periods.length > 0 && computed.periods.every((period) => period.status === 'CLOSED'),
    students,
  };
}

/** Annual averages and outcome of the year for a class (US-51). */
export function getAnnualResults(
  school: SchoolContext,
  actor: Actor,
  classId: string,
): Promise<AnnualResults> {
  return withTenant(school, async (db) => {
    const target = await readableClass(db, actor, classId);
    return buildAnnualResults(db, await computeClass(db, target));
  });
}

/**
 * Records what overrides the computed outcome of a student: the result of the national exam,
 * or the decision of the class council with its reason (US-49).
 */
export async function setAnnualResult(
  school: SchoolContext,
  actor: Actor,
  enrollmentId: string,
  input: {
    examOutcome: 'PASSED' | 'FAILED' | null;
    councilDecision: Decision | null;
    reason: string | null;
  },
  correlationId: string,
): Promise<void> {
  await withTenant(school, async (db) => {
    const enrollment = await db.query<{ school_year_id: string }>(
      'SELECT school_year_id FROM enrollments WHERE enrollment_id = $1',
      [enrollmentId],
    );
    const row = enrollment.rows[0];
    if (!row) throw notFound();
    await assertYearWritable(db, row.school_year_id);
    if (input.councilDecision && !input.reason?.trim())
      throw new AppError('REASON_REQUIRED', 400, 'A council decision needs a reason');
    await db.query(
      `INSERT INTO annual_results (enrollment_id, exam_outcome, council_decision, reason,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (enrollment_id) DO UPDATE SET
         exam_outcome = EXCLUDED.exam_outcome, council_decision = EXCLUDED.council_decision,
         reason = EXCLUDED.reason, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [
        enrollmentId,
        input.examOutcome,
        input.councilDecision,
        input.councilDecision ? (input.reason?.trim() ?? null) : null,
        actor.userId,
      ],
    );
    await record(db, {
      action: 'UPDATE',
      entity: 'annual_results',
      entityId: enrollmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: 'Exam result or council decision of a student recorded',
      afterState: { examOutcome: input.examOutcome, councilDecision: input.councilDecision },
      correlationId,
    });
  });
}
