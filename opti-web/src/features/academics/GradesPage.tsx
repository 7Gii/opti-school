import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { AddIcon, ViewIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear } from '../structure/structure-api';
import {
  type Assessment,
  ASSESSMENT_KINDS,
  type AssessmentKind,
  ASSESSMENTS_KEY,
  createAssessment,
  type GradingPeriod,
  removeAssessment,
  useAssessments,
  useClassSubjects,
} from './academics-api';
import { ClassPeriodPicker, useClassPeriod } from './ClassPeriodPicker';
import { GradeSheetForm } from './GradeSheetForm';
import { AcademicsHeader, dangerButton, figure } from './shared';

/** A new assessment of a subject taught in the class, dated inside the period (US-50). */
function AssessmentForm({
  classId,
  period,
  isNumeric,
  onDone,
}: {
  classId: string;
  period: GradingPeriod;
  isNumeric: boolean;
  onDone: (created: Assessment) => void;
}) {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const queryClient = useQueryClient();
  const subjects = useClassSubjects(classId);
  const today = new Date().toISOString().slice(0, 10);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [kind, setKind] = useState<AssessmentKind>('HOMEWORK');
  const [title, setTitle] = useState('');
  const [heldOn, setHeldOn] = useState(
    today >= period.startsOn && today <= period.endsOn ? today : period.startsOn,
  );
  const [scaleMax, setScaleMax] = useState('');
  const [weight, setWeight] = useState('1');
  const [isChecked, setIsChecked] = useState(false);
  // A teacher assesses the subjects it teaches; the direction, every subject of the class.
  const mine = (subjects.data ?? []).filter(
    (subject) =>
      hasPermission(me, 'ACADEMICS_MANAGE') || subject.teacherIds.includes(me?.user.userId ?? ''),
  );
  const isScaleValid = scaleMax === '' || /^[1-9]\d{0,2}$/.test(scaleMax);
  // Above zero and up to 10, as the API and the database allow.
  const weightValue = Number(weight.replace(',', '.'));
  const isWeightValid =
    /^\d{1,2}([.,]\d{1,2})?$/.test(weight) && weightValue > 0 && weightValue <= 10;
  const isValid =
    subjectId !== null && title.trim().length > 0 && heldOn !== '' && isScaleValid && isWeightValid;
  const create = useMutation({
    mutationFn: () =>
      createAssessment({
        classId,
        subjectId: subjectId ?? '',
        gradingPeriodId: period.gradingPeriodId,
        kind,
        title: title.trim(),
        heldOn,
        ...(scaleMax ? { scaleMax } : {}),
        weight: String(weightValue),
      }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });
      onDone(created);
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setIsChecked(true);
        if (isValid) create.mutate();
      }}
    >
      <ErrorNote error={subjects.error} />
      <SearchableSelect
        label={t('academics.grades.subject')}
        required
        options={mine.map((subject) => ({ value: subject.subjectId, label: subject.name }))}
        value={subjectId}
        onChange={setSubjectId}
        error={isChecked && subjectId === null ? t('validation.required') : undefined}
      />
      {subjects.data && mine.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('academics.grades.noSubject')}</p>
      ) : null}
      <ChoicePills
        label={t('academics.grades.kind')}
        required
        options={ASSESSMENT_KINDS.map((value) => ({
          value,
          label: t(`academics.kinds.${value}`),
        }))}
        value={kind}
        onChange={setKind}
      />
      <TextField
        label={t('academics.grades.title')}
        required
        maxLength={80}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        aria-invalid={isChecked && title.trim() === '' ? true : undefined}
      />
      <TextField
        label={t('academics.grades.heldOn')}
        required
        type="date"
        min={period.startsOn}
        max={period.endsOn}
        value={heldOn}
        onChange={(event) => setHeldOn(event.target.value)}
      />
      {isNumeric ? (
        <TextField
          label={t('academics.grades.scaleMax')}
          help={t('academics.grades.scaleMaxHelp')}
          inputMode="numeric"
          value={scaleMax}
          onChange={(event) => setScaleMax(event.target.value)}
          aria-invalid={isChecked && !isScaleValid ? true : undefined}
        />
      ) : null}
      <TextField
        label={t('academics.grades.weight')}
        help={t('academics.grades.weightHelp')}
        required
        inputMode="decimal"
        value={weight}
        onChange={(event) => setWeight(event.target.value)}
        aria-invalid={isChecked && !isWeightValid ? true : undefined}
      />
      {isChecked && !isValid ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('academics.grades.formInvalid')}
        </p>
      ) : null}
      <ErrorNote error={create.error} />
      <div>
        <button type="submit" className="btn" disabled={create.isPending}>
          {t('academics.grades.create')}
        </button>
      </div>
    </form>
  );
}

