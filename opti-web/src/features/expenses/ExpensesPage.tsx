import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { dangerButton, ghostButton } from '../academics/shared';
import { openFile } from '../academics/academics-api';
import { hasPermission, useSession } from '../auth/session';
import { CASH_KEY } from '../payments/payments-api';
import { STATUS_TONES } from '../payments/ReceiptCard';
import { useActiveYear } from '../structure/structure-api';
import { ExpenseForm } from './ExpenseForm';
import {
  cancelExpense,
  type Expense,
  EXPENSES_KEY,
  type ExpenseStatus,
  fetchExpenses,
  validateExpenses,
} from './expenses-api';
import { ExpensesHeader } from './ExpensesTabs';

type StatusChoice = ExpenseStatus | 'ALL';
const CHOICES: StatusChoice[] = ['PENDING_VALIDATION', 'VALIDATED', 'CANCELLED', 'REVERSED', 'ALL'];

function useExpenseRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(
      [EXPENSES_KEY, CASH_KEY, ['dashboard']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
}

/** An expense opened from the list: its detail, its correction, its validation, its undoing. */
function ExpenseDialog({
  expense,
  isYearOpen,
  editEnabled,
  onChange,
}: {
  expense: Expense;
  isYearOpen: boolean;
  editEnabled: boolean;
  onChange: (next: Expense) => void;
}) {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const refresh = useExpenseRefresh();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const validate = useMutation({
    mutationFn: () => validateExpenses([expense.expenseId]),
    onSuccess: async () => {
      onChange({ ...expense, status: 'VALIDATED' });
      await refresh();
    },
  });
  const close = useMutation({
    mutationFn: (text: string) => cancelExpense(expense.expenseId, text),
    onSuccess: async (closed: Expense) => {
      onChange(closed);
      await refresh();
    },
  });
  const isPending = expense.status === 'PENDING_VALIDATION';
  const canManage = isYearOpen && hasPermission(me, 'EXPENSE_MANAGE');
  const canValidate = isYearOpen && hasPermission(me, 'EXPENSE_VALIDATE');
  // Before validation the expense is cancelled; after it, the money is reversed (US-28).
  const closing =
    isPending && canManage
      ? 'cancel'
      : expense.status === 'VALIDATED' && canValidate
        ? 'reverse'
        : null;
  const isValid = reason.trim().length >= 3;
  if (isEditing)
    return (
      <ExpenseForm
        yearId={expense.schoolYearId}
        expense={expense}
        onSaved={async (saved) => {
          onChange(saved);
          setIsEditing(false);
          await refresh();
        }}
      />
    );
  const facts: [string, string | null][] = [
    [t('expenses.columns.type'), `${expense.accountCode} ${expense.typeName}`],
    [t('expenses.columns.spentOn'), formatDate(expense.spentOn, i18n.language)],
    [t('expenses.columns.method'), t(`payments.methods.${expense.method ?? 'UNDEFINED'}`)],
    [t('expenses.columns.agent'), expense.recordedBy],
    [t('expenses.validatedBy'), expense.validatedBy],
    [t('expenses.closeReason'), expense.closeReason],
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-lg font-semibold">{expense.description}</p>
        <StatusBadge tone={STATUS_TONES[expense.status]}>
          {t(`expenses.status.${expense.status}`)}
        </StatusBadge>
      </div>
      <MoneyAmount
        amount={expense.amount}
        currencyCode={expense.currencyCode}
        className="text-2xl font-bold"
      />
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-fg-muted">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {expense.receiptAttachmentId ? (
          <button
            type="button"
            className={ghostButton}
            onClick={() => void openFile(expense.receiptAttachmentId ?? '')}
          >
            {t('expenses.openReceipt')}
          </button>
        ) : (
          <p className="text-sm text-fg-muted">{t('expenses.noReceipt')}</p>
        )}
        {isPending && canManage && editEnabled ? (
          <button type="button" className={ghostButton} onClick={() => setIsEditing(true)}>
            {t('expenses.edit')}
          </button>
        ) : null}
        {isPending && canValidate ? (
          <button
            type="button"
            className="btn"
            disabled={validate.isPending}
            onClick={() => validate.mutate()}
          >
            {t('expenses.validateOne')}
          </button>
        ) : null}
      </div>
      {isPending && canManage && !editEnabled ? (
        <p className="text-sm text-fg-muted">{t('expenses.editDisabled')}</p>
      ) : null}
      <ErrorNote error={validate.error} />
      {closing ? (
        <form
          noValidate
          className="flex flex-col gap-3 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            setIsChecked(true);
            if (isValid) close.mutate(reason.trim());
          }}
        >
          <p className="text-sm text-fg-muted">{t(`expenses.${closing}Help`)}</p>
          <div>
            <TextField
              label={t(`expenses.${closing}Reason`)}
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
          <ErrorNote error={close.error} />
          <div>
            <button type="submit" disabled={close.isPending} className={dangerButton}>
              {t(`expenses.${closing}`)}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** Expenses of the year (US-27, US-28): entered pending, validated one by one or all at once. */
export function ExpensesPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const refresh = useExpenseRefresh();
  const [status, setStatus] = useState<StatusChoice>('PENDING_VALIDATION');
  const [selected, setSelected] = useState<string[]>([]);
  const [shownPending, setShownPending] = useState<string[]>([]);
  const [opened, setOpened] = useState<Expense | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [page, setPage] = useState<{
    amount: string;
    currencyCode: string;
    editEnabled: boolean;
  } | null>(null);
  const isYearOpen = year !== null && year.status !== 'CLOSED';
  const canManage = isYearOpen && hasPermission(me, 'EXPENSE_MANAGE');
  const canValidate = isYearOpen && hasPermission(me, 'EXPENSE_VALIDATE');
  const validate = useMutation({
    mutationFn: (ids: string[]) => validateExpenses(ids),
    onSuccess: async () => {
      setSelected([]);
      await refresh();
    },
  });
  const toggle = (expenseId: string): void =>
    setSelected((ids) =>
      ids.includes(expenseId) ? ids.filter((id) => id !== expenseId) : [...ids, expenseId],
    );

  const columns = useMemo<DataColumn<Expense>[]>(
    () => [
      ...(canValidate
        ? [
            {
              id: 'select',
              header: t('expenses.columns.select'),
              cell: (row: Expense) =>
                row.status === 'PENDING_VALIDATION' ? (
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={selected.includes(row.expenseId)}
                    onChange={() => toggle(row.expenseId)}
                    aria-label={t('expenses.selectNamed', { description: row.description })}
                  />
                ) : null,
            },
          ]
        : []),
      {
        id: 'spentOn',
        header: t('expenses.columns.spentOn'),
        sortable: true,
        cell: (row) => (
          <span className="whitespace-nowrap">{formatDate(row.spentOn, i18n.language)}</span>
        ),
        exportValue: (row) => row.spentOn,
      },
      {
        id: 'description',
        header: t('expenses.columns.description'),
        cell: (row) => (
          <button
            type="button"
            className="text-left font-medium hover:underline"
            onClick={() => setOpened(row)}
          >
            {row.description}
          </button>
        ),
        exportValue: (row) => row.description,
      },
      {
        id: 'type',
        header: t('expenses.columns.type'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-col">
            <span>{row.typeName}</span>
            <span className="text-xs tabular-nums text-fg-muted">{row.accountCode}</span>
          </span>
        ),
        exportValue: (row) => `${row.accountCode} ${row.typeName}`,
      },
      {
        id: 'amount',
        header: t('expenses.columns.amount'),
        sortable: true,
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.amount} currencyCode={row.currencyCode} />,
        exportValue: (row) => row.amount,
      },
      {
        id: 'status',
        header: t('expenses.columns.status'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={STATUS_TONES[row.status]}>
              {t(`expenses.status.${row.status}`)}
            </StatusBadge>
            {row.receiptAttachmentId ? (
              <StatusBadge tone="info">{t('expenses.hasReceipt')}</StatusBadge>
            ) : null}
          </span>
        ),
        exportValue: (row) => t(`expenses.status.${row.status}`),
      },
      {
        id: 'agent',
        header: t('expenses.columns.agent'),
        cell: (row) => row.recordedBy,
        exportValue: (row) => row.recordedBy,
      },
      {
        id: 'actions',
        header: t('table.actions'),
        align: 'right',
        cell: (row) => (
          <RowActions>
            <RowAction
              icon={ViewIcon}
              label={t('expenses.openNamed', { name: row.description })}
              onClick={() => setOpened(row)}
            />
          </RowActions>
        ),
      },
    ],
    [t, i18n.language, canValidate, selected],
  );

  return (
    <div className="flex flex-col gap-6">
      <ExpensesHeader titleKey="expenses.title" introKey="expenses.intro" />
      {year ? (
        <>
          <ChoicePills
            label={t('expenses.filterStatus')}
            options={CHOICES.map((value) => ({
              value,
              label: value === 'ALL' ? t('expenses.all') : t(`expenses.status.${value}`),
            }))}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setSelected([]);
            }}
          />
          <ErrorNote error={validate.error} />
          <DataTable
            title={t('expenses.listTitle', { year: year.label })}
            queryKey={[...EXPENSES_KEY, year.schoolYearId, status]}
            fetchPage={async (query) => {
              const result = await fetchExpenses(
                { yearId: year.schoolYearId, ...(status === 'ALL' ? {} : { status }) },
                query,
              );
              if (!query.exportFormat) {
                setPage({
                  amount: result.totalAmount,
                  currencyCode: result.currencyCode,
                  editEnabled: result.editEnabled,
                });
                setShownPending(
                  result.items
                    .filter((item) => item.status === 'PENDING_VALIDATION')
                    .map((item) => item.expenseId),
                );
              }
              return result;
            }}
            columns={columns}
            rowId={(row) => row.expenseId}
            searchPlaceholder={t('expenses.search')}
            emptyTitle={t('expenses.none')}
            emptyHelp={status === 'PENDING_VALIDATION' ? t('expenses.nonePending') : undefined}
            filters={
              page ? (
                <p className="text-sm text-fg-muted">
                  {t('expenses.sum')}{' '}
                  <MoneyAmount
                    amount={page.amount}
                    currencyCode={page.currencyCode}
                    className="font-semibold text-fg"
                  />
                </p>
              ) : null
            }
            actions={
              <>
                {canValidate && selected.length > 0 ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={validate.isPending}
                    onClick={() => validate.mutate(selected)}
                  >
                    {t('expenses.validateSelected', { count: selected.length })}
                  </button>
                ) : null}
                {canValidate && selected.length === 0 && shownPending.length > 1 ? (
                  <button
                    type="button"
                    className={ghostButton}
                    disabled={validate.isPending}
                    onClick={() => validate.mutate(shownPending)}
                  >
                    {t('expenses.validateShown', { count: shownPending.length })}
                  </button>
                ) : null}
                {canManage ? (
                  <button type="button" className="btn" onClick={() => setIsAdding(true)}>
                    {t('expenses.add')}
                  </button>
                ) : null}
              </>
            }
          />
        </>
      ) : (
        <div className="card">
          <EmptyState title={t('quickPayment.noOpenYear')} />
        </div>
      )}
      {isAdding && year ? (
        <Modal title={t('expenses.add')} onClose={() => setIsAdding(false)}>
          <ExpenseForm
            yearId={year.schoolYearId}
            onSaved={async () => {
              setIsAdding(false);
              setStatus('PENDING_VALIDATION');
              await refresh();
            }}
          />
        </Modal>
      ) : null}
      {opened ? (
        <Modal title={t('expenses.detailTitle')} onClose={() => setOpened(null)}>
          <ExpenseDialog
            expense={opened}
            isYearOpen={isYearOpen}
            editEnabled={page?.editEnabled ?? false}
            onChange={setOpened}
          />
        </Modal>
      ) : null}
    </div>
  );
}
