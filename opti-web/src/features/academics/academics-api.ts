import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { listBody } from '../payments/payments-api';
import { type Channel } from '../recovery/recovery-api';

export const ACADEMICS_KEY = ['academics'];

export interface AcademicClass {
  classId: string;
  className: string;
  schoolYearId: string;
  sectionId: string;
  sectionCode: string;
}

export type ScaleKind = 'NUMERIC' | 'APPRECIATION';
export interface GradingPeriod {
  gradingPeriodId: string;
  rank: number;
  name: string;
  weight: string;
  startsOn: string;
  endsOn: string;
  status: 'OPEN' | 'CLOSED';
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
  rules: GradingRules | null;
  periods: GradingPeriod[];
  isLocked: boolean;
}
export interface GradingInput extends GradingRules {
  yearId: string;
  sectionId: string;
  periods: Omit<GradingPeriod, 'gradingPeriodId' | 'status'>[];
}

export interface Subject {
  subjectId: string;
  name: string;
  isActive: boolean;
}
export interface ClassSubject {
  subjectId: string;
  name: string;
  coefficient: string;
  teacherIds: string[];
}
export interface TeacherAssignment {
  classId: string;
  className: string;
  sectionCode: string;
  subjectId: string;
  subjectName: string;
}
export interface Teacher {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  assignments: TeacherAssignment[];
}

export const ASSESSMENT_KINDS = ['HOMEWORK', 'COMPOSITION', 'EXAM'] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];
export const GRADE_STATUSES = ['GRADED', 'ABSENT', 'ABSENT_EXCUSED', 'EXEMPT'] as const;
export type GradeStatus = (typeof GRADE_STATUSES)[number];
export const APPRECIATIONS = ['ACQUIRED', 'IN_PROGRESS', 'NOT_ACQUIRED'] as const;
export type Appreciation = (typeof APPRECIATIONS)[number];

export interface Assessment {
  assessmentId: string;
  classId: string;
  subjectId: string;
  subjectName: string;
  gradingPeriodId: string;
  periodStatus: 'OPEN' | 'CLOSED';
  kind: AssessmentKind;
  title: string;
  heldOn: string;
  scaleMax: string | null;
  weight: string;
  gradedCount: number;
  studentCount: number;
}
export interface GradeLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  status: GradeStatus | null;
  value: string | null;
  appreciation: Appreciation | null;
  /** Opaque version of the saved grade, null without one: sent back with the line. */
  version: string | null;
}
export interface GradeInput {
  enrollmentId: string;
  status: GradeStatus;
  value?: string | null;
  appreciation?: Appreciation | null;
  version: string | null;
}
export interface GradeSheet {
  assessment: Assessment;
  lines: GradeLine[];
}

export type Mention = 'VERY_GOOD' | 'GOOD' | 'FAIRLY_GOOD' | 'PASSABLE' | 'INSUFFICIENT';
export type Decision = 'PASS' | 'CONDITIONAL_PASS' | 'REPEAT';
export interface PeriodAverages {
  classId: string;
  className: string;
  scaleKind: ScaleKind | null;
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
export interface AnnualLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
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
  scaleKind: ScaleKind | null;
  scaleMax: string | null;
  passThreshold: string | null;
  conditionalThreshold: string | null;
  periods: GradingPeriod[];
  isFinal: boolean;
  students: AnnualLine[];
}

export const HALF_DAYS = ['MORNING', 'AFTERNOON'] as const;
export type HalfDay = (typeof HALF_DAYS)[number];
export const MARK_STATUSES = ['PRESENT', 'ABSENT', 'LATE'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];
export interface MarkLine {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  attendanceMarkId: string | null;
  status: MarkStatus | null;
  isExcused: boolean;
  excuseReason: string | null;
}
export interface AttendanceSession {
  attendanceSessionId: string;
  classId: string;
  heldOn: string;
  halfDay: HalfDay;
  lines: MarkLine[];
  alerts?: { queued: number; blockedBy: string | null };
}
export interface AttendanceTotals {
  halfDayCount: number;
  absenceCount: number;
  unexcusedCount: number;
  lateCount: number;
  presenceRate: number | null;
}
export interface AttendanceStat extends AttendanceTotals {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
}
export interface AttendanceSettings {
  absenceAlertEnabled: boolean;
  absenceAlertChannel: Channel;
}

export interface ReportCardLine {
  enrollmentId: string;
  studentName: string;
  registrationNumber: string;
  reportCardId: string | null;
  attachmentId: string | null;
  status: 'GENERATED' | 'SENT' | null;
  generatedAt: string | null;
  sentAt: string | null;
  hasGuardianPhone: boolean;
}
export interface ReportCardList {
  items: ReportCardLine[];
  batchAttachmentId: string | null;
}
export interface SendResult {
  dryRun: boolean;
  cardCount: number;
  queued: number;
  excludedCount: number;
  cost: number;
  balance: number;
  currencyCode: string;
}

