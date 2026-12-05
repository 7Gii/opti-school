import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { AddIcon, DeactivateIcon, EditIcon, RestoreIcon, SendIcon } from '../../icons';
import { dangerButton } from '../academics/shared';
import { hasPermission, refreshMe, useSession } from '../auth/session';
import { useSections } from '../structure/structure-api';
import {
  type Account,
  ACCOUNTS_KEY,
  type AccountStatus,
  changeAccountRoles,
  disableAccount,
  enableAccount,
  inviteAccount,
  resendInvitation,
  type Role,
  ROLES,
  type SheetDetails,
  useAccounts,
} from './accounts-api';

const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2.5 align-top';
const TONES: Record<AccountStatus, StatusTone> = {
  ACTIVE: 'success',
  INVITED: 'info',
  DISABLED: 'neutral',
};

const fullName = (account: Account): string => `${account.firstName} ${account.lastName}`;

/**
 * The roles as boxes to tick: an account holds one at least, several when it wears two hats. A
 * locked role stays ticked: a director keeps its own director role.
 */
function RolesField({
  value,
  onChange,
  error,
  locked = [],
}: {
  value: Role[];
  onChange: (roles: Role[]) => void;
  error: boolean;
  locked?: readonly Role[];
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium">{t('accounts.roles')}</legend>
      {ROLES.map((role) => (
        <label key={role} className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={value.includes(role)}
            disabled={locked.includes(role)}
            onChange={() =>
              onChange(
                value.includes(role) ? value.filter((item) => item !== role) : [...value, role],
              )
            }
          />
          {t(`roles.${role}`)}
        </label>
      ))}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {t('accounts.rolesRequired')}
        </p>
      ) : null}
    </fieldset>
  );
}

interface SheetDraft {
  gender: 'FEMALE' | 'MALE' | null;
  jobTitle: string;
  phone: string;
  sectionId: string | null;
}
const EMPTY_SHEET: SheetDraft = { gender: null, jobTitle: '', phone: '', sectionId: null };
const isPhone = (value: string): boolean => value.replace(/\D/g, '').length >= 6;

/** What is still wrong in the sheet of an account, field by field; nothing when it is ready. */
function sheetErrors(draft: SheetDraft, asksPhone: boolean, isTeacher: boolean) {
  return {
    gender: draft.gender === null,
    jobTitle: draft.jobTitle.trim() === '',
    phone: asksPhone && !isPhone(draft.phone),
    section: isTeacher && draft.sectionId === null,
  };
}

const toSheet = (draft: SheetDraft, asksPhone: boolean, isTeacher: boolean): SheetDetails => ({
  gender: draft.gender ?? 'FEMALE',
  jobTitle: draft.jobTitle.trim(),
  ...(asksPhone ? { phone: draft.phone.trim() } : {}),
  ...(isTeacher ? { sectionId: draft.sectionId } : {}),
});

/**
 * The few details a staff sheet needs beyond the account: every account of the school has its
 * sheet, opened with it (decision of 30/11/2026). The section is asked for a teacher only.
 */
