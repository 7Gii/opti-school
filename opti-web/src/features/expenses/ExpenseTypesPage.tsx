import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon, RestoreIcon } from '../../icons';
import { hasPermission, useSession } from '../auth/session';
import {
  createExpenseType,
  EXPENSE_TYPES_KEY,
  updateExpenseType,
  useExpenseTypes,
} from './expenses-api';
import { ExpensesHeader } from './ExpensesTabs';

/** Expense types of the school under their account of the chart of accounts (US-27). */
export function ExpenseTypesPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const queryClient = useQueryClient();
  const types = useExpenseTypes();
  const canManage = hasPermission(me, 'EXPENSE_MANAGE');
  const [accountCode, setAccountCode] = useState('');
  const [name, setName] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: EXPENSE_TYPES_KEY });
  const add = useMutation({
    mutationFn: () => createExpenseType({ accountCode: accountCode.trim(), name: name.trim() }),
    onSuccess: async () => {
      setAccountCode('');
      setName('');
      setIsChecked(false);
      await refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (type: { expenseTypeId: string; isActive: boolean }) =>
      updateExpenseType(type.expenseTypeId, { isActive: !type.isActive }),
    onSuccess: refresh,
  });
  const isCodeValid = /^[0-9]{2,12}$/.test(accountCode.trim());
  const isValid = isCodeValid && name.trim().length > 0;
  return (
    <div className="flex flex-col gap-6">
      <ExpensesHeader titleKey="expenses.types.title" introKey="expenses.types.intro" />
      {canManage ? (
        <form
          noValidate
          className="card flex flex-col gap-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setIsChecked(true);
            if (isValid) add.mutate();
          }}
        >
          <h2 className="text-lg font-semibold">{t('expenses.types.add')}</h2>
          <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
            <TextField
              label={t('expenses.types.accountCode')}
              required
              inputMode="numeric"
              maxLength={12}
              value={accountCode}
              onChange={(event) => setAccountCode(event.target.value)}
              aria-invalid={isChecked && !isCodeValid ? true : undefined}
              help={t('expenses.types.accountCodeHelp')}
            />
            <TextField
              label={t('expenses.types.name')}
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={isChecked && !name.trim() ? true : undefined}
            />
          </div>
          {isChecked && !isValid ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {t('expenses.types.invalid')}
            </p>
          ) : null}
          <ErrorNote error={add.error} />
          <div>
            <button type="submit" className="btn" disabled={add.isPending}>
              {t('expenses.types.save')}
            </button>
          </div>
        </form>
      ) : null}
      <ErrorNote error={types.error ?? toggle.error} />
      <section className="card px-4 py-2">
        {types.data?.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {types.data.map((type) => (
              <li
                key={type.expenseTypeId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <span className="flex flex-wrap items-baseline gap-3">
                  <span className="tabular-nums text-fg-muted">{type.accountCode}</span>
                  <span className="font-medium">{type.name}</span>
                  {type.isActive ? null : (
                    <StatusBadge tone="neutral">{t('expenses.types.inactive')}</StatusBadge>
                  )}
                </span>
                {canManage ? (
                  <RowActions>
                    <RowAction
                      icon={type.isActive ? DeactivateIcon : RestoreIcon}
                      label={t(
                        type.isActive
                          ? 'expenses.types.disableNamed'
                          : 'expenses.types.enableNamed',
                        { name: type.name },
                      )}
                      tone={type.isActive ? 'danger' : 'default'}
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(type)}
                    />
                  </RowActions>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={t('expenses.types.none')} />
        )}
      </section>
    </div>
  );
}
