import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { StatusBadge } from '../../components/StatusBadge';
import { type StudentListItem, useStudentPhotos } from './students-api';

/**
 * One page of the students as cards, the photo in large (US-12): to put a face on a name, or
 * to see at a glance which files still lack a photo. A student without a photo shows initials.
 */
export function StudentCards({ title, rows }: { title: string; rows: StudentListItem[] }) {
  const { t } = useTranslation();
  const photos = useStudentPhotos(rows);

  return (
    <ul
      aria-label={title}
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
    >
      {rows.map((row) => {
        const photo = photos.get(row.studentId);
        return (
          <li
            key={row.studentId}
            className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface"
          >
            <Link
              to={`/students/${row.studentId}`}
              className="group flex flex-1 flex-col"
              aria-label={`${row.lastName} ${row.firstName}`}
            >
              {photo ? (
                // The name is written under the photo: the picture itself needs no other text.
                <img
                  src={photo}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full bg-surface-2 object-cover"
                />
              ) : (
                <span
                  className="grid aspect-square w-full place-items-center bg-pastel font-display text-4xl font-bold text-pastel-fg"
                  aria-hidden
                >
                  {`${row.firstName.charAt(0)}${row.lastName.charAt(0)}`.toUpperCase()}
                </span>
              )}
              <span className="flex flex-col gap-0.5 px-3 pt-3">
                <span className="font-semibold leading-tight group-hover:underline">
                  {row.lastName} {row.firstName}
                </span>
                <span className="text-xs tabular-nums text-fg-muted">{row.registrationNumber}</span>
                <span className="text-sm text-fg-muted">{row.className}</span>
              </span>
            </Link>
            <div className="flex flex-wrap gap-1.5 px-3 pb-3 pt-2">
              <StatusBadge tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}>
                {t(`students.statuses.${row.status}`)}
              </StatusBadge>
              {row.kind === 'NEW' ? (
                <StatusBadge tone="info">{t('students.new')}</StatusBadge>
              ) : null}
              {row.isBoarding ? (
                <StatusBadge tone="neutral">{t('students.boarding')}</StatusBadge>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
