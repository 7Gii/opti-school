import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ChevronUpIcon, EditIcon, RemoveIcon } from '../../icons';
import { editableAmount, parseAmount } from '../../lib/money';
import { ghostButton } from '../academics/shared';
import { useActiveYear, useYears } from '../structure/structure-api';
import {
  type BusRoute,
  type BusZone,
  copyTariffs,
  saveRoute,
  saveZone,
  type StopDraft,
  TRANSPORT_KEY,
  useBuses,
  useRoutes,
  useZones,
} from './transport-api';
import { TransportHeader } from './TransportHeader';

const ZONE_AMOUNTS = ['monthAmount', 'quarterAmount', 'yearAmount'] as const;
const smallInput =
  'rounded-xl border-[1.5px] border-input-border bg-surface px-2.5 py-1.5 text-sm text-fg';

function useRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: TRANSPORT_KEY });
}

/** A fare zone and its price by the month, the quarter and the year (US-41). */
function ZoneForm({
  yearId,
  zone,
  onDone,
}: {
  yearId: string;
  zone: BusZone | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [name, setName] = useState(zone?.name ?? '');
  const [amounts, setAmounts] = useState(() =>
    Object.fromEntries(ZONE_AMOUNTS.map((key) => [key, editableAmount(zone?.[key])])),
  );
  const [isChecked, setIsChecked] = useState(false);
  const parsed = Object.fromEntries(
    ZONE_AMOUNTS.map((key) => [key, parseAmount(amounts[key] ?? '')]),
  );
  const isValid = name.trim().length >= 1 && ZONE_AMOUNTS.every((key) => parsed[key] !== null);
  const save = useMutation({
    mutationFn: () =>
      saveZone(zone ? { busZoneId: zone.busZoneId } : { yearId }, {
        name: name.trim(),
        monthAmount: parsed.monthAmount ?? '0',
        quarterAmount: parsed.quarterAmount ?? '0',
        yearAmount: parsed.yearAmount ?? '0',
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
      <TextField
        required
        label={t('transport.zones.name')}
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {ZONE_AMOUNTS.map((key) => (
          <TextField
            key={key}
            required
            label={t(`transport.zones.${key}`)}
            inputMode="decimal"
            value={amounts[key] ?? ''}
            onChange={(event) =>
              setAmounts((current) => ({ ...current, [key]: event.target.value }))
            }
          />
        ))}
      </div>
      {isChecked && !isValid ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('transport.zones.invalid')}
        </p>
      ) : null}
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** A route, its bus, its monthly fee and its stops in order (US-41). */
function RouteForm({
  yearId,
  route,
  zones,
  onDone,
}: {
  yearId: string;
  route: BusRoute | null;
  zones: BusZone[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const buses = useBuses();
  const [busId, setBusId] = useState<string | null>(route?.busId ?? null);
  const [name, setName] = useState(route?.name ?? '');
  const [fee, setFee] = useState(editableAmount(route?.monthlyAmount));
  const [morning, setMorning] = useState(route?.morningDepartsAt ?? '');
  const [evening, setEvening] = useState(route?.eveningDepartsAt ?? '');
  const [stops, setStops] = useState<StopDraft[]>(
    () =>
      route?.stops.map((stop) => ({
        busStopId: stop.busStopId,
        name: stop.name,
        morningAt: stop.morningAt,
        eveningAt: stop.eveningAt,
        busZoneId: stop.busZoneId,
      })) ?? [],
  );
  const [isChecked, setIsChecked] = useState(false);
  const amount = parseAmount(fee);
  const isValid =
    busId !== null &&
    name.trim().length >= 1 &&
    amount !== null &&
    stops.every((stop) => stop.name.trim());
  const change = (index: number, next: Partial<StopDraft>) =>
    setStops((current) => current.map((stop, at) => (at === index ? { ...stop, ...next } : stop)));
  const move = (index: number, by: -1 | 1) =>
    setStops((current) => {
      const next = [...current];
      const [stop] = next.splice(index, 1);
      if (stop) next.splice(index + by, 0, stop);
      return next;
    });
  const save = useMutation({
    mutationFn: () =>
      saveRoute(route ? { busRouteId: route.busRouteId } : { yearId }, {
        busId: busId ?? '',
        name: name.trim(),
        monthlyAmount: amount ?? '0',
        morningDepartsAt: morning || null,
        eveningDepartsAt: evening || null,
        stops: stops.map((stop) => ({ ...stop, name: stop.name.trim() })),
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
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          required
          label={t('transport.routes.name')}
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <SearchableSelect
          required
          label={t('transport.routes.bus')}
          options={(buses.data?.items ?? [])
            .filter((bus) => bus.isActive)
            .map((bus) => ({ value: bus.busId, label: bus.name, hint: bus.registrationPlate }))}
          value={busId}
          onChange={setBusId}
          error={isChecked && !busId ? t('validation.required') : undefined}
        />
        <TextField
          required
          label={t('transport.routes.monthlyAmount')}
          inputMode="decimal"
          value={fee}
          onChange={(event) => setFee(event.target.value)}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label={t('transport.routes.morning')}
            type="time"
            value={morning}
            onChange={(event) => setMorning(event.target.value)}
          />
          <TextField
            label={t('transport.routes.evening')}
            type="time"
            value={evening}
            onChange={(event) => setEvening(event.target.value)}
          />
        </div>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('transport.routes.stops')}</legend>
        {stops.map((stop, index) => (
          <div
            key={stop.busStopId ?? `new-${String(index)}`}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="w-6 text-sm text-fg-muted tabular-nums">{index + 1}.</span>
            <input
              required
              className={`min-w-40 flex-1 ${smallInput}`}
              aria-label={t('transport.routes.stopName', { rank: index + 1 })}
              value={stop.name}
              onChange={(event) => change(index, { name: event.target.value })}
            />
            <input
              type="time"
              className={`w-28 ${smallInput}`}
              aria-label={t('transport.routes.stopMorning', { rank: index + 1 })}
              value={stop.morningAt ?? ''}
              onChange={(event) => change(index, { morningAt: event.target.value || null })}
            />
            <input
              type="time"
              className={`w-28 ${smallInput}`}
              aria-label={t('transport.routes.stopEvening', { rank: index + 1 })}
              value={stop.eveningAt ?? ''}
              onChange={(event) => change(index, { eveningAt: event.target.value || null })}
            />
            <SearchableSelect
              className="w-44"
              hideLabel
              label={t('transport.routes.stopZone', { rank: index + 1 })}
              options={zones
                .filter((zone) => zone.isActive)
                .map((zone) => ({ value: zone.busZoneId, label: zone.name }))}
              value={stop.busZoneId}
              onChange={(value) => change(index, { busZoneId: value })}
              placeholder={t('transport.routes.noZone')}
              clearLabel={t('transport.routes.noZone')}
            />
            <RowActions>
              <RowAction
                icon={ChevronUpIcon}
                label={t('transport.routes.up')}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              />
              <RowAction
                icon={RemoveIcon}
                tone="danger"
                label={t('transport.routes.removeStop')}
                onClick={() => setStops((current) => current.filter((_, at) => at !== index))}
              />
            </RowActions>
          </div>
        ))}
        <div>
          <button
            type="button"
            className={ghostButton}
            onClick={() =>
              setStops((current) => [
                ...current,
                { name: '', morningAt: null, eveningAt: null, busZoneId: null },
              ])
            }
          >
            {t('transport.routes.addStop')}
          </button>
        </div>
      </fieldset>
      {isChecked && !isValid ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('transport.routes.invalid')}
        </p>
      ) : null}
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Copies the zones and the routes of another year into the year shown (US-41). */
function CopyTariffs({ yearId }: { yearId: string }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const years = useYears();
  const [fromYearId, setFromYearId] = useState<string | null>(null);
  const copy = useMutation({
    mutationFn: () => copyTariffs(fromYearId ?? '', yearId),
    onSuccess: refresh,
  });
  return (
    <section className="card flex flex-col gap-3 p-4 sm:p-5">
      <h2 className="font-display text-lg font-semibold">{t('transport.copy.title')}</h2>
      <p className="text-sm text-fg-muted">{t('transport.copy.help')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <SearchableSelect
          required
          className="min-w-56"
          label={t('transport.copy.from')}
          options={(years.data ?? [])
            .filter((year) => year.schoolYearId !== yearId)
            .map((year) => ({ value: year.schoolYearId, label: year.label }))}
          value={fromYearId}
          onChange={setFromYearId}
        />
        <button
          type="button"
          className={ghostButton}
          disabled={!fromYearId || copy.isPending}
          onClick={() => copy.mutate()}
        >
          {t('transport.copy.submit')}
        </button>
      </div>
      {copy.data ? (
        <p role="status" className="text-sm font-medium text-success">
          {t('transport.copy.done', { zones: copy.data.zones, routes: copy.data.routes })}
        </p>
      ) : null}
      <ErrorNote error={copy.error} />
    </section>
  );
}

/** Zones and routes of the year, with their stops and fees (US-41). */
export function RoutesPage() {
  const { t } = useTranslation();
  const year = useActiveYear();
  const yearId = year?.schoolYearId ?? null;
  const zones = useZones(yearId);
  const routes = useRoutes(yearId);
  const [zoneOf, setZoneOf] = useState<BusZone | 'new' | null>(null);
  const [routeOf, setRouteOf] = useState<BusRoute | 'new' | null>(null);
  const isOpen = year?.status !== 'CLOSED';
  return (
    <div className="flex flex-col gap-6">
      <TransportHeader titleKey="transport.routes.title" introKey="transport.routes.intro" />
      {zones.error ? <ErrorState error={zones.error} /> : null}
      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">{t('transport.zones.title')}</h2>
          {isOpen ? (
            <button type="button" className="btn" onClick={() => setZoneOf('new')}>
              {t('transport.zones.add')}
            </button>
          ) : null}
        </div>
        {zones.data?.items.length ? (
          <ul className="divide-y divide-border">
            {zones.data.items.map((zone) => (
              <li key={zone.busZoneId} className="flex flex-wrap items-center gap-4 py-3 text-sm">
                <span className="min-w-32 flex-1 font-medium">{zone.name}</span>
                {ZONE_AMOUNTS.map((key) => (
                  <span key={key} className="flex flex-col">
                    <span className="text-xs text-fg-muted">{t(`transport.zones.${key}`)}</span>
                    <MoneyAmount amount={zone[key]} currencyCode={zone.currencyCode} />
                  </span>
                ))}
                {isOpen ? (
                  <RowActions>
                    <RowAction
                      icon={EditIcon}
                      label={t('transport.zones.editNamed', { name: zone.name })}
                      onClick={() => setZoneOf(zone)}
                    />
                  </RowActions>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">{t('transport.zones.none')}</p>
        )}
      </section>
      {routes.error ? <ErrorState error={routes.error} /> : null}
      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">{t('transport.routes.listTitle')}</h2>
          {isOpen ? (
            <button type="button" className="btn" onClick={() => setRouteOf('new')}>
              {t('transport.routes.add')}
            </button>
          ) : null}
        </div>
        {routes.data?.items.length ? (
          <ul className="divide-y divide-border">
            {routes.data.items.map((route) => (
              <li key={route.busRouteId} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex min-w-40 flex-1 flex-col">
                    <span className="font-medium">{route.name}</span>
                    <span className="text-xs text-fg-muted">
                      {route.busName}
                      {route.morningDepartsAt ? ` · ${route.morningDepartsAt}` : ''}
                      {route.eveningDepartsAt ? ` / ${route.eveningDepartsAt}` : ''}
                    </span>
                  </span>
                  <MoneyAmount amount={route.monthlyAmount} currencyCode={route.currencyCode} />
                  <StatusBadge tone="info">
                    {t('transport.routes.riders', { riders: route.riderCount })}
                  </StatusBadge>
                  {isOpen ? (
                    <RowActions>
                      <RowAction
                        icon={EditIcon}
                        label={t('transport.routes.editNamed', { name: route.name })}
                        onClick={() => setRouteOf(route)}
                      />
                    </RowActions>
                  ) : null}
                </div>
                {route.stops.length ? (
                  <p className="text-xs text-fg-muted">
                    {route.stops
                      .map(
                        (stop) => `${stop.name}${stop.busZoneName ? ` (${stop.busZoneName})` : ''}`,
                      )
                      .join(' · ')}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={t('transport.routes.none')}>
            {t('transport.routes.noneHelp')}
          </EmptyState>
        )}
      </section>
      {yearId && isOpen ? <CopyTariffs yearId={yearId} /> : null}
      {zoneOf && yearId ? (
        <Modal
          title={t(zoneOf === 'new' ? 'transport.zones.addTitle' : 'transport.zones.editTitle')}
          onClose={() => setZoneOf(null)}
        >
          <ZoneForm
            yearId={yearId}
            zone={zoneOf === 'new' ? null : zoneOf}
            onDone={() => setZoneOf(null)}
          />
        </Modal>
      ) : null}
      {routeOf && yearId ? (
        <Modal
          title={t(routeOf === 'new' ? 'transport.routes.addTitle' : 'transport.routes.editTitle')}
          onClose={() => setRouteOf(null)}
        >
          <RouteForm
            yearId={yearId}
            route={routeOf === 'new' ? null : routeOf}
            zones={zones.data?.items ?? []}
            onDone={() => setRouteOf(null)}
          />
        </Modal>
      ) : null}
    </div>
  );
}
