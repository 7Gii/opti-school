import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import { OkIcon } from '../icons';
import { ApiError } from '../lib/api';
import { ErrorNote } from './ErrorNote';
import { TextField } from './TextField';

const MIN_LENGTH = 10;

interface SetPasswordFormProps {
  /** Saves the password with the one-time token of the link. */
  save: (token: string, password: string) => Promise<void>;
  loginPath: string;
}

/** A person sets its own password from a one-time link (invitation or forgotten password). */
export function SetPasswordForm({ save, loginPath }: SetPasswordFormProps) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const mutation = useMutation({ mutationFn: () => save(token, password) });
  const mismatch = confirmation.length > 0 && confirmation !== password;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    mutation.mutate();
  };

  return (
    <form onSubmit={submit} className="card flex w-full max-w-md flex-col gap-5 p-6" noValidate>
      <div>
        <h1 className="text-2xl font-bold">
          <span className="highlight">{t('password.title')}</span>
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{t('password.intro')}</p>
      </div>
      {mutation.isSuccess ? (
        <>
          <p className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-sm font-medium text-success">
            <OkIcon className="size-4" aria-hidden />
            {t('password.done')}
          </p>
          <Link to={loginPath} className="btn self-start">
            {t('login.submit')}
          </Link>
        </>
      ) : (
        <>
          <TextField
            label={t('password.password')}
            help={t('password.passwordHelp')}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={MIN_LENGTH}
            maxLength={128}
            required
          />
          <TextField
            label={t('password.confirmation')}
            help={mismatch ? t('password.mismatch') : undefined}
            type="password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="new-password"
            aria-invalid={mismatch}
            required
          />
          <ErrorNote error={token ? mutation.error : new ApiError('LINK_INVALID', 400)} />
          <div>
            <button
              type="submit"
              className="btn"
              disabled={
                !token ||
                mutation.isPending ||
                password.length < MIN_LENGTH ||
                password !== confirmation
              }
            >
              {t('password.submit')}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
