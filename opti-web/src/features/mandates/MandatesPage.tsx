import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ReverseIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { dangerButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import {
  grantMandate,
  isInForce,
  type MandatableModule,
  type MandateEntry,
  type MandateLevel,
  MANDATES_KEY,
  revokeMandate,
  useMandates,
  useSchoolUsers,
} from './mandates-api';

const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2.5 align-top';

/** Grant of a mandate (US-37): a person, a module, consultation or consultation and settings. */
function GrantForm({ modules, onDone }: { modules: MandatableModule[]; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const users = useSchoolUsers(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [moduleCode, setModuleCode] = useState<string | null>(modules[0]?.moduleCode ?? null);
  const [level, setLevel] = useState<MandateLevel>('READ');
  const [startsOn, setStartsOn] = useState(isoDay(new Date()));
  const [endsOn, setEndsOn] = useState('');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isPeriodValid = !endsOn || endsOn >= startsOn;
  const isValid = userId !== null && moduleCode !== null && Boolean(startsOn) && isPeriodValid;
  const save = useMutation({
    mutationFn: () =>
      grantMandate({
        userId: userId ?? '',
        moduleCode: moduleCode ?? '',
        level,
        startsOn,
        endsOn: endsOn || null,
        reason: reason.trim() || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MANDATES_KEY });
      onDone();
    },
  });
  // Nobody mandates oneself (rules.md section 12): the account signed in is not offered.
  const people = (users.data?.items ?? []).filter(
    (user) => user.userId !== me?.user.userId && user.status !== 'DISABLED',
  );
  const lends = modules.find((item) => item.moduleCode === moduleCode)?.levels[level] ?? [];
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
      <SearchableSelect
        label={t('mandates.form.person')}
        required
        options={people.map((user) => ({
          value: user.userId,
          label: `${user.firstName} ${user.lastName}`,
          hint: user.roles.map((role) => t(`roles.${role}`)).join(', '),
        }))}
        value={userId}
        onChange={setUserId}
        placeholder={t('mandates.form.personPlaceholder')}
        error={isChecked && !userId ? t('validation.required') : undefined}
      />
      <ChoicePills
        label={t('mandates.form.module')}
        required
        options={modules.map((item) => ({
          value: item.moduleCode,
          label: t(`mandates.modules.${item.moduleCode}`),
        }))}
        value={moduleCode}
        onChange={setModuleCode}
      />
      <ChoicePills
        label={t('mandates.form.level')}
        required
        options={(['READ', 'MANAGE'] as const).map((value) => ({
          value,
          label: t(`mandates.levels.${value}`),
        }))}
        value={level}
        onChange={setLevel}
      />
      {lends.length ? (
        <p className="text-sm text-fg-muted">
          {t('mandates.form.lends', {
            rights: lends.map((permission) => t(`mandates.permissions.${permission}`)).join(', '),
          })}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('mandates.form.startsOn')}
          required
          type="date"
          value={startsOn}
          onChange={(event) => setStartsOn(event.target.value)}
        />
        <div>
          <TextField
            label={t('mandates.form.endsOn')}
            type="date"
            value={endsOn}
            onChange={(event) => setEndsOn(event.target.value)}
            help={t('mandates.form.endsOnHelp')}
            aria-invalid={!isPeriodValid ? true : undefined}
          />
          {!isPeriodValid ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {t('validation.endAfterStart')}
            </p>
          ) : null}
        </div>
      </div>
      <TextField
        label={t('mandates.form.reason')}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('mandates.form.submit')}
        </button>
      </div>
    </form>
  );
}

/** Revocation of a mandate, at once and with its reason; the mandate stays in the history. */
function RevokeForm({ mandate, onDone }: { mandate: MandateEntry; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isValid = reason.trim().length >= 3;
  const revoke = useMutation({
    mutationFn: () => revokeMandate(mandate.mandateId, reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MANDATES_KEY });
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
        if (isValid) revoke.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('mandates.revoke.help', {
          name: mandate.holderName,
          module: t(`mandates.modules.${mandate.moduleCode}`),
        })}
      </p>
      <div>
        <TextField
          label={t('mandates.revoke.reason')}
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
      <ErrorNote error={revoke.error} />
      <div>
        <button type="submit" className={dangerButton} disabled={revoke.isPending}>
          {t('mandates.revoke.submit')}
        </button>
      </div>
    </form>
  );
}

