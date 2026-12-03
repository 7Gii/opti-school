import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { DUES_KEY } from '../fees/fees-api';

export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = [
  'PENDING_VALIDATION',
  'VALIDATED',
  'CANCELLED',
  'REVERSED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface DueLine {
  feeTypeId: string;
  name: string;
  category: string;
  dueOn: string | null;
  grossAmount: string;
  waivedAmount: string;
  penaltyAmount: string;
  expectedAmount: string;
  paidAmount: string;
  pendingAmount: string;
  remainingAmount: string;
  situation: 'EXEMPT' | 'SETTLED' | 'PARTIAL' | 'UNPAID';
}

export interface EnrollmentDues {
  enrollmentId: string;
  currencyCode: string;
  lines: DueLine[];
  totals: {
    grossAmount: string;
    waivedAmount: string;
    penaltyAmount: string;
    expectedAmount: string;
    paidAmount: string;
    pendingAmount: string;
    remainingAmount: string;
  };
}

export interface Receipt {
  paymentId: string;
  receiptNumber: string;
  status: PaymentStatus;
  amount: string;
  currencyCode: string;
  method: PaymentMethod | null;
  mobileOperator: string | null;
  transactionReference: string | null;
  paidOn: string;
  isBackdated: boolean;
  recordedAt: string;
  recordedBy: string;
  validatedBy: string | null;
  closeReason: string | null;
  schoolName: string;
  schoolYearLabel: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  lines: { feeTypeId: string; name: string; amount: string }[];
  remainingAmount: string;
}

export interface PaymentBody {
  enrollmentId: string;
  items: { feeTypeId: string; amount: string }[];
  method: PaymentMethod | null;
  mobileOperator: string | null;
  transactionReference: string | null;
  paidOn: string | null;
  backdateReason: string | null;
}

export interface PaymentListItem {
  paymentId: string;
  receiptNumber: string;
  status: PaymentStatus;
  amount: string;
  currencyCode: string;
  method: PaymentMethod | null;
  paidOn: string;
  isBackdated: boolean;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  recordedBy: string;
}

export const PAYMENTS_KEY = ['payments'];
export const CASH_KEY = ['cash'];

export const useDues = (enrollmentId: string | null) =>
  useQuery({
    queryKey: [...DUES_KEY, enrollmentId],
    enabled: enrollmentId !== null,
    queryFn: () => authedRequest<EnrollmentDues>(`/api/v1/enrollments/${enrollmentId ?? ''}/dues`),
  });

export const recordPayment = (body: PaymentBody): Promise<Receipt> =>
  authedRequest('/api/v1/payments', { method: 'POST', body });

export const fetchReceipt = (paymentId: string): Promise<Receipt> =>
  authedRequest(`/api/v1/payments/${paymentId}`);

export const validatePayments = (ids: string[]): Promise<{ validated: number }> =>
  authedRequest('/api/v1/payments/validate', { method: 'POST', body: { ids } });

export const cancelPayment = (paymentId: string, reason: string): Promise<Receipt> =>
  authedRequest(`/api/v1/payments/${paymentId}/cancel`, { method: 'POST', body: { reason } });

/** Fields of the common list, as the POST lists of the money take them. */
export const listBody = (query: ListQuery): Record<string, unknown> => ({
  page: query.page,
  pageSize: query.pageSize,
  ...(query.search ? { search: query.search } : {}),
  ...(query.sort ? { sort: query.sort, direction: query.direction } : {}),
  ...(query.exportFormat ? { export: query.exportFormat } : {}),
});

export function fetchPayments(
  yearId: string,
  status: PaymentStatus | null,
  query: ListQuery,
): Promise<{ items: PaymentListItem[]; total: number; totalAmount: string; currencyCode: string }> {
  return authedRequest('/api/v1/payments/query', {
    method: 'POST',
    body: { yearId, ...(status ? { status } : {}), ...listBody(query) },
  });
}

export interface CashMovement {
  cashMovementId: string;
  direction: 'IN' | 'OUT';
  category: string;
  amount: string;
  method: string | null;
  occurredOn: string;
  isBackdated: boolean;
  description: string;
  status: 'PENDING' | 'VALIDATED' | 'CANCELLED';
  agent: string;
}

interface Flow {
  inAmount: string;
  outAmount: string;
}

export interface CashSummary {
  currencyCode: string;
  balance: string;
  pendingInAmount: string;
  today: Flow;
  month: Flow;
  byCategory: { category: string; direction: 'IN' | 'OUT'; amount: string }[];
  byMethod: { method: string | null; amount: string }[];
  monthly: ({ month: string } & Flow)[];
  lastMovements: CashMovement[];
}

export const useCashSummary = (yearId: string | null) =>
  useQuery({
    queryKey: [...CASH_KEY, 'summary', yearId],
    enabled: yearId !== null,
    queryFn: () => authedRequest<CashSummary>(`/api/v1/cash/summary?yearId=${yearId ?? ''}`),
  });

export interface MovementTotals {
  category: string;
  direction: 'IN' | 'OUT';
  count: number;
  amount: string;
}

export function fetchMovements(
  yearId: string,
  period: { from: string; to: string },
  query: ListQuery,
): Promise<{
  items: CashMovement[];
  total: number;
  currencyCode: string;
  totals: MovementTotals[];
}> {
  return authedRequest('/api/v1/cash/movements/query', {
    method: 'POST',
    body: {
      yearId,
      ...(period.from ? { from: period.from } : {}),
      ...(period.to ? { to: period.to } : {}),
      ...listBody(query),
    },
  });
}