function SheetFields({
  draft,
  onChange,
  help,
  asksPhone,
  isTeacher,
  isChecked,
}: {
  draft: SheetDraft;
  onChange: (draft: SheetDraft) => void;
  help: string;
  asksPhone: boolean;
  isTeacher: boolean;
  isChecked: boolean;
}) {
  const { t } = useTranslation();
  const sections = useSections();
  const errors = sheetErrors(draft, asksPhone, isTeacher);
  const required = t('accounts.sheet.required');
  return (
    <fieldset className="flex flex-col gap-4 border-t border-border pt-4">
      <legend className="float-left font-semibold">{t('accounts.sheet.title')}</legend>
      <p className="text-sm text-fg-muted">{help}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {asksPhone ? (
          <TextField
            required
            type="tel"
            inputMode="tel"
            label={t('accounts.sheet.phone')}
            help={isChecked && errors.phone ? t('accounts.sheet.phoneInvalid') : undefined}
            maxLength={20}
            value={draft.phone}
            onChange={(event) => onChange({ ...draft, phone: event.target.value })}
            aria-invalid={isChecked && errors.phone ? true : undefined}
          />
        ) : null}
        <TextField
          required
          label={t('accounts.sheet.jobTitle')}
          help={isChecked && errors.jobTitle ? required : undefined}
          maxLength={120}
          value={draft.jobTitle}
          onChange={(event) => onChange({ ...draft, jobTitle: event.target.value })}
          aria-invalid={isChecked && errors.jobTitle ? true : undefined}
        />
      </div>
      <ChoicePills
        required
        label={t('accounts.sheet.gender')}
        options={(['FEMALE', 'MALE'] as const).map((value) => ({
          value,
          label: t(`staff.genders.${value}`),
        }))}
        value={draft.gender}
        onChange={(gender) => onChange({ ...draft, gender })}
        error={isChecked && errors.gender ? required : undefined}
      />
      {isTeacher ? (
        <SearchableSelect
          required
          label={t('accounts.sheet.section')}
          options={(sections.data ?? [])
            .filter((section) => section.isActive)
            .map((section) => ({ value: section.sectionId, label: t(`sections.${section.code}`) }))}
          value={draft.sectionId}
          onChange={(sectionId) => onChange({ ...draft, sectionId })}
          error={isChecked && errors.section ? required : undefined}
        />
      ) : null}
    </fieldset>
  );
}

/** Invitation of a member of the school: the account receives a link to set its own password. */
function InviteForm({ onDone }: { onDone: (notice: string) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [sheet, setSheet] = useState<SheetDraft>(EMPTY_SHEET);
  const [isChecked, setIsChecked] = useState(false);
  const isEmailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const isTeacher = roles.includes('TEACHER');
  const isValid =
    firstName.trim() !== '' &&
    lastName.trim() !== '' &&
    isEmailValid &&
    roles.length > 0 &&
    !Object.values(sheetErrors(sheet, true, isTeacher)).some(Boolean);
  const invite = useMutation({
    mutationFn: () =>
      inviteAccount({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        // A contact detail of the sheet: the account signs in with its e-mail.
        phone: sheet.phone.trim(),
        email: email.trim(),
        roles,
        sheet: toSheet(sheet, false, isTeacher),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      onDone(t('accounts.invite.sent', { email: email.trim() }));
    },
  });
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (isValid) invite.mutate();
  };
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          required
          label={t('accounts.invite.firstName')}
          maxLength={100}
          value={firstName}
          onChange={(event) => setFirstName(event.target.value)}
          aria-invalid={isChecked && firstName.trim() === '' ? true : undefined}
        />
        <TextField
          required
          label={t('accounts.invite.lastName')}
          maxLength={100}
          value={lastName}
          onChange={(event) => setLastName(event.target.value)}
          aria-invalid={isChecked && lastName.trim() === '' ? true : undefined}
        />
      </div>
      <TextField
        required
        type="email"
        label={t('accounts.invite.email')}
        help={
          isChecked && !isEmailValid
            ? t('accounts.invite.emailInvalid')
            : t('accounts.invite.emailHelp')
        }
        maxLength={254}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        aria-invalid={isChecked && !isEmailValid ? true : undefined}
      />
      <RolesField value={roles} onChange={setRoles} error={isChecked && roles.length === 0} />
      <SheetFields
        draft={sheet}
        onChange={setSheet}
        help={t('accounts.sheet.inviteHelp')}
        asksPhone
        isTeacher={isTeacher}
        isChecked={isChecked}
      />
      <ErrorNote error={invite.error} />
      <div>
        <button type="submit" className="btn" disabled={invite.isPending}>
          {t('accounts.invite.submit')}
        </button>
      </div>
    </form>
  );
}

