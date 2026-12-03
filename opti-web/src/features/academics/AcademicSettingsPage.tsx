import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { SearchableSelect } from '../../components/SearchableSelect';
import { EmptyState } from '../../components/States';
import { RowAction, RowActions } from '../../components/RowActions';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { DeactivateIcon, EditIcon, RestoreIcon } from '../../icons';
import { formatDate } from '../../lib/format';
import { hasPermission, useSession } from '../auth/session';
import { CHANNELS } from '../recovery/recovery-api';
import { useActiveYear } from '../structure/structure-api';
import {
  ACADEMICS_KEY,
  ATTENDANCE_KEY,
  createSubject,
  proposeGrading,
  saveAttendanceSettings,
  type SectionGrading,
  type Subject,
  SUBJECTS_KEY,
  type Teacher,
  updateSubject,
  useAcademicClasses,
  useAttendanceSettings,
  useClassSubjects,
  useGrading,
  useSubjects,
  useTeachers,
} from './academics-api';
import { CoefficientsForm } from './CoefficientsForm';
import { RulesForm } from './RulesForm';
import { AcademicsHeader, figure, ghostButton } from './shared';
import { TeacherForm } from './TeacherForm';

function GradingCard({ yearId, canManage }: { yearId: string; canManage: boolean }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const grading = useGrading(yearId);
  const [edited, setEdited] = useState<SectionGrading | null>(null);
  const propose = useMutation({
    mutationFn: () => proposeGrading(yearId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY }),
  });
  const sections = grading.data ?? [];
  return (
    <section className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('academics.settings.rulesTitle')}</h2>
        {canManage && sections.some((section) => !section.rules) ? (
          <button
            type="button"
            className="btn"
            disabled={propose.isPending}
            onClick={() => propose.mutate()}
          >
            {t('academics.settings.propose')}
          </button>
        ) : null}
      </div>
      <p className="text-sm text-fg-muted">{t('academics.settings.rulesHelp')}</p>
      <ErrorNote error={grading.error ?? propose.error} />
      <ul className="grid gap-3 lg:grid-cols-2">
        {sections.map((section) => (
          <li
            key={section.sectionId}
            className="flex flex-col gap-2 rounded-xl border border-border p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{t(`sections.${section.sectionCode}`)}</h3>
              <span className="flex items-center gap-2">
                {section.isLocked ? (
                  <StatusBadge tone="neutral">{t('academics.settings.locked')}</StatusBadge>
                ) : null}
                {canManage && !section.isLocked ? (
                  <RowAction
                    icon={EditIcon}
                    label={t('academics.settings.editRulesNamed', {
                      name: t(`sections.${section.sectionCode}`),
                    })}
                    onClick={() => setEdited(section)}
                  />
                ) : null}
              </span>
            </div>
            {section.rules ? (
              <>
                <p className="text-sm">
                  {section.rules.scaleKind === 'NUMERIC'
                    ? t('academics.settings.rulesSummary', {
                        max: figure(section.rules.scaleMax, i18n.language),
                        homework: figure(section.rules.homeworkWeight, i18n.language),
                        exam: figure(section.rules.examWeight, i18n.language),
                        pass: figure(section.rules.passThreshold, i18n.language),
                        conditional: figure(section.rules.conditionalThreshold, i18n.language),
                      })
                    : t('academics.settings.appreciationSummary')}
                </p>
                <ul className="flex flex-col gap-1 text-sm text-fg-muted">
                  {section.periods.map((period) => (
                    <li key={period.gradingPeriodId}>
                      {t('academics.settings.periodLine', {
                        name: period.name,
                        from: formatDate(period.startsOn, i18n.language),
                        to: formatDate(period.endsOn, i18n.language),
                        weight: figure(period.weight, i18n.language),
                      })}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-fg-muted">{t('academics.settings.noRules')}</p>
            )}
          </li>
        ))}
      </ul>
      {edited ? (
        <Modal
          title={t('academics.settings.rulesOf', { name: t(`sections.${edited.sectionCode}`) })}
          onClose={() => setEdited(null)}
          isWide
        >
          <RulesForm yearId={yearId} section={edited} onDone={() => setEdited(null)} />
        </Modal>
      ) : null}
    </section>
  );
}

function SubjectsCard({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const subjects = useSubjects();
  const [name, setName] = useState('');
  const [renamed, setRenamed] = useState<Subject | null>(null);
  const [newName, setNewName] = useState('');
  const done = (): Promise<void> => queryClient.invalidateQueries({ queryKey: SUBJECTS_KEY });
  const create = useMutation({
    mutationFn: () => createSubject(name.trim()),
    onSuccess: async () => {
      setName('');
      await done();
    },
  });
  const change = useMutation({
    mutationFn: (input: { subjectId: string; name?: string; isActive?: boolean }) =>
      updateSubject(input.subjectId, { name: input.name, isActive: input.isActive }),
    onSuccess: async () => {
      setRenamed(null);
      await done();
    },
  });
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="text-lg font-semibold">{t('academics.settings.subjectsTitle')}</h2>
      <p className="text-sm text-fg-muted">{t('academics.settings.subjectsHelp')}</p>
      <ErrorNote error={subjects.error ?? create.error ?? change.error} />
      {canManage ? (
        <form
          noValidate
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <TextField
            label={t('academics.settings.newSubject')}
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="btn" disabled={create.isPending || !name.trim()}>
            {t('academics.settings.addSubject')}
          </button>
        </form>
      ) : null}
      {subjects.data?.length === 0 ? (
        <EmptyState title={t('academics.settings.noSubject')} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {(subjects.data ?? []).map((subject) => (
            <li
              key={subject.subjectId}
              className="flex flex-wrap items-center justify-between gap-3 py-2"
            >
              <span className="flex items-center gap-2">
                <span className="font-medium">{subject.name}</span>
                {subject.isActive ? null : (
                  <StatusBadge tone="neutral">{t('academics.settings.inactive')}</StatusBadge>
                )}
              </span>
              {canManage ? (
                <RowActions>
                  <RowAction
                    icon={EditIcon}
                    label={t('academics.settings.renameNamed', { name: subject.name })}
                    onClick={() => {
                      setRenamed(subject);
                      setNewName(subject.name);
                    }}
                  />
                  <RowAction
                    icon={subject.isActive ? DeactivateIcon : RestoreIcon}
                    tone={subject.isActive ? 'danger' : 'default'}
                    label={t(
                      subject.isActive
                        ? 'academics.settings.switchOffNamed'
                        : 'academics.settings.switchOnNamed',
                      { name: subject.name },
                    )}
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ subjectId: subject.subjectId, isActive: !subject.isActive })
                    }
                  />
                </RowActions>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {renamed ? (
        <Modal title={t('academics.settings.rename')} onClose={() => setRenamed(null)}>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (newName.trim())
                change.mutate({ subjectId: renamed.subjectId, name: newName.trim() });
            }}
          >
            <TextField
              label={t('academics.settings.subjectName')}
              required
              maxLength={80}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <ErrorNote error={change.error} />
            <div>
              <button type="submit" className="btn" disabled={change.isPending || !newName.trim()}>
                {t('common.save')}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}

function CoefficientsCard({ yearId, canManage }: { yearId: string; canManage: boolean }) {
  const { t, i18n } = useTranslation();
  const classes = useAcademicClasses(yearId);
  const subjects = useSubjects();
  const grading = useGrading(yearId);
  const [classId, setClassId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const schoolClass = classes.data?.find((item) => item.classId === classId) ?? null;
  const current = useClassSubjects(schoolClass?.classId ?? null);
  const isLocked =
    grading.data?.find((section) => section.sectionId === schoolClass?.sectionId)?.isLocked ??
    false;
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="text-lg font-semibold">{t('academics.settings.coefficientsTitle')}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <SearchableSelect
          className="min-w-56"
          label={t('academics.class')}
          options={(classes.data ?? []).map((item) => ({
            value: item.classId,
            label: item.className,
            hint: t(`sections.${item.sectionCode}`),
          }))}
          value={classId}
          onChange={setClassId}
        />
        {canManage && schoolClass && current.data && !isLocked ? (
          <button type="button" className={ghostButton} onClick={() => setIsEditing(true)}>
            {t('academics.settings.editCoefficients')}
          </button>
        ) : null}
        {isLocked ? (
          <StatusBadge tone="neutral">{t('academics.settings.locked')}</StatusBadge>
        ) : null}
      </div>
      <ErrorNote error={classes.error ?? current.error} />
      {schoolClass && current.data?.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('academics.settings.classWithoutSubject')}</p>
      ) : null}
      {schoolClass && current.data && current.data.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {current.data.map((item) => (
            <li
              key={item.subjectId}
              className="rounded-full border border-border px-3 py-1 text-sm"
            >
              {item.name}{' '}
              <span className="font-semibold tabular-nums">
                {t('academics.results.coefficient', {
                  value: figure(item.coefficient, i18n.language),
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {isEditing && schoolClass && current.data ? (
        <Modal
          title={t('academics.settings.coefficientsOf', { name: schoolClass.className })}
          onClose={() => setIsEditing(false)}
        >
          <CoefficientsForm
            schoolClass={schoolClass}
            siblings={(classes.data ?? []).filter(
              (item) =>
                item.sectionId === schoolClass.sectionId && item.classId !== schoolClass.classId,
            )}
            subjects={subjects.data ?? []}
            current={current.data}
            onDone={() => setIsEditing(false)}
          />
        </Modal>
      ) : null}
    </section>
  );
}

function TeachersCard({ yearId, canManage }: { yearId: string; canManage: boolean }) {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const teachers = useTeachers(yearId, true);
  const classes = useAcademicClasses(yearId);
  const [edited, setEdited] = useState<Teacher | null>(null);
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="text-lg font-semibold">{t('academics.settings.teachersTitle')}</h2>
      <p className="text-sm text-fg-muted">{t('academics.settings.teachersHelp')}</p>
      <ErrorNote error={teachers.error} />
      {teachers.data?.length === 0 ? (
        <EmptyState title={t('academics.settings.noTeacher')}>
          {t('academics.settings.noTeacherHelp')}
          {hasPermission(me, 'USER_MANAGE') ? (
            <>
              {' '}
              <Link to="/accounts" className="font-medium underline underline-offset-2">
                {t('academics.settings.openAccounts')}
              </Link>
            </>
          ) : null}
        </EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {(teachers.data ?? []).map((teacher) => (
            <li
              key={teacher.userId}
              className="flex flex-wrap items-center justify-between gap-3 py-2.5"
            >
              <span className="flex flex-col gap-1">
                <span className="font-medium">
                  {teacher.lastName} {teacher.firstName}
                </span>
                <span className="text-sm text-fg-muted">
                  {teacher.assignments.length === 0
                    ? t('academics.settings.noAssignment')
                    : [...new Set(teacher.assignments.map((item) => item.className))].join(', ')}
                </span>
              </span>
              {canManage ? (
                <RowAction
                  icon={EditIcon}
                  label={t('academics.settings.assignNamed', {
                    name: `${teacher.lastName} ${teacher.firstName}`,
                  })}
                  onClick={() => setEdited(teacher)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {edited ? (
        <Modal
          title={t('academics.settings.assignmentsOf', {
            name: `${edited.lastName} ${edited.firstName}`,
          })}
          onClose={() => setEdited(null)}
          isWide
        >
          <TeacherForm
            yearId={yearId}
            teacher={edited}
            classes={classes.data ?? []}
            onDone={() => setEdited(null)}
          />
        </Modal>
      ) : null}
    </section>
  );
}

function AlertCard({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useAttendanceSettings();
  const save = useMutation({
    mutationFn: saveAttendanceSettings,
    onSuccess: (saved) => queryClient.setQueryData([...ATTENDANCE_KEY, 'settings'], saved),
  });
  const current = settings.data;
  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="text-lg font-semibold">{t('academics.settings.alertTitle')}</h2>
      <p className="text-sm text-fg-muted">{t('academics.settings.alertHelp')}</p>
      <ErrorNote error={settings.error ?? save.error} />
      {current ? (
        <>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4"
              disabled={!canManage || save.isPending}
              checked={current.absenceAlertEnabled}
              onChange={(event) =>
                save.mutate({ ...current, absenceAlertEnabled: event.target.checked })
              }
            />
            {t('academics.settings.alertEnabled')}
          </label>
          {canManage && current.absenceAlertEnabled ? (
            <ChoicePills
              label={t('reminders.channel')}
              required
              options={CHANNELS.map((value) => ({
                value,
                label: t(`reminders.channels.${value}`),
              }))}
              value={current.absenceAlertChannel}
              onChange={(absenceAlertChannel) => save.mutate({ ...current, absenceAlertChannel })}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** Rules of the academics for the year (US-31, US-49): scales, subjects, teachers, alert. */
export function AcademicSettingsPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  const canManage =
    year !== null && year.status !== 'CLOSED' && hasPermission(me, 'ACADEMICS_MANAGE');
  // Same rule as the tab: a teacher typing the address lands on the grades, not on a half-empty
  // screen whose teacher list the server refuses.
  if (!hasPermission(me, 'ACADEMICS_OVERSEE')) return <Navigate to="/academics" replace />;
  return (
    <div className="flex flex-col gap-6">
      <AcademicsHeader titleKey="academics.settings.pageTitle" />
      {year ? (
        <>
          <GradingCard yearId={year.schoolYearId} canManage={canManage} />
          <SubjectsCard canManage={canManage} />
          <CoefficientsCard yearId={year.schoolYearId} canManage={canManage} />
          <TeachersCard yearId={year.schoolYearId} canManage={canManage} />
          <AlertCard canManage={canManage} />
        </>
      ) : (
        <div className="card">
          <EmptyState title={t('quickPayment.noOpenYear')} />
        </div>
      )}
    </div>
  );
}
