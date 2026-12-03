/** Pure computation of the averages, ranks, mentions and outcome of a year (US-51). */

export type GradeStatus = 'GRADED' | 'ABSENT' | 'ABSENT_EXCUSED' | 'EXEMPT';
export type AssessmentKind = 'HOMEWORK' | 'COMPOSITION' | 'EXAM';
export type Mention = 'VERY_GOOD' | 'GOOD' | 'FAIRLY_GOOD' | 'PASSABLE' | 'INSUFFICIENT';
export type Decision = 'PASS' | 'CONDITIONAL_PASS' | 'REPEAT';

export interface GradeEntry {
  kind: AssessmentKind;
  /** Scale of the assessment; the grade is brought to the scale of the section. */
  scaleMax: number;
  weight: number;
  status: GradeStatus;
  value: number | null;
}

export interface Rules {
  scaleMax: number;
  homeworkWeight: number;
  examWeight: number;
  passThreshold: number;
  conditionalThreshold: number;
}

/** Rounded to the hundredth, half up (USR 4.12). */
export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

function weightedMean(entries: { value: number; weight: number }[]): number | null {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (total === 0) return null;
  return entries.reduce((sum, entry) => sum + entry.value * entry.weight, 0) / total;
}

/**
 * Average of a subject over a period: homework and exams (compositions included) each averaged
 * by weight, then mixed by the shares of the section. With one of the two groups empty, the
 * other stands alone. An unexcused absence counts as zero; an excused one and an exemption are
 * left out. Null when nothing counts.
 */
export function subjectAverage(entries: GradeEntry[], rules: Rules): number | null {
  const counted = entries
    .filter((entry) => entry.status === 'GRADED' || entry.status === 'ABSENT')
    .map((entry) => ({
      kind: entry.kind,
      weight: entry.weight,
      value: entry.status === 'ABSENT' ? 0 : ((entry.value ?? 0) / entry.scaleMax) * rules.scaleMax,
    }));
  const homework = weightedMean(counted.filter((entry) => entry.kind === 'HOMEWORK'));
  const exams = weightedMean(counted.filter((entry) => entry.kind !== 'HOMEWORK'));
  if (homework === null && exams === null) return null;
  if (homework === null) return round2(exams ?? 0);
  if (exams === null) return round2(homework);
  return round2((homework * rules.homeworkWeight + exams * rules.examWeight) / 100);
}

/** General average: subject averages weighted by their coefficient; null without any. */
export function generalAverage(
  subjects: { average: number | null; coefficient: number }[],
): number | null {
  const mean = weightedMean(
    subjects
      .filter((subject) => subject.average !== null)
      .map((subject) => ({ value: subject.average ?? 0, weight: subject.coefficient })),
  );
  return mean === null ? null : round2(mean);
}

/** Rank by descending average, ties sharing a rank (1, 1, 3); null without an average. */
export function ranks(averages: (number | null)[]): (number | null)[] {
  return averages.map((average) =>
    average === null
      ? null
      : 1 + averages.filter((other) => other !== null && other > average).length,
  );
}

/** Mention of the report card, by share of the scale (USR 4.12). */
export function mentionOf(average: number | null, scaleMax: number): Mention | null {
  if (average === null) return null;
  const rate = (average / scaleMax) * 100;
  if (rate >= 80) return 'VERY_GOOD';
  if (rate >= 70) return 'GOOD';
  if (rate >= 60) return 'FAIRLY_GOOD';
  if (rate >= 50) return 'PASSABLE';
  return 'INSUFFICIENT';
}

export const isOnHonorRoll = (average: number | null, scaleMax: number): boolean =>
  average !== null && (average / scaleMax) * 100 > 70;

/** Annual average: period averages weighted by the weight of their period. */
export function annualAverage(
  periods: { average: number | null; weight: number }[],
): number | null {
  const mean = weightedMean(
    periods
      .filter((period) => period.average !== null)
      .map((period) => ({ value: period.average ?? 0, weight: period.weight })),
  );
  return mean === null ? null : round2(mean);
}

export function decisionOf(average: number | null, rules: Rules): Decision | null {
  if (average === null) return null;
  if (average >= rules.passThreshold) return 'PASS';
  if (average >= rules.conditionalThreshold) return 'CONDITIONAL_PASS';
  return 'REPEAT';
}

/**
 * Outcome of the year: the decision of the class council prevails, then the result of the
 * national exam, then the average.
 */
export function finalDecision(
  computed: Decision | null,
  examOutcome: 'PASSED' | 'FAILED' | null,
  councilDecision: Decision | null,
): Decision | null {
  if (councilDecision) return councilDecision;
  if (examOutcome) return examOutcome === 'PASSED' ? 'PASS' : 'REPEAT';
  return computed;
}
