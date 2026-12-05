import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { PublicFrame } from '../../components/PublicFrame';
import { RegisterInvite } from '../register/RegisterInvite';
import { TextField } from '../../components/TextField';
import {
  fetchTestAccounts,
  restoreSession,
  signIn,
  signInAsTestAccount,
  useAtlasSession,
  verifyCode,
} from './atlas-session';

/**
 * Sign-in of the Atlas operators (US-56): e-mail and password, then the 6-digit code received
 * by e-mail. Outside production, the test accounts open in one click.
 */
export function AtlasLoginPage() {
  const { t } = useTranslation();
  const status = useAtlasSession((state) => state.status);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);

  useEffect(() => {
    void restoreSession();
  }, []);

  const testAccounts = useQuery({
    queryKey: ['atlas-test-accounts'],
    queryFn: fetchTestAccounts,
    retry: false,
  });
  const passwordStep = useMutation({
    mutationFn: () => signIn(email, password),
    onSuccess: (challenge) => setChallengeId(challenge),
  });
  const codeStep = useMutation({ mutationFn: () => verifyCode(challengeId ?? '', code) });
  const testStep = useMutation({ mutationFn: signInAsTestAccount });

  if (status === 'signedIn') return <Navigate to="/atlas" replace />;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (challengeId) codeStep.mutate();
    else passwordStep.mutate();
  };
  const restart = (): void => {
    setChallengeId(null);
    setCode('');
    setPassword('');
    codeStep.reset();
    passwordStep.reset();
  };

  return (
    <PublicFrame tagline={t('atlas.tagline')}>
      <div className="flex w-full max-w-md flex-col gap-5">
        <form onSubmit={submit} className="card flex flex-col gap-5 p-6" noValidate>
          <div>
            <h1 className="text-2xl font-bold">
              <span className="highlight">{t('atlas.login.title')}</span>
            </h1>
            <p className="mt-2 text-sm text-fg-muted">
              {challengeId ? t('atlas.login.codeIntro') : t('atlas.login.intro')}
            </p>
          </div>
          {challengeId ? (
            <TextField
              key="code"
              label={t('atlas.login.code')}
              help={t('atlas.login.codeHelp')}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              className="text-center font-display text-2xl tracking-[0.4em]"
            />
          ) : (
            <>
              <TextField
                label={t('atlas.login.email')}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
              <TextField
                label={t('atlas.login.password')}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </>
          )}
          <ErrorNote error={challengeId ? codeStep.error : passwordStep.error} />
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              className="btn"
              disabled={
                passwordStep.isPending ||
                codeStep.isPending ||
                (challengeId ? code.length !== 6 : !email || !password)
              }
            >
              {challengeId ? t('atlas.login.verify') : t('atlas.login.submit')}
            </button>
            {challengeId ? (
              <button type="button" className="text-sm text-primary underline" onClick={restart}>
                {t('atlas.login.restart')}
              </button>
            ) : (
              <Link to="/atlas/forgot-password" className="text-sm text-primary underline">
                {t('login.forgot')}
              </Link>
            )}
          </div>
        </form>

        <RegisterInvite fromAtlas />

        {testAccounts.data?.length ? (
          <section aria-labelledby="test-accounts" className="card border-dashed p-5">
            <h2 id="test-accounts" className="text-sm font-semibold">
              {t('atlas.login.testAccounts')}
            </h2>
            <p className="mt-1 text-xs text-fg-muted">{t('atlas.login.testAccountsHelp')}</p>
            <ul className="mt-3 flex flex-col gap-2">
              {testAccounts.data.map((account) => (
                <li key={account.platformUserId}>
                  <button
                    type="button"
                    onClick={() => testStep.mutate(account.email)}
                    disabled={testStep.isPending}
                    className="w-full rounded-full border border-border px-4 py-2 text-left text-sm hover:border-pastel-fg hover:bg-pastel hover:text-pastel-fg"
                  >
                    {account.email}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <ErrorNote error={testStep.error} />
            </div>
          </section>
        ) : null}
      </div>
    </PublicFrame>
  );
}
