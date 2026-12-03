import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { DUES_KEY } from '../fees/fees-api';
import { useActiveYear } from '../structure/structure-api';
import {
  cancelPayment,
  CASH_KEY,
  fetchPayments,
  fetchReceipt,
  type PaymentListItem,
  PAYMENTS_KEY,
  type PaymentStatus,
  type Receipt,
  validatePayments,
} from './payments-api';
import { PaymentsTabs } from './PaymentsTabs';
import { ReceiptCard, STATUS_TONES } from './ReceiptCard';

type StatusChoice = PaymentStatus | 'ALL';
const CHOICES: StatusChoice[] = ['PENDING_VALIDATION', 'VALIDATED', 'CANCELLED', 'REVERSED', 'ALL'];
/** Every list the money of a receipt shows in: read again once a receipt changes. */
const MONEY_KEYS = [PAYMENTS_KEY, CASH_KEY, DUES_KEY, ['recovery'], ['dashboard']];

function useMoneyRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(MONEY_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}

/** A receipt opened from the list: its detail, its validation, its cancellation or reversal. */
function ReceiptDialog({ paymentId, isYearOpen }: { paymentId: string; isYearOpen: boolean }) {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const refresh = useMoneyRefresh();
  const queryClient = useQueryClient();
  const key = [...PAYMENTS_KEY, 'receipt', paymentId];
  const receipt = useQuery({ queryKey: key, queryFn: () => fetchReceipt(paymentId) });
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const validate = useMutation({
    mutationFn: () => validatePayments([paymentId]),
    onSuccess: refresh,
  });
  const close = useMutation({
    mutationFn: (text: string) => cancelPayment(paymentId, text),
    onSuccess: async (closed: Receipt) => {
      queryClient.setQueryData(key, closed);
      await refresh();
    },
  });
  if (!receipt.data) return <ErrorNote error={receipt.error} />;
  const status = receipt.data.status;
  const canValidate =
    isYearOpen && status === 'PENDING_VALIDATION' && hasPermission(me, 'PAYMENT_VALIDATE');
  // Before validation the receipt is cancelled; after it, the money is reversed (US-21).
  const closing =
    isYearOpen && status === 'PENDING_VALIDATION' && hasPermission(me, 'PAYMENT_RECORD')
      ? 'cancel'
      : isYearOpen && status === 'VALIDATED' && hasPermission(me, 'PAYMENT_REVERSE')
        ? 'reverse'
        : null;
  const isValid = reason.trim().length >= 3;
  return (
    <div className="flex flex-col gap-5">
      <ReceiptCard receipt={receipt.data} />
      {canValidate ? (
        <div>
          <button
            type="button"
            className="btn"
            disabled={validate.isPending}
            onClick={() => validate.mutate()}
          >
            {t('receipts.validateOne')}
          </button>
        </div>
      ) : null}
      <ErrorNote error={validate.error} />
      {closing ? (
        <form
          noValidate
          className="flex flex-col gap-3 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            setIsChecked(true);
            if (isValid) close.mutate(reason.trim());
          }}
        >
          <p className="text-sm text-fg-muted">{t(`receipts.${closing}Help`)}</p>
          <div>
            <TextField
              label={t(`receipts.${closing}Reason`)}
              required
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={isChecked && !isValid ? true : undefined}
            />
            {isChecked && !isValid ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
                {t('validation.reason')}
              </p>
            ) : null}
          </div>
          <ErrorNote error={close.error} />
          <div>
            <button
              type="submit"
              disabled={close.isPending}
              className="rounded-full border-[1.5px] border-danger px-4 py-2 text-sm font-medium text-danger hover:bg-danger-soft"
            >
              {t(`receipts.${closing}`)}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** Receipts of the year (US-21): the pending ones are validated one by one or by batch. */
export function ReceiptsPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const refresh = useMoneyRefresh();
  const [status, setStatus] = useState<StatusChoice>('PENDING_VALIDATION');
  const [selected, setSelected] = useState<string[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [sum, setSum] = useState<{ amount: string; currencyCode: string } | null>(null);
  const isYearOpen = year !== null && year.status !== 'CLOSED';
  const canValidate = isYearOpen && hasPermission(me, 'PAYMENT_VALIDATE');
  const validate = useMutation({
    mutationFn: (ids: string[]) => validatePayments(ids),
    onSuccess: async () => {
      setSelected([]);
      await refresh();
    },
  });
  const toggle = (paymentId: string): void =>
    setSelected((ids) =>
      ids.includes(paymentId) ? ids.filter((id) => id !== paymentId) : [...ids, paymentId],
    );

  const columns = useMemo<DataColumn<PaymentListItem>[]>(
    () => [
      ...(canValidate
        ? [
            {
              id: 'select',
              header: t('receipts.columns.select'),
              cell: (row: PaymentListItem) =>
                row.status === 'PENDING_VALIDATION' ? (
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={selected.includes(row.paymentId)}
                    onChange={() => toggle(row.paymentId)}
                    aria-label={t('receipts.selectNamed', { number: row.receiptNumber })}
                  />
                ) : null,
            },
          ]
        : []),
      {
        id: 'receiptNumber',
        header: t('receipts.columns.receiptNumber'),
        sortable: true,
        cell: (row) => (
          <button
            type="button"
            className="whitespace-nowrap font-medium tabular-nums hover:underline"
            onClick={() => setOpened(row.paymentId)}
            aria-label={t('receipts.openNamed', { number: row.receiptNumber })}
          >
            {row.receiptNumber}
          </button>
        ),
        exportValue: (row) => row.receiptNumber,
      },
      {
        id: 'paidOn',
        header: t('receipts.columns.paidOn'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-wrap items-center gap-2">
            {formatDate(row.paidOn, i18n.language)}
            {row.isBackdated ? (
              <StatusBadge tone="info">{t('receipt.backdated')}</StatusBadge>
            ) : null}
          </span>
        ),
        exportValue: (row) => row.paidOn,
      },
      {
        id: 'student',
        header: t('receipts.columns.student'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-col">
            <span>{row.studentName}</span>
            <span className="text-xs tabular-nums text-fg-muted">{row.registrationNumber}</span>
          </span>
        ),
        exportValue: (row) => row.studentName,
      },
      {
        id: 'class',
        header: t('receipts.columns.class'),
        cell: (row) => row.className,
        exportValue: (row) => row.className,
      },
      {
        id: 'amount',
        header: t('receipts.columns.amount'),
        sortable: true,
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.amount} currencyCode={row.currencyCode} />,
        exportValue: (row) => row.amount,
      },
      {
        id: 'method',
        header: t('receipts.columns.method'),
        cell: (row) => t(`payments.methods.${row.method ?? 'UNDEFINED'}`),
        exportValue: (row) => t(`payments.methods.${row.method ?? 'UNDEFINED'}`),
      },
      {
        id: 'status',
        header: t('receipts.columns.status'),
        sortable: true,
        cell: (row) => (
          <StatusBadge tone={STATUS_TONES[row.status]}>
            {t(`payments.status.${row.status}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`payments.status.${row.status}`),
      },
      {
        id: 'agent',
        header: t('receipts.columns.agent'),
        cell: (row) => row.recordedBy,
        exportValue: (row) => row.recordedBy,
      },
      {
        id: 'actions',
        header: t('table.actions'),
        align: 'right',
        cell: (row) => (
          <RowActions>
            <RowAction
              icon={ViewIcon}
              label={t('receipts.openNamed', { number: row.receiptNumber })}
              onClick={() => setOpened(row.paymentId)}
            />
          </RowActions>
        ),
      },
    ],
    [t, i18n.language, canValidate, selected],
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('receipts.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('receipts.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <PaymentsTabs />
      </header>
      {year ? (
        <>
          <ChoicePills
            label={t('receipts.filterStatus')}
            options={CHOICES.map((value) => ({
              value,
              label: value === 'ALL' ? t('receipts.all') : t(`payments.status.${value}`),
            }))}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setSelected([]);
            }}
          />
          <ErrorNote error={validate.error} />
          <DataTable
            title={t('receipts.listTitle', { year: year.label })}
            queryKey={[...PAYMENTS_KEY, year.schoolYearId, status]}
            fetchPage={async (query) => {
              const page = await fetchPayments(
                year.schoolYearId,
                status === 'ALL' ? null : status,
                query,
              );
              if (!query.exportFormat)
                setSum({ amount: page.totalAmount, currencyCode: page.currencyCode });
              return page;
            }}
            columns={columns}
            rowId={(row) => row.paymentId}
            searchPlaceholder={t('receipts.search')}
            emptyTitle={t('receipts.none')}
            emptyHelp={status === 'PENDING_VALIDATION' ? t('receipts.nonePending') : undefined}
            filters={
              sum ? (
                <p className="text-sm text-fg-muted">
                  {t('receipts.sum')}{' '}
                  <MoneyAmount
                    amount={sum.amount}
                    currencyCode={sum.currencyCode}
                    className="font-semibold text-fg"
                  />
                </p>
              ) : null
            }
            actions={
              canValidate && selected.length > 0 ? (
                <button
                  type="button"
                  className="btn"
                  disabled={validate.isPending}
                  onClick={() => validate.mutate(selected)}
                >
                  {t('receipts.validateSelected', { count: selected.length })}
                </button>
              ) : null
            }
          />
        </>
      ) : (
        <div className="card">
          <EmptyState title={t('quickPayment.noOpenYear')} />
        </div>
      )}
      {opened ? (
        <Modal title={t('receipt.title')} onClose={() => setOpened(null)}>
          <ReceiptDialog paymentId={opened} isYearOpen={isYearOpen} />
        </Modal>
      ) : null}
    </div>
  );
}
