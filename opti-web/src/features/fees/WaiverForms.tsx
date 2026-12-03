import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { SearchableSelect } from '../../components/SearchableSelect';
import { TextField } from '../../components/TextField';
import { parseAmount } from '../../lib/money';
import { CLASSES_KEY, fetchClasses } from '../structure/structure-api';
import { StudentPicker } from '../students/StudentPicker';
import {
  fetchStudents,
  NO_FILTER,
  type StudentListItem,
  STUDENTS_KEY,
} from '../students/students-api';
import {
  assignProrata,
  createProrataType,
  DUES_KEY,
  type FeeGrid,
  type GrantKind,
  grantWaiver,
  PRORATA_TYPES_KEY,
  type ProrataType,
  revokeWaiver,
  type Waiver,
  WAIVER_KINDS,
  type WaiverGrant,
  WAIVERS_KEY,
} from './fees-api';

function useWaiverMutation<T>(mutationFn: (input: T) => Promise<unknown>, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: WAIVERS_KEY }),
        queryClient.invalidateQueries({ queryKey: DUES_KEY }),
      ]);
      onDone();
    },
  });
}

/** Grants a scholarship, a discount or a protected registration to one student (US-17). */
export function GrantWaiverForm({
  yearId,
  grid,
  onDone,
}: {
  yearId: string;
  grid: FeeGrid;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [kind, setKind] = useState<GrantKind | null>(null);
  const [feeTypeId, setFeeTypeId] = useState<string | null>(null);
  const [offered, setOffered] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const grant = useWaiverMutation((body: WaiverGrant) => grantWaiver(body), onDone);
  const tuition = grid.feeTypes.filter((fee) => fee.category === 'TUITION');
  const parsed = parseAmount(amount);
  const isAmountValid = parsed !== null && Number(parsed) > 0;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (!student || !kind) return;
    const base = { enrollmentId: student.enrollmentId, reason: reason.trim() || null };
    if (kind === 'DISCOUNT') {
      if (feeTypeId && isAmountValid) grant.mutate({ kind, ...base, feeTypeId, amount: parsed });
    } else if (kind === 'SCHOLARSHIP') {
      // No installment ticked: every tuition installment is offered.
      grant.mutate({ kind, ...base, ...(offered.length ? { feeTypeIds: offered } : {}) });
    } else grant.mutate({ kind, ...base });
  };

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <StudentPicker
        yearId={yearId}
        required
        value={student}
        onChange={setStudent}
        error={isChecked && !student ? t('validation.required') : undefined}
      />
      <ChoicePills
        label={t('waivers.kind')}
        required
        options={WAIVER_KINDS.map((value) => ({ value, label: t(`waivers.kinds.${value}`) }))}
        value={kind}
        onChange={setKind}
        error={isChecked && !kind ? t('validation.required') : undefined}
      />
      {kind ? <p className="text-sm text-fg-muted">{t(`waivers.kindHelp.${kind}`)}</p> : null}
      {kind === 'SCHOLARSHIP' && tuition.length > 0 ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium">{t('waivers.offered')}</legend>
          <p className="text-xs text-fg-muted">{t('waivers.offeredHelp')}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {tuition.map((fee) => (
              <label key={fee.feeTypeId} className="flex items-center gap-2 py-1">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={offered.includes(fee.feeTypeId)}
                  onChange={() =>
                    setOffered((current) =>
                      current.includes(fee.feeTypeId)
                        ? current.filter((id) => id !== fee.feeTypeId)
                        : [...current, fee.feeTypeId],
                    )
                  }
                />
                {fee.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {kind === 'DISCOUNT' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <SearchableSelect
            label={t('fees.grid.feeType')}
            required
            options={grid.feeTypes.map((fee) => ({ value: fee.feeTypeId, label: fee.name }))}
            value={feeTypeId}
            onChange={setFeeTypeId}
            error={isChecked && !feeTypeId ? t('validation.required') : undefined}
          />
          <div>
            <TextField
              label={t('waivers.amount', { currency: grid.currencyCode })}
              required
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-invalid={isChecked && !isAmountValid ? true : undefined}
            />
            {isChecked && !isAmountValid ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
                {t('validation.amount')}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      <TextField
        label={t('waivers.reason')}
        help={t('waivers.reasonHelp')}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <ErrorNote error={grant.error} />
      <div>
        <button type="submit" className="btn" disabled={grant.isPending}>
          {t('waivers.grant')}
        </button>
      </div>
    </form>
  );
}

/** A waiver is never deleted: it is revoked, with the reason (rules.md section 13). */
export function RevokeWaiverForm({ waiver, onDone }: { waiver: Waiver; onDone: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const revoke = useWaiverMutation((text: string) => revokeWaiver(waiver.waiverId, text), onDone);
  const isValid = reason.trim().length >= 3;
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (isValid) revoke.mutate(reason.trim());
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('waivers.revokeHelp', { name: waiver.studentName })}
      </p>
      <div>
        <TextField
          label={t('waivers.revokeReason')}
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
        <button type="submit" className="btn" disabled={revoke.isPending}>
          {t('waivers.revoke')}
        </button>
      </div>
    </form>
  );
}

export function ProrataTypeForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const normalized = rate.trim().replace(',', '.');
  const isRateValid =
    /^\d{1,2}(\.\d{1,2})?$/.test(normalized) && Number(normalized) > 0 && Number(normalized) < 100;
  const create = useMutation({
    mutationFn: () => createProrataType({ name: name.trim(), rate: normalized }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PRORATA_TYPES_KEY });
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
        if (name.trim() && isRateValid) create.mutate();
      }}
    >
      <div>
        <TextField
          label={t('prorata.typeName')}
          required
          help={t('prorata.typeNameHelp')}
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {isChecked && !name.trim() ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.required')}
          </p>
        ) : null}
      </div>
      <div>
        <TextField
          label={t('prorata.rate')}
          required
          help={t('prorata.rateHelp')}
          inputMode="decimal"
          value={rate}
          onChange={(event) => setRate(event.target.value)}
        />
        {isChecked && !isRateValid ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.prorataRate')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={create.error} />
      <div>
        <button type="submit" className="btn" disabled={create.isPending}>
          {t('prorata.createType')}
        </button>
      </div>
    </form>
  );
}

type Having = 'ALL' | 'WITH' | 'WITHOUT';

/** Gives a prorata type to the students ticked in a class (US-18). */
export function AssignProrataForm({
  yearId,
  types,
  waivers,
  onDone,
}: {
  yearId: string;
  types: ProrataType[];
  waivers: Waiver[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [classId, setClassId] = useState<string | null>(null);
  const [prorataTypeId, setProrataTypeId] = useState<string | null>(null);
  const [having, setHaving] = useState<Having>('ALL');
  const [chosen, setChosen] = useState<string[]>([]);
  const [isChecked, setIsChecked] = useState(false);
  const page = { search: '', sort: 'name', direction: 'asc' as const, page: 1, pageSize: 100 };
  const classes = useQuery({
    queryKey: [...CLASSES_KEY, yearId, 'all'],
    queryFn: () => fetchClasses(yearId, null, page),
  });
  const students = useQuery({
    queryKey: [...STUDENTS_KEY, 'class', yearId, classId],
    enabled: classId !== null,
    queryFn: () => fetchStudents(yearId, { ...NO_FILTER, classId }, page),
  });
  const assign = useWaiverMutation(
    (input: { prorataTypeId: string; enrollmentIds: string[] }) =>
      assignProrata(input.prorataTypeId, input.enrollmentIds),
    onDone,
  );
  const current = new Map(
    waivers
      .filter((waiver) => waiver.kind === 'PRORATA' && waiver.isActive)
      .map((waiver) => [waiver.enrollmentId, waiver]),
  );
  const shown = (students.data?.items ?? []).filter(
    (student) => having === 'ALL' || (having === 'WITH') === current.has(student.enrollmentId),
  );
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (prorataTypeId && chosen.length) assign.mutate({ prorataTypeId, enrollmentIds: chosen });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SearchableSelect
          label={t('prorata.type')}
          required
          options={types
            .filter((type) => type.isActive)
            .map((type) => ({
              value: type.prorataTypeId,
              label: t('prorata.typeLabel', { name: type.name, rate: Number(type.rate) }),
            }))}
          value={prorataTypeId}
          onChange={setProrataTypeId}
          error={isChecked && !prorataTypeId ? t('validation.required') : undefined}
        />
        <SearchableSelect
          label={t('fees.grid.class')}
          required
          options={(classes.data?.items ?? []).map((item) => ({
            value: item.classId,
            label: item.name,
          }))}
          value={classId}
          onChange={(value) => {
            setClassId(value);
            setChosen([]);
          }}
        />
      </div>
      {classId ? (
        <>
          <ChoicePills
            label={t('prorata.having')}
            options={(['ALL', 'WITH', 'WITHOUT'] as const).map((value) => ({
              value,
              label: t(`prorata.havingChoices.${value}`),
            }))}
            value={having}
            onChange={setHaving}
          />
          <fieldset className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            <legend className="sr-only">{t('prorata.students')}</legend>
            {shown.length === 0 && students.data ? (
              <p className="text-sm text-fg-muted">{t('prorata.noStudent')}</p>
            ) : null}
            {shown.map((student) => (
              <label
                key={student.enrollmentId}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={chosen.includes(student.enrollmentId)}
                  onChange={() =>
                    setChosen((ids) =>
                      ids.includes(student.enrollmentId)
                        ? ids.filter((id) => id !== student.enrollmentId)
                        : [...ids, student.enrollmentId],
                    )
                  }
                />
                <span>
                  {student.firstName} {student.lastName}
                </span>
                {current.has(student.enrollmentId) ? (
                  <span className="text-xs text-fg-muted">
                    {t('prorata.has', {
                      name: current.get(student.enrollmentId)?.prorataTypeName ?? '',
                    })}
                  </span>
                ) : null}
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <p className="text-sm text-fg-muted">{t('prorata.pickClass')}</p>
      )}
      <ErrorNote error={classes.error ?? students.error ?? assign.error} />
      <div>
        <button type="submit" className="btn" disabled={assign.isPending || chosen.length === 0}>
          {t('prorata.assignTo', { count: chosen.length })}
        </button>
      </div>
    </form>
  );
}
