import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { formatDate } from '../../lib/format';
import { editableAmount, parseAmount } from '../../lib/money';
import { hasPermission, useSession } from '../auth/session';
import { DUES_KEY } from '../fees/fees-api';
import { useActiveYear } from '../structure/structure-api';
import { StudentPicker } from '../students/StudentPicker';
import { type StudentListItem } from '../students/students-api';
import {
  CASH_KEY,
  type EnrollmentDues,
  PAYMENT_METHODS,
  type PaymentBody,
  type PaymentMethod,
  PAYMENTS_KEY,
  type Receipt,
  recordPayment,
  useDues,
} from './payments-api';
import { PaymentsTabs } from './PaymentsTabs';
import { ReceiptCard } from './ReceiptCard';

type MethodChoice = PaymentMethod | 'UNDEFINED';
const METHOD_CHOICES: MethodChoice[] = [...PAYMENT_METHODS, 'UNDEFINED'];

/** Whole cents of a decimal string: sums and comparisons without any float. */
const cents = (amount: string): bigint => {
  const [units = '0', decimals = ''] = amount.split('.');
  return BigInt(units) * 100n + BigInt(decimals.padEnd(2, '0').slice(0, 2) || '0');
};
const fromCents = (value: bigint): string =>
  `${String(value / 100n)}.${String(value % 100n).padStart(2, '0')}`;

