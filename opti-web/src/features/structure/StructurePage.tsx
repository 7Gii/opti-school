import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { AddIcon, CopyIcon, DeactivateIcon, EditIcon } from '../../icons';
import { authedRequest, hasPermission, useSession } from '../auth/session';
import { ClassCopyForm } from './ClassCopyForm';
import { ClassDuplicateForm } from './ClassDuplicateForm';
import { ClassForm } from './ClassForm';
import { LevelsCard } from './LevelsCard';
import {
  CLASSES_KEY,
  fetchClasses,
  previousYear,
  type SchoolClass,
  useActiveYear,
  useSections,
  useYears,
  YEARS_KEY,
} from './structure-api';
import { YearsCard } from './YearsCard';

/**
 * Classes of the school year chosen in the top bar, for every account; whoever manages the
 * settings also sets the years, the sections and the levels here (US-02).
 */
export function StructurePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const canManage = hasPermission(me, 'SCHOOL_SETTINGS_MANAGE');
  const years = useYears();
  const year = useActiveYear();
  const sections = useSections();
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SchoolClass | 'new' | null>(null);
  const [isCopying, setIsCopying] = useState(false);
  const [duplicating, setDuplicating] = useState<SchoolClass | null>(null);
  const isWritable = canManage && year !== null && year.status !== 'CLOSED';
  // The classes of the year before can be copied into a year still writable.
  const source = isWritable && year && years.data ? previousYear(years.data, year) : null;

  const withdraw = useMutation({
    mutationFn: (classId: string) =>
      authedRequest<SchoolClass>(`/api/v1/classes/${classId}`, {
        method: 'PATCH',
        body: { isActive: false },
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
        queryClient.invalidateQueries({ queryKey: YEARS_KEY }),
      ]),
  });

  const columns = useMemo<DataColumn<SchoolClass>[]>(
    () => [
      {
        id: 'name',
        header: t('classes.columns.name'),
        sortable: true,
        cell: (row) => <span className="font-medium">{row.name}</span>,
        exportValue: (row) => row.name,
      },
      {
        id: 'level',
        header: t('classes.columns.level'),
        sortable: true,
        cell: (row) => row.levelName,
        exportValue: (row) => row.levelName,
      },
      {
        id: 'section',
        header: t('classes.columns.section'),
        sortable: true,
        cell: (row) => t(`sections.${row.sectionCode}`),
        exportValue: (row) => t(`sections.${row.sectionCode}`),
      },
      {
        id: 'capacity',
        header: t('classes.columns.capacity'),
        sortable: true,
        align: 'right',
        cell: (row) =>
          row.capacity ?? <span className="text-fg-muted">{t('classes.noCapacity')}</span>,
        exportValue: (row) => row.capacity,
      },
      ...(isWritable
        ? [
            {
              id: 'actions',
              header: t('table.actions'),
              align: 'right' as const,
              cell: (row: SchoolClass) => (
                <RowActions>
                  <RowAction
                    icon={EditIcon}
                    label={t('classes.edit', { name: row.name })}
                    onClick={() => setEditing(row)}
                  />
                  <RowAction
                    icon={CopyIcon}
                    label={t('classes.duplicateNamed', { name: row.name })}
                    onClick={() => setDuplicating(row)}
                  />
                  <RowAction
                    icon={DeactivateIcon}
                    label={t('classes.withdrawNamed', { name: row.name })}
                    tone="danger"
                    onClick={() => withdraw.mutate(row.classId)}
                    disabled={withdraw.isPending}
                  />
                </RowActions>
              ),
            },
          ]
        : []),
    ],
    [t, isWritable, withdraw],
  );

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('classes.title')}</span>
        </h1>
        <p className="mt-2 text-fg-muted">
          {year ? t('classes.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
      </header>

      <ErrorNote error={years.error ?? withdraw.error} />
      {year ? (
        <DataTable
          title={t('classes.listTitle', { year: year.label })}
          queryKey={[...CLASSES_KEY, year.schoolYearId, sectionId]}
          fetchPage={(query) => fetchClasses(year.schoolYearId, sectionId, query)}
          columns={columns}
          rowId={(row) => row.classId}
          searchPlaceholder={t('classes.search')}
          emptyTitle={t('classes.none')}
          emptyHelp={canManage ? t('classes.noneHelp') : undefined}
          filters={
            <SearchableSelect
              label={t('classes.filterSection')}
              hideLabel
              className="w-52"
              placeholder={t('classes.allSections')}
              clearLabel={t('classes.allSections')}
              options={(sections.data ?? [])
                .filter((section) => section.isActive)
                .map((section) => ({
                  value: section.sectionId,
                  label: t(`sections.${section.code}`),
                }))}
              value={sectionId}
              onChange={setSectionId}
            />
          }
          actions={
            isWritable ? (
              <>
                {source ? (
                  <button type="button" className="btn" onClick={() => setIsCopying(true)}>
                    <CopyIcon className="size-4" aria-hidden />
                    {t('classes.copy.open', { source: source.label })}
                  </button>
                ) : null}
                <button type="button" className="btn" onClick={() => setEditing('new')}>
                  <AddIcon className="size-4" aria-hidden />
                  {t('classes.add')}
                </button>
              </>
            ) : null
          }
        />
      ) : years.data ? (
        <div className="card">
          <EmptyState title={t('years.none')}>
            {canManage ? t('years.noneHelp') : t('years.noneAsk')}
          </EmptyState>
        </div>
      ) : null}

      {canManage ? (
        <>
          <YearsCard />
          <LevelsCard />
        </>
      ) : null}

      {isCopying && year && source ? (
        <Modal
          title={t('classes.copy.title', { source: source.label, target: year.label })}
          onClose={() => setIsCopying(false)}
        >
          <ClassCopyForm
            year={year}
            onCancel={() => setIsCopying(false)}
            onDone={() => setIsCopying(false)}
          />
        </Modal>
      ) : null}

      {editing && year && sections.data ? (
        <Modal
          title={editing === 'new' ? t('classes.add') : t('classes.edit', { name: editing.name })}
          onClose={() => setEditing(null)}
        >
          <ClassForm
            yearId={year.schoolYearId}
            sections={sections.data}
            current={editing === 'new' ? undefined : editing}
            onDone={() => setEditing(null)}
          />
        </Modal>
      ) : null}

      {duplicating ? (
        <Modal
          title={t('classes.duplicate.title', { name: duplicating.name })}
          onClose={() => setDuplicating(null)}
        >
          <ClassDuplicateForm source={duplicating} onDone={() => setDuplicating(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
