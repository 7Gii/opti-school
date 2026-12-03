import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MoneyAmount } from '../../components/MoneyAmount';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { ExportIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { type PaymentStatus, type Receipt } from './payments-api';
import { downloadReceipt, type ReceiptLabels } from './receipt-pdf';

export const STATUS_TONES: Record<PaymentStatus, StatusTone> = {
  PENDING_VALIDATION: 'warning',
  VALIDATED: 'success',
  CANCELLED: 'neutral',
  REVERSED: 'danger',
};

const LABELS: (keyof ReceiptLabels)[] = [
  'title',
  'number',
  'date',
  'student',
  'registrationNumber',
  'class',
  'year',
  'fee',
  'amount',
  'total',
  'method',
  'reference',
  'remaining',
  'agent',
  'status',
  'backdated',
];

/** A receipt on screen, with its printable PDF (US-20). */
export function ReceiptCard({ receipt }: { receipt: Receipt }) {
  const { t, i18n } = useTranslation();
  const [hasFailed, setHasFailed] = useState(false);
  const method = t(`payments.methods.${receipt.method ?? 'UNDEFINED'}`);
  const print = (): void => {
    setHasFailed(false);
    const labels = Object.fromEntries(
      LABELS.map((key) => [key, t(`receipt.${key}`)]),
    ) as unknown as ReceiptLabels;
    downloadReceipt(
      receipt,
      labels,
      { method, status: t(`payments.status.${receipt.status}`) },
      i18n.language,
    ).catch(() => setHasFailed(true));
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-display text-xl font-bold">{receipt.receiptNumber}</span>
        <StatusBadge tone={STATUS_TONES[receipt.status]}>
          {t(`payments.status.${receipt.status}`)}
        </StatusBadge>
        {receipt.isBackdated ? (
          <StatusBadge tone="info">{t('receipt.backdated')}</StatusBadge>
        ) : null}
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-fg-muted">{t('receipt.student')}</dt>
          <dd className="font-medium">
            {receipt.studentName} ({receipt.registrationNumber})
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('receipt.class')}</dt>
          <dd className="font-medium">{receipt.className}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('receipt.date')}</dt>
          <dd className="font-medium">{formatDate(receipt.paidOn, i18n.language)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('receipt.method')}</dt>
          <dd className="font-medium">
            {[method, receipt.mobileOperator, receipt.transactionReference]
              .filter(Boolean)
              .join(' - ')}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('receipt.agent')}</dt>
          <dd className="font-medium">{receipt.recordedBy}</dd>
        </div>
        {receipt.closeReason ? (
          <div>
            <dt className="text-fg-muted">{t('receipt.closeReason')}</dt>
            <dd className="font-medium">{receipt.closeReason}</dd>
          </div>
        ) : null}
      </dl>
      <table className="w-full text-sm">
        <caption className="sr-only">{t('receipt.lines')}</caption>
        <tbody>
          {receipt.lines.map((line) => (
            <tr key={line.feeTypeId} className="border-b border-border">
              <th scope="row" className="py-1.5 text-left font-normal">
                {line.name}
              </th>
              <td className="py-1.5 text-right">
                <MoneyAmount amount={line.amount} currencyCode={receipt.currencyCode} />
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="py-1.5 text-left font-semibold">
              {t('receipt.total')}
            </th>
            <td className="py-1.5 text-right font-semibold">
              <MoneyAmount amount={receipt.amount} currencyCode={receipt.currencyCode} />
            </td>
          </tr>
          <tr>
            <th scope="row" className="py-1.5 text-left font-normal text-fg-muted">
              {t('receipt.remaining')}
            </th>
            <td className="py-1.5 text-right text-fg-muted">
              <MoneyAmount amount={receipt.remainingAmount} currencyCode={receipt.currencyCode} />
            </td>
          </tr>
        </tbody>
      </table>
      {hasFailed ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('table.exportState.failed')}
        </p>
      ) : null}
      <div>
        <button type="button" className="btn" onClick={print}>
          <ExportIcon className="size-4" aria-hidden />
          {t('receipt.print')}
        </button>
      </div>
    </div>
  );
}
