import { useTranslation } from 'react-i18next';

import { AlertIcon } from '../icons';
import { ApiError } from '../lib/api';

/** Translates the code of an API error; never a technical message (ui-ux.md rule 7). */
export function ErrorNote({ error }: { error: unknown }) {
  const { t, i18n } = useTranslation();
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
  const key = i18n.exists(`errors.${code}`) ? `errors.${code}` : 'errors.INTERNAL_ERROR';
  const minutes =
    error instanceof ApiError && error.retryAfterSeconds
      ? Math.ceil(error.retryAfterSeconds / 60)
      : 15;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
    >
      <AlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t(key, { minutes })}
    </p>
  );
}
