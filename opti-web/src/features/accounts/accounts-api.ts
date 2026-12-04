import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export const ROLES = ['DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'NON_TEACHING_STAFF', 'DRIVER'] as const;
export type Role = (typeof ROLES)[number];
export type AccountStatus = 'INVITED' | 'ACTIVE' | 'DISABLED';

export interface Account {
  userId: string;
  firstName: string;
  lastName: string;
  /** A contact detail only. */
  phone: string | null;
  /** The identifier of the account at sign-in, always there (decision of 04/12/2026). */
  email: string;
  status: AccountStatus;
  roles: Role[];
  lastLoginAt: string | null;
  /** Staff sheet of the account; null as long as it has none. */
  staffMemberId: string | null;
}

/** What the staff sheet of an account needs and the account does not hold. */
export interface SheetDetails {
  gender: 'FEMALE' | 'MALE';
  jobTitle: string;
  phone?: string;
  sectionId?: string | null;
}

// Same key as the list of users the mandates read: a change here refreshes both.
export const ACCOUNTS_KEY = ['users'];
const api = (path: string): string => `/api/v1${path}`;

export const useAccounts = (isEnabled: boolean) =>
  useQuery({
    queryKey: ACCOUNTS_KEY,
    enabled: isEnabled,
    queryFn: () => authedRequest<{ items: Account[] }>(api('/users')),
  });

export const inviteAccount = (body: {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  roles: Role[];
  sheet: SheetDetails;
}): Promise<{ userId: string; status: AccountStatus }> =>
  authedRequest(api('/users'), { method: 'POST', body });

/** `sheet` goes with the roles of an account that has no staff sheet yet: it opens one. */
export const changeAccountRoles = (
  userId: string,
  roles: Role[],
  sheet?: SheetDetails,
): Promise<Account> =>
  authedRequest(api(`/users/${userId}/roles`), {
    method: 'PUT',
    body: { roles, ...(sheet ? { sheet } : {}) },
  });

export const disableAccount = (userId: string): Promise<Account> =>
  authedRequest(api(`/users/${userId}/disable`), { method: 'POST' });

export const enableAccount = (userId: string): Promise<Account> =>
  authedRequest(api(`/users/${userId}/enable`), { method: 'POST' });

export const resendInvitation = (userId: string): Promise<void> =>
  authedRequest(api(`/users/${userId}/invitation`), { method: 'POST' });
