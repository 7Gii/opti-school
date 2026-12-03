import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { AddIcon, CopyIcon, EditIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear, useYears } from '../structure/structure-api';
import { FeesTabs } from './FeesTabs';
import { FeeTypeForm } from './FeeTypeForm';
import {
  createFeeType,
  FEE_GRID_KEY,
  type FeeCategory,
  type FeeGrid,
  type FeeType,
  type GridClass,
  useFeeGrid,
} from './fees-api';
import { ApplyFeeForm, ClassFeesForm, CopyFeesForm } from './GridForms';

type Dialog =
  | { kind: 'type'; current?: FeeType }
  | { kind: 'class'; target: GridClass }
  | { kind: 'copy'; target: GridClass }
  | { kind: 'apply' };

const USUAL: { key: string; category: FeeCategory }[] = [
  { key: 'registration', category: 'REGISTRATION' },
  { key: 'reRegistration', category: 'RE_REGISTRATION' },
  { key: 'tuition1', category: 'TUITION' },
  { key: 'tuition2', category: 'TUITION' },
  { key: 'tuition3', category: 'TUITION' },
];

function FeeTypesCard({
  grid,
  isWritable,
  onEdit,
}: {
  grid: FeeGrid;
  isWritable: boolean;
  onEdit: (current?: FeeType) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section aria-labelledby="fee-types-title" className="card flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="fee-types-title" className="text-lg font-semibold">
            {t('fees.types.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('fees.types.help')}</p>
        </div>
        {isWritable ? (
          <button type="button" className="btn" onClick={() => onEdit()}>
            <AddIcon className="size-4" aria-hidden />
            {t('fees.types.add')}
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col">
        {grid.feeTypes.map((fee) => (
          <li
            key={fee.feeTypeId}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2.5 last:border-b-0"
          >
            <span className="font-medium">{fee.name}</span>
            <StatusBadge tone="neutral">{t(`fees.categories.${fee.category}`)}</StatusBadge>
            <span className="text-sm text-fg-muted">
              {fee.dueOn
                ? [
                    t('fees.types.dueOn', { date: formatDate(fee.dueOn, i18n.language) }),
                    fee.reminderDays ? t('fees.types.reminder', { count: fee.reminderDays }) : null,
                    fee.penaltyRate
                      ? t('fees.types.penalty', { rate: Number(fee.penaltyRate) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : t('fees.types.noDueDate')}
            </span>
            {isWritable ? (
              <span className="ml-auto">
                <RowActions>
                  <RowAction
                    icon={EditIcon}
                    label={t('fees.types.edit', { name: fee.name })}
                    onClick={() => onEdit(fee)}
                  />
                </RowActions>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function GridCard({
  grid,
  isWritable,
  open,
}: {
  grid: FeeGrid;
  isWritable: boolean;
  open: (dialog: Dialog) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="fee-grid-title" className="card flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="fee-grid-title" className="text-lg font-semibold">
            {t('fees.grid.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('fees.grid.help')}</p>
        </div>
        {isWritable && grid.classes.length > 0 ? (
          <button type="button" className="btn" onClick={() => open({ kind: 'apply' })}>
            {t('fees.grid.applyOpen')}
          </button>
        ) : null}
      </div>
      {grid.classes.length === 0 ? (
        <EmptyState title={t('fees.grid.noClass')}>{t('fees.grid.noClassHelp')}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="border-b border-border text-left text-fg-muted">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t('fees.grid.class')}
                </th>
                {grid.feeTypes.map((fee) => (
                  <th key={fee.feeTypeId} scope="col" className="px-3 py-2 text-right font-medium">
                    {fee.name}
                  </th>
                ))}
                {isWritable ? (
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    {t('table.actions')}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {grid.classes.map((line) => (
                <tr key={line.classId} className="border-b border-border last:border-b-0">
                  <th scope="row" className="py-2 pr-4 text-left font-medium">
                    {line.name}
                    <span className="block text-xs font-normal text-fg-muted">
                      {t(`sections.${line.sectionCode}`)}
                    </span>
                  </th>
                  {grid.feeTypes.map((fee) => (
                    <td key={fee.feeTypeId} className="px-3 py-2 text-right">
                      {line.amounts[fee.feeTypeId] === undefined ? (
                        <span className="text-fg-muted" aria-label={t('fees.grid.notSet')}>
                          -
                        </span>
                      ) : (
                        <MoneyAmount
                          amount={line.amounts[fee.feeTypeId] ?? '0'}
                          currencyCode={grid.currencyCode}
                        />
                      )}
                    </td>
                  ))}
                  {isWritable ? (
                    <td className="py-2 pl-3">
                      <RowActions>
                        <RowAction
                          icon={EditIcon}
                          label={t('fees.grid.edit', { name: line.name })}
                          onClick={() => open({ kind: 'class', target: line })}
                        />
                        <RowAction
                          icon={CopyIcon}
                          label={t('fees.grid.copy', { name: line.name })}
                          onClick={() => open({ kind: 'copy', target: line })}
                        />
                      </RowActions>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Fee types of the school year and the amount each class owes for them (US-15, US-16). */
export function FeesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const years = useYears();
  const year = useActiveYear();
  const grid = useFeeGrid(year?.schoolYearId ?? null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const isWritable = hasPermission(me, 'FEE_MANAGE') && year !== null && year.status !== 'CLOSED';
  const close = (): void => setDialog(null);

  // The usual fee types of a school, created in one go and renamed at will afterwards.
  const addUsual = useMutation({
    mutationFn: async (yearId: string) => {
      for (const usual of USUAL)
        await createFeeType(yearId, {
          name: t(`fees.usual.${usual.key}`),
          category: usual.category,
          dueOn: null,
          reminderDays: null,
          penaltyRate: null,
        });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: FEE_GRID_KEY }),
  });

  const title =
    dialog?.kind === 'type'
      ? dialog.current
        ? t('fees.types.edit', { name: dialog.current.name })
        : t('fees.types.add')
      : dialog?.kind === 'class'
        ? t('fees.grid.edit', { name: dialog.target.name })
        : dialog?.kind === 'copy'
          ? t('fees.grid.copy', { name: dialog.target.name })
          : t('fees.grid.applyOpen');

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('fees.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('fees.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <FeesTabs />
      </header>
      <ErrorNote error={years.error ?? grid.error ?? addUsual.error} />

      {!year && years.data ? (
        <div className="card">
          <EmptyState title={t('years.none')}>{t('years.noneAsk')}</EmptyState>
        </div>
      ) : null}

      {year && grid.data && grid.data.feeTypes.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 pb-6">
          <EmptyState title={t('fees.types.none')}>
            {isWritable ? t('fees.types.noneHelp') : t('fees.types.noneAsk')}
          </EmptyState>
          {isWritable ? (
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className="btn"
                disabled={addUsual.isPending}
                onClick={() => addUsual.mutate(year.schoolYearId)}
              >
                {t('fees.types.addUsual')}
              </button>
              <button
                type="button"
                className="rounded-full border-[1.5px] border-input-border px-4 py-2 text-sm font-medium hover:bg-surface-2"
                onClick={() => setDialog({ kind: 'type' })}
              >
                {t('fees.types.add')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {year && grid.data && grid.data.feeTypes.length > 0 ? (
        <>
          <GridCard grid={grid.data} isWritable={isWritable} open={setDialog} />
          <FeeTypesCard
            grid={grid.data}
            isWritable={isWritable}
            onEdit={(current) => setDialog({ kind: 'type', current })}
          />
        </>
      ) : null}

      {dialog && year && grid.data ? (
        <Modal title={title} onClose={close}>
          {dialog.kind === 'type' ? (
            <FeeTypeForm yearId={year.schoolYearId} current={dialog.current} onDone={close} />
          ) : dialog.kind === 'class' ? (
            <ClassFeesForm grid={grid.data} target={dialog.target} onDone={close} />
          ) : dialog.kind === 'copy' ? (
            <CopyFeesForm grid={grid.data} target={dialog.target} onDone={close} />
          ) : (
            <ApplyFeeForm grid={grid.data} onDone={close} />
          )}
        </Modal>
      ) : null}
    </div>
  );
}
