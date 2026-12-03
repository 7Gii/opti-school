import { authedRequest } from '../auth/session';

export interface ReenrollmentCandidate {
  studentId: string;
  studentName: string;
  registrationNumber: string;
  lastClassName: string | null;
  lastYearLabel: string | null;
  isEnrolled: boolean;
}

export type ProposalReason = 'DECISION_REPEAT' | 'UNPAID' | 'ABSENCES' | 'REPEATS';
export type ProposalLevel = 'RECOMMENDED' | 'TO_REVIEW' | 'NOT_RECOMMENDED';
export type Decision = 'PASS' | 'CONDITIONAL_PASS' | 'REPEAT';

export interface ReenrollmentProposal {
  studentId: string;
  studentName: string;
  registrationNumber: string;
  isEnrolled: boolean;
  last: {
    enrollmentId: string;
    yearLabel: string;
    className: string;
    levelName: string;
    annualAverage: number | null;
    scaleMax: string | null;
    decision: Decision | null;
    attendance: {
      halfDayCount: number;
      absenceCount: number;
      unexcusedCount: number;
      lateCount: number;
      presenceRate: number | null;
    };
  } | null;
  yearCount: number;
  repeatCount: number;
  unpaidAmount: string;
  currencyCode: string;
  history: {
    yearLabel: string;
    className: string;
    kind: 'NEW' | 'RETURNING';
    status: string;
    annualAverage: number | null;
    scaleMax: string | null;
    presenceRate: number | null;
  }[];
  level: ProposalLevel;
  reasons: ProposalReason[];
  nextLevel: { levelId: string; levelName: string } | null;
  classes: { classId: string; className: string }[];
  isConditionalPass: boolean;
}

export interface ConditionalPass {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  previousAverage: number | null;
  passThreshold: string | null;
  gap: number | null;
  currentAverage: number | null;
  currentPassThreshold: string | null;
  isOnTrack: boolean | null;
}
export interface ConditionalPasses {
  items: ConditionalPass[];
  total: number;
  enrollmentCount: number;
  onTrackCount: number;
  belowCount: number;
  girlCount: number;
  boyCount: number;
  classCount: number;
  lowestAverage: number | null;
}

export const REENROLLMENT_KEY = ['students', 'reenrollment'];

// The name searched travels in the body, never in a URL (rules.md section 14).
export const searchCandidates = async (
  yearId: string,
  search: string,
): Promise<ReenrollmentCandidate[]> =>
  (
    await authedRequest<{ items: ReenrollmentCandidate[] }>('/api/v1/reenrollment/search', {
      method: 'POST',
      body: { yearId, search },
    })
  ).items;

export const fetchProposal = (studentId: string, yearId: string): Promise<ReenrollmentProposal> =>
  authedRequest(`/api/v1/reenrollment/${studentId}/proposal?yearId=${yearId}`);

export const reenroll = (input: {
  studentId: string;
  classId: string;
  isConditionalPass: boolean;
}): Promise<{ enrollmentId: string }> =>
  authedRequest('/api/v1/enrollments', { method: 'POST', body: input });

export const fetchConditionalPasses = (yearId: string): Promise<ConditionalPasses> =>
  authedRequest('/api/v1/conditional-passes/query', { method: 'POST', body: { yearId } });
