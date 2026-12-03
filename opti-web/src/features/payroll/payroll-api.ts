import { useQuery } from '@tanstack/react-query';

import { authedRequest } from '../auth/session';
import { type PaymentMethod } from '../payments/payments-api';
import { type PayrollGroup } from '../staff/staff-api';

export interface PayrollPayment {
  payrollPaymentId: string;
  workingDays: number;
  absenceDays: string;
  absenceDeduction: string;
  advanceDeduction: string;
  fineDeduction: string;
  netAmount: string;
  method: PaymentMethod | null;
  paidOn: string;
}

export interface PayrollLine {
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  jobTitle: string;
  payrollGroup: PayrollGroup;
  baseSalary: string | null;
  advanceAmount: string;
  /** What the clocking of the month gives (US-34, US-36). */
  clock: {
    absenceDays: number;
    absenceCount: number;
    lateCount: number;
    missedExitCount: number;
    fineAmount: string | null;
  } | null;
  payment: PayrollPayment | null;
}

export interface Payroll {
  month: string;
  currencyCode: string;
  workingDays: number;
  /** Fines come off the pay only in ENFORCEMENT. */
  hrMode: 'OBSERVATION' | 'ENFORCEMENT';
  lines: PayrollLine[];
  totals: { staffCount: number; paidCount: number; salaryAmount: string; paidAmount: string };
}

export type AdvanceStatus = 'GRANTED' | 'DEDUCTED' | 'CANCELLED';

export interface SalaryAdvance {
  salaryAdvanceId: string;
  staffMemberId: string;
  staffNumber: string;
  fullName: string;
  amount: string;
  currencyCode: string;
  grantedOn: string;
  payrollMonth: string;
  reason: string | null;
  method: PaymentMethod | null;
  status: AdvanceStatus;
  closeReason: string | null;
}

export const PAYROLL_KEY = ['payroll'];
const api = (path: string): string => `/api/v1${path}`;

export const usePayroll = (
  month: string,
  group: PayrollGroup | null,
  yearId: string | null = null,
) =>
  useQuery({
    queryKey: [...PAYROLL_KEY, 'sheet', month, group, yearId],
    enabled: /^\d{4}-\d{2}$/.test(month),
    queryFn: () =>
      authedRequest<Payroll>(
        api(
          `/payroll?month=${month}${group ? `&group=${group}` : ''}${yearId ? `&yearId=${yearId}` : ''}`,
        ),
      ),
  });

export const setSalary = (staffMemberId: string, baseSalary: string) =>
  authedRequest(api(`/payroll/staff/${staffMemberId}/salary`), {
    method: 'PUT',
    body: { baseSalary },
  });

export const payStaffMember = (
  month: string,
  body: {
    yearId: string;
    staffMemberId: string;
    absenceDays: number;
    workingDays: number;
    method: PaymentMethod;
  },
): Promise<Payroll> => authedRequest(api(`/payroll/${month}/pay`), { method: 'POST', body });

export const cancelPayrollPayment = (payrollPaymentId: string, reason: string) =>
  authedRequest(api(`/payroll/payments/${payrollPaymentId}/cancel`), {
    method: 'POST',
    body: { reason },
  });

export const fetchAdvances = (body: {
  month?: string;
  status?: AdvanceStatus;
  page: number;
  pageSize: number;
}): Promise<{ items: SalaryAdvance[]; total: number; currencyCode: string }> =>
  authedRequest(api('/salary-advances/query'), { method: 'POST', body });

export const grantAdvance = (body: {
  yearId: string;
  staffMemberId: string;
  amount: string;
  payrollMonth: string;
  reason: string | null;
  method: PaymentMethod;
}): Promise<SalaryAdvance> => authedRequest(api('/salary-advances'), { method: 'POST', body });

export const cancelAdvance = (salaryAdvanceId: string, reason: string): Promise<SalaryAdvance> =>
  authedRequest(api(`/salary-advances/${salaryAdvanceId}/cancel`), {
    method: 'POST',
    body: { reason },
  });

/**
 * Net of a pay as the server will compute it: salary, minus salary / working days x absence
 * days rounded to the cent, minus the advances of the month, minus the fines when the school
 * enforces its HR rules. Shown before paying; the server decides.
 */
export function previewNet(
  baseSalary: string,
  workingDays: number,
  absenceDays: number,
  advanceAmount: string,
  fineAmount = '0',
): { absenceDeduction: string; netAmount: string } {
  const cents = (amount: string): number => Math.round(Number(amount) * 100);
  const absence = workingDays > 0 ? Math.round((cents(baseSalary) * absenceDays) / workingDays) : 0;
  const net = cents(baseSalary) - absence - cents(advanceAmount) - cents(fineAmount);
  return { absenceDeduction: (absence / 100).toFixed(2), netAmount: (net / 100).toFixed(2) };
}
