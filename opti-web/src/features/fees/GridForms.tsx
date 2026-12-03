import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RequiredMark } from '../../components/RequiredMark';
import { SearchableSelect } from '../../components/SearchableSelect';
import { formatDate } from '../../lib/format';
import { editableAmount, parseAmount, sumAmounts } from '../../lib/money';
import {
  applyFee,
  copyClassFees,
  FEE_GRID_KEY,
  type FeeGrid,
  type FeeType,
  type GridClass,
  setClassFees,
} from './fees-api';

interface AmountFieldProps {
  label: string;
  value: string;
  currencyCode: string;
  isInvalid: boolean;
  /** Shows the star of a required field after the label. */
  required?: boolean;
  onChange: (value: string) => void;
}

function AmountField({
  label,
  value,
  currencyCode,
  isInvalid,
  required = false,
  onChange,
}: AmountFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {required ? <RequiredMark /> : null}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          required={required}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={isInvalid ? true : undefined}
          aria-describedby={isInvalid ? `${id}-error` : undefined}
          className={`w-full rounded-xl border-[1.5px] bg-surface px-3.5 py-2.5 text-right tabular-nums text-fg ${isInvalid ? 'border-danger' : 'border-input-border'}`}
        />
        <span className="text-sm text-fg-muted">{currencyCode}</span>
      </div>
      {isInvalid ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {t('validation.amount')}
        </p>
      ) : null}
    </div>
  );
}

function useGridMutation<T>(mutationFn: (input: T) => Promise<unknown>, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: FEE_GRID_KEY });
      onDone();
    },
  });
}

interface ClassFormProps {
  grid: FeeGrid;
  target: GridClass;
  onDone: () => void;
}

/** Who owes a fee type: its category decides it (fee_types.category). */
const OWED_BY: Record<FeeType['category'], 'NEW' | 'RETURNING' | 'ALL'> = {
  REGISTRATION: 'NEW',
  RE_REGISTRATION: 'RETURNING',
  TUITION: 'ALL',
  INSURANCE: 'ALL',
};

/**
 * One line of the grid of a class: the fee type, who owes it and when, then its amount with the
 * currency inside the field. An empty field reads "Non dû".
 */
