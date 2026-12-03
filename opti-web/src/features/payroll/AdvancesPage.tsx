import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { ReverseIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { parseAmount } from '../../lib/money';
import { dangerButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import { CASH_KEY, PAYMENT_METHODS, type PaymentMethod } from '../payments/payments-api';
import { useActiveYear } from '../structure/structure-api';
import {
  type AdvanceStatus,
  cancelAdvance,
  fetchAdvances,
  grantAdvance,
  PAYROLL_KEY,
  type SalaryAdvance,
  usePayroll,
} from './payroll-api';
import { PayrollHeader } from './PayrollTabs';

const TONES: Record<AdvanceStatus, StatusTone> = {
  GRANTED: 'warning',
  DEDUCTED: 'success',
  CANCELLED: 'neutral',
};
const monthLabel = (month: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
    new Date(`${month}-01`),
  );

function useAdvanceRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all(
      [PAYROLL_KEY, CASH_KEY, ['dashboard']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
}

/** A salary advance handed to a person, taken back from the pay of the chosen month. */
function AdvanceForm({ yearId, onDone }: { yearId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const refresh = useAdvanceRefresh();
  const [month, setMonth] = useState(() => isoDay(new Date()).slice(0, 7));
  const [staffId, setStaffId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [isChecked, setIsChecked] = useState(false);
  const payroll = usePayroll(month, null);
  const parsed = parseAmount(amount);
  const errors = {
    staff: staffId ? undefined : t('payroll.advances.staffRequired'),
    amount: parsed && Number(parsed) > 0 ? undefined : t('validation.amount'),
  };
  const isValid = !errors.staff && !errors.amount && /^\d{4}-\d{2}$/.test(month);
  const save = useMutation({
    mutationFn: () =>
      grantAdvance({
        yearId,
        staffMemberId: staffId ?? '',
        amount: parsed ?? '',
        payrollMonth: month,
        reason: reason.trim() || null,
        method,
      }),
    onSuccess: async () => {
      await refresh();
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
        if (isValid) save.mutate();
      }}
    >
      <TextField
        label={t('payroll.advances.month')}
        required
        type="month"
        value={month}
        onChange={(event) => {
          setMonth(event.target.value);
          setStaffId(null);
        }}
        help={t('payroll.advances.monthHelp')}
      />
      <SearchableSelect
        label={t('payroll.advances.staff')}
        required
        options={(payroll.data?.lines ?? [])
          .filter((line) => !line.payment && line.baseSalary)
          .map((line) => ({
            value: line.staffMemberId,
            label: line.fullName,
            hint: `${line.staffNumber} · ${line.jobTitle}`,
          }))}
        value={staffId}
        onChange={setStaffId}
        error={isChecked ? errors.staff : undefined}
      />
      <p className="text-xs text-fg-muted">{t('payroll.advances.staffHelp')}</p>
      <div>
        <TextField
          label={t('payroll.advances.amount')}
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          aria-invalid={isChecked && errors.amount ? true : undefined}
        />
        {isChecked && errors.amount ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {errors.amount}
          </p>
        ) : null}
      </div>
      <TextField
        label={t('payroll.advances.reason')}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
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
      <ErrorNote error={payroll.error ?? save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('payroll.advances.save')}
        </button>
      </div>
    </form>
  );
}

/** Cancels an advance not yet taken back, with its reason. */
function CancelAdvanceForm({ advance, onDone }: { advance: SalaryAdvance; onDone: () => void }) {
  const { t } = useTranslation();
  const refresh = useAdvanceRefresh();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isValid = reason.trim().length >= 3;
  const cancel = useMutation({
    mutationFn: () => cancelAdvance(advance.salaryAdvanceId, reason.trim()),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (isValid) cancel.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {t('payroll.advances.cancelHelp', { name: advance.fullName })}
      </p>
      <div>
        <TextField
          label={t('payroll.advances.cancelReason')}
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
      <ErrorNote error={cancel.error} />
      <div>
        <button type="submit" className={dangerButton} disabled={cancel.isPending}>
          {t('payroll.advances.cancel')}
        </button>
      </div>
    </form>
  );
}

/** Salary advances (US-33): handed out of the cash, taken back by the pay of their month. */
export function AdvancesPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const [status, setStatus] = useState<AdvanceStatus | 'ALL'>('GRANTED');
  const [isAdding, setIsAdding] = useState(false);
  const [cancelling, setCancelling] = useState<SalaryAdvance | null>(null);
  const isYearOpen = year !== null && year.status !== 'CLOSED';
  const canManage = isYearOpen && hasPermission(me, 'PAYROLL_MANAGE');
  const columns = useMemo<DataColumn<SalaryAdvance>[]>(
    () => [
      {
        id: 'grantedOn',
        header: t('payroll.advances.columns.grantedOn'),
        cell: (row) => (
          <span className="whitespace-nowrap">{formatDate(row.grantedOn, i18n.language)}</span>
        ),
        exportValue: (row) => row.grantedOn,
      },
      {
        id: 'person',
        header: t('payroll.columns.person'),
        cell: (row) => (
          <span className="flex flex-col">
            <span className="font-medium">{row.fullName}</span>
            <span className="text-xs tabular-nums text-fg-muted">{row.staffNumber}</span>
          </span>
        ),
        exportValue: (row) => `${row.staffNumber} ${row.fullName}`,
      },
      {
        id: 'amount',
        header: t('payroll.advances.amount'),
        align: 'right',
        cell: (row) => <MoneyAmount amount={row.amount} currencyCode={row.currencyCode} />,
        exportValue: (row) => row.amount,
      },
      {
        id: 'month',
        header: t('payroll.advances.columns.month'),
        cell: (row) => monthLabel(row.payrollMonth, i18n.language),
        exportValue: (row) => row.payrollMonth,
      },
      {
        id: 'reason',
        header: t('payroll.advances.reason'),
        cell: (row) => row.closeReason ?? row.reason ?? '-',
        exportValue: (row) => row.closeReason ?? row.reason ?? '',
      },
      {
        id: 'status',
        header: t('payroll.columns.state'),
        cell: (row) => (
          <StatusBadge tone={TONES[row.status]}>
            {t(`payroll.advances.status.${row.status}`)}
          </StatusBadge>
        ),
        exportValue: (row) => t(`payroll.advances.status.${row.status}`),
      },
      ...(canManage
        ? [
            {
              id: 'actions',
              header: t('table.actions'),
              align: 'right' as const,
              cell: (row: SalaryAdvance) => (
                <RowActions>
                  {row.status === 'GRANTED' ? (
                    <RowAction
                      icon={ReverseIcon}
                      label={t('payroll.advances.cancelNamed', { name: row.fullName })}
                      tone="danger"
                      onClick={() => setCancelling(row)}
                    />
                  ) : null}
                </RowActions>
              ),
            },
          ]
        : []),
    ],
    [t, i18n.language, canManage],
  );
  return (
    <div className="flex flex-col gap-6">
      <PayrollHeader titleKey="payroll.advances.title" introKey="payroll.advances.intro" />
      <ChoicePills
        label={t('payroll.advances.filterStatus')}
        options={(['GRANTED', 'DEDUCTED', 'CANCELLED', 'ALL'] as const).map((value) => ({
          value,
          label:
            value === 'ALL' ? t('payroll.advances.all') : t(`payroll.advances.status.${value}`),
        }))}
        value={status}
        onChange={setStatus}
      />
      <DataTable
        title={t('payroll.advances.listTitle')}
        queryKey={[...PAYROLL_KEY, 'advances', status]}
        fetchPage={(query) =>
          fetchAdvances({
            ...(status === 'ALL' ? {} : { status }),
            page: query.exportFormat ? 1 : query.page,
            pageSize: query.exportFormat ? 100 : query.pageSize,
          })
        }
        columns={columns}
        rowId={(row) => row.salaryAdvanceId}
        emptyTitle={t('payroll.advances.none')}
        actions={
          canManage ? (
            <button type="button" className="btn" onClick={() => setIsAdding(true)}>
              {t('payroll.advances.add')}
            </button>
          ) : null
        }
      />
      {isAdding && year ? (
        <Modal title={t('payroll.advances.add')} onClose={() => setIsAdding(false)}>
          <AdvanceForm yearId={year.schoolYearId} onDone={() => setIsAdding(false)} />
        </Modal>
      ) : null}
      {cancelling ? (
        <Modal title={t('payroll.advances.cancel')} onClose={() => setCancelling(null)}>
          <CancelAdvanceForm advance={cancelling} onDone={() => setCancelling(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
