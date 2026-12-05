import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { Modal } from '../../components/Modal';
import { ErrorState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { BackIcon, CallIcon, EditIcon, WhatsAppIcon } from '../../icons';
import { PICTURE_ACCEPT } from '../../lib/pictures';
import { hasPermission, useSession } from '../auth/session';
import { useYears } from '../structure/structure-api';
import { StudentEditForm } from './StudentEditForm';
import {
  removeStudentPhoto,
  sendStudentPhoto,
  type Student,
  studentKey,
  useStudent,
  useStudentPhoto,
  whatsAppLink,
} from './students-api';

const linkButton =
  'flex items-center gap-2 rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-2 text-sm font-medium hover:bg-surface-2';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="font-medium">{children || <span className="text-fg-muted">-</span>}</dd>
    </div>
  );
}

function Photo({ student, canManage }: { student: Student; canManage: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const url = useStudentPhoto(student.studentId, student.hasPhoto);
  const change = useMutation({
    mutationFn: (file: File | null) =>
      file ? sendStudentPhoto(student.studentId, file) : removeStudentPhoto(student.studentId),
    onSuccess: async (saved) => {
      queryClient.setQueryData(studentKey(student.studentId), saved);
      await queryClient.invalidateQueries({
        queryKey: [...studentKey(student.studentId), 'photo'],
      });
    },
  });
  return (
    <div className="flex flex-col items-start gap-2">
      <span className="grid size-28 place-items-center overflow-hidden rounded-2xl border-[1.5px] border-border bg-surface text-center text-xs text-fg-muted">
        {url ? (
          <img src={url} alt={t('studentFile.photoAlt')} className="size-full object-cover" />
        ) : (
          t('enrollment.noPhoto')
        )}
      </span>
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor={id} className="cursor-pointer font-medium text-primary hover:underline">
            {student.hasPhoto ? t('studentFile.changePhoto') : t('studentFile.addPhoto')}
          </label>
          <input
            id={id}
            type="file"
            accept={PICTURE_ACCEPT}
            className="sr-only"
            disabled={change.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) change.mutate(file);
              event.target.value = '';
            }}
          />
          {student.hasPhoto ? (
            <button
              type="button"
              className="font-medium text-danger hover:underline"
              disabled={change.isPending}
              onClick={() => change.mutate(null)}
            >
              {t('studentFile.removePhoto')}
            </button>
          ) : null}
        </div>
      ) : null}
      <ErrorNote error={change.error} />
    </div>
  );
}

