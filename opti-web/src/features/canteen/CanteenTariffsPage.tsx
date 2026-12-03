import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { MoneyAmount } from '../../components/MoneyAmount';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon, EditIcon, RemoveIcon, RestoreIcon } from '../../icons';
import { editableAmount, parseAmount } from '../../lib/money';
import { ghostButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  type Bracket,
  CANTEEN_KEY,
  type CanteenCategory,
  type CanteenSettings,
  createCategory,
  setBrackets,
  setClassCategories,
  updateCategory,
  useCanteenSettings,
} from './canteen-api';
import { CanteenHeader } from './CanteenHeader';

const AMOUNTS = ['dayAmount', 'weekAmount', 'monthAmount'] as const;

function useSaveSettings(yearId: string) {
  const queryClient = useQueryClient();
  return (next: CanteenSettings) => {
    queryClient.setQueryData([...CANTEEN_KEY, 'settings', yearId], next);
  };
}

/** Name and prices of a canteen category (US-38). */
function CategoryForm({
  yearId,
  category,
  onDone,
}: {
  yearId: string;
  category: CanteenCategory | null;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const store = useSaveSettings(yearId);
  const [name, setName] = useState(category?.name ?? '');
  const [amounts, setAmounts] = useState<Record<(typeof AMOUNTS)[number], string>>({
    dayAmount: editableAmount(category?.dayAmount),
    weekAmount: editableAmount(category?.weekAmount),
    monthAmount: editableAmount(category?.monthAmount),
  });
  const [isChecked, setIsChecked] = useState(false);
  const parsed = Object.fromEntries(
    AMOUNTS.map((key) => [key, parseAmount(amounts[key])]),
  ) as Record<(typeof AMOUNTS)[number], string | null>;
  const isValid = name.trim().length >= 1 && AMOUNTS.every((key) => parsed[key] !== null);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        dayAmount: parsed.dayAmount ?? '0',
        weekAmount: parsed.weekAmount ?? '0',
        monthAmount: parsed.monthAmount ?? '0',
      };
      return category
        ? updateCategory(category.canteenCategoryId, body)
        : createCategory(yearId, body);
    },
    onSuccess: (next) => {
      store(next);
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
        required
        label={t('canteen.tariffs.name')}
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-invalid={isChecked && !name.trim() ? true : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {AMOUNTS.map((key) => (
          <TextField
            key={key}
            required
            label={t(`canteen.tariffs.${key}`)}
            inputMode="decimal"
            value={amounts[key]}
            onChange={(event) =>
              setAmounts((current) => ({ ...current, [key]: event.target.value }))
            }
            aria-invalid={isChecked && parsed[key] === null ? true : undefined}
          />
        ))}
      </div>
      {isChecked && !isValid ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('canteen.tariffs.invalid')}
        </p>
      ) : null}
      <p className="text-sm text-fg-muted">{t('canteen.tariffs.priceHelp')}</p>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Category of each class: the price its students pay at the canteen (US-38). */