/** Mandates of the school (US-37): who holds which module, since when, and their history. */
export function MandatesPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const mandates = useMandates();
  const [isGranting, setIsGranting] = useState(false);
  const [revoking, setRevoking] = useState<MandateEntry | null>(null);
  const canManage = hasPermission(me, 'MANDATE_MANAGE');
  const today = isoDay(new Date());
  const items = mandates.data?.items ?? [];
  const modules = mandates.data?.modules ?? [];
  const date = (iso: string | null) => (iso ? formatDate(iso, i18n.language) : null);
  const state = (mandate: MandateEntry) => {
    if (mandate.status === 'REVOKED')
      return <StatusBadge tone="neutral">{t('mandates.states.REVOKED')}</StatusBadge>;
    if (isInForce(mandate, today))
      return <StatusBadge tone="success">{t('mandates.states.IN_FORCE')}</StatusBadge>;
    return (
      <StatusBadge tone="warning">
        {t(mandate.startsOn > today ? 'mandates.states.UPCOMING' : 'mandates.states.ENDED')}
      </StatusBadge>
    );
  };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        titleKey="mandates.title"
        introKey="mandates.intro"
        actions={
          canManage && modules.length ? (
            <button type="button" className="btn" onClick={() => setIsGranting(true)}>
              {t('mandates.grant')}
            </button>
          ) : null
        }
      />
      {mandates.error ? (
        <ErrorState error={mandates.error} onRetry={() => void mandates.refetch()} />
      ) : null}
      {mandates.data ? (
        <section className="card">
          {items.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('mandates.title')}</caption>
                <thead>
                  <tr className="border-b border-border text-left text-fg-muted">
                    <th scope="col" className={th}>
                      {t('mandates.columns.holder')}
                    </th>
                    <th scope="col" className={th}>
                      {t('mandates.columns.mandate')}
                    </th>
                    <th scope="col" className={th}>
                      {t('mandates.columns.period')}
                    </th>
                    <th scope="col" className={th}>
                      {t('mandates.columns.history')}
                    </th>
                    <th scope="col" className={th}>
                      {t('mandates.columns.state')}
                    </th>
                    {canManage ? (
                      <th scope="col" className={`${th} text-right`}>
                        {t('table.actions')}
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {items.map((mandate) => (
                    <tr key={mandate.mandateId} className="border-b border-border last:border-0">
                      <th scope="row" className={`${td} text-left font-medium`}>
                        {mandate.holderName}
                      </th>
                      <td className={td}>
                        <span className="flex flex-col">
                          <span>{t(`mandates.modules.${mandate.moduleCode}`)}</span>
                          <span className="text-xs text-fg-muted">
                            {t(`mandates.levels.${mandate.level}`)}
                          </span>
                        </span>
                      </td>
                      <td className={td}>
                        {mandate.endsOn
                          ? t('mandates.period', {
                              from: date(mandate.startsOn),
                              to: date(mandate.endsOn),
                            })
                          : t('mandates.periodOpen', { from: date(mandate.startsOn) })}
                      </td>
                      <td className={`${td} text-xs text-fg-muted`}>
                        <span className="flex flex-col gap-0.5">
                          <span>
                            {t('mandates.grantedBy', {
                              name: mandate.grantedByName,
                              date: date(mandate.grantedAt),
                            })}
                            {mandate.reason ? ` : ${mandate.reason}` : ''}
                          </span>
                          {mandate.revokedAt ? (
                            <span>
                              {t('mandates.revokedBy', {
                                name: mandate.revokedByName ?? '',
                                date: date(mandate.revokedAt),
                                reason: mandate.revocationReason ?? '',
                              })}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className={td}>{state(mandate)}</td>
                      {canManage ? (
                        <td className={td}>
                          {mandate.status === 'ACTIVE' ? (
                            <RowActions>
                              <RowAction
                                icon={ReverseIcon}
                                label={t('mandates.revoke.named', { name: mandate.holderName })}
                                onClick={() => setRevoking(mandate)}
                                tone="danger"
                              />
                            </RowActions>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title={t('mandates.none')}>{t('mandates.noneHelp')}</EmptyState>
          )}
        </section>
      ) : null}
      {isGranting ? (
        <Modal title={t('mandates.form.title')} onClose={() => setIsGranting(false)}>
          <GrantForm modules={modules} onDone={() => setIsGranting(false)} />
        </Modal>
      ) : null}
      {revoking ? (
        <Modal title={t('mandates.revoke.title')} onClose={() => setRevoking(null)}>
          <RevokeForm mandate={revoking} onDone={() => setRevoking(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