/** File of one student (US-13): identity, parents, guardians, enrollments year by year. */
export function StudentPage() {
  const { t, i18n } = useTranslation();
  const { studentId = '' } = useParams();
  const me = useSession((state) => state.me);
  const canManage = hasPermission(me, 'STUDENT_MANAGE');
  const student = useStudent(studentId);
  const years = useYears();
  const [isEditing, setIsEditing] = useState(false);
  const date = useMemo(() => new Intl.DateTimeFormat(i18n.language), [i18n.language]);
  const day = (iso: string): string => date.format(new Date(`${iso}T00:00:00`));

  const back = (
    <Link
      to="/students"
      className="flex items-center gap-1.5 self-start text-sm font-medium text-fg-muted hover:text-fg"
    >
      <BackIcon className="size-4" aria-hidden />
      {t('nav.students')}
    </Link>
  );
  if (student.error)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <div className="card">
          <ErrorState error={student.error} onRetry={() => void student.refetch()} />
        </div>
      </div>
    );
  if (!student.data) return <div className="flex flex-col gap-4">{back}</div>;

  const file = student.data;
  // The most recent enrollment of a year still open to changes is the one the form edits.
  const editable =
    file.enrollments.find((enrollment) =>
      (years.data ?? []).some(
        (year) => year.schoolYearId === enrollment.schoolYearId && year.status !== 'CLOSED',
      ),
    ) ?? null;
  const current = file.enrollments[0];

  return (
    <div className="flex flex-col gap-6">
      {back}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-start gap-5">
          <Photo student={file} canManage={canManage} />
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-bold">
              <span className="highlight">
                {file.firstName} {file.lastName}
              </span>
            </h1>
            <p className="font-display text-xl font-semibold tabular-nums tracking-wide">
              {file.registrationNumber}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {current ? (
                <>
                  <span className="text-fg-muted">
                    {current.className} · {current.schoolYearLabel}
                  </span>
                  <StatusBadge tone={current.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {t(`students.statuses.${current.status}`)}
                  </StatusBadge>
                  {current.kind === 'NEW' ? (
                    <StatusBadge tone="info">{t('students.new')}</StatusBadge>
                  ) : null}
                  {current.isBoarding ? (
                    <StatusBadge tone="neutral">{t('students.boarding')}</StatusBadge>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
        {canManage ? (
          <button
            type="button"
            className="btn flex items-center gap-2"
            onClick={() => setIsEditing(true)}
          >
            <EditIcon className="size-4" aria-hidden />
            {t('studentFile.edit')}
          </button>
        ) : null}
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="file-identity" className="card flex flex-col gap-4 p-5">
          <h2 id="file-identity" className="text-lg font-semibold">
            {t('studentFile.identity')}
          </h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label={t('enrollment.gender')}>{t(`genders.${file.gender}`)}</Detail>
            <Detail label={t('enrollment.bornOn')}>{day(file.bornOn)}</Detail>
            <Detail label={t('enrollment.birthPlace')}>{file.birthPlace}</Detail>
            <Detail label={t('studentFile.neighborhood')}>{file.neighborhood}</Detail>
            <Detail label={t('enrollment.fatherFirstName')}>{file.fatherFirstName}</Detail>
            <Detail label={t('enrollment.motherFullName')}>{file.motherFullName}</Detail>
            <div className="sm:col-span-2">
              <Detail label={t('studentFile.health')}>{file.healthNotes}</Detail>
            </div>
          </dl>
        </section>

        <section aria-labelledby="file-guardians" className="card flex flex-col gap-4 p-5">
          <h2 id="file-guardians" className="text-lg font-semibold">
            {t('studentFile.guardians')}
          </h2>
          <ul className="flex flex-col gap-4">
            {file.guardians.map((guardian) => (
              <li
                key={guardian.guardianId}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="font-medium">
                    {guardian.fullName}{' '}
                    <span className="text-sm font-normal text-fg-muted">
                      ({t(`relationships.${guardian.relationship}`)})
                    </span>
                  </p>
                  <p className="text-sm tabular-nums text-fg-muted">
                    {guardian.phone}
                    {guardian.occupation ? ` · ${guardian.occupation}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <a href={`tel:${guardian.phone}`} className={linkButton}>
                    <CallIcon className="size-4" aria-hidden />
                    {t('studentFile.call')}
                  </a>
                  <a
                    href={whatsAppLink(guardian.phone)}
                    target="_blank"
                    rel="noreferrer"
                    className={linkButton}
                  >
                    <WhatsAppIcon className="size-4" aria-hidden />
                    WhatsApp
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="file-enrollments" className="card flex flex-col gap-3 p-5">
        <h2 id="file-enrollments" className="text-lg font-semibold">
          {t('studentFile.enrollments')}
        </h2>
        <div className="overflow-x-auto">
          <table aria-labelledby="file-enrollments" className="w-full text-left text-sm">
            <thead className="text-fg-muted">
              <tr>
                {(['year', 'class', 'kind', 'enrolledOn', 'status'] as const).map((column) => (
                  <th key={column} scope="col" className="py-1.5 pr-3 font-medium">
                    {t(`studentFile.columns.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {file.enrollments.map((enrollment) => (
                <tr key={enrollment.enrollmentId} className="border-t border-border">
                  <td className="py-2 pr-3 font-medium">{enrollment.schoolYearLabel}</td>
                  <td className="py-2 pr-3">{enrollment.className}</td>
                  <td className="py-2 pr-3">{t(`students.kinds.${enrollment.kind}`)}</td>
                  <td className="py-2 pr-3">{day(enrollment.enrolledOn)}</td>
                  <td className="py-2">
                    <StatusBadge tone={enrollment.status === 'ACTIVE' ? 'success' : 'neutral'}>
                      {t(`students.statuses.${enrollment.status}`)}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {isEditing ? (
        <Modal
          title={t('studentFile.editTitle', { name: `${file.firstName} ${file.lastName}` })}
          onClose={() => setIsEditing(false)}
        >
          <StudentEditForm
            student={file}
            enrollment={editable}
            onDone={() => setIsEditing(false)}
          />
        </Modal>
      ) : null}
    </div>
  );
}
