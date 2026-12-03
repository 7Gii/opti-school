import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { MoneyAmount } from '../../components/MoneyAmount';

export interface AggregateRow {
  id: string;
  label: string;
  /** Absent for a fee type, which counts money only. */
  studentCount?: number;
  expectedAmount: string;
  paidAmount: string;
  remainingAmount: string;
  rate: number;
  action?: ReactNode;
}

/** The share collected, said in figures and drawn as a bar. */
export function RateBar({ rate }: { rate: number }) {
  const width = Math.max(0, Math.min(100, rate));
  return (
    <span className="flex items-center justify-end gap-2">
      <span aria-hidden className="h-2 w-16 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
      </span>
      <span className="w-10 text-right tabular-nums">{rate} %</span>
    </span>
  );
}

/** Expected, collected and remaining money of sections, classes or fee types (US-07, US-24). */
export function AggregateTable({
  caption,
  firstColumn,
  rows,
  currencyCode,
  hasActions = false,
}: {
  caption: string;
  firstColumn: string;
  rows: AggregateRow[];
  currencyCode: string;
  hasActions?: boolean;
}) {
  const { t } = useTranslation();
  const hasCount = rows.some((row) => row.studentCount !== undefined);
  const money = ['expected', 'paid', 'remaining'] as const;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-left text-fg-muted">
            <th scope="col" className="py-2 pr-2 font-medium">
              {firstColumn}
            </th>
            {hasCount ? (
              <th scope="col" className="px-2 py-2 text-right font-medium">
                {t('recovery.columns.students')}
              </th>
            ) : null}
            {money.map((column) => (
              <th key={column} scope="col" className="px-2 py-2 text-right font-medium">
                {t(`recovery.columns.${column}`)}
              </th>
            ))}
            <th scope="col" className="px-2 py-2 text-right font-medium">
              {t('recovery.columns.rate')}
            </th>
            {hasActions ? (
              <th scope="col" className="py-2 pl-2 text-right font-medium">
                {t('table.actions')}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border last:border-b-0">
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                {row.label}
              </th>
              {hasCount ? (
                <td className="px-2 py-2 text-right tabular-nums">{row.studentCount}</td>
              ) : null}
              <td className="px-2 py-2 text-right">
                <MoneyAmount amount={row.expectedAmount} currencyCode={currencyCode} />
              </td>
              <td className="px-2 py-2 text-right">
                <MoneyAmount amount={row.paidAmount} currencyCode={currencyCode} />
              </td>
              <td className="px-2 py-2 text-right">
                <MoneyAmount amount={row.remainingAmount} currencyCode={currencyCode} />
              </td>
              <td className="px-2 py-2">
                <RateBar rate={row.rate} />
              </td>
              {hasActions ? <td className="py-2 pl-2 text-right">{row.action}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
