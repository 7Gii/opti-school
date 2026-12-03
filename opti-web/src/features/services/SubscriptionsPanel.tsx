import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ChoicePills } from '../../components/ChoicePills';
import { DataTable, type DataColumn } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon, ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { dangerButton } from '../academics/shared';
import { isoDay } from '../expenses/expenses-api';
import { DUES_KEY } from '../fees/fees-api';
import { type StudentListItem } from '../students/students-api';
import { StudentPicker } from '../students/StudentPicker';
import { useRoutes } from '../transport/transport-api';
import {
  endSubscription,
  fetchSubscriptions,
  type Formula,
  FORMULAS_OF,
  SERVICES_KEY,
  type Service,
  subscribe,
  type Subscription,
  useFollowUp,
} from './services-api';

function useRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(
      [SERVICES_KEY, DUES_KEY, ['canteen'], ['transport']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
}

/** Subscribes a student of the year to a service at the price of the day (US-39, US-42). */
function SubscribeForm({
  yearId,
  service,
  onDone,
}: {
  yearId: string;
  service: Service;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const routes = useRoutes(service === 'TRANSPORT' ? yearId : null);
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [formula, setFormula] = useState<Formula>(FORMULAS_OF[service][0] ?? 'MONTH');
  const [startsOn, setStartsOn] = useState(isoDay(new Date()));
  const [routeId, setRouteId] = useState<string | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const route = routes.data?.items.find((item) => item.busRouteId === routeId);
  const isValid =
    student !== null && Boolean(startsOn) && (service !== 'TRANSPORT' || routeId !== null);
  const save = useMutation({
    mutationFn: () =>
      subscribe({
        enrollmentId: student?.enrollmentId ?? '',
        service,
        formula,
        startsOn,
        ...(routeId ? { busRouteId: routeId } : {}),
        ...(stopId ? { busStopId: stopId } : {}),
      }),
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
      <p className="text-sm text-fg-muted">{t(`services.subscribe.help.${service}`)}</p>
      <StudentPicker
        required
        yearId={yearId}
        value={student}
        onChange={setStudent}
        error={isChecked && !student ? t('validation.required') : undefined}
      />
      {FORMULAS_OF[service].length > 1 ? (
        <ChoicePills
          required
          label={t('services.subscribe.formula')}
          options={FORMULAS_OF[service].map((value) => ({
            value,
            label: t(`services.formulas.${value}`),
          }))}
          value={formula}
          onChange={setFormula}
        />
      ) : null}
      {service === 'TRANSPORT' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <SearchableSelect
            required
            label={t('services.subscribe.route')}
            options={(routes.data?.items ?? [])
              .filter((item) => item.isActive)
              .map((item) => ({ value: item.busRouteId, label: item.name, hint: item.busName }))}
            value={routeId}
            onChange={(value) => {
              setRouteId(value);
              setStopId(null);
            }}
            error={isChecked && !routeId ? t('validation.required') : undefined}
          />
          <SearchableSelect
            label={t('services.subscribe.stop')}
            options={(route?.stops ?? []).map((stop) => ({
              value: stop.busStopId,
              label: stop.name,
              hint: stop.busZoneName ?? undefined,
            }))}
            value={stopId}
            onChange={setStopId}
            clearLabel={t('services.subscribe.noStop')}
          />
        </div>
      ) : null}
      <TextField
        required
        label={t('services.subscribe.startsOn')}
        type="date"
        value={startsOn}
        onChange={(event) => setStartsOn(event.target.value)}
      />
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('services.subscribe.submit')}
        </button>
      </div>
    </form>
  );
}

/** What each period owes and what the payments settle, the oldest first (US-42). */
function FollowUpView({ subscription }: { subscription: Subscription }) {
  const { t, i18n } = useTranslation();
  const followUp = useFollowUp(subscription.serviceSubscriptionId);
  const money = (amount: string) => (
    <MoneyAmount amount={amount} currencyCode={subscription.currencyCode} />
  );
  const tones = { SETTLED: 'success', PARTIAL: 'warning', UNPAID: 'danger' } as const;
  if (followUp.error) return <ErrorState error={followUp.error} />;
  const data = followUp.data;
  if (!data) return <p role="status">{t('app.loading')}</p>;
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-wrap gap-6 text-sm">
        <div>
          <dt className="text-fg-muted">{t('services.followUp.owed')}</dt>
          <dd className="font-semibold">{money(data.owedAmount)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('services.followUp.paidTotal')}</dt>
          <dd className="font-semibold">{money(data.paidAmount)}</dd>
        </div>
      </dl>
      {data.periods.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('services.followUp.title')}</caption>
            <thead>
              <tr className="border-b border-border text-left text-fg-muted">
                <th scope="col" className="px-2 py-1.5 font-medium">
                  {t('services.followUp.period')}
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t('services.followUp.amount')}
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t('services.followUp.paid')}
                </th>
                <th scope="col" className="px-2 py-1.5 font-medium">
                  {t('services.followUp.situation')}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.periods.map((period) => (
                <tr
                  key={`${period.startsOn}:${period.kind}`}
                  className="border-b border-border last:border-0"
                >
                  <th scope="row" className="px-2 py-1.5 text-left font-normal">
                    {period.startsOn === period.endsOn
                      ? formatDate(period.startsOn, i18n.language)
                      : t('services.followUp.range', {
                          from: formatDate(period.startsOn, i18n.language),
                          to: formatDate(period.endsOn, i18n.language),
                        })}
                  </th>
                  <td className="px-2 py-1.5 text-right">{money(period.amount)}</td>
                  <td className="px-2 py-1.5 text-right">{money(period.paidAmount)}</td>
                  <td className="px-2 py-1.5">
                    <StatusBadge tone={tones[period.situation]}>
                      {t(`services.followUp.situations.${period.situation}`)}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t('services.followUp.none')}</p>
      )}
      <p className="text-sm">
        <Link to="/payments" className="font-medium underline underline-offset-2">
          {t('services.followUp.pay')}
        </Link>
      </p>
    </div>
  );
}

