import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RowAction } from '../../components/RowActions';
import { AddIcon, CloseIcon, RemoveIcon, SearchIcon, ValidateIcon } from '../../icons';
import {
  ACADEMICS_KEY,
  type AcademicClass,
  CLASS_SUBJECTS_KEY,
  fetchClassSubjects,
  saveAssignments,
  type Teacher,
  type TeacherAssignment,
} from './academics-api';
import { ghostButton } from './shared';

interface Pair {
  classId: string;
  subjectId: string;
}
interface OfferedSubject {
  subjectId: string;
  name: string;
  /** The ticked classes that teach it. */
  classIds: string[];
}
interface ClassGroup {
  classId: string;
  className: string;
  sectionCode: string;
  subjects: TeacherAssignment[];
}

/** Over this many classes, a search narrows the pills. */
const FILTER_FROM = 12;

const pairKey = (pair: Pair): string => `${pair.classId}:${pair.subjectId}`;
const toggled = (values: string[], value: string): string[] =>
  values.includes(value) ? values.filter((other) => other !== value) : [...values, value];
const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** One choice among many that can be ticked together; the check says it, not the colour alone. */
function PickPill({
  isOn,
  onClick,
  children,
}: {
  isOn: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border-[1.5px] px-2.5 py-1 text-sm ${isOn ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface text-fg hover:bg-surface-2'}`}
    >
      {isOn ? <ValidateIcon className="size-3" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** A small text button that ticks or unticks a whole group of pills. */
function TickAll({ isAll, name, onClick }: { isAll: boolean; name: string; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t(isAll ? 'academics.settings.untickAllOf' : 'academics.settings.tickAllOf', {
        name,
      })}
      className="rounded-full px-2 py-0.5 text-xs font-medium text-primary hover:bg-surface hover:underline"
    >
      {t(isAll ? 'academics.settings.untickAll' : 'academics.settings.tickAll')}
    </button>
  );
}

/** What the teacher holds, one line per class with its subjects. */
function AssignedList({
  groups,
  onRemove,
}: {
  groups: ClassGroup[];
  onRemove: (pairs: Pair[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-col divide-y divide-border">
      {groups.map((group) => (
        <li key={group.classId} className="flex flex-col gap-1.5 py-2 first:pt-0">
          <div className="flex items-center justify-between gap-3">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{group.className}</span>
              <span className="text-xs text-fg-muted">{t(`sections.${group.sectionCode}`)}</span>
            </span>
            <RowAction
              icon={RemoveIcon}
              tone="danger"
              label={t('academics.settings.removeClassNamed', { name: group.className })}
              onClick={() => onRemove(group.subjects)}
            />
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {group.subjects.map((subject) => (
              <li
                key={subject.subjectId}
                className="inline-flex items-center gap-0.5 rounded-full border border-border bg-surface-2 py-0.5 pl-3 pr-0.5 text-sm"
              >
                {subject.subjectName}
                <button
                  type="button"
                  onClick={() => onRemove([subject])}
                  aria-label={t('academics.settings.removeSubjectNamed', {
                    subject: subject.subjectName,
                    name: group.className,
                  })}
                  title={t('academics.settings.removeSubjectNamed', {
                    subject: subject.subjectName,
                    name: group.className,
                  })}
                  className="grid size-6 place-items-center rounded-full text-fg-muted hover:bg-danger-soft hover:text-danger"
                >
                  <CloseIcon className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/**
 * Classes and subjects a teacher is in charge of this year (US-31). Several classes and several
 * subjects are ticked at once: each subject goes to every ticked class that teaches it.
 */
export function TeacherForm({
  yearId,
  teacher,
  classes,
  onDone,
}: {
  yearId: string;
  teacher: Teacher;
  classes: AcademicClass[];
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const classesLabel = useId();
  const subjectsLabel = useId();
  const [items, setItems] = useState<TeacherAssignment[]>(teacher.assignments);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const subjectQueries = useQueries({
    queries: classIds.map((classId) => ({
      queryKey: [...CLASS_SUBJECTS_KEY, classId],
      queryFn: () => fetchClassSubjects(classId),
    })),
  });

  // Subjects taught in at least one ticked class, with the classes that teach each.
  const offered = new Map<string, OfferedSubject>();
  classIds.forEach((classId, index) => {
    for (const subject of subjectQueries[index]?.data ?? []) {
      const known = offered.get(subject.subjectId);
      if (known) known.classIds.push(classId);
      else offered.set(subject.subjectId, { ...subject, classIds: [classId] });
    }
  });
  const subjects = [...offered.values()].sort((a, b) =>
    a.name.localeCompare(b.name, i18n.language),
  );
  const isLoadingSubjects = subjectQueries.some((query) => query.isPending);
  const subjectsError = subjectQueries.find((query) => query.error)?.error ?? null;
  const pickedSubjectIds = subjectIds.filter((subjectId) => offered.has(subjectId));

  const assigned = new Set(items.map(pairKey));
  const pending: Pair[] = pickedSubjectIds.flatMap((subjectId) =>
    (offered.get(subjectId)?.classIds ?? [])
      .map((classId) => ({ classId, subjectId }))
      .filter((pair) => !assigned.has(pairKey(pair))),
  );
  const toAssignment = (pair: Pair): TeacherAssignment | null => {
    const schoolClass = classes.find((item) => item.classId === pair.classId);
    const subject = offered.get(pair.subjectId);
    return schoolClass && subject
      ? {
          classId: schoolClass.classId,
          className: schoolClass.className,
          sectionCode: schoolClass.sectionCode,
          subjectId: subject.subjectId,
          subjectName: subject.name,
        }
      : null;
  };
  const add = (): void => {
    setItems((all) => [
      ...all,
      ...pending.flatMap((pair) => {
        const item = toAssignment(pair);
        return item ? [item] : [];
      }),
    ]);
    setClassIds([]);
    setSubjectIds([]);
    setFilter('');
  };
  const remove = (pairs: Pair[]): void => {
    const gone = new Set(pairs.map(pairKey));
    setItems((all) => all.filter((item) => !gone.has(pairKey(item))));
  };

  // The classes in the order of the school, each with its subjects by name.
  const order = new Map(classes.map((item, index) => [item.classId, index]));
  const groups = items
    .reduce<ClassGroup[]>((all, item) => {
      const group = all.find((other) => other.classId === item.classId);
      if (group) group.subjects.push(item);
      else all.push({ ...item, subjects: [item] });
      return all;
    }, [])
    .sort(
      (a, b) => (order.get(a.classId) ?? classes.length) - (order.get(b.classId) ?? classes.length),
    )
    .map((group) => ({
      ...group,
      subjects: [...group.subjects].sort((a, b) =>
        a.subjectName.localeCompare(b.subjectName, i18n.language),
      ),
    }));

  const visible = classes.filter((item) => fold(item.className).includes(fold(filter.trim())));
  const sections = visible.reduce<{ code: string; classes: AcademicClass[] }[]>((all, item) => {
    const section = all.find((other) => other.code === item.sectionCode);
    if (section) section.classes.push(item);
    else all.push({ code: item.sectionCode, classes: [item] });
    return all;
  }, []);

  // What is ticked but not added yet is saved too: a tick never silently disappears.
  const wanted = [...items.map(({ classId, subjectId }) => ({ classId, subjectId })), ...pending];
  const saved = new Set(teacher.assignments.map(pairKey));
  const isChanged =
    wanted.length !== saved.size || wanted.some((pair) => !saved.has(pairKey(pair)));
  const save = useMutation({
    mutationFn: () => saveAssignments(teacher.userId, yearId, wanted),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ACADEMICS_KEY });
      onDone();
    },
  });

  return (
    <div className="flex flex-col gap-4">
      {groups.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby={`${classesLabel}-assigned`}>
          <h3
            id={`${classesLabel}-assigned`}
            className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold"
          >
            {t('academics.settings.assignedTitle')}
            <span className="text-xs font-normal text-fg-muted">
              {t('academics.settings.classCount', { count: groups.length })},{' '}
              {t('academics.settings.subjectCount', {
                // Distinct subjects: maths in two classes is one subject, two assignments.
                count: new Set(items.map((item) => item.subjectId)).size,
              })}
            </span>
          </h3>
          <AssignedList groups={groups} onRemove={remove} />
        </section>
      ) : null}

      <section
        className="flex flex-col gap-3 rounded-2xl bg-surface-2 p-3"
        aria-label={t('academics.settings.addAssignment')}
      >
        <div className="flex flex-col gap-2">
          <span id={classesLabel} className="text-sm font-medium">
            {t('academics.settings.stepClasses')}
          </span>
          {classes.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('academics.noClass')}</p>
          ) : null}
          {classes.length > FILTER_FROM ? (
            <label className="flex items-center gap-2 rounded-lg border-[1.5px] border-input-border bg-surface px-2.5 py-1.5">
              <SearchIcon className="size-4 text-fg-muted" aria-hidden />
              <span className="sr-only">{t('academics.settings.filterClasses')}</span>
              <input
                type="search"
                value={filter}
                placeholder={t('academics.settings.filterClasses')}
                onChange={(event) => setFilter(event.target.value)}
                className="w-full bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none"
              />
            </label>
          ) : null}
          {classes.length > 0 && visible.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('academics.settings.noClassMatch')}</p>
          ) : null}
          {sections.map((section) => {
            const sectionName = t(`sections.${section.code}`);
            const ids = section.classes.map((item) => item.classId);
            const isAll = ids.every((id) => classIds.includes(id));
            return (
              <div
                key={section.code}
                role="group"
                aria-label={sectionName}
                className="flex flex-col gap-1 sm:grid sm:grid-cols-[7.5rem_1fr] sm:items-start sm:gap-2"
              >
                <div className="flex items-center gap-1 sm:flex-col sm:items-start sm:gap-0 sm:pt-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    {sectionName}
                  </span>
                  <TickAll
                    isAll={isAll}
                    name={sectionName}
                    onClick={() =>
                      setClassIds((all) =>
                        isAll
                          ? all.filter((id) => !ids.includes(id))
                          : [...all, ...ids.filter((id) => !all.includes(id))],
                      )
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {section.classes.map((item) => (
                    <PickPill
                      key={item.classId}
                      isOn={classIds.includes(item.classId)}
                      onClick={() => setClassIds((all) => toggled(all, item.classId))}
                    >
                      {item.className}
                    </PickPill>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {classIds.length > 0 ? (
          <div className="flex flex-col gap-2" role="group" aria-labelledby={subjectsLabel}>
            <div className="flex items-center gap-2">
              <span id={subjectsLabel} className="text-sm font-medium">
                {t('academics.settings.stepSubjects')}
              </span>
              {subjects.length > 1 ? (
                <TickAll
                  isAll={pickedSubjectIds.length === subjects.length}
                  name={t('academics.settings.stepSubjects')}
                  onClick={() =>
                    setSubjectIds(
                      pickedSubjectIds.length === subjects.length
                        ? []
                        : subjects.map((subject) => subject.subjectId),
                    )
                  }
                />
              ) : null}
            </div>
            {!isLoadingSubjects && subjects.length === 0 ? (
              <p className="text-sm text-fg-muted">
                {t('academics.settings.classesWithoutSubject')}
              </p>
            ) : null}
            {subjects.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {subjects.map((subject) => (
                  <PickPill
                    key={subject.subjectId}
                    isOn={pickedSubjectIds.includes(subject.subjectId)}
                    onClick={() => setSubjectIds((all) => toggled(all, subject.subjectId))}
                  >
                    {subject.name}
                    {subject.classIds.length < classIds.length ? (
                      <span className="text-xs font-normal opacity-80">
                        {t('academics.settings.inSome', {
                          count: subject.classIds.length,
                          total: classIds.length,
                        })}
                      </span>
                    ) : null}
                  </PickPill>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <ErrorNote error={subjectsError} />
        {classIds.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={`${ghostButton} inline-flex items-center gap-1.5 py-1.5`}
              disabled={pending.length === 0}
              onClick={add}
            >
              <AddIcon className="size-4" aria-hidden />
              {pending.length > 0
                ? t('academics.settings.addPairs', { count: pending.length })
                : t('academics.settings.addAssignment')}
            </button>
            {pickedSubjectIds.length > 0 && pending.length === 0 ? (
              <span className="text-sm text-fg-muted">
                {t('academics.settings.alreadyAssigned')}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {t('common.save')}
        </button>
        <button type="button" className={ghostButton} onClick={onDone}>
          {t('common.cancel')}
        </button>
        {isChanged ? (
          <span role="status" className="text-sm text-fg-muted">
            {pending.length > 0
              ? t('academics.settings.unsavedWithTicks', { count: pending.length })
              : t('academics.settings.unsaved')}
          </span>
        ) : null}
      </div>
    </div>
  );
}