const api = (path: string): string => `/api/v1${path}`;

/** Class and period the academics screens look at, kept from one tab to the next. */
export const useAcademicChoice = create<{
  classId: string | null;
  periodId: string | null;
  choose: (choice: { classId?: string | null; periodId?: string | null }) => void;
}>()((set) => ({ classId: null, periodId: null, choose: (choice) => set(choice) }));

export const useAcademicClasses = (yearId: string | null) =>
  useQuery({
    queryKey: [...ACADEMICS_KEY, 'classes', yearId],
    enabled: yearId !== null,
    queryFn: async () =>
      (await authedRequest<{ items: AcademicClass[] }>(api(`/academics/classes?yearId=${yearId}`)))
        .items,
  });

export const GRADING_KEY = [...ACADEMICS_KEY, 'grading'];
export const useGrading = (yearId: string | null) =>
  useQuery({
    queryKey: [...GRADING_KEY, yearId],
    enabled: yearId !== null,
    queryFn: async () =>
      (
        await authedRequest<{ sections: SectionGrading[] }>(
          api(`/grading/settings?yearId=${yearId}`),
        )
      ).sections,
  });

export const proposeGrading = (yearId: string): Promise<unknown> =>
  authedRequest(api('/grading/settings/propose'), { method: 'POST', body: { yearId } });
export const saveGrading = (input: GradingInput): Promise<unknown> =>
  authedRequest(api('/grading/settings'), { method: 'PUT', body: input });
export const closePeriod = (periodId: string): Promise<unknown> =>
  authedRequest(api(`/grading/periods/${periodId}/close`), { method: 'POST' });
export const reopenPeriod = (periodId: string, reason: string): Promise<unknown> =>
  authedRequest(api(`/grading/periods/${periodId}/reopen`), { method: 'POST', body: { reason } });

export const SUBJECTS_KEY = [...ACADEMICS_KEY, 'subjects'];
export const useSubjects = () =>
  useQuery({
    queryKey: SUBJECTS_KEY,
    queryFn: async () => (await authedRequest<{ items: Subject[] }>(api('/subjects'))).items,
  });
export const createSubject = (name: string): Promise<Subject> =>
  authedRequest(api('/subjects'), { method: 'POST', body: { name } });
export const updateSubject = (
  subjectId: string,
  change: { name?: string; isActive?: boolean },
): Promise<Subject> =>
  authedRequest(api(`/subjects/${subjectId}`), { method: 'PATCH', body: change });

export const CLASS_SUBJECTS_KEY = [...ACADEMICS_KEY, 'class-subjects'];
export const fetchClassSubjects = async (classId: string): Promise<ClassSubject[]> =>
  (await authedRequest<{ items: ClassSubject[] }>(api(`/classes/${classId}/subjects`))).items;
export const useClassSubjects = (classId: string | null) =>
  useQuery({
    queryKey: [...CLASS_SUBJECTS_KEY, classId],
    enabled: classId !== null,
    queryFn: () => fetchClassSubjects(classId ?? ''),
  });
export const saveClassSubjects = (
  classIds: string[],
  items: { subjectId: string; coefficient: string }[],
): Promise<void> =>
  authedRequest(api('/class-subjects'), { method: 'PUT', body: { classIds, items } });

export const TEACHERS_KEY = [...ACADEMICS_KEY, 'teachers'];
export const useTeachers = (yearId: string | null, enabled: boolean) =>
  useQuery({
    queryKey: [...TEACHERS_KEY, yearId],
    enabled: enabled && yearId !== null,
    queryFn: async () =>
      (await authedRequest<{ items: Teacher[] }>(api(`/teachers?yearId=${yearId}`))).items,
  });
export const saveAssignments = (
  userId: string,
  yearId: string,
  items: { classId: string; subjectId: string }[],
): Promise<Teacher> =>
  authedRequest(api(`/teachers/${userId}/assignments`), { method: 'PUT', body: { yearId, items } });

export const ASSESSMENTS_KEY = [...ACADEMICS_KEY, 'assessments'];
export const useAssessments = (classId: string | null, periodId: string | null) =>
  useQuery({
    queryKey: [...ASSESSMENTS_KEY, classId, periodId],
    enabled: classId !== null && periodId !== null,
    queryFn: async () =>
      (
        await authedRequest<{ items: Assessment[] }>(
          api(`/assessments?classId=${classId}&periodId=${periodId}`),
        )
      ).items,
  });
