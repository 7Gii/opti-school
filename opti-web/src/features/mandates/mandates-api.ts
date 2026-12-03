import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';

export type MandateLevel = 'READ' | 'MANAGE';

export interface MandateEntry {
  mandateId: string;
  userId: string;
  moduleCode: string;
  level: MandateLevel;
  startsOn: string;
  endsOn: string | null;
  status: 'ACTIVE' | 'REVOKED';
  reason: string | null;
  holderName: string;
  grantedByName: string;
  grantedAt: string;
  revokedAt: string | null;
  revokedByName: string | null;
  revocationReason: string | null;
}

export interface MandatableModule {
  moduleCode: string;
  levels: Record<MandateLevel, string[]>;
}

export interface SchoolUser {
  userId: string;
  firstName: string;
  lastName: string;
  status: string;
  roles: string[];
}

export const MANDATES_KEY = ['mandates'];
const api = (path: string): string => `/api/v1${path}`;

export const useMandates = () =>
  useQuery({
    queryKey: MANDATES_KEY,
    queryFn: () =>
      authedRequest<{ items: MandateEntry[]; modules: MandatableModule[] }>(api('/mandates')),
  });

export const useSchoolUsers = (isEnabled: boolean) =>
  useQuery({
    queryKey: ['users'],
    enabled: isEnabled,
    queryFn: () => authedRequest<{ items: SchoolUser[] }>(api('/users')),
  });

export const grantMandate = (body: {
  userId: string;
  moduleCode: string;
  level: MandateLevel;
  startsOn: string;
  endsOn: string | null;
  reason: string | null;
}): Promise<MandateEntry> => authedRequest(api('/mandates'), { method: 'POST', body });

export const revokeMandate = (mandateId: string, reason: string) =>
  authedRequest(api(`/mandates/${mandateId}/revoke`), { method: 'POST', body: { reason } });

/**
 * A mandate in force today: active, started, not ended. Dates are compared as YYYY-MM-DD, in
 * the day of the device; the server decides with the time zone of the school.
 */
export const isInForce = (mandate: MandateEntry, today: string): boolean =>
  mandate.status === 'ACTIVE' &&
  mandate.startsOn <= today &&
  (mandate.endsOn === null || mandate.endsOn >= today);
