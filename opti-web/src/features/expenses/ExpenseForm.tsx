import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { SearchableSelect } from '../../components/SearchableSelect';
import { TextField } from '../../components/TextField';
import { editableAmount, parseAmount } from '../../lib/money';
import { PAYMENT_METHODS, type PaymentMethod } from '../payments/payments-api';
import {
  type Expense,
  isoDay,
  recordExpense,
  updateExpense,
  uploadFile,
  useExpenseTypes,
} from './expenses-api';

/**
 * Entry of an expense (US-27), or correction of a pending one when the school is allowed to.
 * The receipt, when one is joined, is stored once the expense exists.
 */
export function ExpenseForm({
  yearId,
  expense,
  onSaved,
}: {
  yearId: string;
  expense?: Expense;
  onSaved: (saved: Expense) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const fileId = useId();
  const types = useExpenseTypes();
  const today = isoDay(new Date());
  const [typeId, setTypeId] = useState<string | null>(expense?.expenseTypeId ?? null);
  const [amount, setAmount] = useState(editableAmount(expense?.amount));
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? today);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [method, setMethod] = useState<PaymentMethod>(expense?.method ?? 'CASH');
  const [file, setFile] = useState<File | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const parsed = parseAmount(amount);
  const errors = {
    type: typeId ? undefined : t('expenses.form.typeRequired'),
    amount: parsed && Number(parsed) > 0 ? undefined : t('validation.amount'),
    spentOn: spentOn && spentOn <= today ? undefined : t('expenses.form.dateInvalid'),
    description: description.trim() ? undefined : t('expenses.form.descriptionRequired'),
  };
  const isValid = Object.values(errors).every((error) => !error);
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        expenseTypeId: typeId ?? '',
        amount: parsed ?? '',
        spentOn,
        description: description.trim(),
        method,
      };
      const saved = expense
        ? await updateExpense(expense.expenseId, body)
        : await recordExpense(yearId, body);
      if (!file) return saved;
      const stored = await uploadFile('finance', 'expense', saved.expenseId, file);
      return { ...saved, receiptAttachmentId: stored.attachmentId, receiptName: file.name };
    },
    onSuccess: onSaved,
  });
  const note = (text: string | undefined) =>
    isChecked && text ? (
      <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
        {text}
      </p>
    ) : null;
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
        label={t('expenses.form.type')}
        required
        options={(types.data ?? [])
          .filter((type) => type.isActive || type.expenseTypeId === expense?.expenseTypeId)
          .map((type) => ({
            value: type.expenseTypeId,
            label: type.name,
            hint: type.accountCode,
          }))}
        value={typeId}
        onChange={setTypeId}
        error={isChecked ? errors.type : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <TextField
            label={t('expenses.form.amount')}
            required
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={isChecked && errors.amount ? true : undefined}
          />
          {note(errors.amount)}
        </div>
        <div>
          <TextField
            label={t('expenses.form.spentOn')}
            required
            type="date"
            max={today}
            value={spentOn}
            onChange={(event) => setSpentOn(event.target.value)}
            aria-invalid={isChecked && errors.spentOn ? true : undefined}
          />
          {note(errors.spentOn)}
        </div>
      </div>
      <div>
        <TextField
          label={t('expenses.form.description')}
          required
          maxLength={500}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-invalid={isChecked && errors.description ? true : undefined}
        />
        {note(errors.description)}
      </div>
      <ChoicePills
        label={t('expenses.form.method')}
        required
        options={PAYMENT_METHODS.map((value) => ({
          value,
          label: t(`payments.methods.${value}`),
        }))}
        value={method}
        onChange={setMethod}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fileId} className="text-sm font-medium">
          {t('expenses.form.receipt')}
        </label>
        <input
          id={fileId}
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          className="text-sm"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <p className="text-xs text-fg-muted">{t('expenses.form.receiptHelp')}</p>
      </div>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t(expense ? 'expenses.form.saveEdit' : 'expenses.form.save')}
        </button>
      </div>
    </form>
  );
}
