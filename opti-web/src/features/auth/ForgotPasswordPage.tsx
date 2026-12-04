import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { PublicFrame } from '../../components/PublicFrame';
import { TextField } from '../../components/TextField';
import { OkIcon } from '../../icons';
import { requestPasswordReset } from './session';

/** Asks for a reset link; the answer never says whether the identifier exists. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [identifier, setIdentifier] = useState('');
  const request = useMutation({ mutationFn: () => requestPasswordReset(identifier) });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    request.mutate();
  };

  return (
    <PublicFrame>
      <form onSubmit={submit} className="card flex w-full max-w-md flex-col gap-5 p-6" noValidate>
        <div>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('forgot.title')}</span>
          </h1>
          <p className="mt-2 text-sm text-fg-muted">{t('forgot.intro')}</p>
        </div>
        {request.isSuccess ? (
          <p className="flex items-start gap-2 rounded-xl bg-success-soft px-3 py-2 text-sm font-medium text-success">
            <OkIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('forgot.done')}
          </p>
        ) : (
          <>
            <TextField
              label={t('login.identifier')}
              help={t('login.identifierHelp')}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              autoComplete="username"
              required
            />
            <ErrorNote error={request.error} />
            <div>
              <button
                type="submit"
                className="btn"
                disabled={request.isPending || identifier.trim().length < 3}
              >
                {t('forgot.submit')}
              </button>
            </div>
          </>
        )}
        <Link to="/login" className="text-sm text-primary underline">
          {t('forgot.back')}
        </Link>
      </form>
    </PublicFrame>
  );
}
