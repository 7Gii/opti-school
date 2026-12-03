import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { listBody } from '../payments/payments-api';

export const SITUATIONS = ['UNPAID', 'PARTIAL', 'SETTLED', 'NO_FEES'] as const;
export type Situation = (typeof SITUATIONS)[number];
export const CHANNELS = ['SMS', 'WHATSAPP'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface Aggregate {
  studentCount: number;
  newCount: number;
  returningCount: number;
  scholarshipCount: number;
  protectedCount: number;
  settledCount: number;
  partialCount: number;
  unpaidCount: number;
  noFeesCount: number;
  grossAmount: string;
  scholarshipAmount: string;
  discountAmount: string;
  protectionAmount: string;
  prorataAmount: string;
  penaltyAmount: string;
  expectedAmount: string;
  paidAmount: string;
  remainingAmount: string;
  /** Paid over expected, in whole percent. */
  rate: number;
}

export interface FinanceOverview {
  currencyCode: string;
  total: Aggregate;
  sections: ({ sectionId: string; sectionCode: string } & Aggregate)[];
  classes: ({
    classId: string;
    className: string;
    sectionId: string;
    sectionCode: string;
  } & Aggregate)[];
  feeTypes: {
    feeTypeId: string;
    name: string;
    expectedAmount: string;
    paidAmount: string;
    remainingAmount: string;
    rate: number;
  }[];
}

export interface RecoveryStudent {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
  guardianPhone: string | null;
  expectedAmount: string;
  paidAmount: string;
  remainingAmount: string;
  nextDueOn: string | null;
  situation: Situation;
}

export interface RecoveryFilters {
  classId: string | null;
  sectionId: string | null;
  feeTypeId: string | null;
  situation: Situation | null;
}

export interface ReminderTarget {
  classId?: string;
  enrollmentIds?: string[];
  feeTypeId?: string;
}

export interface ReminderResult {
  dryRun: boolean;
  studentCount: number;
  queued: number;
  excludedCount: number;
  cost: number;
  balance: number;
  currencyCode: string;
}

export const RECOVERY_KEY = ['recovery'];
export const DASHBOARD_KEY = ['dashboard'];

const overviewPath = (path: string, yearId: string, sectionId: string | null): string =>
  `/api/v1/${path}?yearId=${yearId}${sectionId ? `&sectionId=${sectionId}` : ''}`;

export const useRecoveryOverview = (yearId: string | null, sectionId: string | null) =>
  useQuery({
    queryKey: [...RECOVERY_KEY, 'overview', yearId, sectionId],
    enabled: yearId !== null,
    queryFn: () =>
      authedRequest<FinanceOverview>(overviewPath('recovery/overview', yearId ?? '', sectionId)),
  });

/** Same aggregates, opened by the permission of the dashboard (US-07). */
export const useFinanceDashboard = (yearId: string | null, sectionId: string | null) =>
  useQuery({
    queryKey: [...DASHBOARD_KEY, 'finance', yearId, sectionId],
    enabled: yearId !== null,
    queryFn: () =>
      authedRequest<FinanceOverview>(overviewPath('dashboard/finance', yearId ?? '', sectionId)),
  });

export function fetchRecoveryStudents(
  yearId: string,
  filters: RecoveryFilters,
  query: ListQuery,
): Promise<{ items: RecoveryStudent[]; total: number; currencyCode: string }> {
  return authedRequest('/api/v1/recovery/students/query', {
    method: 'POST',
    body: {
      yearId,
      ...(filters.classId ? { classId: filters.classId } : {}),
      ...(filters.sectionId ? { sectionId: filters.sectionId } : {}),
      ...(filters.feeTypeId ? { feeTypeId: filters.feeTypeId } : {}),
      ...(filters.situation ? { situation: filters.situation } : {}),
      ...listBody(query),
    },
  });
}

export const sendReminders = (
  yearId: string,
  channel: Channel,
  target: ReminderTarget,
  dryRun: boolean,
): Promise<ReminderResult> =>
  authedRequest('/api/v1/recovery/reminders', {
    method: 'POST',
    body: { yearId, channel, ...target, dryRun },
  });
