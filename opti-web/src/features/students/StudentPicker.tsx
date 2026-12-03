import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { RequiredMark } from '../../components/RequiredMark';
import { SearchIcon } from '../../icons';
import { useDebounced } from '../../lib/use-debounced';
import { fetchStudents, NO_FILTER, type StudentListItem, STUDENTS_KEY } from './students-api';

interface StudentPickerProps {
  yearId: string;
  value: StudentListItem | null;
  onChange: (student: StudentListItem | null) => void;
  error?: string;
  /** Shows the star of a required field after the label. */
  required?: boolean;
}

/**
 * Finds a student of the year by name, registration number or phone of the guardian. The search
 * goes to the server in the body of a POST, never in a URL (rules.md section 14).
 */
export function StudentPicker({
  yearId,
  value,
  onChange,
  error,
  required = false,
}: StudentPickerProps) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const found = useQuery({
    queryKey: [...STUDENTS_KEY, 'picker', yearId, search],
    enabled: search.length >= 2 && value === null,
    queryFn: () =>
      fetchStudents(yearId, NO_FILTER, {
        search,
        sort: null,
        direction: 'asc',
        page: 1,
        pageSize: 10,
      }),
  });

  if (value)
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">
          {t('studentPicker.label')}
          {required ? <RequiredMark /> : null}
        </span>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border-[1.5px] border-pastel-fg bg-pastel px-3.5 py-2.5 text-pastel-fg">
          <span className="font-semibold">
            {value.firstName} {value.lastName}
          </span>
          <span className="text-sm">
            {value.registrationNumber} · {value.className}
          </span>
          <button
            type="button"
            className="ml-auto text-sm font-medium underline"
            onClick={() => {
              setText('');
              onChange(null);
            }}
          >
            {t('studentPicker.change')}
          </button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t('studentPicker.label')}
        {required ? <RequiredMark /> : null}
      </label>
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
          aria-hidden
        />
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('studentPicker.placeholder')}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`w-full rounded-xl border-[1.5px] bg-surface py-2.5 pl-9 pr-3.5 text-fg placeholder:text-fg-muted ${error ? 'border-danger' : 'border-input-border'}`}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
      {search.length >= 2 && found.data ? (
        found.data.items.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('studentPicker.none')}</p>
        ) : (
          <ul aria-label={t('studentPicker.results')} className="flex flex-col">
            {found.data.items.map((student) => (
              <li key={student.enrollmentId}>
                <button
                  type="button"
                  onClick={() => onChange(student)}
                  className="flex w-full flex-wrap items-baseline gap-x-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
                >
                  <span className="font-medium">
                    {student.firstName} {student.lastName}
                  </span>
                  <span className="text-sm text-fg-muted">
                    {student.registrationNumber} · {student.className}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
