import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { AddIcon, DeactivateIcon, RestoreIcon, SendIcon } from '../../icons';
import { dangerButton } from '../academics/shared';
import {
  type AtlasOperator,
  changeOperatorStatus,
  fetchOperators,
  inviteOperator,
  OPERATOR_TONES,
  resendOperatorInvitation,
} from './atlas-api';
import { useAtlasSession } from './atlas-session';

const OPERATORS_KEY = ['atlas-operators'];
const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2.5 align-top';
const fullName = (operator: AtlasOperator): string => `${operator.firstName} ${operator.lastName}`;

/** A new operator: it receives by e-mail a link of 3 days to set its own password. */
function InviteForm({ onDone }: { onDone: (notice: string) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isEmailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const isValid = firstName.trim() !== '' && lastName.trim() !== '' && isEmailValid;
  const invite = useMutation({
    mutationFn: () =>
      inviteOperator({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: OPERATORS_KEY });
      onDone(t('atlas.operators.sent', { email: email.trim() }));
    },
  });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (isValid) invite.mutate();
  };
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <p className="text-sm text-fg-muted">{t('atlas.operators.inviteHelp')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          required
          label={t('atlas.operators.firstName')}
          maxLength={100}
          value={firstName}
          onChange={(event) => setFirstName(event.target.value)}
          aria-invalid={isChecked && firstName.trim() === '' ? true : undefined}
        />
        <TextField
          required
          label={t('atlas.operators.lastName')}
          maxLength={100}
          value={lastName}
          onChange={(event) => setLastName(event.target.value)}
          aria-invalid={isChecked && lastName.trim() === '' ? true : undefined}
        />
      </div>
      <TextField
        required
        type="email"
        label={t('atlas.operators.email')}
        help={isChecked && !isEmailValid ? t('atlas.operators.emailInvalid') : undefined}
        maxLength={254}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        aria-invalid={isChecked && !isEmailValid ? true : undefined}
      />
      <ErrorNote error={invite.error} />
      <div>
        <button type="submit" className="btn" disabled={invite.isPending}>
          {t('atlas.operators.submit')}
        </button>
      </div>
    </form>
  );
}

/** Confirmation before an operator is disabled: it loses its access at once. */
function DisableForm({ operator, onDone }: { operator: AtlasOperator; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const disable = useMutation({
    mutationFn: () => changeOperatorStatus(operator.platformUserId, 'disable'),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: OPERATORS_KEY });
      onDone();
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">{t('atlas.operators.disableHelp', { name: fullName(operator) })}</p>
      <ErrorNote error={disable.error} />
      <div>
        <button
          type="button"
          className={dangerButton}
          disabled={disable.isPending}
          onClick={() => disable.mutate()}
        >
          {t('atlas.operators.disableSubmit')}
        </button>
      </div>
    </div>
  );
}

/**
 * Operators of the console (US-56, decision of 05/12/2026): every operator invites the others,
 * sends a lost invitation again, disables and gives back an account. Nobody changes its own
 * access, and the platform always keeps one operator who can sign in.
 */
export function AtlasOperatorsPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const me = useAtlasSession((state) => state.user);
  const operators = useQuery({ queryKey: OPERATORS_KEY, queryFn: fetchOperators });
  const [isInviting, setIsInviting] = useState(false);
  const [disabling, setDisabling] = useState<AtlasOperator | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const enable = useMutation({
    mutationFn: (operator: AtlasOperator) =>
      changeOperatorStatus(operator.platformUserId, 'enable'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: OPERATORS_KEY }),
  });
  const resend = useMutation({
    mutationFn: (operator: AtlasOperator) => resendOperatorInvitation(operator.platformUserId),
    onSuccess: (_reply, operator) =>
      setNotice(t('atlas.operators.sent', { email: operator.email })),
  });

  const items = operators.data ?? [];
  const when = (iso: string | null): string =>
    iso
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(iso),
        )
      : t('atlas.operators.never');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('atlas.operators.title')}</span>
          </h1>
          <p className="mt-2 text-sm text-fg-muted">{t('atlas.operators.intro')}</p>
        </div>
        <button type="button" className="btn" onClick={() => setIsInviting(true)}>
          <AddIcon className="size-4" aria-hidden />
          {t('atlas.operators.invite')}
        </button>
      </div>
      <section className="card flex flex-col gap-3 p-5">
        {notice ? (
          <p role="status" className="rounded-xl bg-success-soft px-3 py-2 text-sm text-success">
            {notice}
          </p>
        ) : null}
        <ErrorNote error={enable.error ?? resend.error} />
        {operators.error ? (
          <ErrorState error={operators.error} onRetry={() => void operators.refetch()} />
        ) : null}
        {operators.data && items.length === 0 ? (
          <EmptyState title={t('atlas.operators.none')} />
        ) : null}
        {items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('atlas.operators.title')}</caption>
              <thead>
                <tr className="border-b border-border text-left text-fg-muted">
                  <th scope="col" className={th}>
                    {t('atlas.operators.columns.operator')}
                  </th>
                  <th scope="col" className={th}>
                    {t('atlas.operators.columns.status')}
                  </th>
                  <th scope="col" className={th}>
                    {t('atlas.operators.columns.lastLogin')}
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    {t('table.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((operator) => {
                  const name = fullName(operator);
                  const isSelf = operator.platformUserId === me?.platformUserId;
                  return (
                    <tr
                      key={operator.platformUserId}
                      className="border-b border-border last:border-0"
                    >
                      <th scope="row" className={`${td} text-left font-medium`}>
                        <span className="flex flex-col">
                          <span>
                            {name}
                            {isSelf ? (
                              <span className="font-normal text-fg-muted">
                                {' '}
                                {t('atlas.operators.you')}
                              </span>
                            ) : null}
                          </span>
                          <span className="text-xs font-normal text-fg-muted">
                            {operator.email}
                          </span>
                        </span>
                      </th>
                      <td className={td}>
                        <StatusBadge tone={OPERATOR_TONES[operator.status]}>
                          {t(`atlas.operators.status.${operator.status}`)}
                        </StatusBadge>
                      </td>
                      <td className={`${td} text-fg-muted`}>{when(operator.lastLoginAt)}</td>
                      <td className={td}>
                        {/* Nobody changes its own access: no action on its own row. */}
                        {isSelf ? null : (
                          <RowActions>
                            {operator.status === 'INVITED' ? (
                              <RowAction
                                icon={SendIcon}
                                label={t('atlas.operators.resend', { name })}
                                disabled={resend.isPending}
                                onClick={() => resend.mutate(operator)}
                              />
                            ) : null}
                            {operator.status === 'DISABLED' ? (
                              <RowAction
                                icon={RestoreIcon}
                                label={t('atlas.operators.enable', { name })}
                                disabled={enable.isPending}
                                onClick={() => enable.mutate(operator)}
                              />
                            ) : (
                              <RowAction
                                icon={DeactivateIcon}
                                tone="danger"
                                label={t('atlas.operators.disable', { name })}
                                onClick={() => setDisabling(operator)}
                              />
                            )}
                          </RowActions>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      {isInviting ? (
        <Modal title={t('atlas.operators.inviteTitle')} onClose={() => setIsInviting(false)}>
          <InviteForm
            onDone={(sent) => {
              setNotice(sent);
              setIsInviting(false);
            }}
          />
        </Modal>
      ) : null}
      {disabling ? (
        <Modal
          title={t('atlas.operators.disable', { name: fullName(disabling) })}
          onClose={() => setDisabling(null)}
        >
          <DisableForm operator={disabling} onDone={() => setDisabling(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
