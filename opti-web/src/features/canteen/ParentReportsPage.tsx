import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState, ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { dangerButton } from '../academics/shared';
import { hasPermission, useSession } from '../auth/session';
import { isoDay } from '../expenses/expenses-api';
import { type StudentListItem } from '../students/students-api';
import { StudentPicker } from '../students/StudentPicker';
import { useActiveYear } from '../structure/structure-api';
import {
  CANTEEN_KEY,
  closeReport,
  createReport,
  type ParentReport,
  REPORT_CHANNELS,
  REPORT_KINDS,
  type ReportChannel,
  type ReportKind,
  useParentReports,
} from './canteen-api';
import { CanteenHeader } from './CanteenHeader';

/** What a parent said by phone or WhatsApp (US-40). */
function ReportForm({ yearId, onDone }: { yearId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [kind, setKind] = useState<ReportKind>('CANTEEN_ABSENCE');
  const [channel, setChannel] = useState<ReportChannel>('PHONE');
  const [startsOn, setStartsOn] = useState(isoDay(new Date()));
  const [endsOn, setEndsOn] = useState('');
  const [note, setNote] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const isValid =
    student !== null &&
    note.trim().length >= 3 &&
    Boolean(startsOn) &&
    (!endsOn || endsOn >= startsOn);
  const save = useMutation({
    mutationFn: () =>
      createReport({
        yearId,
        studentId: student?.studentId ?? '',
        kind,
        channel,
        startsOn,
        endsOn: endsOn || null,
        note: note.trim(),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CANTEEN_KEY });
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
      <StudentPicker
        required
        yearId={yearId}
        value={student}
        onChange={setStudent}
        error={isChecked && !student ? t('validation.required') : undefined}
      />
      <ChoicePills
        required
        label={t('canteen.reports.kind')}
        options={REPORT_KINDS.map((value) => ({
          value,
          label: t(`canteen.reports.kinds.${value}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      <ChoicePills
        required
        label={t('canteen.reports.channel')}
        options={REPORT_CHANNELS.map((value) => ({
          value,
          label: t(`canteen.reports.channels.${value}`),
        }))}
        value={channel}
        onChange={setChannel}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          required
          label={t('canteen.reports.startsOn')}
          type="date"
          value={startsOn}
          onChange={(event) => setStartsOn(event.target.value)}
        />
        <TextField
          label={t('canteen.reports.endsOn')}
          type="date"
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
          help={t(
            kind === 'ALLERGY' ? 'canteen.reports.endsOnAllergy' : 'canteen.reports.endsOnHelp',
          )}
        />
      </div>
      <div>
        <TextField
          required
          label={t('canteen.reports.note')}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-invalid={isChecked && note.trim().length < 3 ? true : undefined}
        />
        {isChecked && note.trim().length < 3 ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.tooShort')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('canteen.reports.submit')}
        </button>
      </div>
    </form>
  );
}

function CloseForm({
  yearId,
  report,
  onDone,
}: {
  yearId: string;
  report: ParentReport;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [isChecked, setIsChecked] = useState(false);
  const close = useMutation({
    mutationFn: () => closeReport(yearId, report.parentReportId, reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CANTEEN_KEY });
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
        if (reason.trim().length >= 3) close.mutate();
      }}
    >
      <div>
        <TextField
          required
          label={t('canteen.reports.closeReason')}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-invalid={isChecked && reason.trim().length < 3 ? true : undefined}
        />
        {isChecked && reason.trim().length < 3 ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {t('validation.reason')}
          </p>
        ) : null}
      </div>
      <ErrorNote error={close.error} />
      <div>
        <button type="submit" className={dangerButton} disabled={close.isPending}>
          {t('canteen.reports.close')}
        </button>
      </div>
    </form>
  );
}

/** Reports of the parents (US-40): shown on the check-in of the days they cover. */
export function ParentReportsPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const [onlyActive, setOnlyActive] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const reports = useParentReports(
    year?.schoolYearId ?? null,
    onlyActive === 'ACTIVE' ? true : null,
  );
  const [isAdding, setIsAdding] = useState(false);
  const [closing, setClosing] = useState<ParentReport | null>(null);
  const canManage = hasPermission(me, 'CANTEEN_MANAGE') && year?.status !== 'CLOSED';
  const date = (iso: string | null) => (iso ? formatDate(iso, i18n.language) : null);
  const items = reports.data?.items ?? [];
  return (
    <div className="flex flex-col gap-6">
      <CanteenHeader titleKey="canteen.reports.title" introKey="canteen.reports.intro" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ChoicePills
          label={t('canteen.reports.show')}
          options={(['ACTIVE', 'ALL'] as const).map((value) => ({
            value,
            label: t(`canteen.reports.shows.${value}`),
          }))}
          value={onlyActive}
          onChange={setOnlyActive}
        />
        {canManage ? (
          <button type="button" className="btn" onClick={() => setIsAdding(true)}>
            {t('canteen.reports.add')}
          </button>
        ) : null}
      </div>
      {reports.error ? (
        <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
      ) : null}
      {reports.data ? (
        <section className="card">
          {items.length ? (
            <ul className="divide-y divide-border">
              {items.map((report) => (
                <li key={report.parentReportId} className="flex flex-wrap items-start gap-3 p-4">
                  <span className="flex min-w-48 flex-1 flex-col">
                    <span className="font-medium">{report.studentName}</span>
                    <span className="text-xs text-fg-muted">
                      {report.className} ·{' '}
                      {report.kind === 'ALLERGY'
                        ? t('canteen.reports.since', { from: date(report.startsOn) })
                        : t('canteen.reports.range', {
                            from: date(report.startsOn),
                            to: date(report.endsOn ?? report.startsOn),
                          })}
                    </span>
                  </span>
                  <span className="flex flex-1 flex-col gap-1 text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={report.kind === 'ALLERGY' ? 'danger' : 'warning'}>
                        {t(`canteen.reports.kinds.${report.kind}`)}
                      </StatusBadge>
                      <span className="text-xs text-fg-muted">
                        {t('canteen.reports.by', {
                          channel: t(`canteen.reports.channels.${report.channel}`),
                          name: report.recordedBy,
                        })}
                      </span>
                    </span>
                    <span>{report.note}</span>
                    {report.closeReason ? (
                      <span className="text-xs text-fg-muted">
                        {t('canteen.reports.closed', { reason: report.closeReason })}
                      </span>
                    ) : null}
                  </span>
                  {canManage && report.isActive ? (
                    <RowActions>
                      <RowAction
                        icon={DeactivateIcon}
                        label={t('canteen.reports.closeNamed', { name: report.studentName })}
                        tone="danger"
                        onClick={() => setClosing(report)}
                      />
                    </RowActions>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('canteen.reports.none')}>
              {t('canteen.reports.noneHelp')}
            </EmptyState>
          )}
        </section>
      ) : null}
      {isAdding && year ? (
        <Modal title={t('canteen.reports.addTitle')} onClose={() => setIsAdding(false)}>
          <ReportForm yearId={year.schoolYearId} onDone={() => setIsAdding(false)} />
        </Modal>
      ) : null}
      {closing && year ? (
        <Modal title={t('canteen.reports.closeTitle')} onClose={() => setClosing(null)}>
          <CloseForm yearId={year.schoolYearId} report={closing} onDone={() => setClosing(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
