import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { listBody } from '../payments/payments-api';

export const STAFF_KINDS = ['EMPLOYEE', 'TEACHER'] as const;
export type StaffKind = (typeof STAFF_KINDS)[number];
export const PAYROLL_GROUPS = ['PRIMARY', 'SECONDARY', 'MANAGEMENT'] as const;
export type PayrollGroup = (typeof PAYROLL_GROUPS)[number];
export type StaffGender = 'FEMALE' | 'MALE';

export interface StaffMember {
  staffMemberId: string;
  staffNumber: string;
  kind: StaffKind;
  firstName: string;
  lastName: string;
  jobTitle: string;
  gender: StaffGender;
  phone: string;
  email: string | null;
  neighborhood: string | null;
  sectionId: string | null;
  sectionCode: string | null;
  payrollGroup: PayrollGroup;
  hiredOn: string | null;
  userId: string | null;
  isActive: boolean;
  /** Sent only to who may read the payroll. */
  baseSalary?: string | null;
  currencyCode?: string | null;
}

export interface StaffDocument {
  attachmentId: string;
  originalName: string;
  sizeBytes: number;
  createdAt: string;
}

export type StaffSheet = StaffMember & { documents: StaffDocument[] };

export interface StaffBody {
  kind: StaffKind;
  firstName: string;
  lastName: string;
  jobTitle: string;
  gender: StaffGender;
  phone: string;
  /** Required: the account of the sheet signs in with it (decision of 04/12/2026). */
  email: string;
  neighborhood: string | null;
  sectionId: string | null;
  payrollGroup: PayrollGroup;
  hiredOn: string | null;
}

export interface SchoolAccount {
  userId: string;
  firstName: string;
  lastName: string;
}

export const STAFF_KEY = ['staff'];
const api = (path: string): string => `/api/v1${path}`;

// A name searched travels in the body, never in a URL.
export const fetchStaff = (
  filter: { kind?: StaffKind; isActive?: boolean },
  query: ListQuery,
): Promise<{ items: StaffMember[]; total: number }> =>
  authedRequest(api('/staff/query'), { method: 'POST', body: { ...filter, ...listBody(query) } });

export const useStaffSheet = (staffMemberId: string) =>
  useQuery({
    queryKey: [...STAFF_KEY, 'sheet', staffMemberId],
    queryFn: () => authedRequest<StaffSheet>(api(`/staff/${staffMemberId}`)),
  });

export const createStaffMember = (body: StaffBody): Promise<StaffMember> =>
  authedRequest(api('/staff'), { method: 'POST', body });

export const updateStaffMember = (
  staffMemberId: string,
  body: Partial<StaffBody> & { isActive?: boolean },
): Promise<StaffMember> => authedRequest(api(`/staff/${staffMemberId}`), { method: 'PATCH', body });

/** Accounts of the school a sheet can be linked to; asked only by who may read the accounts. */
export const useSchoolAccounts = (isEnabled: boolean) =>
  useQuery({
    queryKey: ['users', 'for-staff'],
    enabled: isEnabled,
    queryFn: async () => (await authedRequest<{ items: SchoolAccount[] }>(api('/users'))).items,
  });