/** Roles of one account; they apply at its next action, without a new sign-in. */
function RolesForm({
  account,
  isSelf,
  onDone,
}: {
  account: Account;
  /** A director changing its own roles (decision of 05/12/2026): it keeps DIRECTOR. */
  isSelf: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [roles, setRoles] = useState<Role[]>(account.roles);
  const [sheet, setSheet] = useState<SheetDraft>(EMPTY_SHEET);
  const [isChecked, setIsChecked] = useState(false);
  // An account from before the rule has no staff sheet: its next change opens one.
  const needsSheet = account.staffMemberId === null;
  const asksPhone = account.phone === null;
  const isTeacher = roles.includes('TEACHER');
  const isSheetReady =
    !needsSheet || !Object.values(sheetErrors(sheet, asksPhone, isTeacher)).some(Boolean);
  const save = useMutation({
    mutationFn: () =>
      changeAccountRoles(
        account.userId,
        roles,
        needsSheet ? toSheet(sheet, asksPhone, isTeacher) : undefined,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      // Its own roles changed: the session reads them again.
      if (isSelf) await refreshMe();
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
        if (roles.length > 0 && isSheetReady) save.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {isSelf ? t('accounts.rolesSelfHelp') : t('accounts.rolesHelp')}
      </p>
      <RolesField
        value={roles}
        onChange={setRoles}
        error={isChecked && roles.length === 0}
        locked={isSelf ? ['DIRECTOR'] : []}
      />
      {needsSheet ? (
        <SheetFields
          draft={sheet}
          onChange={setSheet}
          help={t('accounts.sheet.missingHelp')}
          asksPhone={asksPhone}
          isTeacher={isTeacher}
          isChecked={isChecked}
        />
      ) : null}
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('accounts.saveRoles')}
        </button>
      </div>
    </form>
  );
}

/** Confirmation before an account is disabled: it loses its access at once. */
function DisableForm({ account, onDone }: { account: Account; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const disable = useMutation({
    mutationFn: () => disableAccount(account.userId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
      onDone();
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">{t('accounts.disable.help', { name: fullName(account) })}</p>
      <ErrorNote error={disable.error} />
      <div>
        <button
          type="button"
          className={dangerButton}
          disabled={disable.isPending}
          onClick={() => disable.mutate()}
        >
          {t('accounts.disable.submit')}
        </button>
      </div>
    </div>
  );
}

/**
 * Accounts of the school, an entry of the settings block of the menu: who may sign in, with
 * which roles. Reserved to whoever manages the accounts (the direction). Nobody changes its own
 * status; a director alone changes its own roles, and keeps DIRECTOR (decision of 05/12/2026).
 */
export function AccountsPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const isAllowed = hasPermission(me, 'USER_MANAGE');
  const accounts = useAccounts(isAllowed);
  const [isInviting, setIsInviting] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [disabling, setDisabling] = useState<Account | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
  const enable = useMutation({ mutationFn: enableAccount, onSuccess: refresh });
  const resend = useMutation({
    mutationFn: (account: Account) => resendInvitation(account.userId),
    onSuccess: (_reply, account) => setNotice(t('accounts.invite.sent', { email: account.email })),
  });
  // The API refuses these routes anyway: the screen only sends the account back home.
  if (!isAllowed) return <Navigate to="/" replace />;

  const items = accounts.data?.items ?? [];
  const when = (iso: string | null): string =>
    iso
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(iso),
        )
      : t('accounts.never');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        titleKey="accounts.title"
        introKey="accounts.intro"
        actions={
          <button type="button" className="btn" onClick={() => setIsInviting(true)}>
            <AddIcon className="size-4" aria-hidden />
            {t('accounts.invite.open')}
          </button>
        }
      />
      <section className="card flex flex-col gap-3 p-5">
        <p className="text-sm text-fg-muted">{t('accounts.help')}</p>
        {notice ? (
          <p role="status" className="rounded-xl bg-success-soft px-3 py-2 text-sm text-success">
            {notice}
          </p>
        ) : null}
        <ErrorNote error={enable.error ?? resend.error} />
        {accounts.error ? (
          <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : null}
        {accounts.data && items.length === 0 ? (
          <EmptyState title={t('accounts.none')}>{t('accounts.help')}</EmptyState>
        ) : null}
        {items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('accounts.title')}</caption>
              <thead>
                <tr className="border-b border-border text-left text-fg-muted">
                  <th scope="col" className={th}>
                    {t('accounts.columns.account')}
                  </th>
                  <th scope="col" className={th}>
                    {t('accounts.columns.roles')}
                  </th>
                  <th scope="col" className={th}>
                    {t('accounts.columns.status')}
                  </th>
                  <th scope="col" className={th}>
                    {t('accounts.columns.lastLogin')}
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    {t('table.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((account) => {
                  const name = fullName(account);
                  const isSelf = account.userId === me?.user.userId;
                  return (
                    <tr key={account.userId} className="border-b border-border last:border-0">
                      <th scope="row" className={`${td} text-left font-medium`}>
                        <span className="flex flex-col">
                          <span>
                            {name}
                            {isSelf ? (
                              <span className="font-normal text-fg-muted">
                                {' '}
                                {t('accounts.you')}
                              </span>
                            ) : null}
                          </span>
                          <span className="text-xs font-normal text-fg-muted">{account.email}</span>
                        </span>
                      </th>
                      <td className={td}>
                        {account.roles.map((role) => t(`roles.${role}`)).join(', ')}
                      </td>
                      <td className={td}>
                        <StatusBadge tone={TONES[account.status]}>
                          {t(`accounts.status.${account.status}`)}
                        </StatusBadge>
                      </td>
                      <td className={`${td} text-fg-muted`}>{when(account.lastLoginAt)}</td>
                      <td className={td}>
                        {/* On oneself, a director changes its roles only, never its status. */}
                        {isSelf ? (
                          hasPermission(me, 'USER_SELF_ROLES') ? (
                            <RowActions>
                              <RowAction
                                icon={EditIcon}
                                label={t('accounts.actions.ownRoles')}
                                onClick={() => setEditing(account)}
                              />
                            </RowActions>
                          ) : null
                        ) : (
                          <RowActions>
                            <RowAction
                              icon={EditIcon}
                              label={t('accounts.actions.roles', { name })}
                              onClick={() => setEditing(account)}
                            />
                            {account.status === 'INVITED' ? (
                              <RowAction
                                icon={SendIcon}
                                label={t('accounts.actions.resend', { name })}
                                disabled={resend.isPending}
                                onClick={() => resend.mutate(account)}
                              />
                            ) : null}
                            {account.status === 'DISABLED' ? (
                              <RowAction
                                icon={RestoreIcon}
                                label={t('accounts.actions.enable', { name })}
                                disabled={enable.isPending}
                                onClick={() => enable.mutate(account.userId)}
                              />
                            ) : (
                              <RowAction
                                icon={DeactivateIcon}
                                tone="danger"
                                label={t('accounts.actions.disable', { name })}
                                onClick={() => setDisabling(account)}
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
        <Modal title={t('accounts.invite.title')} onClose={() => setIsInviting(false)}>
          <InviteForm
            onDone={(sent) => {
              setNotice(sent);
              setIsInviting(false);
            }}
          />
        </Modal>
      ) : null}
      {editing ? (
        <Modal
          title={
            editing.userId === me?.user.userId
              ? t('accounts.actions.ownRoles')
              : t('accounts.actions.roles', { name: fullName(editing) })
          }
          onClose={() => setEditing(null)}
        >
          <RolesForm
            account={editing}
            isSelf={editing.userId === me?.user.userId}
            onDone={() => setEditing(null)}
          />
        </Modal>
      ) : null}
      {disabling ? (
        <Modal
          title={t('accounts.actions.disable', { name: fullName(disabling) })}
          onClose={() => setDisabling(null)}
        >
          <DisableForm account={disabling} onDone={() => setDisabling(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
