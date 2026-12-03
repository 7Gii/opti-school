import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import {
  ACADEMICS_KEY,
  type AcademicClass,
  type ClassSubject,
  saveClassSubjects,
  type Subject,
} from './academics-api';

const plain = (value: string): string => String(Number(value));

/**
 * Subjects taught in a class and their coefficients (US-49). A subject left empty is not
 * taught; the same choice may be given to other classes of the section at once.
 */
export function CoefficientsForm({
  schoolClass,
  siblings,
  subjects,
  current,
  onDone,
}: {
  schoolClass: AcademicClass;
  siblings: AcademicClass[];
  subjects: Subject[];
  current: ClassSubject[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(current.map((item) => [item.subjectId, plain(item.coefficient)])),
  );
  const [also, setAlso] = useState<string[]>([]);
  const offered = subjects.filter((subject) => subject.isActive || subject.subjectId in values);
  const filled = Object.entries(values).filter(([, value]) => value.trim() !== '');
  const isValid = filled.every(
    ([, value]) => /^\d{1,2}([.,]\d{1,2})?$/.test(value) && Number(value.replace(',', '.')) > 0,
  );
  const save = useMutation({
    mutationFn: () =>
      saveClassSubjects(
        [schoolClass.classId, ...also],
        filled.map(([subjectId, value]) => ({
          subjectId,
          coefficient: String(Number(value.replace(',', '.'))),
        })),
      ),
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
      <p className="text-sm text-fg-muted">{t('academics.settings.coefficientsHelp')}</p>
      {offered.length === 0 ? (
        <p className="text-sm font-medium">{t('academics.settings.noSubject')}</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {offered.map((subject) => (
          <li key={subject.subjectId} className="flex items-center justify-between gap-4 py-2">
            <label htmlFor={`coefficient-${subject.subjectId}`} className="font-medium">
              {subject.name}
            </label>
            <input
              id={`coefficient-${subject.subjectId}`}
              inputMode="decimal"
              value={values[subject.subjectId] ?? ''}
              onChange={(event) =>
                setValues((all) => ({ ...all, [subject.subjectId]: event.target.value }))
              }
              className="w-20 rounded-xl border-[1.5px] border-input-border bg-surface px-3 py-1.5 text-right tabular-nums"
            />
          </li>
        ))}
      </ul>
      {siblings.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t('academics.settings.alsoApply')}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {siblings.map((item) => (
              <label key={item.classId} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={also.includes(item.classId)}
                  onChange={() =>
                    setAlso((ids) =>
                      ids.includes(item.classId)
                        ? ids.filter((id) => id !== item.classId)
                        : [...ids, item.classId],
                    )
                  }
                />
                {item.className}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {!isValid ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('academics.settings.coefficientInvalid')}
        </p>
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
