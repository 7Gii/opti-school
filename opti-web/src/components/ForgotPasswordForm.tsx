import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { OkIcon } from '../icons';
import { ErrorNote } from './ErrorNote';
import { TextField } from './TextField';

/**
 * Asks for a reset link, for a school account or an Atlas operator; the answer never says
 * whether the e-mail has an account.
 */
export function ForgotPasswordForm({
  request,
  loginPath,
}: {
  request: (email: string) => Promise<void>;
  loginPath: string;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => request(email) });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    send.mutate();
  };

  return (
    <form onSubmit={submit} className="card flex w-full max-w-md flex-col gap-5 p-6" noValidate>
      <div>
        <h1 className="text-2xl font-bold">
          <span className="highlight">{t('forgot.title')}</span>
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{t('forgot.intro')}</p>
      </div>
      {send.isSuccess ? (
        <p className="flex items-start gap-2 rounded-xl bg-success-soft px-3 py-2 text-sm font-medium text-success">
          <OkIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('forgot.done')}
        </p>
      ) : (
        <>
          <TextField
            label={t('login.email')}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            required
          />
          <ErrorNote error={send.error} />
          <div>
            <button
              type="submit"
              className="btn"
              disabled={send.isPending || email.trim().length < 3}
            >
              {t('forgot.submit')}
            </button>
          </div>
        </>
      )}
      <Link to={loginPath} className="text-sm text-primary underline">
        {t('forgot.back')}
      </Link>
    </form>
  );
}
