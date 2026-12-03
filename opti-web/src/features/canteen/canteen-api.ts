import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';
import { type Formula } from '../services/services-api';

export interface CanteenCategory {
  canteenCategoryId: string;
  name: string;
  dayAmount: string;
  weekAmount: string;
  monthAmount: string;
  isActive: boolean;
  classCount: number;
}

export interface Bracket {
  pickedUpBefore: string;
  amount: string;
}

export interface CanteenSettings {
  schoolYearId: string;
  currencyCode: string;
  categories: CanteenCategory[];
  classes: { classId: string; className: string; canteenCategoryId: string | null }[];
  brackets: Bracket[];
}

export type DayService = 'CANTEEN' | 'DAYCARE';
export const REPORT_KINDS = ['CANTEEN_ABSENCE', 'ALLERGY', 'OTHER'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_CHANNELS = ['PHONE', 'WHATSAPP', 'IN_PERSON'] as const;
export type ReportChannel = (typeof REPORT_CHANNELS)[number];

export interface DayRow {
  enrollmentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  formula: Formula;
  isPresent: boolean | null;
  pickedUpAt: string | null;
  amount: string | null;
  reports: { parentReportId: string; kind: ReportKind; channel: ReportChannel; note: string }[];
}

export interface ParentReport {
  parentReportId: string;
  studentId: string;
  studentName: string;
  className: string | null;
  kind: ReportKind;
  channel: ReportChannel;
  startsOn: string;
  endsOn: string | null;
  note: string;
  isActive: boolean;
  closeReason: string | null;
  recordedBy: string;
  recordedAt: string;
}

export const CANTEEN_KEY = ['canteen'];
const api = (path: string): string => `/api/v1${path}`;

export const useCanteenSettings = (yearId: string | null) =>
  useQuery({
    queryKey: [...CANTEEN_KEY, 'settings', yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<CanteenSettings>(api(`/canteen/settings?yearId=${yearId ?? ''}`)),
  });

export const createCategory = (
  yearId: string,
  body: { name: string; dayAmount: string; weekAmount: string; monthAmount: string },
): Promise<CanteenSettings> =>
  authedRequest(api('/canteen/categories'), { method: 'POST', body: { yearId, ...body } });

export const updateCategory = (
  id: string,
  body: Partial<{
    name: string;
    dayAmount: string;
    weekAmount: string;
    monthAmount: string;
    isActive: boolean;
  }>,
): Promise<CanteenSettings> =>
  authedRequest(api(`/canteen/categories/${id}`), { method: 'PATCH', body });

export const setClassCategories = (
  yearId: string,
  assignments: { classId: string; canteenCategoryId: string | null }[],
): Promise<CanteenSettings> =>
  authedRequest(api('/canteen/classes'), { method: 'PUT', body: { yearId, assignments } });

export const setBrackets = (yearId: string, brackets: Bracket[]): Promise<CanteenSettings> =>
  authedRequest(api('/daycare/brackets'), { method: 'PUT', body: { yearId, brackets } });

export const useServiceDay = (
  yearId: string | null,
  service: DayService,
  date: string,
  classId: string | null,
) =>
  useQuery({
    queryKey: [...CANTEEN_KEY, 'day', yearId, service, date, classId],
    enabled: yearId !== null && /^\d{4}-\d{2}-\d{2}$/.test(date),
    queryFn: () =>
      authedRequest<{ date: string; service: DayService; currencyCode: string; rows: DayRow[] }>(
        api('/canteen/day/query'),
        {
          method: 'POST',
          body: { yearId, service, date, ...(classId ? { classId } : {}) },
        },
      ),
  });

export const pointCanteen = (date: string, marks: { enrollmentId: string; isPresent: boolean }[]) =>
  authedRequest(api('/canteen/checkins'), { method: 'PUT', body: { date, marks } });

export const pointDaycare = (
  date: string,
  marks: { enrollmentId: string; pickedUpAt: string | null }[],
) => authedRequest(api('/daycare/checkins'), { method: 'PUT', body: { date, marks } });

export const useParentReports = (yearId: string | null, isActive: boolean | null) =>
  useQuery({
    queryKey: [...CANTEEN_KEY, 'reports', yearId, isActive],
    enabled: yearId !== null,
    queryFn: () =>
      authedRequest<{ items: ParentReport[]; total: number }>(api('/parent-reports/query'), {
        method: 'POST',
        body: { yearId, pageSize: 100, ...(isActive === null ? {} : { isActive }) },
      }),
  });

export const createReport = (body: {
  yearId: string;
  studentId: string;
  kind: ReportKind;
  channel: ReportChannel;
  startsOn: string;
  endsOn: string | null;
  note: string;
}): Promise<ParentReport> => authedRequest(api('/parent-reports'), { method: 'POST', body });

export const closeReport = (yearId: string, id: string, reason: string): Promise<ParentReport> =>
  authedRequest(api(`/parent-reports/${id}/close`), { method: 'POST', body: { yearId, reason } });
