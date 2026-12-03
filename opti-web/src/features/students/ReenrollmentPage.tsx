import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { MoneyAmount } from '../../components/MoneyAmount';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { useDebounced } from '../../lib/use-debounced';
import { authedRequest, hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  fetchProposal,
  type ProposalLevel,
  reenroll,
  REENROLLMENT_KEY,
  type ReenrollmentCandidate,
  type ReenrollmentProposal,
  searchCandidates,
} from './reenrollment-api';
import { STUDENTS_KEY } from './students-api';
import { StudentsTabs } from './StudentsTabs';

const LEVEL_TONES: Record<ProposalLevel, StatusTone> = {
  RECOMMENDED: 'success',
  TO_REVIEW: 'warning',
  NOT_RECOMMENDED: 'danger',
};
const plainButton =
  'rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-50';
const figure = (value: number | string | null, locale: string): string =>
  value === null ? '-' : Number(value).toLocaleString(locale, { maximumFractionDigits: 2 });

/** What the school knows of the student, and the class to take it back in (US-10). */
function Proposal({
  proposal,
  yearId,
  onDone,
}: {
  proposal: ReenrollmentProposal;
  yearId: string;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const queryClient = useQueryClient();
  const [classId, setClassId] = useState<string | null>(
    proposal.classes.length === 1 ? (proposal.classes[0]?.classId ?? null) : null,
  );
  const [isConditional, setIsConditional] = useState(proposal.isConditionalPass);
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: async (andCollect: boolean) => {
      await reenroll({
        studentId: proposal.studentId,
        classId: classId ?? '',
        isConditionalPass: isConditional,
      });
      return andCollect;
    },
    onSuccess: async (andCollect) => {
      await queryClient.invalidateQueries({ queryKey: STUDENTS_KEY });
      // The cashier finds the student again by name: nothing of it travels in the address.
      if (andCollect) await navigate('/payments');
    },
  });
  const canCollect = hasPermission(me, 'PAYMENT_RECORD');
  const last = proposal.last;
  if (save.isSuccess)
    return (
      <section className="card flex flex-col gap-4 p-4">
        <p role="status" className="font-medium">
          {t('reenrollment.done', { name: proposal.studentName })}
        </p>
        <div className="flex flex-wrap gap-3">
          {canCollect ? (
            <Link to="/payments" className="btn">
              {t('reenrollment.collect')}
            </Link>
          ) : null}
          <button type="button" className={plainButton} onClick={onDone}>
            {t('reenrollment.another')}
          </button>
        </div>
      </section>
    );
  return (
    <section className="card flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex flex-col">
          <span className="text-lg font-semibold">{proposal.studentName}</span>
          <span className="text-sm tabular-nums text-fg-muted">{proposal.registrationNumber}</span>
        </h2>
        <StatusBadge tone={LEVEL_TONES[proposal.level]}>
          {t(`reenrollment.levels.${proposal.level}`)}
        </StatusBadge>
      </div>
      {proposal.reasons.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
          {proposal.reasons.map((reason) => (
            <li key={reason}>{t(`reenrollment.reasons.${reason}`)}</li>
          ))}
        </ul>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-fg-muted">{t('reenrollment.lastClass')}</dt>
          <dd className="font-medium">
            {last ? `${last.className} (${last.yearLabel})` : t('reenrollment.never')}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('reenrollment.average')}</dt>
          <dd className="font-medium tabular-nums">
            {last?.annualAverage === null || !last
              ? '-'
              : `${figure(last.annualAverage, i18n.language)} / ${figure(last.scaleMax, i18n.language)}`}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('reenrollment.decision')}</dt>
          <dd className="font-medium">
            {last?.decision ? t(`academics.decisions.${last.decision}`) : '-'}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('reenrollment.absences')}</dt>
          <dd className="font-medium tabular-nums">
            {last
              ? t('reenrollment.absencesValue', {
                  absences: last.attendance.absenceCount,
                  unexcused: last.attendance.unexcusedCount,
                  lates: last.attendance.lateCount,
                })
              : '-'}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('reenrollment.unpaid')}</dt>
          <dd className="font-medium">
            <MoneyAmount amount={proposal.unpaidAmount} currencyCode={proposal.currencyCode} />
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('reenrollment.years')}</dt>
          <dd className="font-medium tabular-nums">
            {t('reenrollment.yearsValue', {
              count: proposal.yearCount,
              repeats: proposal.repeatCount,
            })}
          </dd>
        </div>
      </dl>
      {proposal.history.length > 1 ? (
        <table className="w-full text-sm">
          <caption className="mb-1 text-left text-fg-muted">{t('reenrollment.history')}</caption>
          <tbody>
            {proposal.history.map((item) => (
              <tr key={item.yearLabel} className="border-t border-border">
                <th scope="row" className="py-1.5 text-left font-medium">
                  {item.yearLabel}
                </th>
                <td className="py-1.5">{item.className}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {item.annualAverage === null
                    ? '-'
                    : `${figure(item.annualAverage, i18n.language)} / ${figure(item.scaleMax, i18n.language)}`}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {item.presenceRate === null
                    ? '-'
                    : t('reenrollment.presence', { rate: item.presenceRate })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {proposal.isEnrolled ? (
        <p role="status" className="text-sm font-medium">
          {t('reenrollment.alreadyEnrolled')}
        </p>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (classId) save.mutate(canCollect);
          }}
        >
          <p className="text-sm">
            {proposal.nextLevel
              ? t('reenrollment.nextLevel', { name: proposal.nextLevel.levelName })
              : t('reenrollment.noNextLevel')}
          </p>
          {proposal.nextLevel && proposal.classes.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('reenrollment.noClass')}</p>
          ) : null}
          <ClassChoice
            yearId={yearId}
            proposed={proposal.classes}
            value={classId}
            onChange={setClassId}
          />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4"
              checked={isConditional}
              onChange={(event) => setIsConditional(event.target.checked)}
            />
            {t('reenrollment.conditional')}
          </label>
          <ErrorNote error={save.error} />
          <div className="flex flex-wrap gap-3">
            {canCollect ? (
              <button type="submit" className="btn" disabled={!classId || save.isPending}>
                {t('reenrollment.submitAndCollect')}
              </button>
            ) : null}
            <button
              type="button"
              className={canCollect ? plainButton : 'btn'}
              disabled={!classId || save.isPending}
              onClick={() => save.mutate(false)}
            >
              {t(canCollect ? 'reenrollment.submitOnly' : 'reenrollment.submit')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** The classes of the proposed level first; any class of the year stays possible. */
function ClassChoice({
  yearId,
  proposed,
  value,
  onChange,
}: {
  yearId: string;
  proposed: { classId: string; className: string }[];
  value: string | null;
  onChange: (classId: string | null) => void;
}) {
  const { t } = useTranslation();
  const all = useQuery({
    queryKey: ['classes', 'choice', yearId],
    queryFn: () =>
      authedRequest<{ items: { classId: string; name: string }[] }>(
        `/api/v1/classes?yearId=${yearId}&page=1&pageSize=100`,
      ),
  });
  const proposedIds = new Set(proposed.map((item) => item.classId));
  return (
    <SearchableSelect
      label={t('reenrollment.class')}
      required
      options={[
        ...proposed.map((item) => ({
          value: item.classId,
          label: item.className,
          hint: t('reenrollment.proposedClass'),
        })),
        ...(all.data?.items ?? [])
          .filter((item) => !proposedIds.has(item.classId))
          .map((item) => ({ value: item.classId, label: item.name })),
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

/** Re-enrollment (US-10): find a student of the school, read the proposal, take it back. */
export function ReenrollmentPage() {
  const { t } = useTranslation();
  const year = useActiveYear();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<ReenrollmentCandidate | null>(null);
  const search = useDebounced(text.trim());
  const yearId = year?.schoolYearId ?? '';
  const found = useQuery({
    queryKey: [...REENROLLMENT_KEY, 'search', yearId, search],
    enabled: yearId !== '' && search.length >= 2 && chosen === null,
    queryFn: () => searchCandidates(yearId, search),
  });
  const proposal = useQuery({
    queryKey: [...REENROLLMENT_KEY, 'proposal', yearId, chosen?.studentId],
    enabled: chosen !== null,
    queryFn: () => fetchProposal(chosen?.studentId ?? '', yearId),
    gcTime: 0,
  });
  const isWritable = year !== null && year.status !== 'CLOSED';
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('reenrollment.title')}</span>
        </h1>
        <p className="text-fg-muted">
          {year ? t('reenrollment.intro', { year: year.label }) : t('classes.introNoYear')}
        </p>
        <StudentsTabs />
      </header>
      {!isWritable ? (
        <div className="card">
          <EmptyState title={t('reenrollment.yearClosed')} />
        </div>
      ) : chosen ? (
        <>
          <div>
            <button
              type="button"
              className="text-sm font-medium underline"
              onClick={() => setChosen(null)}
            >
              {t('reenrollment.back')}
            </button>
          </div>
          <ErrorNote error={proposal.error} />
          {proposal.data ? (
            <Proposal
              key={proposal.data.studentId}
              proposal={proposal.data}
              yearId={yearId}
              onDone={() => {
                setChosen(null);
                setText('');
              }}
            />
          ) : null}
        </>
      ) : (
        <section className="card flex flex-col gap-3 p-4">
          <TextField
            label={t('reenrollment.search')}
            help={t('reenrollment.searchHelp')}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <ErrorNote error={found.error} />
          {found.data?.length === 0 ? <EmptyState title={t('reenrollment.none')} /> : null}
          {found.data && found.data.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {found.data.map((item) => (
                <li
                  key={item.studentId}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{item.studentName}</span>
                    <span className="text-xs text-fg-muted">
                      {item.registrationNumber}
                      {item.lastClassName
                        ? ` · ${item.lastClassName} (${item.lastYearLabel ?? ''})`
                        : ''}
                    </span>
                  </span>
                  {item.isEnrolled ? (
                    <StatusBadge tone="neutral">{t('reenrollment.enrolled')}</StatusBadge>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setChosen(item)}
                      aria-label={t('reenrollment.chooseNamed', { name: item.studentName })}
                    >
                      {t('reenrollment.choose')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      )}
    </div>
  );
}