/** Assessments of a class for a period, and the grades of each (US-50). */
export function GradesPage() {
  const { t, i18n } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const queryClient = useQueryClient();
  const state = useClassPeriod(year?.schoolYearId ?? null);
  const { schoolClass, period } = state;
  const assessments = useAssessments(schoolClass?.classId ?? null, period?.gradingPeriodId ?? null);
  const [isAdding, setIsAdding] = useState(false);
  const [opened, setOpened] = useState<Assessment | null>(null);
  const isYearOpen = year !== null && year.status !== 'CLOSED';
  const canEnter =
    isYearOpen && (hasPermission(me, 'GRADE_ENTER') || hasPermission(me, 'ACADEMICS_MANAGE'));
  const remove = useMutation({
    mutationFn: (assessmentId: string) => removeAssessment(assessmentId),
    onSuccess: async () => {
      setOpened(null);
      await queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });
    },
  });
  return (
    <div className="flex flex-col gap-6">
      <AcademicsHeader titleKey="academics.grades.pageTitle" />
      <ErrorNote error={state.error} />
      {state.classes?.length === 0 ? (
        <div className="card">
          <EmptyState title={t('academics.noClass')}>{t('academics.noClassHelp')}</EmptyState>
        </div>
      ) : (
        <ClassPeriodPicker state={state} />
      )}
      {schoolClass && state.classes && !period ? (
        <div className="card">
          <EmptyState title={t('academics.noRules')}>{t('academics.noRulesHelp')}</EmptyState>
        </div>
      ) : null}
      {schoolClass && period ? (
        <section className="card flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {t('academics.grades.listTitle', { name: period.name })}
            </h2>
            {canEnter && period.status === 'OPEN' ? (
              <button
                type="button"
                className="btn flex items-center gap-2"
                onClick={() => setIsAdding(true)}
              >
                <AddIcon className="size-4" aria-hidden />
                {t('academics.grades.add')}
              </button>
            ) : null}
          </div>
          <ErrorNote error={assessments.error} />
          {assessments.data?.length === 0 ? (
            <EmptyState title={t('academics.grades.none')}>
              {t('academics.grades.noneHelp')}
            </EmptyState>
          ) : null}
          {assessments.data && assessments.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {t('academics.grades.listTitle', { name: period.name })}
                </caption>
                <thead>
                  <tr className="border-b border-border text-left text-fg-muted">
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t('academics.grades.columns.title')}
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t('academics.grades.columns.subject')}
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t('academics.grades.columns.kind')}
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t('academics.grades.columns.heldOn')}
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">
                      {t('academics.grades.columns.scale')}
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">
                      {t('academics.grades.columns.weight')}
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      {t('academics.grades.columns.entered')}
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">
                      {t('table.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.data.map((row) => (
                    <tr key={row.assessmentId} className="border-b border-border last:border-0">
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          className="text-left font-medium hover:underline"
                          onClick={() => setOpened(row)}
                        >
                          {row.title}
                        </button>
                      </td>
                      <td className="px-2 py-2.5">{row.subjectName}</td>
                      <td className="px-2 py-2.5">{t(`academics.kinds.${row.kind}`)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {formatDate(row.heldOn, i18n.language)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {figure(row.scaleMax, i18n.language)}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {figure(row.weight, i18n.language)}
                      </td>
                      <td className="px-2 py-2.5">
                        <StatusBadge
                          tone={row.gradedCount >= row.studentCount ? 'success' : 'warning'}
                        >
                          {t('academics.grades.entered', {
                            done: row.gradedCount,
                            total: row.studentCount,
                          })}
                        </StatusBadge>
                      </td>
                      <td className="px-2 py-2.5">
                        <RowActions>
                          <RowAction
                            icon={ViewIcon}
                            label={t('academics.grades.openNamed', { title: row.title })}
                            onClick={() => setOpened(row)}
                          />
                        </RowActions>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
      {isAdding && schoolClass && period ? (
        <Modal title={t('academics.grades.add')} onClose={() => setIsAdding(false)}>
          <AssessmentForm
            classId={schoolClass.classId}
            period={period}
            isNumeric={state.rules?.scaleKind !== 'APPRECIATION'}
            onDone={(created) => {
              setIsAdding(false);
              setOpened(created);
            }}
          />
        </Modal>
      ) : null}
      {opened ? (
        <Modal
          title={t('academics.grades.sheetTitle', {
            title: opened.title,
            subject: opened.subjectName,
          })}
          onClose={() => setOpened(null)}
        >
          <div className="flex flex-col gap-4">
            <GradeSheetForm
              assessmentId={opened.assessmentId}
              canEnter={canEnter}
              onDone={() => setOpened(null)}
            />
            {canEnter && opened.periodStatus === 'OPEN' && opened.gradedCount === 0 ? (
              <div className="border-t border-border pt-4">
                <ErrorNote error={remove.error} />
                <button
                  type="button"
                  className={dangerButton}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(opened.assessmentId)}
                >
                  {t('academics.grades.remove')}
                </button>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