/** Ends a subscription on a day, with its reason; a period already paid stays owed. */
function EndForm({ subscription, onDone }: { subscription: Subscription; onDone: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [endsOn, setEndsOn] = useState(isoDay(new Date()));
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isValid = reason.trim().length >= 3 && endsOn >= subscription.startsOn;
  const end = useMutation({
    mutationFn: () => endSubscription(subscription.serviceSubscriptionId, endsOn, reason.trim()),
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
        if (isValid) end.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">{t('services.end.help')}</p>
      <TextField
        required
        label={t('services.end.endsOn')}
        type="date"
        min={subscription.startsOn}
        value={endsOn}
        onChange={(event) => setEndsOn(event.target.value)}
      />
      <div>
        <TextField
          required
          label={t('services.end.reason')}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-invalid={isChecked && reason.trim().length < 3 ? true : undefined}
        />
        {isChecked && reason.trim().length < 3 ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.reason')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={end.error} />
      <div>
        <button type="submit" className={dangerButton} disabled={end.isPending}>
          {t('services.end.submit')}
        </button>
      </div>
    </form>
  );
}

/**
 * Subscriptions to one or several services of a year (US-39, US-42): the list, a new
 * subscription, the follow-up period by period and the end.
 */
export function SubscriptionsPanel({
  yearId,
  services,
  canManage,
}: {
  yearId: string;
  services: Service[];
  canManage: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [service, setService] = useState<Service>(services[0] ?? 'CANTEEN');
  const [isAdding, setIsAdding] = useState(false);
  const [following, setFollowing] = useState<Subscription | null>(null);
  const [ending, setEnding] = useState<Subscription | null>(null);
  const today = isoDay(new Date());
  const isOpen = (row: Subscription) => row.endsOn === null || row.endsOn >= today;
  const columns: DataColumn<Subscription>[] = [
    {
      id: 'student',
      header: t('services.columns.student'),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-medium">{row.studentName}</span>
          <span className="text-xs text-fg-muted tabular-nums">{row.registrationNumber}</span>
        </span>
      ),
      exportValue: (row) => row.studentName,
    },
    {
      id: 'class',
      header: t('services.columns.class'),
      cell: (row) => row.className,
      exportValue: (row) => row.className,
    },
    {
      id: 'formula',
      header: t('services.columns.formula'),
      cell: (row) => (
        <span className="flex flex-col">
          <span>{t(`services.formulas.${row.formula}`)}</span>
          {row.unitAmount ? (
            <span className="text-xs text-fg-muted">
              <MoneyAmount amount={row.unitAmount} currencyCode={row.currencyCode} />
            </span>
          ) : (
            <span className="text-xs text-fg-muted">{t('services.byBracket')}</span>
          )}
        </span>
      ),
      exportValue: (row) => t(`services.formulas.${row.formula}`),
    },
    {
      id: 'detail',
      header: t('services.columns.detail'),
      cell: (row) =>
        row.service === 'TRANSPORT'
          ? [row.busRouteName, row.busStopName, row.busZoneName].filter(Boolean).join(' · ')
          : (row.canteenCategoryName ?? '-'),
      exportValue: (row) =>
        row.service === 'TRANSPORT'
          ? [row.busRouteName, row.busStopName].filter(Boolean).join(' · ')
          : row.canteenCategoryName,
    },
    {
      id: 'period',
      header: t('services.columns.period'),
      cell: (row) =>
        row.endsOn
          ? t('services.periodRange', {
              from: formatDate(row.startsOn, i18n.language),
              to: formatDate(row.endsOn, i18n.language),
            })
          : t('services.periodOpen', { from: formatDate(row.startsOn, i18n.language) }),
      exportValue: (row) => `${row.startsOn} - ${row.endsOn ?? ''}`,
    },
    {
      id: 'state',
      header: t('services.columns.state'),
      cell: (row) => (
        <StatusBadge tone={isOpen(row) ? 'success' : 'neutral'}>
          {t(isOpen(row) ? 'services.open' : 'services.ended')}
        </StatusBadge>
      ),
    },
    {
      id: 'actions',
      header: t('table.actions'),
      align: 'right',
      cell: (row) => (
        <RowActions>
          <RowAction
            icon={ViewIcon}
            label={t('services.followUp.named', { name: row.studentName })}
            onClick={() => setFollowing(row)}
          />
          {canManage && row.endsOn === null ? (
            <RowAction
              icon={DeactivateIcon}
              label={t('services.end.named', { name: row.studentName })}
              onClick={() => setEnding(row)}
              tone="danger"
            />
          ) : null}
        </RowActions>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      {services.length > 1 ? (
        <ChoicePills
          label={t('services.service')}
          options={services.map((value) => ({ value, label: t(`services.names.${value}`) }))}
          value={service}
          onChange={setService}
        />
      ) : null}
      <DataTable<Subscription>
        key={service}
        title={t('services.listTitle', { service: t(`services.names.${service}`) })}
        queryKey={[...SERVICES_KEY, 'list', yearId, service]}
        fetchPage={(query) => fetchSubscriptions({ yearId, service }, query)}
        columns={columns}
        rowId={(row) => row.serviceSubscriptionId}
        searchPlaceholder={t('services.search')}
        emptyTitle={t('services.none')}
        actions={
          canManage ? (
            <button type="button" className="btn" onClick={() => setIsAdding(true)}>
              {t('services.subscribe.open')}
            </button>
          ) : null
        }
      />
      {isAdding ? (
        <Modal
          title={t('services.subscribe.title', { service: t(`services.names.${service}`) })}
          onClose={() => setIsAdding(false)}
        >
          <SubscribeForm yearId={yearId} service={service} onDone={() => setIsAdding(false)} />
        </Modal>
      ) : null}
      {following ? (
        <Modal
          title={t('services.followUp.titleNamed', { name: following.studentName })}
          onClose={() => setFollowing(null)}
        >
          <FollowUpView subscription={following} />
        </Modal>
      ) : null}
      {ending ? (
        <Modal title={t('services.end.title')} onClose={() => setEnding(null)}>
          <EndForm subscription={ending} onDone={() => setEnding(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
