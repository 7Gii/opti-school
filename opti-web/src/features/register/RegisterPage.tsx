import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { type CountryChoice, CountryPicker } from '../../components/CountryPicker';
import { ErrorNote } from '../../components/ErrorNote';
import { PublicFrame } from '../../components/PublicFrame';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { OkIcon } from '../../icons';
import { getJson, requestJson } from '../../lib/api';
import { useDebounced } from '../../lib/use-debounced';

import { SCHOOL_CODE_PATTERN, suggestSchoolCode, toSchoolCode } from './school-code';

interface AppInfo {
  selfRegistration?: { enabled: boolean; countries: CountryChoice[] };
}

interface Registered {
  schoolId: string;
  code: string;
  name: string;
  welcomeMailSent: boolean;
}

const PASSWORD_MIN_LENGTH = 10;

/** Public page where a school opens its own space (US-55). */
export function RegisterPage() {
  const { t } = useTranslation();
  const info = useQuery({
    queryKey: ['app-info'],
    queryFn: () => getJson<AppInfo>('/api/v1/app-info'),
  });
  const [schoolName, setSchoolName] = useState('');
  // Null while the code follows the name of the school; typed once, it belongs to the person.
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const code = typedCode ?? suggestSchoolCode(schoolName);
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  // One key for the life of the form: a double click or a retry never opens two schools.
  const idempotencyKey = useRef(crypto.randomUUID());

  const countries = info.data?.selfRegistration?.countries ?? [];
  const country = countryCode ?? countries[0]?.code ?? '';
  const settledCode = useDebounced(code, 400);
  const codeIsValid = SCHOOL_CODE_PATTERN.test(code);
  const availability = useQuery({
    queryKey: ['register-code', settledCode],
    queryFn: () =>
      getJson<{ available: boolean }>(
        `/api/v1/auth/register/code-available?code=${encodeURIComponent(settledCode)}`,
      ),
    enabled: SCHOOL_CODE_PATTERN.test(settledCode) && settledCode === code,
    retry: false,
  });
  const available = codeIsValid && settledCode === code ? availability.data?.available : undefined;

  const register = useMutation({
    mutationFn: () =>
      requestJson<Registered>('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey.current },
        body: {
          schoolName: schoolName.trim(),
          code,
          countryCode: country,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          password,
        },
      }),
  });

  const mismatch = confirmation.length > 0 && confirmation !== password;
  const ready =
    schoolName.trim().length >= 2 &&
    codeIsValid &&
    available !== false &&
    country !== '' &&
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    email.includes('@') &&
    password.length >= PASSWORD_MIN_LENGTH &&
    password === confirmation;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (ready) register.mutate();
  };

  if (info.data && !info.data.selfRegistration?.enabled)
    return (
      <PublicFrame>
        <div className="card flex w-full max-w-md flex-col gap-4 p-6">
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('register.title')}</span>
          </h1>
          <p className="text-sm text-fg-muted">{t('register.closed')}</p>
          <Link to="/login" className="text-sm text-primary underline">
            {t('register.toLogin')}
          </Link>
        </div>
      </PublicFrame>
    );

  if (register.data)
    return (
      <PublicFrame>
        <div className="card flex w-full max-w-md flex-col gap-4 p-6">
          <p className="hand">{t('register.doneNote')}</p>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{register.data.name}</span>
          </h1>
          <p className="flex items-start gap-2 rounded-xl bg-success-soft px-3 py-2 text-sm font-medium text-success">
            <OkIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('register.done', { code: register.data.code })}
          </p>
          <p className="text-sm text-fg-muted">
            {register.data.welcomeMailSent ? t('register.mailSent') : t('register.mailNotSent')}
          </p>
          <Link to="/login" className="btn self-start">
            {t('login.submit')}
          </Link>
        </div>
      </PublicFrame>
    );

  return (
    <PublicFrame>
      <form onSubmit={submit} className="card flex w-full max-w-xl flex-col gap-5 p-6" noValidate>
        <div>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('register.title')}</span>
          </h1>
          <p className="mt-2 text-sm text-fg-muted">{t('register.intro')}</p>
        </div>
        <TextField
          label={t('register.schoolName')}
          value={schoolName}
          onChange={(event) => setSchoolName(event.target.value)}
          maxLength={200}
          autoComplete="organization"
          required
        />
        <div className="flex flex-col gap-1.5">
          <TextField
            label={t('register.code')}
            help={t('register.codeHelp')}
            value={code}
            onChange={(event) => setTypedCode(toSchoolCode(event.target.value))}
            maxLength={20}
            autoCapitalize="characters"
            aria-invalid={available === false}
            required
          />
          <div aria-live="polite" className="min-h-5">
            {available === true ? (
              <StatusBadge tone="success">{t('register.codeFree')}</StatusBadge>
            ) : null}
            {available === false ? (
              <StatusBadge tone="danger">{t('register.codeTaken')}</StatusBadge>
            ) : null}
          </div>
        </div>
        <CountryPicker
          label={t('register.country')}
          countries={countries}
          value={country}
          onChange={setCountryCode}
          required
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('register.firstName')}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            maxLength={100}
            autoComplete="given-name"
            required
          />
          <TextField
            label={t('register.lastName')}
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            maxLength={100}
            autoComplete="family-name"
            required
          />
        </div>
        <TextField
          label={t('register.email')}
          help={t('register.emailHelp')}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          maxLength={254}
          autoComplete="email"
          required
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('password.password')}
            help={t('password.passwordHelp')}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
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
        </div>
        <ErrorNote error={register.error ?? info.error} />
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="btn" disabled={!ready || register.isPending}>
            {register.isPending ? t('register.pending') : t('register.submit')}
          </button>
          <Link to="/login" className="text-sm text-primary underline">
            {t('register.toLogin')}
          </Link>
        </div>
      </form>
    </PublicFrame>
  );
}
