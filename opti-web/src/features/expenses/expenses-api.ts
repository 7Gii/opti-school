import { useQuery } from '@tanstack/react-query';

import { type ListQuery } from '../../components/DataTable';
import { authedRequest } from '../auth/session';
import { listBody, type PaymentMethod } from '../payments/payments-api';

export const EXPENSE_STATUSES = [
  'PENDING_VALIDATION',
  'VALIDATED',
  'CANCELLED',
  'REVERSED',
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export interface ExpenseType {
  expenseTypeId: string;
  accountCode: string;
  name: string;
  isActive: boolean;
}

export interface Expense {
  expenseId: string;
  schoolYearId: string;
  expenseTypeId: string;
  accountCode: string;
  typeName: string;
  amount: string;
  currencyCode: string;
  spentOn: string;
  description: string;
  method: PaymentMethod | null;
  status: ExpenseStatus;
  recordedBy: string;
  validatedBy: string | null;
  closeReason: string | null;
  receiptAttachmentId: string | null;
  receiptName: string | null;
}

export interface ExpenseBody {
  expenseTypeId: string;
  amount: string;
  spentOn: string;
  description: string;
  method: PaymentMethod | null;
}

export interface ExpenseFilter {
  yearId?: string;
  status?: ExpenseStatus;
  expenseTypeId?: string;
  from?: string;
  to?: string;
  search?: string;
}

export interface ExpenseStats {
  currencyCode: string;
  count: number;
  totalAmount: string;
  validatedAmount: string;
  pendingAmount: string;
  averageAmount: string;
  largestAmount: string;
  evolution: { period: string; amount: string }[];
  byType: {
    expenseTypeId: string;
    accountCode: string;
    name: string;
    count: number;
    amount: string;
  }[];
  top: {
    expenseId: string;
    description: string;
    spentOn: string;
    typeName: string;
    amount: string;
  }[];
}

export interface ExpensePage {
  items: Expense[];
  total: number;
  totalAmount: string;
  currencyCode: string;
  editEnabled: boolean;
}

export const EXPENSES_KEY = ['expenses'];
export const EXPENSE_TYPES_KEY = ['expense-types'];
const api = (path: string): string => `/api/v1${path}`;

export const useExpenseTypes = () =>
  useQuery({
    queryKey: EXPENSE_TYPES_KEY,
    queryFn: async () =>
      (await authedRequest<{ items: ExpenseType[] }>(api('/expense-types'))).items,
  });

export const createExpenseType = (body: { accountCode: string; name: string }) =>
  authedRequest<ExpenseType>(api('/expense-types'), { method: 'POST', body });

export const updateExpenseType = (
  expenseTypeId: string,
  body: { accountCode?: string; name?: string; isActive?: boolean },
) => authedRequest<ExpenseType>(api(`/expense-types/${expenseTypeId}`), { method: 'PATCH', body });

export const fetchExpenses = (filter: ExpenseFilter, query: ListQuery): Promise<ExpensePage> =>
  authedRequest(api('/expenses/query'), {
    method: 'POST',
    body: { ...filter, ...listBody(query) },
  });

export const fetchExpenseStats = (filter: ExpenseFilter): Promise<ExpenseStats> =>
  authedRequest(api('/expenses/stats'), { method: 'POST', body: filter });

export const recordExpense = (yearId: string, body: ExpenseBody): Promise<Expense> =>
  authedRequest(api('/expenses'), { method: 'POST', body: { yearId, ...body } });

export const updateExpense = (expenseId: string, body: ExpenseBody): Promise<Expense> =>
  authedRequest(api(`/expenses/${expenseId}`), { method: 'PATCH', body });

export const validateExpenses = (ids: string[]): Promise<{ validated: number }> =>
  authedRequest(api('/expenses/validate'), { method: 'POST', body: { ids } });

export const cancelExpense = (expenseId: string, reason: string): Promise<Expense> =>
  authedRequest(api(`/expenses/${expenseId}/cancel`), { method: 'POST', body: { reason } });

/** Stores a file of the school against the object it documents (receipt, staff document). */
export function uploadFile(
  dataClass: 'finance' | 'staff',
  entity: string,
  entityId: string,
  file: File,
): Promise<{ attachmentId: string }> {
  const body = new FormData();
  body.append('dataClass', dataClass);
  body.append('entity', entity);
  body.append('entityId', entityId);
  body.append('file', file);
  return authedRequest(api('/files'), { method: 'POST', body });
}

/** Local day as YYYY-MM-DD, the form the API takes. */
export const isoDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
