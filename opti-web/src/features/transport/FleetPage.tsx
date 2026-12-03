import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { CancelIcon, EditIcon, HistoryIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { parseAmount } from '../../lib/money';
import { dangerButton } from '../academics/shared';
import { isoDay } from '../expenses/expenses-api';
import {
  addFleetLog,
  type Bus,
  cancelFleetLog,
  type FleetLog,
  saveBus,
  TRANSPORT_KEY,
  useBuses,
  useDrivers,
  useFleetLogs,
} from './transport-api';
import { TransportHeader } from './TransportHeader';

const optional = (text: string): string | null => text.trim() || null;
/** Fields of a bus without which it cannot be saved: they carry the star. */
const REQUIRED_BUS_FIELDS: readonly string[] = ['name', 'registrationPlate', 'capacity'];
const wholeNumber = (text: string): number | null | 'invalid' => {
  if (!text.trim()) return null;
  return /^\d{1,8}$/.test(text.trim()) ? Number(text.trim()) : 'invalid';
};

/** A bus of the fleet and its driver, an account of role DRIVER (US-41). */
function BusForm({ bus, onDone }: { bus: Bus | null; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const drivers = useDrivers();
  const [fields, setFields] = useState({
    name: bus?.name ?? '',
    registrationPlate: bus?.registrationPlate ?? '',
    make: bus?.make ?? '',
    model: bus?.model ?? '',
    capacity: bus ? String(bus.capacity) : '',
    mileageKm: bus?.mileageKm === null || bus?.mileageKm === undefined ? '' : String(bus.mileageKm),
    inServiceOn: bus?.inServiceOn ?? '',
    notes: bus?.notes ?? '',
  });
  const [driverUserId, setDriverUserId] = useState<string | null>(bus?.driverUserId ?? null);
  const [isChecked, setIsChecked] = useState(false);
  const capacity = Number(fields.capacity);
  const mileage = wholeNumber(fields.mileageKm);
  const isValid =
    fields.name.trim().length >= 1 &&
    fields.registrationPlate.trim().length >= 2 &&
    Number.isInteger(capacity) &&
    capacity >= 1 &&
    capacity <= 200 &&
    mileage !== 'invalid';
  const save = useMutation({
    mutationFn: () =>
      saveBus(bus?.busId ?? null, {
        name: fields.name.trim(),
        registrationPlate: fields.registrationPlate.trim(),
        make: optional(fields.make),
        model: optional(fields.model),
        capacity,
        mileageKm: mileage === 'invalid' ? null : mileage,
        driverUserId,
        inServiceOn: fields.inServiceOn || null,
        notes: optional(fields.notes),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: TRANSPORT_KEY });
      onDone();
    },
  });
  const field = (key: keyof typeof fields, type = 'text', inputMode?: 'numeric') => (
    <TextField
      required={REQUIRED_BUS_FIELDS.includes(key)}
      label={t(`transport.fleet.fields.${key}`)}
      type={type}
      inputMode={inputMode}
      value={fields[key]}
      onChange={(event) => setFields((current) => ({ ...current, [key]: event.target.value }))}
    />
  );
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
        {field('name')}
        {field('registrationPlate')}
        {field('make')}
        {field('model')}
        {field('capacity', 'text', 'numeric')}
        {field('mileageKm', 'text', 'numeric')}
        {field('inServiceOn', 'date')}
        <SearchableSelect
          label={t('transport.fleet.fields.driver')}
          options={(drivers.data?.items ?? []).map((driver) => ({
            value: driver.userId,
            label: driver.name,
          }))}
          value={driverUserId}
          onChange={setDriverUserId}
          placeholder={t('transport.fleet.noDriver')}
          clearLabel={t('transport.fleet.noDriver')}
        />
      </div>
      {field('notes')}
      <p className="text-xs text-fg-muted">{t('transport.fleet.driverHelp')}</p>
      {isChecked && !isValid ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('transport.fleet.invalid')}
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

/** Fuel and maintenance of a bus (US-42): the list, a new entry, a cancellation with a reason. */
function LogsView({ bus }: { bus: Bus }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const logs = useFleetLogs(bus.busId);
  const [kind, setKind] = useState<'FUEL' | 'MAINTENANCE'>('FUEL');
  const [occurredOn, setOccurredOn] = useState(isoDay(new Date()));
  const [amount, setAmount] = useState('');
  const [liters, setLiters] = useState('');
  const [description, setDescription] = useState('');
  const [mileage, setMileage] = useState('');
  const [cancelling, setCancelling] = useState<FleetLog | null>(null);
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const parsed = parseAmount(amount);
  const km = wholeNumber(mileage);
  const isValid =
    parsed !== null &&
    km !== 'invalid' &&
    (kind === 'FUEL'
      ? /^\d{1,5}([.,]\d{1,2})?$/.test(liters.trim())
      : description.trim().length >= 3);
  const refresh = () => queryClient.invalidateQueries({ queryKey: TRANSPORT_KEY });
  const add = useMutation({
    mutationFn: () =>
      addFleetLog(bus.busId, kind, {
        occurredOn,
        amount: parsed ?? '0',
        mileageKm: km === 'invalid' ? null : km,
        ...(kind === 'FUEL'
          ? { liters: liters.trim().replace(',', '.') }
          : { description: description.trim() }),
      }),
    onSuccess: async () => {
      setAmount('');
      setLiters('');
      setDescription('');
      setMileage('');
      setIsChecked(false);
      await refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () =>
      cancelFleetLog(cancelling?.kind ?? 'FUEL', cancelling?.fleetLogId ?? '', reason.trim()),
    onSuccess: async () => {
      setCancelling(null);
      setReason('');
      await refresh();
    },
  });
  return (
    <div className="flex flex-col gap-5">
      <form
        noValidate
        className="flex flex-col gap-3 rounded-xl bg-surface-2 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setIsChecked(true);
          if (isValid) add.mutate();
        }}
      >
        <ChoicePills
          required
          label={t('transport.logs.kind')}
          options={(['FUEL', 'MAINTENANCE'] as const).map((value) => ({
            value,
            label: t(`transport.logs.kinds.${value}`),
          }))}
          value={kind}
          onChange={setKind}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            required
            label={t('transport.logs.date')}
            type="date"
            max={isoDay(new Date())}
            value={occurredOn}
            onChange={(event) => setOccurredOn(event.target.value)}
          />
          {kind === 'FUEL' ? (
            <TextField
              required
              label={t('transport.logs.liters')}
              inputMode="decimal"
              value={liters}
              onChange={(event) => setLiters(event.target.value)}
            />
          ) : (
            <TextField
              required
              label={t('transport.logs.description')}
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
          <TextField
            required
            label={t('transport.logs.amount')}
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <TextField
            label={t('transport.logs.mileage')}
            inputMode="numeric"
            value={mileage}
            onChange={(event) => setMileage(event.target.value)}
          />
        </div>
        <p className="text-xs text-fg-muted">{t('transport.logs.expenseHelp')}</p>
        {isChecked && !isValid ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {t('transport.logs.invalid')}
          </p>
        ) : null}
        <ErrorNote error={add.error} />
        <div>
          <button type="submit" className="btn" disabled={add.isPending}>
            {t('transport.logs.add')}
          </button>
        </div>
      </form>
      {logs.error ? <ErrorState error={logs.error} /> : null}
      {logs.data?.items.length ? (
        <ul className="divide-y divide-border text-sm">
          {logs.data.items.map((log) => (
            <li key={log.fleetLogId} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="w-28 text-fg-muted">
                {formatDate(log.occurredOn, i18n.language)}
              </span>
              <StatusBadge tone={log.kind === 'FUEL' ? 'info' : 'neutral'}>
                {t(`transport.logs.kinds.${log.kind}`)}
              </StatusBadge>
              <span className="min-w-32 flex-1">
                {log.kind === 'FUEL'
                  ? t('transport.logs.litersShort', { liters: log.liters })
                  : log.description}
                {log.mileageKm !== null ? (
                  <span className="text-fg-muted">
                    {' '}
                    · {t('transport.logs.km', { km: log.mileageKm })}
                  </span>
                ) : null}
              </span>
              <MoneyAmount amount={log.amount} currencyCode={log.currencyCode} />
              {log.isActive ? (
                <RowActions>
                  <RowAction
                    icon={CancelIcon}
                    label={t('transport.logs.cancel')}
                    tone="danger"
                    onClick={() => setCancelling(log)}
                  />
                </RowActions>
              ) : (
                <StatusBadge tone="neutral">
                  {t('transport.logs.cancelled', { reason: log.cancelReason ?? '' })}
                </StatusBadge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">{t('transport.logs.none')}</p>
      )}
      {cancelling ? (
        <form
          noValidate
          className="flex flex-col gap-3 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length >= 3) cancel.mutate();
          }}
        >
          <TextField
            required
            label={t('transport.logs.cancelReason')}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <ErrorNote error={cancel.error} />
          <div>
            <button
              type="submit"
              className={dangerButton}
              disabled={cancel.isPending || reason.trim().length < 3}
            >
              {t('transport.logs.cancelConfirm')}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** The fleet of the school: buses, drivers, fuel and maintenance (US-41, US-42). */
export function FleetPage() {
  const { t } = useTranslation();
  const buses = useBuses();
  const [editing, setEditing] = useState<Bus | 'new' | null>(null);
  const [logsOf, setLogsOf] = useState<Bus | null>(null);
  const items = buses.data?.items ?? [];
  return (
    <div className="flex flex-col gap-6">
      <TransportHeader titleKey="transport.fleet.title" introKey="transport.fleet.intro" />
      <div>
        <button type="button" className="btn" onClick={() => setEditing('new')}>
          {t('transport.fleet.add')}
        </button>
      </div>
      {buses.error ? <ErrorState error={buses.error} onRetry={() => void buses.refetch()} /> : null}
      {buses.data ? (
        <section className="card">
          {items.length ? (
            <ul className="divide-y divide-border">
              {items.map((bus) => (
                <li key={bus.busId} className="flex flex-wrap items-center gap-3 p-4">
                  <span className="flex min-w-48 flex-1 flex-col">
                    <span className="font-medium">
                      {bus.name} · <span className="tabular-nums">{bus.registrationPlate}</span>
                    </span>
                    <span className="text-xs text-fg-muted">
                      {[bus.make, bus.model].filter(Boolean).join(' ')}
                      {' · '}
                      {t('transport.fleet.capacity', { seats: bus.capacity })}
                      {bus.mileageKm !== null
                        ? ` · ${t('transport.logs.km', { km: bus.mileageKm })}`
                        : ''}
                    </span>
                  </span>
                  <span className="text-sm">{bus.driverName ?? t('transport.fleet.noDriver')}</span>
                  <StatusBadge tone={bus.isActive ? 'success' : 'neutral'}>
                    {t(bus.isActive ? 'transport.fleet.inService' : 'transport.fleet.outOfService')}
                  </StatusBadge>
                  <RowActions>
                    <RowAction
                      icon={HistoryIcon}
                      label={t('transport.logs.named', { name: bus.name })}
                      onClick={() => setLogsOf(bus)}
                    />
                    <RowAction
                      icon={EditIcon}
                      label={t('transport.fleet.editNamed', { name: bus.name })}
                      onClick={() => setEditing(bus)}
                    />
                  </RowActions>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('transport.fleet.none')}>
              {t('transport.fleet.noneHelp')}
            </EmptyState>
          )}
        </section>
      ) : null}
      {editing ? (
        <Modal
          title={t(editing === 'new' ? 'transport.fleet.addTitle' : 'transport.fleet.editTitle')}
          onClose={() => setEditing(null)}
        >
          <BusForm bus={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        </Modal>
      ) : null}
      {logsOf ? (
        <Modal
          title={t('transport.logs.title', { name: logsOf.name })}
          onClose={() => setLogsOf(null)}
        >
          <LogsView bus={logsOf} />
        </Modal>
      ) : null}
    </div>
  );
}
