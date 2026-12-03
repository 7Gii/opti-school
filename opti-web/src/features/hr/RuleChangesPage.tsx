import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import { type HrRuleField, isFineField, useHrRules, useRuleChanges } from './hr-api';
import { HrHeader } from './HrHeader';

/** A value of a rule as a person reads it: a mode, a list of days, yes or no, a figure. */
function useRuleValue(): (field: HrRuleField, value: unknown, currency: string) => string {
  const { t } = useTranslation();
  return (field, value, currency) => {
    if (value === null || value === undefined) return '-';
    if (typeof value === 'boolean') return t(value ? 'hr.rules.yes' : 'hr.rules.no');
    if (Array.isArray(value))
      return value.map((day) => t(`hr.weekdaysShort.${String(day)}`)).join(', ');
    if (field === 'mode') return t(`hr.modes.${String(value)}`);
    if (field === 'fineKind') return t(`hr.rules.fineKinds.${String(value)}`, { currency });
    if (field === 'missedExitCredit') return t(`hr.rules.credits.${String(value)}`);
    if (isFineField(field)) return String(Number(value));
    return String(value as string | number);
  };
}

/** History of the HR rules of the year (US-34): date, author, before and after. */
export function RuleChangesPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const changes = useRuleChanges(year?.schoolYearId ?? null);
  const rules = useHrRules(year?.schoolYearId ?? null);
  const show = useRuleValue();
  const currency = rules.data?.currencyCode ?? '';
  const items = changes.data?.items ?? [];
  const at = (iso: string): string =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  return (
    <div className="flex flex-col gap-6">
      <HrHeader titleKey="hr.changes.title" introKey="hr.changes.intro" />
      {changes.error ? (
        <ErrorState error={changes.error} onRetry={() => void changes.refetch()} />
      ) : null}
      {changes.data ? (
        items.length ? (
          <ol className="flex flex-col gap-4">
            {items.map((entry) => (
              <li key={entry.version} className="card flex flex-col gap-3 p-4">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusBadge tone={entry.isReset ? 'warning' : 'info'}>
                    {t(entry.isReset ? 'hr.changes.reset' : 'hr.changes.version', {
                      version: entry.version,
                    })}
                  </StatusBadge>
                  <span className="text-fg-muted">
                    {t('hr.changes.by', {
                      date: at(entry.changedAt),
                      name: entry.changedBy.name ?? t('hr.changes.system'),
                    })}
                  </span>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">
                      {t('hr.changes.caption', { version: entry.version })}
                    </caption>
                    <thead>
                      <tr className="border-b border-border text-left text-fg-muted">
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          {t('hr.changes.rule')}
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          {t('hr.changes.before')}
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-medium">
                          {t('hr.changes.after')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {entry.changes.map((change) => (
                        <tr key={change.field} className="border-b border-border last:border-0">
                          <th scope="row" className="px-2 py-1.5 text-left font-normal">
                            {t(`hr.rules.fields.${change.field}`)}
                          </th>
                          <td className="px-2 py-1.5 text-fg-muted">
                            {show(change.field, change.before, currency)}
                          </td>
                          <td className="px-2 py-1.5 font-medium">
                            {show(change.field, change.after, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <section className="card">
            <EmptyState title={t('hr.changes.none')}>{t('hr.changes.noneHelp')}</EmptyState>
          </section>
        )
      ) : null}
      {hasPermission(me, 'MANDATE_READ') ? (
        <p className="text-sm">
          <Link to="/mandates" className="font-medium underline underline-offset-2">
            {t('hr.changes.mandates')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
