import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { version } from '../../package.json';
import { useSession } from '../features/auth/session';
import { useSchoolLogo } from '../features/school/school-api';
import {
  AcademicsIcon,
  BrandIcon,
  CanteenIcon,
  ExpensesIcon,
  FeesIcon,
  SchoolIcon,
  StaffIcon,
  StudentsIcon,
} from '../icons';
import { Modal } from './Modal';
import { SchoolLogo } from './SchoolLogo';

// What the application covers, each with the icon of its menu; labels under about.modules.
const MODULES = [
  { code: 'students', Icon: StudentsIcon },
  { code: 'fees', Icon: FeesIcon },
  { code: 'expenses', Icon: ExpensesIcon },
  { code: 'staff', Icon: StaffIcon },
  { code: 'academics', Icon: AcademicsIcon },
  { code: 'services', Icon: CanteenIcon },
] as const;

interface AboutDialogProps {
  onClose: () => void;
  /** False in the Atlas console, which is of no school even with a school session beside it. */
  withSchool?: boolean;
}

/**
 * What the application is and which version runs, opened from the account menu. The school of
 * the account comes first, as the label on the cover of a notebook: its logo and its name; an
 * Atlas account has no school and sees the application only. The version is the one of the
 * package, so a support request can name the build without any server call.
 */
export function AboutDialog({ onClose, withSchool = true }: AboutDialogProps) {
  const { t } = useTranslation();
  const school = useSession((state) => (withSchool ? (state.me?.school ?? null) : null));
  const logoUrl = useSchoolLogo();
  const coversId = useId();

  return (
    <Modal title={t('about.title')} onClose={onClose}>
      {school ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl bg-surface-2 px-4 pb-6 pt-7 text-center">
          <SchoolLogo url={logoUrl} alt={t('about.schoolLogo')} className="size-24 text-fg-muted">
            <SchoolIcon className="size-10" aria-hidden />
          </SchoolLogo>
          <div className="flex min-w-0 max-w-full flex-col gap-1.5">
            <span className="text-sm text-fg-muted">{t('about.school')}</span>
            <span className="break-words font-display text-2xl font-bold leading-snug">
              <span className="highlight">{school.name}</span>
            </span>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 shrink-0 -rotate-6 place-items-center rounded-xl border-[1.5px] border-pastel-fg bg-pastel text-pastel-fg">
          <BrandIcon className="size-5" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-lg font-bold leading-tight">{t('app.name')}</span>
          <span className="text-sm text-fg-muted">{t('about.description')}</span>
        </div>
        <span className="rounded-full border border-border px-3 py-1 text-xs font-medium tabular-nums text-fg-muted">
          {t('about.version', { version })}
        </span>
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <h3 id={coversId} className="text-sm font-semibold">
          {t('about.modulesLabel')}
        </h3>
        <ul aria-labelledby={coversId} className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
          {MODULES.map(({ code, Icon }) => (
            <li key={code} className="flex items-center gap-2.5 text-sm">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-pastel text-pastel-fg">
                <Icon className="size-4" aria-hidden />
              </span>
              {t(`about.modules.${code}`)}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
