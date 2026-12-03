import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { EditIcon, PaymentsIcon, ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { editableAmount, parseAmount } from '../../lib/money';
import { dangerButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import { CASH_KEY, PAYMENT_METHODS, type PaymentMethod } from '../payments/payments-api';
import { PAYROLL_GROUPS, type PayrollGroup } from '../staff/staff-api';
import { useActiveYear } from '../structure/structure-api';
import {
  cancelPayrollPayment,
  PAYROLL_KEY,
  type PayrollLine,
  payStaffMember,
  previewNet,
  setSalary,
  usePayroll,
} from './payroll-api';
import { PayrollHeader } from './PayrollTabs';

type GroupChoice = PayrollGroup | 'ALL';
const GROUP_CHOICES: GroupChoice[] = ['ALL', ...PAYROLL_GROUPS];
const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2.5 align-top';

function usePayrollRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(
      [PAYROLL_KEY, CASH_KEY, ['dashboard']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
}

/** Monthly salary of a person, typed by who runs the payroll. */
function SalaryDialog({ line, onDone }: { line: PayrollLine; onDone: () => void }) {
  const { t } = useTranslation();
  const refresh = usePayrollRefresh();
  const [amount, setAmount] = useState(editableAmount(line.baseSalary ?? undefined));
  const [isChecked, setIsChecked] = useState(false);
  const parsed = parseAmount(amount);
  const isValid = parsed !== null && Number(parsed) > 0;
  const save = useMutation({
    mutationFn: () => setSalary(line.staffMemberId, parsed ?? ''),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (isValid) save.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('payroll.salary.help', { name: line.fullName, number: line.staffNumber })}
      </p>
      <div>
        <TextField
          label={t('payroll.salary.amount')}
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          aria-invalid={isChecked && !isValid ? true : undefined}
        />
        {isChecked && !isValid ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.amount')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Pay of a person for the month: days, deductions, net, then the payment or its cancelling. */
function PayDialog({
  line,
  month,
  yearId,
  workingDays,
  currencyCode,
  isEnforced,
  canManage,
  onDone,
}: {
  line: PayrollLine;
  month: string;
  yearId: string | null;
  workingDays: number;
  currencyCode: string;
  /** The school enforces its HR rules: the clocking gives the absences and the fines. */
  isEnforced: boolean;
  canManage: boolean;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const refresh = usePayrollRefresh();
  const [days, setDays] = useState(String(line.payment?.workingDays ?? workingDays));
  const [absence, setAbsence] = useState(
    String(isEnforced && line.clock ? line.clock.absenceDays : 0),
  );
  const fines = isEnforced ? (line.clock?.fineAmount ?? '0') : '0';
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const dayCount = Number(days);
  const absenceCount = Number(absence.replace(',', '.'));
  const areDaysValid =
    Number.isInteger(dayCount) &&
    dayCount >= 1 &&
    dayCount <= 31 &&
    Number.isFinite(absenceCount) &&
    absenceCount >= 0 &&
    absenceCount <= dayCount &&
    Number.isInteger(absenceCount * 2);
  const preview =
    line.baseSalary && areDaysValid
      ? previewNet(line.baseSalary, dayCount, absenceCount, line.advanceAmount, fines)
      : null;
  const isPayable = preview !== null && Number(preview.netAmount) > 0;
  const pay = useMutation({
    mutationFn: () =>
      payStaffMember(month, {
        yearId: yearId ?? '',
        staffMemberId: line.staffMemberId,
        absenceDays: absenceCount,
        workingDays: dayCount,
        method,
      }),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  const cancel = useMutation({
    mutationFn: () => cancelPayrollPayment(line.payment?.payrollPaymentId ?? '', reason.trim()),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  const money = (amount: string) => <MoneyAmount amount={amount} currencyCode={currencyCode} />;
  const row = (label: string, value: React.ReactNode, isStrong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-fg-muted">{label}</dt>
      <dd className={isStrong ? 'text-lg font-bold' : 'font-medium'}>{value}</dd>
    </div>
  );
  const paid = line.payment;
  const isReasonValid = reason.trim().length >= 3;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-lg font-semibold">{line.fullName}</p>
        <p className="text-sm text-fg-muted">
          <span className="tabular-nums">{line.staffNumber}</span> · {line.jobTitle}
        </p>
      </div>
      {paid ? (
        <>
          <dl className="text-sm">
            {row(t('payroll.columns.salary'), money(line.baseSalary ?? '0'))}
            {row(
              t('payroll.pay.absenceLine', {
                absence: Number(paid.absenceDays).toLocaleString(i18n.language),
                days: paid.workingDays,
              }),
              money(paid.absenceDeduction),
            )}
            {row(t('payroll.pay.advances'), money(paid.advanceDeduction))}
            {Number(paid.fineDeduction) > 0
              ? row(t('payroll.pay.fines'), money(paid.fineDeduction))
              : null}
            {row(t('payroll.pay.net'), money(paid.netAmount), true)}
            {row(t('payroll.pay.paidOn'), formatDate(paid.paidOn, i18n.language))}
            {row(t('expenses.form.method'), t(`payments.methods.${paid.method ?? 'UNDEFINED'}`))}
          </dl>
          {canManage && yearId ? (
            <form
              noValidate
              className="flex flex-col gap-3 border-t border-border pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                setIsChecked(true);
                if (isReasonValid) cancel.mutate();
              }}
            >
              <p className="text-sm text-fg-muted">{t('payroll.pay.cancelHelp')}</p>
              <div>
                <TextField
                  label={t('payroll.pay.cancelReason')}
                  required
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  aria-invalid={isChecked && !isReasonValid ? true : undefined}
                />
                {isChecked && !isReasonValid ? (
                  <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
                    {t('validation.reason')}
                  </p>
                ) : null}
              </div>
              <ErrorNote error={cancel.error} />
              <div>
                <button type="submit" className={dangerButton} disabled={cancel.isPending}>
                  {t('payroll.pay.cancel')}
                </button>
              </div>
            </form>
          ) : null}
        </>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setIsChecked(true);
            if (isPayable) pay.mutate();
          }}
        >
          {line.clock ? (
            <p className="rounded-xl border-[1.5px] border-border px-4 py-3 text-sm">
              {t('payroll.pay.clock', {
                absence: line.clock.absenceDays,
                lates: line.clock.lateCount,
                missed: line.clock.missedExitCount,
              })}{' '}
              <span className="text-fg-muted">
                {t(isEnforced ? 'payroll.pay.clockEnforced' : 'payroll.pay.clockObserved')}
              </span>
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('payroll.pay.workingDays')}
              required
              inputMode="numeric"
              value={days}
              onChange={(event) => setDays(event.target.value)}
              help={t('payroll.pay.workingDaysHelp')}
            />
            <TextField
              label={t('payroll.pay.absenceDays')}
              inputMode="decimal"
              value={absence}
              onChange={(event) => setAbsence(event.target.value)}
              help={t('payroll.pay.absenceDaysHelp')}
            />
          </div>
          {!areDaysValid ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {t('payroll.pay.daysInvalid')}
            </p>
          ) : null}
          {preview ? (
            <dl className="rounded-xl bg-surface-2 px-4 py-2 text-sm">
              {row(t('payroll.columns.salary'), money(line.baseSalary ?? '0'))}
              {row(t('payroll.pay.absence'), money(preview.absenceDeduction))}
              {row(t('payroll.pay.advances'), money(line.advanceAmount))}
              {isEnforced ? row(t('payroll.pay.fines'), money(fines)) : null}
              {row(t('payroll.pay.net'), money(preview.netAmount), true)}
            </dl>
          ) : null}
          {preview && !isPayable ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {t('payroll.pay.nothing')}
            </p>
          ) : null}
          <ChoicePills
            label={t('expenses.form.method')}
            required
            options={PAYMENT_METHODS.map((value) => ({
              value,
              label: t(`payments.methods.${value}`),
            }))}
            value={method}
            onChange={setMethod}
          />
          <ErrorNote error={pay.error} />
          <div>
            <button type="submit" className="btn" disabled={pay.isPending || !isPayable}>
              {t('payroll.pay.submit')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Pay sheet of a month (US-32): each person, its salary, its advances and its pay. */
export function PayrollPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const [month, setMonth] = useState(() => isoDay(new Date()).slice(0, 7));
  const [group, setGroup] = useState<GroupChoice>('ALL');
  const [paying, setPaying] = useState<PayrollLine | null>(null);
  const [salaryOf, setSalaryOf] = useState<PayrollLine | null>(null);
  const payroll = usePayroll(month, group === 'ALL' ? null : group, year?.schoolYearId ?? null);
  const isYearOpen = year !== null && year.status !== 'CLOSED';
  const canManage = isYearOpen && hasPermission(me, 'PAYROLL_MANAGE');
  const data = payroll.data;
  return (
    <div className="flex flex-col gap-6">
      <PayrollHeader titleKey="payroll.title" introKey="payroll.intro" />
      <div className="card flex flex-col gap-4 p-4">
        <div className="max-w-xs">
          <TextField
            label={t('payroll.month')}
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
        </div>
        <ChoicePills
          label={t('payroll.group')}
          options={GROUP_CHOICES.map((value) => ({
            value,
            label: value === 'ALL' ? t('payroll.allGroups') : t(`staff.groups.${value}`),
          }))}
          value={group}
          onChange={setGroup}
        />
      </div>
      <ErrorNote error={payroll.error} />
      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['staffCount', data.totals.staffCount],
                [
                  'paidCount',
                  t('payroll.totals.paidOf', {
                    paid: data.totals.paidCount,
                    total: data.totals.staffCount,
                  }),
                ],
                [
                  'salaryAmount',
                  <MoneyAmount
                    key="salary"
                    amount={data.totals.salaryAmount}
                    currencyCode={data.currencyCode}
                  />,
                ],
                [
                  'paidAmount',
                  <MoneyAmount
                    key="paid"
                    amount={data.totals.paidAmount}
                    currencyCode={data.currencyCode}
                  />,
                ],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="card flex flex-col gap-1 p-4">
                <p className="text-sm text-fg-muted">{t(`payroll.totals.${key}`)}</p>
                <p className="text-xl font-bold">{value}</p>
              </div>
            ))}
          </div>
          <section className="card">
            {data.lines.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t('payroll.listTitle', { month })}</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-fg-muted">
                      <th scope="col" className={th}>
                        {t('payroll.columns.person')}
                      </th>
                      <th scope="col" className={th}>
                        {t('payroll.columns.group')}
                      </th>
                      <th scope="col" className={th}>
                        {t('payroll.columns.clock')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('payroll.columns.salary')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('payroll.columns.advances')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('payroll.columns.net')}
                      </th>
                      <th scope="col" className={th}>
                        {t('payroll.columns.state')}
                      </th>
                      <th scope="col" className={`${th} text-right`}>
                        {t('table.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lines.map((line) => (
                      <tr key={line.staffMemberId} className="border-b border-border last:border-0">
                        <th scope="row" className={`${td} text-left font-normal`}>
                          <span className="flex flex-col">
                            <span className="font-medium">{line.fullName}</span>
                            <span className="text-xs text-fg-muted">
                              <span className="tabular-nums">{line.staffNumber}</span> ·{' '}
                              {line.jobTitle}
                            </span>
                          </span>
                        </th>
                        <td className={td}>{t(`staff.groups.${line.payrollGroup}`)}</td>
                        <td className={`${td} text-xs text-fg-muted`}>
                          {line.clock
                            ? t('payroll.clockSummary', {
                                absence: line.clock.absenceCount,
                                lates: line.clock.lateCount,
                                missed: line.clock.missedExitCount,
                              })
                            : '-'}
                        </td>
                        <td className={`${td} text-right`}>
                          {line.baseSalary ? (
                            <MoneyAmount
                              amount={line.baseSalary}
                              currencyCode={data.currencyCode}
                            />
                          ) : (
                            <span className="text-fg-muted">{t('payroll.salary.missing')}</span>
                          )}
                        </td>
                        <td className={`${td} text-right`}>
                          <MoneyAmount
                            amount={line.payment?.advanceDeduction ?? line.advanceAmount}
                            currencyCode={data.currencyCode}
                          />
                        </td>
                        <td className={`${td} text-right font-semibold`}>
                          {line.payment ? (
                            <MoneyAmount
                              amount={line.payment.netAmount}
                              currencyCode={data.currencyCode}
                            />
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className={td}>
                          <StatusBadge tone={line.payment ? 'success' : 'warning'}>
                            {t(line.payment ? 'payroll.paid' : 'payroll.unpaid')}
                          </StatusBadge>
                        </td>
                        <td className={td}>
                          <RowActions>
                            {canManage && !line.payment ? (
                              <RowAction
                                icon={EditIcon}
                                label={t('payroll.salary.setNamed', { name: line.fullName })}
                                onClick={() => setSalaryOf(line)}
                              />
                            ) : null}
                            {line.payment ? (
                              <RowAction
                                icon={ViewIcon}
                                label={t('payroll.detailNamed', { name: line.fullName })}
                                onClick={() => setPaying(line)}
                              />
                            ) : canManage && line.baseSalary ? (
                              <RowAction
                                icon={PaymentsIcon}
                                label={t('payroll.payNamed', { name: line.fullName })}
                                onClick={() => setPaying(line)}
                              />
                            ) : null}
                          </RowActions>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title={t('payroll.none')} />
            )}
          </section>
        </>
      ) : null}
      {paying && data ? (
        <Modal
          title={t(paying.payment ? 'payroll.pay.detailTitle' : 'payroll.pay.title', { month })}
          onClose={() => setPaying(null)}
        >
          <PayDialog
            line={paying}
            month={month}
            yearId={isYearOpen ? (year?.schoolYearId ?? null) : null}
            workingDays={data.workingDays}
            currencyCode={data.currencyCode}
            isEnforced={data.hrMode === 'ENFORCEMENT'}
            canManage={canManage}
            onDone={() => setPaying(null)}
          />
        </Modal>
      ) : null}
      {salaryOf ? (
        <Modal title={t('payroll.salary.title')} onClose={() => setSalaryOf(null)}>
          <SalaryDialog line={salaryOf} onDone={() => setSalaryOf(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
