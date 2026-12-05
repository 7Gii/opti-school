import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useParams } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { getJson } from '../../lib/api';
import { PublicFrame } from '../../components/PublicFrame';
import { RegisterInvite } from '../register/RegisterInvite';
import { returnPath } from './return-path';
import { TextField } from '../../components/TextField';
import {
  chooseSchool,
  fetchTestAccounts,
  type LoginStep,
  restoreSession,
  signIn,
  signInAsTestAccount,
  useSession,
  verifyCode,
} from './session';

interface SchoolSignIn {
  code: string;
  name: string;
}

/**
 * Sign-in of the school accounts (US-01): e-mail and password; then the school when
 * the account belongs to several, and the code received by e-mail when the role asks for it.
 * Opened from the link of a school (/ecole/<code>, decision of 05/12/2026), it shows the name of
 * the school and signs in to it alone, without the choice of school.
 */
export function LoginPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const { code: schoolCode } = useParams();
  const school = useQuery({
    queryKey: ['school-sign-in', schoolCode],
    queryFn: () =>
      getJson<SchoolSignIn>(`/api/v1/auth/schools/${encodeURIComponent(schoolCode ?? '')}`),
    enabled: Boolean(schoolCode),
    retry: false,
  });
  // An unknown or closed school: the page says so and signs in to the platform as usual.
  const scopedCode = school.data?.code;
  const status = useSession((state) => state.status);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<LoginStep | null>(null);

  useEffect(() => {
    void restoreSession();
  }, []);

  const testAccounts = useQuery({
    queryKey: ['test-accounts'],
    queryFn: fetchTestAccounts,
    retry: false,
  });
  const advance = useMutation({
    mutationFn: (action: () => Promise<LoginStep>) => action(),
    onSuccess: (next) => setStep(next),
  });

  if (status === 'signedIn') return <Navigate to={returnPath(location.state)} replace />;

  const challengeId = step?.next === 'MFA' ? step.challengeId : null;
  const choice = step?.next === 'CHOOSE_SCHOOL' ? step : null;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (challengeId) advance.mutate(() => verifyCode(challengeId, code));
    else if (!choice) advance.mutate(() => signIn(email, password, scopedCode));
  };
  const restart = (): void => {
    setStep(null);
    setCode('');
    setPassword('');
    advance.reset();
  };

  return (
    <PublicFrame>
      <div className="flex w-full max-w-md flex-col gap-5">
        <form onSubmit={submit} className="card flex flex-col gap-5 p-6" noValidate>
          <div>
            {school.data ? (
              <p className="mb-1 text-sm font-semibold uppercase tracking-wide text-fg-muted">
                {school.data.name}
              </p>
            ) : null}
            <h1 className="text-2xl font-bold">
              <span className="highlight">{t('login.title')}</span>
            </h1>
            <p className="mt-2 text-sm text-fg-muted">
              {challengeId
                ? t('login.codeIntro')
                : choice
                  ? t('login.chooseIntro')
                  : t('login.intro')}
            </p>
            {school.isError ? (
              <p
                role="status"
                className="mt-3 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning"
              >
                {t('login.unknownSchool')}
              </p>
            ) : null}
          </div>

          {choice ? (
            <ul className="flex flex-col gap-2" aria-label={t('login.chooseSchool')}>
              {choice.schools.map((school) => (
                <li key={school.schoolId}>
                  <button
                    type="button"
                    disabled={advance.isPending}
                    onClick={() =>
                      advance.mutate(() => chooseSchool(choice.selectionToken, school.schoolId))
                    }
                    className="group flex w-full items-center justify-between gap-3 rounded-xl border-[1.5px] border-border px-4 py-3 text-left hover:border-pastel-fg hover:bg-pastel hover:text-pastel-fg"
                  >
                    <span className="font-medium">{school.name}</span>
                    <span className="text-xs text-fg-muted group-hover:text-pastel-fg">
                      {school.code}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : challengeId ? (
            <TextField
              key="code"
              label={t('login.code')}
              help={t('login.codeHelp')}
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
                label={t('login.email')}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
              <TextField
                label={t('login.password')}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </>
          )}

          <ErrorNote error={advance.error} />

          <div className="flex flex-wrap items-center gap-4">
            {choice ? null : (
              <button
                type="submit"
                className="btn"
                disabled={
                  advance.isPending || (challengeId ? code.length !== 6 : !email || !password)
                }
              >
                {challengeId ? t('login.verify') : t('login.submit')}
              </button>
            )}
            {step ? (
              <button type="button" className="text-sm text-primary underline" onClick={restart}>
                {t('login.restart')}
              </button>
            ) : (
              <Link to="/forgot-password" className="text-sm text-primary underline">
                {t('login.forgot')}
              </Link>
            )}
          </div>
        </form>

        {/* The page of a school speaks to its members: no invitation to open another one. */}
        {!step && !schoolCode ? <RegisterInvite /> : null}

        {!step && !schoolCode && testAccounts.data?.length ? (
          <section aria-labelledby="test-accounts" className="card border-dashed p-5">
            <h2 id="test-accounts" className="text-sm font-semibold">
              {t('login.testAccounts')}
            </h2>
            <p className="mt-1 text-xs text-fg-muted">{t('login.testAccountsHelp')}</p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {testAccounts.data.map((account) => (
                <li key={account.email}>
                  <button
                    type="button"
                    onClick={() => advance.mutate(() => signInAsTestAccount(account.email))}
                    disabled={advance.isPending}
                    className="group flex w-full flex-col rounded-xl border border-border px-3.5 py-2 text-left text-sm hover:border-pastel-fg hover:bg-pastel hover:text-pastel-fg"
                  >
                    <span className="font-medium">
                      {account.roles.map((role) => t(`roles.${role}`)).join(', ')}
                    </span>
                    <span className="text-xs text-fg-muted group-hover:text-pastel-fg">
                      {account.email}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </PublicFrame>
  );
}
