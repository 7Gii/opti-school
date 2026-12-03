import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';

import { CountryPicker } from '../../components/CountryPicker';
import { ErrorNote } from '../../components/ErrorNote';
import { TextField } from '../../components/TextField';
import { BackIcon } from '../../icons';
import { SCHOOL_CODE_PATTERN, suggestSchoolCode, toSchoolCode } from '../register/school-code';

import { createSchool, fetchCountries, fetchModules } from './atlas-api';

/** Opens a school from Atlas (US-43): the director receives a link to set a password. */
export function AtlasNewSchoolPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const modules = useQuery({ queryKey: ['atlas-modules'], queryFn: fetchModules });
  const countries = useQuery({ queryKey: ['atlas-countries'], queryFn: fetchCountries });
  const [name, setName] = useState('');
  // Null while the code follows the name of the school; typed once, it belongs to the person.
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const code = typedCode ?? suggestSchoolCode(name);
  const [countryCode, setCountryCode] = useState('GN');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [wanted, setWanted] = useState<string[]>([]);

  const create = useMutation({
    mutationFn: () =>
      createSchool({
        name: name.trim(),
        code,
        countryCode,
        enabledModules: wanted,
        director: { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim() },
      }),
    onSuccess: async (school) => {
      await queryClient.invalidateQueries({ queryKey: ['atlas-schools'] });
      await navigate(`/atlas/schools/${school.schoolId}`);
    },
  });

  const ready =
    name.trim().length >= 2 &&
    SCHOOL_CODE_PATTERN.test(code) &&
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    email.includes('@');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    create.mutate();
  };
  const toggle = (moduleCode: string): void =>
    setWanted((current) =>
      current.includes(moduleCode)
        ? current.filter((item) => item !== moduleCode)
        : [...current, moduleCode],
    );

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/atlas"
        className="flex items-center gap-1.5 self-start text-sm text-primary underline"
      >
        <BackIcon className="size-4" aria-hidden />
        {t('atlas.school.back')}
      </Link>
      <form onSubmit={submit} className="card flex max-w-2xl flex-col gap-5 p-6" noValidate>
        <div>
          <h1 className="text-2xl font-bold">
            <span className="highlight">{t('atlas.newSchool.title')}</span>
          </h1>
          <p className="mt-2 text-sm text-fg-muted">{t('atlas.newSchool.intro')}</p>
        </div>
        <TextField
          label={t('register.schoolName')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={200}
          required
        />
        <TextField
          label={t('register.code')}
          help={t('register.codeHelp')}
          value={code}
          onChange={(event) => setTypedCode(toSchoolCode(event.target.value))}
          maxLength={20}
          autoCapitalize="characters"
          required
        />
        <CountryPicker
          label={t('register.country')}
          countries={countries.data ?? []}
          value={countryCode}
          onChange={setCountryCode}
          required
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t('atlas.newSchool.modules')}</legend>
          <p className="text-xs text-fg-muted">{t('atlas.school.modulesHelp')}</p>
          <div className="flex flex-wrap gap-2">
            {(modules.data ?? [])
              .filter((item) => !item.isCore)
              .map((item) => (
                <label
                  key={item.code}
                  className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-(--primary)"
                    checked={wanted.includes(item.code)}
                    onChange={() => toggle(item.code)}
                  />
                  {i18n.language.startsWith('en') ? item.nameEn : item.nameFr}
                </label>
              ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-4">
          <legend className="text-sm font-medium">{t('atlas.newSchool.director')}</legend>
          <p className="text-xs text-fg-muted">{t('atlas.newSchool.directorHelp')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('register.firstName')}
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              maxLength={100}
              required
            />
            <TextField
              label={t('register.lastName')}
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              maxLength={100}
              required
            />
          </div>
          <TextField
            label={t('atlas.login.email')}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={254}
            required
          />
        </fieldset>
        <ErrorNote error={create.error ?? modules.error ?? countries.error} />
        <div>
          <button type="submit" className="btn" disabled={!ready || create.isPending}>
            {t('atlas.newSchool.submit')}
          </button>
        </div>
      </form>
    </div>
  );
}