function FeeAmountRow({
  fee,
  value,
  currencyCode,
  isInvalid,
  onChange,
}: {
  fee: FeeType;
  value: string;
  currencyCode: string;
  isInvalid: boolean;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const details = [
    t(`fees.grid.owedBy.${OWED_BY[fee.category]}`),
    fee.dueOn ? t('fees.grid.dueOn', { date: formatDate(fee.dueOn, i18n.language) }) : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-3 last:border-b-0">
      <div className="flex min-w-40 flex-1 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          {fee.name}
        </label>
        <span id={`${id}-details`} className="text-xs text-fg-muted">
          {details.join(' · ')}
        </span>
      </div>
      <div className="flex w-full flex-col gap-1 sm:w-48">
        <div className="relative">
          <input
            id={id}
            inputMode="decimal"
            value={value}
            placeholder={t('fees.grid.notSet')}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={isInvalid ? true : undefined}
            aria-describedby={`${id}-details${isInvalid ? ` ${id}-error` : ''}`}
            className={`w-full rounded-xl border-[1.5px] bg-surface py-2 pl-3 pr-14 text-right tabular-nums text-fg placeholder:text-fg-muted ${isInvalid ? 'border-danger' : 'border-input-border'}`}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-fg-muted"
          >
            {currencyCode}
          </span>
        </div>
        {isInvalid ? (
          <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
            {t('validation.amount')}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Amounts of one class, a line per fee type; a field left empty is owed by nobody (US-15). The
 * totals show what a new and a returning student of the class owe, as the user types.
 */
export function ClassFeesForm({ grid, target, onDone }: ClassFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      grid.feeTypes.map((fee) => [fee.feeTypeId, editableAmount(target.amounts[fee.feeTypeId])]),
    ),
  );
  const [isChecked, setIsChecked] = useState(false);
  const save = useGridMutation(
    (items: { feeTypeId: string; amount: string | null }[]) => setClassFees(target.classId, items),
    onDone,
  );
  const isInvalid = (feeTypeId: string): boolean => {
    const text = values[feeTypeId]?.trim() ?? '';
    return text !== '' && parseAmount(text) === null;
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (grid.feeTypes.some((fee) => isInvalid(fee.feeTypeId))) return;
    save.mutate(
      grid.feeTypes.map((fee) => ({
        feeTypeId: fee.feeTypeId,
        amount: parseAmount(values[fee.feeTypeId] ?? ''),
      })),
    );
  };
  // A total counts the valid amounts of the fee types the student owes.
  const totalFor = (student: 'NEW' | 'RETURNING'): string =>
    sumAmounts(
      grid.feeTypes
        .filter((fee) => ['ALL', student].includes(OWED_BY[fee.category]))
        .map((fee) => parseAmount(values[fee.feeTypeId] ?? ''))
        .filter((amount): amount is string => amount !== null),
    );
  const isSplit = grid.feeTypes.some((fee) => OWED_BY[fee.category] !== 'ALL');
  const totals: { key: string; amount: string }[] = isSplit
    ? [
        { key: 'totalNew', amount: totalFor('NEW') },
        { key: 'totalReturning', amount: totalFor('RETURNING') },
      ]
    : [{ key: 'total', amount: totalFor('NEW') }];
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
      <p className="text-sm text-fg-muted">{t('fees.grid.editIntro', { name: target.name })}</p>
      <ul className="flex flex-col">
        {grid.feeTypes.map((fee) => (
          <FeeAmountRow
            key={fee.feeTypeId}
            fee={fee}
            currencyCode={grid.currencyCode}
            value={values[fee.feeTypeId] ?? ''}
            isInvalid={isChecked && isInvalid(fee.feeTypeId)}
            onChange={(value) => setValues((current) => ({ ...current, [fee.feeTypeId]: value }))}
          />
        ))}
      </ul>
      <dl className="flex flex-col gap-1.5 rounded-xl bg-surface-2 px-4 py-3">
        {totals.map((total) => (
          <div key={total.key} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="text-sm">{t(`fees.grid.${total.key}`)}</dt>
            <dd className="font-semibold">
              <MoneyAmount amount={total.amount} currencyCode={grid.currencyCode} />
            </dd>
          </div>
        ))}
      </dl>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Copies the grid of a class onto the classes ticked (US-15). */
export function CopyFeesForm({ grid, target, onDone }: ClassFormProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  const others = grid.classes.filter((line) => line.classId !== target.classId);
  const copy = useGridMutation((ids: string[]) => copyClassFees(target.classId, ids), onDone);
  const toggle = (classId: string): void =>
    setChosen((current) =>
      current.includes(classId) ? current.filter((id) => id !== classId) : [...current, classId],
    );
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length) copy.mutate(chosen);
      }}
    >
      <p className="text-sm text-fg-muted">{t('fees.grid.copyHelp', { name: target.name })}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-full border-[1.5px] border-input-border px-3 py-1 text-sm hover:bg-surface-2"
          onClick={() => setChosen(others.map((line) => line.classId))}
        >
          {t('fees.grid.tickAll')}
        </button>
        <button
          type="button"
          className="rounded-full border-[1.5px] border-input-border px-3 py-1 text-sm hover:bg-surface-2"
          onClick={() => setChosen([])}
        >
          {t('fees.grid.tickNone')}
        </button>
      </div>
      <fieldset className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
        <legend className="sr-only">{t('fees.grid.copyTargets')}</legend>
        {others.map((line) => (
          <label
            key={line.classId}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2"
          >
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={chosen.includes(line.classId)}
              onChange={() => toggle(line.classId)}
            />
            <span>{line.name}</span>
          </label>
        ))}
      </fieldset>
      <ErrorNote error={copy.error} />
      <div>
        <button type="submit" className="btn" disabled={copy.isPending || chosen.length === 0}>
          {t('fees.grid.copyTo', { count: chosen.length })}
        </button>
      </div>
    </form>
  );
}

/** One fee type at the same amount for every class of the year, or of a section (US-15). */
export function ApplyFeeForm({ grid, onDone }: { grid: FeeGrid; onDone: () => void }) {
  const { t } = useTranslation();
  const [feeTypeId, setFeeTypeId] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const apply = useGridMutation(
    (input: { feeTypeId: string; amount: string; sectionId?: string }) =>
      applyFee(input.feeTypeId, { amount: input.amount, sectionId: input.sectionId }),
    onDone,
  );
  const sections = [
    ...new Map(grid.classes.map((line) => [line.sectionId, line.sectionCode])).entries(),
  ];
  const parsed = parseAmount(amount);
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (feeTypeId && parsed)
          apply.mutate({ feeTypeId, amount: parsed, sectionId: sectionId ?? undefined });
      }}
    >
      <p className="text-sm text-fg-muted">{t('fees.grid.applyHelp')}</p>
      <SearchableSelect
        label={t('fees.grid.feeType')}
        required
        options={grid.feeTypes.map((fee) => ({ value: fee.feeTypeId, label: fee.name }))}
        value={feeTypeId}
        onChange={setFeeTypeId}
        error={isChecked && !feeTypeId ? t('validation.required') : undefined}
      />
      <SearchableSelect
        label={t('fees.grid.section')}
        placeholder={t('classes.allSections')}
        clearLabel={t('classes.allSections')}
        options={sections.map(([value, code]) => ({ value, label: t(`sections.${code}`) }))}
        value={sectionId}
        onChange={setSectionId}
      />
      <AmountField
        label={t('fees.grid.amount')}
        required
        currencyCode={grid.currencyCode}
        value={amount}
        isInvalid={isChecked && parsed === null}
        onChange={setAmount}
      />
      <ErrorNote error={apply.error} />
      <div>
        <button type="submit" className="btn" disabled={apply.isPending}>
          {t('fees.grid.apply')}
        </button>
      </div>
    </form>
  );
}
