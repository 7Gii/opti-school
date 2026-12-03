import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AlertIcon, EmptyIcon } from '../icons';
import { ApiError } from '../lib/api';

/** Nothing to show yet: says so, and what to do next. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <EmptyIcon className="size-8 text-fg-muted" aria-hidden />
      <p className="font-semibold">{title}</p>
      {children ? <div className="text-sm text-fg-muted">{children}</div> : null}
    </div>
  );
}

/** A list that could not load: the translated code of the API, and a way to try again. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t, i18n } = useTranslation();
  const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
  const key = i18n.exists(`errors.${code}`) ? `errors.${code}` : 'errors.INTERNAL_ERROR';
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <AlertIcon className="size-8 text-danger" aria-hidden />
      <p className="font-medium text-danger">{t(key, { minutes: 15 })}</p>
      {onRetry ? (
        <button type="button" className="btn" onClick={onRetry}>
          {t('common.retry')}
        </button>
      ) : null}
    </div>
  );
}
