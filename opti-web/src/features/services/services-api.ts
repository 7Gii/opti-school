import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';

export type Service = 'CANTEEN' | 'DAYCARE' | 'TRANSPORT';
export type Formula = 'DAY' | 'WEEK' | 'MONTH' | 'QUARTER' | 'YEAR';

/** Formulas a service may be taken by (US-39, US-42). */
export const FORMULAS_OF: Record<Service, Formula[]> = {
  CANTEEN: ['MONTH', 'WEEK', 'DAY'],
  DAYCARE: ['DAY'],
  TRANSPORT: ['MONTH', 'QUARTER', 'YEAR'],
};

export interface Subscription {
  serviceSubscriptionId: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  service: Service;
  formula: Formula;
  unitAmount: string | null;
  currencyCode: string;
  startsOn: string;
  endsOn: string | null;
  endReason: string | null;
  canteenCategoryName: string | null;
  busRouteId: string | null;
  busRouteName: string | null;
  busStopName: string | null;
  busZoneName: string | null;
}

export interface FollowUp {
  subscription: Subscription;
  periods: {
    startsOn: string;
    endsOn: string;
    kind: 'PERIOD' | 'DAY';
    amount: string;
    paidAmount: string;
    situation: 'SETTLED' | 'PARTIAL' | 'UNPAID';
  }[];
  owedAmount: string;
  paidAmount: string;
}

export const SERVICES_KEY = ['services'];
const api = (path: string): string => `/api/v1${path}`;

/** One page of the subscriptions to a service; the name searched travels in the body. */
export const fetchSubscriptions = (
  filters: { yearId: string; service: Service; isOpen?: boolean; busRouteId?: string },
  query: ListQuery,
): Promise<{ items: Subscription[]; total: number }> =>
  authedRequest(api('/subscriptions/query'), {
    method: 'POST',
    body: {
      ...filters,
      search: query.search || undefined,
      page: query.page,
      pageSize: query.pageSize,
      export: query.exportFormat,
    },
  });

export const subscribe = (body: {
  enrollmentId: string;
  service: Service;
  formula: Formula;
  startsOn: string;
  busRouteId?: string;
  busStopId?: string;
}): Promise<Subscription> => authedRequest(api('/subscriptions'), { method: 'POST', body });

export const endSubscription = (
  id: string,
  endsOn: string,
  reason: string,
): Promise<Subscription> =>
  authedRequest(api(`/subscriptions/${id}/end`), { method: 'POST', body: { endsOn, reason } });

export const useFollowUp = (id: string) =>
  useQuery({
    queryKey: [...SERVICES_KEY, 'follow-up', id],
    queryFn: () => authedRequest<FollowUp>(api(`/subscriptions/${id}/follow-up`)),
  });
