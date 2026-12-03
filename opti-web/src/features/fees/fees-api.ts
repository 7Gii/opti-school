import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export const FEE_CATEGORIES = ['REGISTRATION', 'RE_REGISTRATION', 'TUITION', 'INSURANCE'] as const;
export type FeeCategory = (typeof FEE_CATEGORIES)[number];

export interface FeeType {
  feeTypeId: string;
  schoolYearId: string;
  name: string;
  category: FeeCategory;
  sortOrder: number;
  dueOn: string | null;
  reminderDays: number | null;
  /** Percentage, as a decimal string. */
  penaltyRate: string | null;
  isActive: boolean;
}

export interface GridClass {
  classId: string;
  name: string;
  levelName: string;
  sectionId: string;
  sectionCode: string;
  /** Amount by fee type, as decimal strings. */
  amounts: Record<string, string>;
}

export interface FeeGrid {
  currencyCode: string;
  feeTypes: FeeType[];
  classes: GridClass[];
}

export interface FeeTypeBody {
  name: string;
  category: FeeCategory;
  dueOn: string | null;
  reminderDays: number | null;
  penaltyRate: string | null;
}

export const FEE_GRID_KEY = ['fee-grid'];

export const useFeeGrid = (yearId: string | null) =>
  useQuery({
    queryKey: [...FEE_GRID_KEY, yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<FeeGrid>(`/api/v1/class-fees?yearId=${yearId ?? ''}`),
  });

export const createFeeType = (schoolYearId: string, body: FeeTypeBody): Promise<FeeType> =>
  authedRequest('/api/v1/fee-types', { method: 'POST', body: { schoolYearId, ...body } });

export const updateFeeType = (
  feeTypeId: string,
  body: Partial<Omit<FeeTypeBody, 'category'>> & { isActive?: boolean },
): Promise<FeeType> => authedRequest(`/api/v1/fee-types/${feeTypeId}`, { method: 'PATCH', body });

export const setClassFees = (
  classId: string,
  items: { feeTypeId: string; amount: string | null }[],
): Promise<unknown> =>
  authedRequest(`/api/v1/classes/${classId}/fees`, { method: 'PUT', body: { items } });

export const copyClassFees = (classId: string, targetClassIds: string[]): Promise<unknown> =>
  authedRequest(`/api/v1/classes/${classId}/fees/copy`, {
    method: 'POST',
    body: { targetClassIds },
  });

export const applyFee = (
  feeTypeId: string,
  body: { amount: string; sectionId?: string },
): Promise<unknown> =>
  authedRequest(`/api/v1/fee-types/${feeTypeId}/apply`, { method: 'POST', body });

export const WAIVER_KINDS = ['SCHOLARSHIP', 'DISCOUNT', 'PROTECTED_REGISTRATION'] as const;
export type GrantKind = (typeof WAIVER_KINDS)[number];
export type WaiverKind = GrantKind | 'PRORATA';

export interface Waiver {
  waiverId: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  classId: string;
  className: string;
  kind: WaiverKind;
  feeTypeId: string | null;
  feeTypeName: string | null;
  amount: string | null;
  prorataTypeId: string | null;
  prorataTypeName: string | null;
  rate: string | null;
  reason: string | null;
  isActive: boolean;
  grantedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface ProrataType {
  prorataTypeId: string;
  name: string;
  rate: string;
  isActive: boolean;
}

export type WaiverGrant =
  | { kind: 'SCHOLARSHIP'; enrollmentId: string; feeTypeIds?: string[]; reason: string | null }
  | {
      kind: 'DISCOUNT';
      enrollmentId: string;
      feeTypeId: string;
      amount: string;
      reason: string | null;
    }
  | { kind: 'PROTECTED_REGISTRATION'; enrollmentId: string; reason: string | null };

export const WAIVERS_KEY = ['waivers'];
export const PRORATA_TYPES_KEY = ['prorata-types'];
/** Everything a waiver or a payment changes: lists of waivers and what the enrollments owe. */
export const DUES_KEY = ['dues'];

export const useWaivers = (yearId: string | null) =>
  useQuery({
    queryKey: [...WAIVERS_KEY, yearId],
    enabled: yearId !== null,
    queryFn: async () =>
      (await authedRequest<{ items: Waiver[] }>(`/api/v1/waivers?yearId=${yearId ?? ''}`)).items,
  });

export const useProrataTypes = () =>
  useQuery({
    queryKey: PRORATA_TYPES_KEY,
    queryFn: async () =>
      (await authedRequest<{ items: ProrataType[] }>('/api/v1/prorata-types')).items,
  });

export const grantWaiver = (body: WaiverGrant): Promise<unknown> =>
  authedRequest('/api/v1/waivers', { method: 'POST', body });

export const revokeWaiver = (waiverId: string, reason: string): Promise<unknown> =>
  authedRequest(`/api/v1/waivers/${waiverId}/revoke`, { method: 'POST', body: { reason } });

export const createProrataType = (body: { name: string; rate: string }): Promise<ProrataType> =>
  authedRequest('/api/v1/prorata-types', { method: 'POST', body });

export const assignProrata = (prorataTypeId: string, enrollmentIds: string[]): Promise<unknown> =>
  authedRequest('/api/v1/prorata-types/assign', {
    method: 'POST',
    body: { prorataTypeId, enrollmentIds },
  });
