import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { type DataColumn, DataTable } from '../../components/DataTable';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { StatusBadge } from '../../components/StatusBadge';
import { ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { openFile } from '../academics/academics-api';
import { dangerButton, ghostButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { uploadFile } from '../expenses/expenses-api';
import {
  fetchStaff,
  STAFF_KEY,
  type StaffKind,
  type StaffMember,
  updateStaffMember,
  useStaffSheet,
} from './staff-api';
import { StaffForm } from './StaffForm';

type KindChoice = StaffKind | 'ALL';
const KIND_CHOICES: KindChoice[] = ['ALL', 'EMPLOYEE', 'TEACHER'];

/** Sheet of a staff member: what the school knows, its documents, and its correction. */
function StaffSheetDialog({ staffMemberId }: { staffMemberId: string }) {
  const { t, i18n } = useTranslation();
  const fileId = useId();
  const me = useSession((state) => state.me);
  const queryClient = useQueryClient();
  const sheet = useStaffSheet(staffMemberId);
  const [isEditing, setIsEditing] = useState(false);
  const canManage = hasPermission(me, 'STAFF_MANAGE');
  const refresh = () => queryClient.invalidateQueries({ queryKey: STAFF_KEY });
  const upload = useMutation({
    mutationFn: (file: File) => uploadFile('staff', 'staff_member', staffMemberId, file),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (isActive: boolean) => updateStaffMember(staffMemberId, { isActive }),
    onSuccess: refresh,
  });
  const member = sheet.data;
  if (!member) return <ErrorNote error={sheet.error} />;
  if (isEditing)
    return (
      <StaffForm
        member={member}
        onSaved={async () => {
          setIsEditing(false);
          await refresh();
        }}
      />
    );
  const facts: [string, string | null][] = [
    [t('staff.form.jobTitle'), member.jobTitle],
    [t('staff.form.kind'), t(`staff.kinds.${member.kind}`)],
    [t('staff.form.section'), member.sectionCode ? t(`sections.${member.sectionCode}`) : null],
    [t('staff.form.group'), t(`staff.groups.${member.payrollGroup}`)],
    [t('staff.form.gender'), t(`staff.genders.${member.gender}`)],
    [t('staff.form.phone'), member.phone],
    [t('staff.form.email'), member.email],
    [t('staff.form.neighborhood'), member.neighborhood],
    [t('staff.form.hiredOn'), formatDate(member.hiredOn, i18n.language)],
    [t('staff.form.account'), member.userId ? t('staff.accountLinked') : t('staff.accountNone')],
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">
            {member.firstName} {member.lastName}
          </p>
          <p className="text-sm tabular-nums text-fg-muted">{member.staffNumber}</p>
        </div>
        <StatusBadge tone={member.isActive ? 'success' : 'neutral'}>
          {t(member.isActive ? 'staff.active' : 'staff.inactive')}
        </StatusBadge>
      </div>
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
      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <h3 className="font-semibold">{t('staff.documents.title')}</h3>
        {member.documents.length ? (
          <ul className="flex flex-col gap-1.5">
            {member.documents.map((file) => (
              <li key={file.attachmentId}>
                <button
                  type="button"
                  className="text-left text-sm font-medium underline-offset-2 hover:underline"
                  onClick={() => void openFile(file.attachmentId)}
                >
                  {file.originalName}
                </button>
                <span className="ml-2 text-xs text-fg-muted">
                  {formatDate(file.createdAt, i18n.language)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">{t('staff.documents.none')}</p>
        )}
        {canManage ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={fileId} className="text-sm font-medium">
              {t('staff.documents.add')}
            </label>
            <input
              id={fileId}
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              className="text-sm"
              disabled={upload.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = '';
              }}
            />
          </div>
        ) : null}
        <ErrorNote error={upload.error} />
      </section>
      {canManage ? (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <button type="button" className={ghostButton} onClick={() => setIsEditing(true)}>
            {t('staff.edit')}
          </button>
          <button
            type="button"
            className={member.isActive ? dangerButton : ghostButton}
            disabled={toggle.isPending}
            onClick={() => toggle.mutate(!member.isActive)}
          >
            {t(member.isActive ? 'staff.switchOff' : 'staff.switchOn')}
          </button>
        </div>
      ) : null}
      <ErrorNote error={toggle.error} />
    </div>
  );
}

/** Staff of the school (US-30): employees and teachers, each under its PRS number. */
export function StaffPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<KindChoice>('ALL');
  const [opened, setOpened] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const canManage = hasPermission(me, 'STAFF_MANAGE');
  const columns = useMemo<DataColumn<StaffMember>[]>(
    () => [
      {
        id: 'staffNumber',
        header: t('staff.columns.staffNumber'),
        sortable: true,
        cell: (row) => <span className="whitespace-nowrap tabular-nums">{row.staffNumber}</span>,
        exportValue: (row) => row.staffNumber,
      },
      {
        id: 'name',
        header: t('staff.columns.name'),
        sortable: true,
        cell: (row) => (
          <button
            type="button"
            className="text-left font-medium hover:underline"
            onClick={() => setOpened(row.staffMemberId)}
          >
            {row.lastName} {row.firstName}
          </button>
        ),
        exportValue: (row) => `${row.lastName} ${row.firstName}`,
      },
      {
        id: 'jobTitle',
        header: t('staff.columns.jobTitle'),
        sortable: true,
        cell: (row) => row.jobTitle,
        exportValue: (row) => row.jobTitle,
      },
      {
        id: 'kind',
        header: t('staff.columns.kind'),
        sortable: true,
        cell: (row) => (
          <span className="flex flex-col">
            <span>{t(`staff.kinds.${row.kind}`)}</span>
            {row.sectionCode ? (
              <span className="text-xs text-fg-muted">{t(`sections.${row.sectionCode}`)}</span>
            ) : null}
          </span>
        ),
        exportValue: (row) => t(`staff.kinds.${row.kind}`),
      },
      {
        id: 'phone',
        header: t('staff.columns.phone'),
        cell: (row) => <span className="whitespace-nowrap tabular-nums">{row.phone}</span>,
        exportValue: (row) => row.phone,
      },
      {
        id: 'status',
        header: t('staff.columns.status'),
        cell: (row) => (
          <StatusBadge tone={row.isActive ? 'success' : 'neutral'}>
            {t(row.isActive ? 'staff.active' : 'staff.inactive')}
          </StatusBadge>
        ),
        exportValue: (row) => t(row.isActive ? 'staff.active' : 'staff.inactive'),
      },
      {
        id: 'actions',
        header: t('table.actions'),
        align: 'right',
        cell: (row) => (
          <RowActions>
            <RowAction
              icon={ViewIcon}
              label={t('staff.openNamed', { name: `${row.lastName} ${row.firstName}` })}
              onClick={() => setOpened(row.staffMemberId)}
            />
          </RowActions>
        ),
      },
    ],
    [t],
  );
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('staff.title')}</span>
        </h1>
        <p className="text-fg-muted">{t('staff.intro')}</p>
      </header>
      <ChoicePills
        label={t('staff.filterKind')}
        options={KIND_CHOICES.map((value) => ({
          value,
          label: value === 'ALL' ? t('staff.all') : t(`staff.kinds.${value}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      <DataTable
        title={t('staff.listTitle')}
        queryKey={[...STAFF_KEY, 'list', kind]}
        fetchPage={(query) => fetchStaff(kind === 'ALL' ? {} : { kind }, query)}
        columns={columns}
        rowId={(row) => row.staffMemberId}
        searchPlaceholder={t('staff.search')}
        emptyTitle={t('staff.none')}
        emptyHelp={t('staff.noneHelp')}
        actions={
          canManage ? (
            <button type="button" className="btn" onClick={() => setIsAdding(true)}>
              {t('staff.add')}
            </button>
          ) : null
        }
      />
      {isAdding ? (
        <Modal title={t('staff.add')} onClose={() => setIsAdding(false)}>
          <StaffForm
            onSaved={async () => {
              setIsAdding(false);
              await queryClient.invalidateQueries({ queryKey: STAFF_KEY });
            }}
          />
        </Modal>
      ) : null}
      {opened ? (
        <Modal title={t('staff.sheetTitle')} onClose={() => setOpened(null)}>
          <StaffSheetDialog staffMemberId={opened} />
        </Modal>
      ) : null}
    </div>
  );
}