export const createAssessment = (input: {
  classId: string;
  subjectId: string;
  gradingPeriodId: string;
  kind: AssessmentKind;
  title: string;
  heldOn: string;
  scaleMax?: string;
  weight?: string;
}): Promise<Assessment> => authedRequest(api('/assessments'), { method: 'POST', body: input });
export const removeAssessment = (assessmentId: string): Promise<void> =>
  authedRequest(api(`/assessments/${assessmentId}`), { method: 'DELETE' });
export const fetchGradeSheet = (assessmentId: string): Promise<GradeSheet> =>
  authedRequest(api(`/assessments/${assessmentId}/grades`));
export const saveGrades = (assessmentId: string, items: GradeInput[]): Promise<GradeSheet> =>
  authedRequest(api(`/assessments/${assessmentId}/grades`), { method: 'PUT', body: { items } });

export const RESULTS_KEY = [...ACADEMICS_KEY, 'results'];
export const usePeriodAverages = (classId: string | null, periodId: string | null) =>
  useQuery({
    queryKey: [...RESULTS_KEY, 'period', classId, periodId],
    enabled: classId !== null && periodId !== null,
    queryFn: () =>
      authedRequest<PeriodAverages>(api(`/classes/${classId}/averages?periodId=${periodId}`)),
  });
export const useAnnualResults = (classId: string | null, enabled: boolean) =>
  useQuery({
    queryKey: [...RESULTS_KEY, 'annual', classId],
    enabled: enabled && classId !== null,
    queryFn: () => authedRequest<AnnualResults>(api(`/classes/${classId}/annual-results`)),
  });
export const saveAnnualResult = (
  enrollmentId: string,
  input: {
    examOutcome: 'PASSED' | 'FAILED' | null;
    councilDecision: Decision | null;
    reason: string | null;
  },
): Promise<void> =>
  authedRequest(api(`/enrollments/${enrollmentId}/annual-result`), { method: 'PUT', body: input });

export const REPORT_CARDS_KEY = [...ACADEMICS_KEY, 'report-cards'];
export const useReportCards = (classId: string | null, periodId: string | null) =>
  useQuery({
    queryKey: [...REPORT_CARDS_KEY, classId, periodId],
    enabled: classId !== null && periodId !== null,
    queryFn: () =>
      authedRequest<ReportCardList>(api(`/report-cards?classId=${classId}&periodId=${periodId}`)),
  });
export const generateReportCards = (classId: string, periodId: string): Promise<ReportCardList> =>
  authedRequest(api('/report-cards/generate'), { method: 'POST', body: { classId, periodId } });
export const sendReportCards = (
  classId: string,
  periodId: string,
  channel: Channel,
  dryRun: boolean,
): Promise<SendResult> =>
  authedRequest(api('/report-cards/send'), {
    method: 'POST',
    body: { classId, periodId, channel, dryRun },
  });
/** Opens a stored file through its short-lived link, in a new tab. */
export async function openFile(attachmentId: string): Promise<void> {
  const link = await authedRequest<{ url: string }>(api(`/files/${attachmentId}/download-url`));
  window.open(link.url, '_blank', 'noopener');
}

export const ATTENDANCE_KEY = [...ACADEMICS_KEY, 'attendance'];
export const openSession = (input: {
  classId: string;
  heldOn: string;
  halfDay: HalfDay;
}): Promise<AttendanceSession> =>
  authedRequest(api('/attendance/sessions'), { method: 'POST', body: input });
export const saveMarks = (
  sessionId: string,
  items: { enrollmentId: string; status: MarkStatus }[],
): Promise<AttendanceSession> =>
  authedRequest(api(`/attendance/sessions/${sessionId}/marks`), { method: 'PUT', body: { items } });
export const excuseMark = (
  markId: string,
  isExcused: boolean,
  reason: string | null,
): Promise<void> =>
  authedRequest(api(`/attendance/marks/${markId}`), {
    method: 'PATCH',
    body: { isExcused, reason },
  });
export function fetchAttendanceStats(
  yearId: string,
  filters: { classId: string | null; from: string; to: string },
  query: ListQuery,
): Promise<{ items: AttendanceStat[]; total: number; totals: AttendanceTotals }> {
  return authedRequest(api('/attendance/stats/query'), {
    method: 'POST',
    body: {
      yearId,
      ...(filters.classId ? { classId: filters.classId } : {}),
      ...(filters.from ? { from: filters.from } : {}),
      ...(filters.to ? { to: filters.to } : {}),
      ...listBody(query),
    },
  });
}
export const useAttendanceSettings = () =>
  useQuery({
    queryKey: [...ATTENDANCE_KEY, 'settings'],
    queryFn: () => authedRequest<AttendanceSettings>(api('/attendance/settings')),
  });
export const saveAttendanceSettings = (input: AttendanceSettings): Promise<AttendanceSettings> =>
  authedRequest(api('/attendance/settings'), { method: 'PUT', body: input });
