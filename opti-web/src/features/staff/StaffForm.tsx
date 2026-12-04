import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { SearchableSelect } from '../../components/SearchableSelect';
import { TextField } from '../../components/TextField';
import { useSections } from '../structure/structure-api';
import {
  createStaffMember,
  PAYROLL_GROUPS,
  type PayrollGroup,
  STAFF_KINDS,
  type StaffGender,
  type StaffKind,
  type StaffMember,
  updateStaffMember,
} from './staff-api';

const groupOfSection = (code: string | undefined): PayrollGroup =>
  code === 'KINDERGARTEN' || code === 'PRIMARY' ? 'PRIMARY' : 'SECONDARY';

/** Sheet of a staff member (US-30): an employee, or a teacher with its section. */
export function StaffForm({
  member,
  onSaved,
}: {
  member?: StaffMember;
  onSaved: (saved: StaffMember) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const sections = useSections();
  const [kind, setKind] = useState<StaffKind>(member?.kind ?? 'EMPLOYEE');
  const [firstName, setFirstName] = useState(member?.firstName ?? '');
  const [lastName, setLastName] = useState(member?.lastName ?? '');
  const [jobTitle, setJobTitle] = useState(member?.jobTitle ?? '');
  const [gender, setGender] = useState<StaffGender | null>(member?.gender ?? null);
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [neighborhood, setNeighborhood] = useState(member?.neighborhood ?? '');
  const [sectionId, setSectionId] = useState<string | null>(member?.sectionId ?? null);
  const [group, setGroup] = useState<PayrollGroup>(member?.payrollGroup ?? 'MANAGEMENT');
  const [hiredOn, setHiredOn] = useState(member?.hiredOn ?? '');
  const [isChecked, setIsChecked] = useState(false);
  const activeSections = (sections.data ?? []).filter((section) => section.isActive);
  const errors = {
    firstName: firstName.trim() ? undefined : t('staff.form.required'),
    lastName: lastName.trim() ? undefined : t('staff.form.required'),
    jobTitle: jobTitle.trim() ? undefined : t('staff.form.required'),
    gender: gender ? undefined : t('staff.form.required'),
    phone: phone.replace(/\D/g, '').length >= 6 ? undefined : t('staff.form.phoneInvalid'),
    // The account of the sheet signs in with this e-mail (decision of 04/12/2026).
    email: !email.trim()
      ? t('staff.form.required')
      : /^\S+@\S+\.\S+$/.test(email.trim())
        ? undefined
        : t('staff.form.emailInvalid'),
    section: kind === 'EMPLOYEE' || sectionId ? undefined : t('staff.form.sectionRequired'),
  };
  const isValid = Object.values(errors).every((error) => !error);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        kind,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        jobTitle: jobTitle.trim(),
        gender: gender ?? 'FEMALE',
        phone: phone.trim(),
        email: email.trim(),
        neighborhood: neighborhood.trim() || null,
        sectionId: kind === 'TEACHER' ? sectionId : null,
        payrollGroup: group,
        hiredOn: hiredOn || null,
      };
      return member ? updateStaffMember(member.staffMemberId, body) : createStaffMember(body);
    },
    onSuccess: onSaved,
  });
  const field = (
    label: string,
    value: string,
    change: (next: string) => void,
    error?: string,
    more: {
      type?: string;
      maxLength?: number;
      inputMode?: 'tel' | 'email';
      required?: boolean;
    } = {},
  ) => (
    <div>
      <TextField
        label={label}
        value={value}
        onChange={(event) => change(event.target.value)}
        aria-invalid={isChecked && error ? true : undefined}
        {...more}
      />
      {isChecked && error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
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
      <ChoicePills
        label={t('staff.form.kind')}
        required
        options={STAFF_KINDS.map((value) => ({ value, label: t(`staff.kinds.${value}`) }))}
        value={kind}
        onChange={(next) => {
          setKind(next);
          if (next === 'EMPLOYEE') setGroup('MANAGEMENT');
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {field(t('staff.form.firstName'), firstName, setFirstName, errors.firstName, {
          maxLength: 100,
          required: true,
        })}
        {field(t('staff.form.lastName'), lastName, setLastName, errors.lastName, {
          maxLength: 100,
          required: true,
        })}
        {field(t('staff.form.jobTitle'), jobTitle, setJobTitle, errors.jobTitle, {
          maxLength: 120,
          required: true,
        })}
        {field(t('staff.form.phone'), phone, setPhone, errors.phone, {
          inputMode: 'tel',
          maxLength: 20,
          required: true,
        })}
        {field(t('staff.form.email'), email, setEmail, errors.email, {
          type: 'email',
          inputMode: 'email',
          maxLength: 254,
          required: true,
        })}
        {field(t('staff.form.neighborhood'), neighborhood, setNeighborhood, undefined, {
          maxLength: 120,
        })}
        {field(t('staff.form.hiredOn'), hiredOn, setHiredOn, undefined, { type: 'date' })}
      </div>
      <ChoicePills
        label={t('staff.form.gender')}
        required
        options={(['FEMALE', 'MALE'] as const).map((value) => ({
          value,
          label: t(`staff.genders.${value}`),
        }))}
        value={gender}
        onChange={setGender}
        error={isChecked ? errors.gender : undefined}
      />
      {kind === 'TEACHER' ? (
        <SearchableSelect
          label={t('staff.form.section')}
          required
          options={activeSections.map((section) => ({
            value: section.sectionId,
            label: t(`sections.${section.code}`),
          }))}
          value={sectionId}
          onChange={(next) => {
            setSectionId(next);
            const code = activeSections.find((section) => section.sectionId === next)?.code;
            if (next) setGroup(groupOfSection(code));
          }}
          error={isChecked ? errors.section : undefined}
        />
      ) : null}
      <ChoicePills
        label={t('staff.form.group')}
        required
        options={PAYROLL_GROUPS.map((value) => ({ value, label: t(`staff.groups.${value}`) }))}
        value={group}
        onChange={setGroup}
      />
      {/* No sheet without an account: it is linked or created by the server with the sheet. */}
      <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-fg-muted">
        {member?.userId
          ? t('staff.form.accountLinked')
          : t(member ? 'staff.form.accountMissing' : 'staff.form.accountNew', {
              role: t(`roles.${kind === 'TEACHER' ? 'TEACHER' : 'NON_TEACHING_STAFF'}`),
            })}
      </p>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t(member ? 'staff.form.saveEdit' : 'staff.form.save')}
        </button>
      </div>
    </form>
  );
}
