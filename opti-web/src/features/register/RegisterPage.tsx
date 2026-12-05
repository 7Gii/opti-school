import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { PublicFrame } from '../../components/PublicFrame';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { Turnstile } from '../../components/Turnstile';
import { OkIcon } from '../../icons';
import { getJson, requestJson } from '../../lib/api';
import { countryName } from '../../lib/format';
import { useDebounced } from '../../lib/use-debounced';

import { SCHOOL_CODE_PATTERN, suggestSchoolCode, toSchoolCode } from './school-code';

interface AppInfo {
  selfRegistration?: {
    /** Countries open to registration, by ISO 3166-1 alpha-2 code. */
    countries: { code: string }[];
    /** Cloudflare Turnstile site key; null when the check is off (emulation captchaOptional). */
    captchaSiteKey?: string | null;
  };
}

interface Registered {
  schoolId: string;
  code: string;
  name: string;
  welcomeMailSent: boolean;
}

const PASSWORD_MIN_LENGTH = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Action of the Turnstile widget, checked again by the API. */
const CAPTCHA_ACTION = 'register';

/** Public page where a school opens its own space (US-55). */
export function RegisterPage() {
  const { t, i18n } = useTranslation();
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
  // Field errors show once the person tried to send the form, never while typing.
  const [isChecked, setIsChecked] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaGeneration, setCaptchaGeneration] = useState(0);
  const [isCaptchaDown, setIsCaptchaDown] = useState(false);
  const captchaSiteKey = info.data?.selfRegistration?.captchaSiteKey ?? null;
  const takeToken = useCallback((token: string | null) => {
    setCaptchaToken(token);
    if (token) setIsCaptchaDown(false);
  }, []);
  const markCaptchaDown = useCallback(() => setIsCaptchaDown(true), []);

  // A searchable list (ui-ux.md rule 3), with no country chosen in advance: there is no default
  // country (decision of 04/12/2026). The currency follows the country, it is not shown here.
  const countryOptions = (info.data?.selfRegistration?.countries ?? [])
    .map(({ code: value }) => ({ value, label: countryName(value, i18n.language) }))
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  const country = countryCode ?? '';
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
          ...(captchaToken ? { captchaToken } : {}),
        },
      }),
    // A Turnstile token serves once: any refusal asks for a fresh check.
    onError: () => {
      setCaptchaToken(null);
      setCaptchaGeneration((generation) => generation + 1);
    },
  });

  const mismatch = confirmation.length > 0 && confirmation !== password;
  const errors = {
    schoolName: schoolName.trim().length >= 2 ? null : t('register.errors.schoolName'),
    code: codeIsValid ? null : t('register.errors.code'),
    country: country ? null : t('register.errors.required'),
    firstName: firstName.trim() ? null : t('register.errors.required'),
    lastName: lastName.trim() ? null : t('register.errors.required'),
    email: EMAIL.test(email.trim()) ? null : t('register.errors.email'),
    password: password.length >= PASSWORD_MIN_LENGTH ? null : t('register.errors.password'),
    confirmation: confirmation === password ? null : t('password.mismatch'),
    captcha: captchaSiteKey && !captchaToken ? t('register.errors.captcha') : null,
  };
  // A taken code is said by its badge, next to the field.
  const isValid = Object.values(errors).every((error) => error === null) && available !== false;
  const shown = (field: keyof typeof errors): string | null => (isChecked ? errors[field] : null);
  // The button stays active: a click says which field is missing instead of a silent grey.
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setIsChecked(true);
    if (isValid) register.mutate();
  };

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
          <Link to={`/ecole/${register.data.code}`} className="btn self-start">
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
          error={shown('schoolName')}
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
            error={shown('code')}
            maxLength={20}
            autoCapitalize="none"
            spellCheck={false}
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
        <SearchableSelect
          label={t('register.country')}
          options={countryOptions}
          value={countryCode}
          onChange={setCountryCode}
          placeholder={t('register.countryPlaceholder')}
          error={shown('country') ?? undefined}
          required
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('register.firstName')}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            error={shown('firstName')}
            maxLength={100}
            autoComplete="given-name"
            required
          />
          <TextField
            label={t('register.lastName')}
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            error={shown('lastName')}
            maxLength={100}
            autoComplete="family-name"
            required
          />
        </div>
        <TextField
          label={t('register.email')}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={shown('email')}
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
            error={shown('password')}
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={128}
            required
          />
          <TextField
            label={t('password.confirmation')}
            type="password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            error={mismatch ? t('password.mismatch') : shown('confirmation')}
            autoComplete="new-password"
            required
          />
        </div>
        {captchaSiteKey ? (
          <div className="flex flex-col gap-1.5">
            <Turnstile
              siteKey={captchaSiteKey}
              action={CAPTCHA_ACTION}
              generation={captchaGeneration}
              onToken={takeToken}
              onUnavailable={markCaptchaDown}
            />
            {isCaptchaDown ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {t('register.captchaDown')}
              </p>
            ) : shown('captcha') ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {shown('captcha')}
              </p>
            ) : null}
          </div>
        ) : null}
        <ErrorNote error={register.error ?? info.error} />
        {isChecked && !isValid ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {t('register.errors.summary')}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="btn" disabled={register.isPending}>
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
