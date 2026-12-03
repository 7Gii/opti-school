import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { EmptyState } from '../../components/States';
import { StatusBadge, type StatusTone } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { EditIcon } from '../../icons';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  ACADEMICS_KEY,
  type AnnualLine,
  type AnnualResults,
  closePeriod,
  type Decision,
  type GradingPeriod,
  type PeriodAverages,
  reopenPeriod,
  saveAnnualResult,
  useAnnualResults,
  usePeriodAverages,
} from './academics-api';
import { ClassPeriodPicker, useClassPeriod } from './ClassPeriodPicker';
import { ReportCardsPanel } from './ReportCardsPanel';
import { AcademicsHeader, figure, ghostButton } from './shared';

const DECISION_TONES: Record<Decision, StatusTone> = {
  PASS: 'success',
  CONDITIONAL_PASS: 'warning',
  REPEAT: 'danger',
};
const DECISIONS: Decision[] = ['PASS', 'CONDITIONAL_PASS', 'REPEAT'];
const th = 'px-2 py-2 font-medium';
const td = 'px-2 py-2.5';

/** Closing freezes the grades and the rules; reopening asks for its reason (US-49). */
function PeriodStatusForm({ period, onDone }: { period: GradingPeriod; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const isClosing = period.status === 'OPEN';
  const change = useMutation({
    mutationFn: () =>
      isClosing
        ? closePeriod(period.gradingPeriodId)
        : reopenPeriod(period.gradingPeriodId, reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY });
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isClosing || reason.trim().length >= 3) change.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">
        {t(isClosing ? 'academics.results.closeHelp' : 'academics.results.reopenHelp')}
      </p>
      {isClosing ? null : (
        <TextField
          label={t('academics.results.reopenReason')}
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      <ErrorNote error={change.error} />
      <div>
        <button
          type="submit"
          className="btn"
          disabled={change.isPending || (!isClosing && reason.trim().length < 3)}
        >
          {t(isClosing ? 'academics.results.close' : 'academics.results.reopen')}
        </button>
      </div>
    </form>
  );
}

function PeriodTable({ result }: { result: PeriodAverages }) {
  const { t, i18n } = useTranslation();
  const isNumeric = result.scaleKind === 'NUMERIC';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">
          {t('academics.results.periodTitle', { name: result.period.name })}
        </caption>
        <thead>
          <tr className="border-b border-border text-left text-fg-muted">
            {isNumeric ? (
              <th scope="col" className={`${th} text-right`}>
                {t('academics.results.rank')}
              </th>
            ) : null}
            <th scope="col" className={th}>
              {t('academics.results.student')}
            </th>
            {result.subjects.map((subject) => (
              <th key={subject.subjectId} scope="col" className={`${th} text-right`}>
                {subject.name}
                {isNumeric ? (
                  <span className="block text-xs font-normal">
                    {t('academics.results.coefficient', {
                      value: figure(subject.coefficient, i18n.language),
                    })}
                  </span>
                ) : null}
              </th>
            ))}
            {isNumeric ? (
              <>
                <th scope="col" className={`${th} text-right`}>
                  {t('academics.results.average')}
                </th>
                <th scope="col" className={th}>
                  {t('academics.results.mention')}
                </th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {result.students.map((student) => (
            <tr key={student.enrollmentId} className="border-b border-border last:border-0">
              {isNumeric ? (
                <td className={`${td} text-right tabular-nums`}>{student.rank ?? '-'}</td>
              ) : null}
              <th scope="row" className={`${td} text-left font-medium`}>
                {student.studentName}
              </th>
              {result.subjects.map((subject) => (
                <td key={subject.subjectId} className={`${td} text-right tabular-nums`}>
                  {isNumeric
                    ? figure(student.subjects[subject.subjectId], i18n.language)
                    : student.appreciations[subject.subjectId]
                      ? t(`academics.appreciations.${student.appreciations[subject.subjectId]}`)
                      : '-'}
                </td>
              ))}
              {isNumeric ? (
                <>
                  <td className={`${td} text-right font-semibold tabular-nums`}>
                    {figure(student.average, i18n.language)}
                  </td>
                  <td className={td}>
                    <span className="flex flex-wrap gap-1.5">
                      {student.mention ? t(`academics.mentions.${student.mention}`) : '-'}
                      {student.isOnHonorRoll ? (
                        <StatusBadge tone="success">{t('academics.results.honorRoll')}</StatusBadge>
                      ) : null}
                    </span>
                  </td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
        {isNumeric ? (
          <tfoot>
            <tr className="text-fg-muted">
              <td />
              <th scope="row" className={`${td} text-left font-medium`}>
                {t('academics.results.classAverage')}
              </th>
              {result.subjects.map((subject) => (
                <td key={subject.subjectId} className={`${td} text-right tabular-nums`}>
                  {figure(subject.classAverage, i18n.language)}
                </td>
              ))}
              <td className={`${td} text-right font-semibold tabular-nums`}>
                {figure(result.classAverage, i18n.language)}
              </td>
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

/** What overrides the computed outcome: the national exam, or the council with its reason. */
function OutcomeForm({ line, onDone }: { line: AnnualLine; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [exam, setExam] = useState<'PASSED' | 'FAILED' | 'NONE'>(line.examOutcome ?? 'NONE');
  const [council, setCouncil] = useState<Decision | 'NONE'>(line.councilDecision ?? 'NONE');
  const [reason, setReason] = useState(line.councilReason ?? '');
  const needsReason = council !== 'NONE';
  const isValid = !needsReason || reason.trim().length >= 3;
  const save = useMutation({
    mutationFn: () =>
      saveAnnualResult(line.enrollmentId, {
        examOutcome: exam === 'NONE' ? null : exam,
        councilDecision: council === 'NONE' ? null : council,
        reason: needsReason ? reason.trim() : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY });
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isValid) save.mutate();
      }}
    >
      <p className="text-sm text-fg-muted">{t('academics.results.outcomeHelp')}</p>
      <ChoicePills
        label={t('academics.results.exam')}
        options={(['NONE', 'PASSED', 'FAILED'] as const).map((value) => ({
          value,
          label: t(`academics.results.exams.${value}`),
        }))}
        value={exam}
        onChange={setExam}
      />
      <ChoicePills
        label={t('academics.results.council')}
        options={(['NONE', ...DECISIONS] as const).map((value) => ({
          value,
          label:
            value === 'NONE' ? t('academics.results.noCouncil') : t(`academics.decisions.${value}`),
        }))}
        value={council}
        onChange={setCouncil}
      />
      {needsReason ? (
        <TextField
          label={t('academics.results.councilReason')}
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      ) : null}
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending || !isValid}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

function AnnualTable({
  result,
  onEdit,
}: {
  result: AnnualResults;
  onEdit: ((line: AnnualLine) => void) | null;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('academics.results.annualTitle')}</caption>
        <thead>
          <tr className="border-b border-border text-left text-fg-muted">
            <th scope="col" className={`${th} text-right`}>
              {t('academics.results.rank')}
            </th>
            <th scope="col" className={th}>
              {t('academics.results.student')}
            </th>
            {result.periods.map((period) => (
              <th key={period.gradingPeriodId} scope="col" className={`${th} text-right`}>
                {period.name}
              </th>
            ))}
            <th scope="col" className={`${th} text-right`}>
              {t('academics.results.annualAverage')}
            </th>
            <th scope="col" className={th}>
              {t('academics.results.decision')}
            </th>
            {onEdit ? (
              <th scope="col" className={`${th} text-right`}>
                {t('table.actions')}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {result.students.map((line) => (
            <tr key={line.enrollmentId} className="border-b border-border last:border-0">
              <td className={`${td} text-right tabular-nums`}>{line.rank ?? '-'}</td>
              <th scope="row" className={`${td} text-left font-medium`}>
                {line.studentName}
              </th>
              {result.periods.map((period) => (
                <td key={period.gradingPeriodId} className={`${td} text-right tabular-nums`}>
                  {figure(line.periodAverages[period.gradingPeriodId], i18n.language)}
                </td>
              ))}
              <td className={`${td} text-right font-semibold tabular-nums`}>
                {figure(line.annualAverage, i18n.language)}
              </td>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-2">
                  {line.decision ? (
                    <StatusBadge tone={DECISION_TONES[line.decision]}>
                      {t(`academics.decisions.${line.decision}`)}
                    </StatusBadge>
                  ) : (
                    '-'
                  )}
                  {line.councilDecision ? (
                    <span className="text-xs text-fg-muted">
                      {t('academics.results.byCouncil')}
                    </span>
                  ) : line.examOutcome ? (
                    <span className="text-xs text-fg-muted">{t('academics.results.byExam')}</span>
                  ) : null}
                </span>
              </td>
              {onEdit ? (
                <td className={td}>
                  <RowActions>
                    <RowAction
                      icon={EditIcon}
                      label={t('academics.results.editNamed', { name: line.studentName })}
                      onClick={() => onEdit(line)}
                    />
                  </RowActions>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Averages, ranks and outcome of a class (US-51), and its report cards (US-52). */
export function ResultsPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const state = useClassPeriod(year?.schoolYearId ?? null, true);
  const { schoolClass, period, isAnnual } = state;
  const classId = schoolClass?.classId ?? null;
  const averages = usePeriodAverages(classId, period?.gradingPeriodId ?? null);
  const annual = useAnnualResults(classId, isAnnual);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [edited, setEdited] = useState<AnnualLine | null>(null);
  const canManage =
    year !== null && year.status !== 'CLOSED' && hasPermission(me, 'ACADEMICS_MANAGE');
  const result = averages.data;
  return (
    <div className="flex flex-col gap-6">
      <AcademicsHeader titleKey="academics.results.pageTitle" />
      <ErrorNote error={state.error} />
      {state.classes?.length === 0 ? (
        <div className="card">
          <EmptyState title={t('academics.noClass')}>{t('academics.noClassHelp')}</EmptyState>
        </div>
      ) : (
        <ClassPeriodPicker state={state} withAnnual />
      )}
      {schoolClass && state.classes && state.periods.length === 0 ? (
        <div className="card">
          <EmptyState title={t('academics.noRules')}>{t('academics.noRulesHelp')}</EmptyState>
        </div>
      ) : null}
      {period && classId ? (
        <>
          <section className="card flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                {t('academics.results.periodTitle', { name: period.name })}
                <StatusBadge tone={period.status === 'OPEN' ? 'info' : 'neutral'}>
                  {t(`academics.periodStatus.${period.status}`)}
                </StatusBadge>
              </h2>
              {canManage ? (
                <button
                  type="button"
                  className={ghostButton}
                  onClick={() => setIsChangingStatus(true)}
                >
                  {t(
                    period.status === 'OPEN'
                      ? 'academics.results.close'
                      : 'academics.results.reopen',
                  )}
                </button>
              ) : null}
            </div>
            <ErrorNote error={averages.error} />
            {result ? (
              <>
                {result.scaleKind === 'NUMERIC' ? (
                  <p className="text-sm text-fg-muted">
                    {t('academics.results.scale', {
                      max: figure(result.scaleMax, i18n.language),
                      count: result.assessmentCount,
                    })}
                  </p>
                ) : null}
                {result.missingGradeCount > 0 ? (
                  <p role="status" className="text-sm font-medium">
                    {t('academics.results.missing', { count: result.missingGradeCount })}
                  </p>
                ) : null}
                {result.students.length === 0 ? (
                  <EmptyState title={t('academics.results.noStudent')} />
                ) : (
                  <PeriodTable result={result} />
                )}
              </>
            ) : null}
          </section>
          <ReportCardsPanel
            classId={classId}
            periodId={period.gradingPeriodId}
            canManage={canManage}
          />
        </>
      ) : null}
      {isAnnual && classId ? (
        <section className="card flex flex-col gap-3 p-4">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {t('academics.results.annualTitle')}
            {annual.data ? (
              <StatusBadge tone={annual.data.isFinal ? 'success' : 'info'}>
                {t(annual.data.isFinal ? 'academics.results.final' : 'academics.results.moving')}
              </StatusBadge>
            ) : null}
          </h2>
          <ErrorNote error={annual.error} />
          {annual.data?.passThreshold ? (
            <p className="text-sm text-fg-muted">
              {t('academics.results.thresholds', {
                pass: figure(annual.data.passThreshold, i18n.language),
                conditional: figure(annual.data.conditionalThreshold, i18n.language),
                max: figure(annual.data.scaleMax, i18n.language),
              })}
            </p>
          ) : null}
          {annual.data ? (
            <AnnualTable result={annual.data} onEdit={canManage ? setEdited : null} />
          ) : null}
        </section>
      ) : null}
      {isChangingStatus && period ? (
        <Modal
          title={t(
            period.status === 'OPEN' ? 'academics.results.close' : 'academics.results.reopen',
          )}
          onClose={() => setIsChangingStatus(false)}
        >
          <PeriodStatusForm period={period} onDone={() => setIsChangingStatus(false)} />
        </Modal>
      ) : null}
      {edited ? (
        <Modal
          title={t('academics.results.outcomeTitle', { name: edited.studentName })}
          onClose={() => setEdited(null)}
        >
          <OutcomeForm line={edited} onDone={() => setEdited(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