function PaymentForm({
  student,
  dues,
  onPaid,
}: {
  student: StudentListItem;
  dues: EnrollmentDues;
  onPaid: (receipt: Receipt) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<MethodChoice>('CASH');
  const [operator, setOperator] = useState('');
  const [reference, setReference] = useState('');
  const [isBackdated, setIsBackdated] = useState(false);
  const [paidOn, setPaidOn] = useState('');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const pay = useMutation({
    mutationFn: (body: PaymentBody) => recordPayment(body),
    onSuccess: async (receipt) => {
      await Promise.all(
        [DUES_KEY, PAYMENTS_KEY, CASH_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onPaid(receipt);
    },
  });

  const owed = dues.lines.filter((line) => cents(line.remainingAmount) > 0n);
  const typed = owed.map((line) => {
    const text = amounts[line.feeTypeId]?.trim() ?? '';
    const parsed = text === '' ? null : parseAmount(text);
    const isInvalid =
      text !== '' &&
      (parsed === null || cents(parsed) <= 0n || cents(parsed) > cents(line.remainingAmount));
    return { line, text, parsed, isInvalid };
  });
  const items = typed.filter((entry) => entry.parsed !== null && !entry.isInvalid);
  const total = items.reduce((sum, entry) => sum + cents(entry.parsed ?? '0'), 0n);
  const isDateMissing = isBackdated && (!paidOn || reason.trim().length < 3);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (typed.some((entry) => entry.isInvalid) || items.length === 0 || isDateMissing) return;
    pay.mutate({
      enrollmentId: student.enrollmentId,
      items: items.map((entry) => ({
        feeTypeId: entry.line.feeTypeId,
        amount: entry.parsed ?? '',
      })),
      method: method === 'UNDEFINED' ? null : method,
      mobileOperator: method === 'MOBILE_MONEY' ? operator.trim() || null : null,
      transactionReference: reference.trim() || null,
      paidOn: isBackdated ? paidOn : null,
      backdateReason: isBackdated ? reason.trim() : null,
    });
  };

  if (owed.length === 0)
    return (
      <EmptyState title={t('quickPayment.nothingOwed')}>
        {cents(dues.totals.pendingAmount) > 0n
          ? t('quickPayment.pendingOnly')
          : t('quickPayment.nothingOwedHelp')}
      </EmptyState>
    );

  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <caption className="sr-only">{t('quickPayment.lines')}</caption>
          <thead>
            <tr className="border-b border-border text-left text-fg-muted">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('quickPayment.fee')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('quickPayment.expected')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('quickPayment.remaining')}
              </th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">
                {t('quickPayment.paying', { currency: dues.currencyCode })}
              </th>
            </tr>
          </thead>
          <tbody>
            {typed.map(({ line, text, isInvalid }) => (
              <tr key={line.feeTypeId} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  {line.name}
                  <span className="block text-xs font-normal text-fg-muted">
                    {[
                      line.dueOn
                        ? t('fees.types.dueOn', { date: formatDate(line.dueOn, i18n.language) })
                        : null,
                      cents(line.waivedAmount) > 0n ? t('quickPayment.waived') : null,
                      cents(line.penaltyAmount) > 0n ? t('quickPayment.penalty') : null,
                      cents(line.pendingAmount) > 0n ? t('quickPayment.pending') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </th>
                <td className="px-3 py-2 text-right">
                  <MoneyAmount amount={line.expectedAmount} currencyCode={dues.currencyCode} />
                </td>
                <td className="px-3 py-2 text-right font-medium">
                  <MoneyAmount amount={line.remainingAmount} currencyCode={dues.currencyCode} />
                </td>
                <td className="py-2 pl-3 text-right">
                  <input
                    inputMode="decimal"
                    aria-label={t('quickPayment.amountFor', { name: line.name })}
                    aria-invalid={isChecked && isInvalid ? true : undefined}
                    value={text}
                    onChange={(event) =>
                      setAmounts((current) => ({
                        ...current,
                        [line.feeTypeId]: event.target.value,
                      }))
                    }
                    className={`w-36 rounded-xl border-[1.5px] bg-surface px-3 py-2 text-right tabular-nums ${isChecked && isInvalid ? 'border-danger' : 'border-input-border'}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isChecked && typed.some((entry) => entry.isInvalid) ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('quickPayment.amountInvalid')}
        </p>
      ) : null}
      {isChecked && items.length === 0 && !typed.some((entry) => entry.isInvalid) ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('quickPayment.noAmount')}
        </p>
      ) : null}
      <div>
        <button
          type="button"
          className="rounded-full border-[1.5px] border-input-border px-3 py-1 text-sm hover:bg-surface-2"
          onClick={() =>
            setAmounts(
              Object.fromEntries(
                owed.map((line) => [line.feeTypeId, editableAmount(line.remainingAmount)]),
              ),
            )
          }
        >
          {t('quickPayment.payAll')}
        </button>
      </div>

      <ChoicePills
        label={t('quickPayment.method')}
        options={METHOD_CHOICES.map((value) => ({ value, label: t(`payments.methods.${value}`) }))}
        value={method}
        onChange={setMethod}
      />
      {method === 'MOBILE_MONEY' || method === 'BANK_TRANSFER' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {method === 'MOBILE_MONEY' ? (
            <TextField
              label={t('quickPayment.operator')}
              help={t('quickPayment.operatorHelp')}
              maxLength={40}
              value={operator}
              onChange={(event) => setOperator(event.target.value)}
            />
          ) : null}
          <TextField
            label={t('quickPayment.reference')}
            help={t('quickPayment.referenceHelp')}
            maxLength={80}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </div>
      ) : null}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={isBackdated}
          onChange={(event) => setIsBackdated(event.target.checked)}
        />
        {t('quickPayment.backdate')}
      </label>
      {isBackdated ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            type="date"
            label={t('quickPayment.paidOn')}
            required
            max={new Date().toISOString().slice(0, 10)}
            value={paidOn}
            onChange={(event) => setPaidOn(event.target.value)}
          />
          <TextField
            label={t('quickPayment.backdateReason')}
            required
            help={t('quickPayment.backdateHelp')}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {isChecked && isDateMissing ? (
            <p role="alert" className="text-sm font-medium text-danger sm:col-span-2">
              {t('quickPayment.backdateMissing')}
            </p>
          ) : null}
        </div>
      ) : null}

      <ErrorNote error={pay.error} />
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn" disabled={pay.isPending}>
          {t('quickPayment.submit')}
        </button>
        <p className="text-sm">
          {t('quickPayment.total')}{' '}
          <MoneyAmount
            amount={fromCents(total)}
            currencyCode={dues.currencyCode}
            className="text-base font-bold"
          />
        </p>
      </div>
    </form>
  );
}

/** Quick payment (US-20): find a student, see what is owed, collect, print the receipt. */
export function QuickPaymentPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const dues = useDues(student?.enrollmentId ?? null);
  if (!hasPermission(me, 'PAYMENT_RECORD')) return <Navigate to="/payments/receipts" replace />;
  const isClosed = year?.status === 'CLOSED';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('quickPayment.title')}</span>
        </h1>
        <p className="text-fg-muted">{t('quickPayment.intro')}</p>
        <PaymentsTabs />
      </header>

      {receipt ? (
        <section aria-labelledby="receipt-title" className="card flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="receipt-title" className="text-lg font-semibold">
              {t('quickPayment.done')}
            </h2>
            <StatusBadge tone="warning">{t('quickPayment.toValidate')}</StatusBadge>
          </div>
          <ReceiptCard receipt={receipt} />
          <div>
            <button
              type="button"
              className="rounded-full border-[1.5px] border-input-border px-4 py-2 text-sm font-medium hover:bg-surface-2"
              onClick={() => {
                setReceipt(null);
                setStudent(null);
              }}
            >
              {t('quickPayment.another')}
            </button>
          </div>
        </section>
      ) : !year || isClosed ? (
        <div className="card">
          <EmptyState title={t('quickPayment.noOpenYear')}>
            {t('quickPayment.noOpenYearHelp')}
          </EmptyState>
        </div>
      ) : (
        <section aria-labelledby="payment-title" className="card flex flex-col gap-5 p-5">
          <h2 id="payment-title" className="sr-only">
            {t('quickPayment.title')}
          </h2>
          <StudentPicker
            yearId={year.schoolYearId}
            required
            value={student}
            onChange={setStudent}
          />
          <ErrorNote error={dues.error} />
          {student && dues.data ? (
            <PaymentForm
              key={student.enrollmentId}
              student={student}
              dues={dues.data}
              onPaid={setReceipt}
            />
          ) : null}
        </section>
      )}
    </div>
  );
}
