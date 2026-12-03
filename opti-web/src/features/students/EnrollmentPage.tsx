import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { EmptyState } from '../../components/States';
import { BackIcon, OkIcon } from '../../icons';
import { hasPermission, useSession } from '../auth/session';
import { useActiveYear, useYears } from '../structure/structure-api';
import { EnrollmentForm, type EnrollmentResult } from './EnrollmentForm';

function Enrolled({ result, onAgain }: { result: EnrollmentResult; onAgain: () => void }) {
  const { t } = useTranslation();
  const { student } = result;
  const enrollment = student.enrollments[0];
  return (
    <section role="status" className="card flex max-w-xl flex-col gap-4 p-6">
      <div className="flex items-center gap-2 text-success">
        <OkIcon className="size-5" aria-hidden />
        <h2 className="text-lg font-semibold">{t('enrollment.done.title')}</h2>
      </div>
      <p>
        {t('enrollment.done.line', {
          name: `${student.firstName} ${student.lastName}`,
          className: enrollment?.className ?? '',
          year: enrollment?.schoolYearLabel ?? '',
        })}
      </p>
      <div>
        <span className="text-sm text-fg-muted">{t('enrollment.done.number')}</span>
        <p className="font-display text-3xl font-bold tracking-wide">
          {student.registrationNumber}
        </p>
      </div>
      {result.photoFailed ? (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium text-warning">
          {t('enrollment.done.photoFailed')}
        </p>
      ) : null}
      <div>
        <button type="button" className="btn" onClick={onAgain}>
          {t('enrollment.done.again')}
        </button>
      </div>
    </section>
  );
}

/** Enrollment of a new student (US-08), in the school year chosen in the top bar. */
export function EnrollmentPage() {
  const { t } = useTranslation();
  const me = useSession((state) => state.me);
  const years = useYears();
  const year = useActiveYear();
  const [result, setResult] = useState<EnrollmentResult | null>(null);
  // A new key empties the form for the next student.
  const [round, setRound] = useState(0);

  let body;
  if (!hasPermission(me, 'STUDENT_MANAGE')) body = <EmptyState title={t('enrollment.forbidden')} />;
  else if (result)
    body = (
      <Enrolled
        result={result}
        onAgain={() => {
          setResult(null);
          setRound((value) => value + 1);
        }}
      />
    );
  else if (!year)
    body = years.isPending ? null : (
      <EmptyState title={t('enrollment.noYear')}>{t('enrollment.noYearHelp')}</EmptyState>
    );
  else if (year.status === 'CLOSED')
    body = (
      <EmptyState title={t('enrollment.closedYear', { year: year.label })}>
        {t('enrollment.closedYearHelp')}
      </EmptyState>
    );
  else body = <EnrollmentForm key={round} year={year} onDone={setResult} />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          to="/students"
          className="flex items-center gap-1.5 self-start text-sm font-medium text-fg-muted hover:text-fg"
        >
          <BackIcon className="size-4" aria-hidden />
          {t('nav.students')}
        </Link>
        <h1 className="text-3xl font-bold">
          <span className="highlight">{t('enrollment.title')}</span>
        </h1>
        <p className="text-fg-muted">{t('enrollment.intro')}</p>
      </header>
      {body}
    </div>
  );
}