function ClassesForm({ settings, canManage }: { settings: CanteenSettings; canManage: boolean }) {
  const { t } = useTranslation();
  const store = useSaveSettings(settings.schoolYearId);
  const [chosen, setChosen] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(settings.classes.map((row) => [row.classId, row.canteenCategoryId])),
  );
  const changed = settings.classes.filter((row) => chosen[row.classId] !== row.canteenCategoryId);
  const save = useMutation({
    mutationFn: () =>
      setClassCategories(
        settings.schoolYearId,
        changed.map((row) => ({
          classId: row.classId,
          canteenCategoryId: chosen[row.classId] ?? null,
        })),
      ),
    onSuccess: store,
  });
  const options = settings.categories
    .filter((category) => category.isActive)
    .map((category) => ({ value: category.canteenCategoryId, label: category.name }));
  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5">
      <h2 className="font-display text-lg font-semibold">{t('canteen.tariffs.classesTitle')}</h2>
      {settings.classes.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {settings.classes.map((row) => (
            <li key={row.classId}>
              <SearchableSelect
                label={row.className}
                options={options}
                value={chosen[row.classId] ?? null}
                onChange={(value) => setChosen((current) => ({ ...current, [row.classId]: value }))}
                placeholder={t('canteen.tariffs.noCanteen')}
                clearLabel={t('canteen.tariffs.noCanteen')}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">{t('canteen.tariffs.noClass')}</p>
      )}
      {canManage ? (
        <>
          <ErrorNote error={save.error} />
          <div>
            <button
              type="button"
              className="btn"
              disabled={save.isPending || changed.length === 0}
              onClick={() => save.mutate()}
            >
              {t('canteen.tariffs.saveClasses')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/** The single daycare schedule: picked up before this time, this amount (US-38). */
function BracketsForm({ settings, canManage }: { settings: CanteenSettings; canManage: boolean }) {
  const { t } = useTranslation();
  const store = useSaveSettings(settings.schoolYearId);
  const [rows, setRows] = useState(() =>
    settings.brackets.map((bracket) => ({ ...bracket, amount: editableAmount(bracket.amount) })),
  );
  const [isChecked, setIsChecked] = useState(false);
  const parsed: (Bracket | null)[] = rows.map((row) => {
    const amount = parseAmount(row.amount);
    return /^\d{2}:\d{2}$/.test(row.pickedUpBefore) && amount !== null
      ? { pickedUpBefore: row.pickedUpBefore, amount }
      : null;
  });
  const isValid =
    parsed.every((row) => row !== null) &&
    new Set(rows.map((row) => row.pickedUpBefore)).size === rows.length;
  const save = useMutation({
    mutationFn: () =>
      setBrackets(
        settings.schoolYearId,
        parsed.filter((row): row is Bracket => row !== null),
      ),
    onSuccess: store,
  });
  const input =
    'rounded-xl border-[1.5px] border-input-border bg-surface px-2.5 py-1.5 text-sm text-fg disabled:opacity-50';
  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5">
      <div>
        <h2 className="font-display text-lg font-semibold">{t('canteen.tariffs.bracketsTitle')}</h2>
        <p className="text-sm text-fg-muted">{t('canteen.tariffs.bracketsHelp')}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{t('canteen.tariffs.before')}</span>
            <input
              type="time"
              required
              className={`w-28 ${input}`}
              aria-label={t('canteen.tariffs.bracketTime', { rank: index + 1 })}
              disabled={!canManage}
              value={row.pickedUpBefore}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, at) =>
                    at === index ? { ...item, pickedUpBefore: event.target.value } : item,
                  ),
                )
              }
            />
            <input
              inputMode="decimal"
              required
              className={`w-36 ${input}`}
              aria-label={t('canteen.tariffs.bracketAmount', { rank: index + 1 })}
              disabled={!canManage}
              value={row.amount}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, at) =>
                    at === index ? { ...item, amount: event.target.value } : item,
                  ),
                )
              }
            />
            <span className="text-fg-muted">{settings.currencyCode}</span>
            {canManage ? (
              <RowActions>
                <RowAction
                  icon={RemoveIcon}
                  label={t('canteen.tariffs.removeBracket')}
                  tone="danger"
                  onClick={() => setRows((current) => current.filter((_, at) => at !== index))}
                />
              </RowActions>
            ) : null}
          </li>
        ))}
      </ul>
      {isChecked && !isValid ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {t('canteen.tariffs.bracketsInvalid')}
        </p>
      ) : null}
      {canManage ? (
        <>
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={ghostButton}
              onClick={() => setRows((current) => [...current, { pickedUpBefore: '', amount: '' }])}
            >
              {t('canteen.tariffs.addBracket')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={save.isPending}
              onClick={() => {
                setIsChecked(true);
                if (isValid) save.mutate();
              }}
            >
              {t('canteen.tariffs.saveBrackets')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Tariffs of the canteen and the daycare of the year (US-38). */
export function CanteenTariffsPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const settings = useCanteenSettings(year?.schoolYearId ?? null);
  const [editing, setEditing] = useState<CanteenCategory | 'new' | null>(null);
  const canManage = hasPermission(me, 'CANTEEN_MANAGE') && year?.status !== 'CLOSED';
  const data = settings.data;
  return (
    <div className="flex flex-col gap-6">
      <CanteenHeader titleKey="canteen.tariffs.title" introKey="canteen.tariffs.intro" />
      {settings.error ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : null}
      {data ? (
        <>
          <section className="card flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">
                {t('canteen.tariffs.categoriesTitle')}
              </h2>
              {canManage ? (
                <button type="button" className="btn" onClick={() => setEditing('new')}>
                  {t('canteen.tariffs.add')}
                </button>
              ) : null}
            </div>
            {data.categories.length ? (
              <ul className="divide-y divide-border">
                {data.categories.map((category) => (
                  <li
                    key={category.canteenCategoryId}
                    className="flex flex-wrap items-center gap-3 py-3"
                  >
                    <span className="flex min-w-40 flex-1 flex-col">
                      <span className="font-medium">{category.name}</span>
                      <span className="text-xs text-fg-muted">
                        {t('canteen.tariffs.classCount', { classes: category.classCount })}
                      </span>
                    </span>
                    {AMOUNTS.map((key) => (
                      <span key={key} className="flex flex-col text-sm">
                        <span className="text-xs text-fg-muted">{t(`canteen.tariffs.${key}`)}</span>
                        <MoneyAmount amount={category[key]} currencyCode={data.currencyCode} />
                      </span>
                    ))}
                    {category.isActive ? null : (
                      <StatusBadge tone="neutral">{t('canteen.tariffs.inactive')}</StatusBadge>
                    )}
                    {canManage ? (
                      <RowActions>
                        <RowAction
                          icon={EditIcon}
                          label={t('canteen.tariffs.editNamed', { name: category.name })}
                          onClick={() => setEditing(category)}
                        />
                        <RowAction
                          icon={category.isActive ? DeactivateIcon : RestoreIcon}
                          label={t(
                            category.isActive
                              ? 'canteen.tariffs.switchOff'
                              : 'canteen.tariffs.switchOn',
                          )}
                          tone={category.isActive ? 'danger' : 'default'}
                          onClick={() =>
                            void updateCategory(category.canteenCategoryId, {
                              isActive: !category.isActive,
                            }).then(() => settings.refetch())
                          }
                        />
                      </RowActions>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t('canteen.tariffs.none')}>
                {t('canteen.tariffs.noneHelp')}
              </EmptyState>
            )}
          </section>
          <ClassesForm
            key={`classes:${String(settings.dataUpdatedAt)}`}
            settings={data}
            canManage={canManage}
          />
          <BracketsForm
            key={`brackets:${String(settings.dataUpdatedAt)}`}
            settings={data}
            canManage={canManage}
          />
        </>
      ) : null}
      {editing && year ? (
        <Modal
          title={t(editing === 'new' ? 'canteen.tariffs.addTitle' : 'canteen.tariffs.editTitle')}
          onClose={() => setEditing(null)}
        >
          <CategoryForm
            yearId={year.schoolYearId}
            category={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
          />
        </Modal>
      ) : null}
    </div>
  );
}
