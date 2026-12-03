import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';

import { ErrorNote } from '../../components/ErrorNote';
import { RequiredMark } from '../../components/RequiredMark';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/TextField';
import { BackIcon } from '../../icons';
import { countryName, formatAmount, formatDate } from '../../lib/format';
import { formatBytes } from '../settings/StorageCard';

import {
  changeSchool,
  creditSchool,
  fetchModules,
  fetchSchool,
  type SchoolDetails,
  STATUS_TONES,
} from './atlas-api';

function Facts({ school }: { school: SchoolDetails }) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);
  const rows: [string, string][] = [
    [t('atlas.schools.country'), countryName(school.countryCode, i18n.language)],
    [t('atlas.schools.origin'), t(`atlas.origin.${school.registeredVia}`)],
    [t('atlas.schools.registered'), formatDate(school.createdAt, i18n.language) ?? ''],
    [
      t('atlas.schools.lastActivity'),
      formatDate(school.lastActivityAt, i18n.language) ?? t('atlas.schools.never'),
    ],
    [t('atlas.school.timezone'), school.timezone],
    [t('atlas.school.currency'), school.currencyCode],
    [
      t('atlas.school.credit'),
      formatAmount(school.messageCredit.balance, school.messageCredit.currencyCode, i18n.language),
    ],
  ];
  if (school.usage)
    rows.push(
      [t('atlas.school.accounts'), number.format(school.usage.accounts)],
      [t('settings.storage.files'), number.format(school.usage.fileCount)],
      [t('settings.storage.volume'), formatBytes(school.usage.usedBytes, i18n.language)],
      [t('atlas.school.migrations'), number.format(school.usage.migrations)],
    );
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Credits the message account of the school once its payment is received (US-56). */
function CreditForm({ school }: { school: SchoolDetails }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const value = Number(amount.replace(',', '.'));
  const credit = useMutation({
    mutationFn: () => creditSchool(school.schoolId, { amount: value, reference: reference.trim() }),
    onSuccess: async () => {
      setAmount('');
      setReference('');
      await queryClient.invalidateQueries({ queryKey: ['atlas-school', school.schoolId] });
    },
  });
  const ready = Number.isFinite(value) && value > 0 && reference.trim().length >= 3;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (ready) credit.mutate();
  };

  return (
    <form onSubmit={submit} className="card flex flex-col gap-3 p-5" noValidate>
      <div>
        <h2 className="text-lg font-semibold">{t('atlas.credit.title')}</h2>
        <p className="text-sm text-fg-muted">{t('atlas.credit.help')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('atlas.credit.amount', { currency: school.currencyCode })}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
        <TextField
          label={t('atlas.credit.reference')}
          help={t('atlas.credit.referenceHelp')}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          maxLength={100}
          required
        />
      </div>
      <ErrorNote error={credit.error} />
      <div>
        <button type="submit" className="btn" disabled={!ready || credit.isPending}>
          {t('atlas.credit.submit')}
        </button>
      </div>
    </form>
  );
}

/** Sheet of a school in Atlas (US-44, US-56): figures, modules, suspension with its reason. */
export function AtlasSchoolPage() {
  const { t, i18n } = useTranslation();
  const { schoolId = '' } = useParams();
  const queryClient = useQueryClient();
  const school = useQuery({
    queryKey: ['atlas-school', schoolId],
    queryFn: () => fetchSchool(schoolId),
  });
  const modules = useQuery({ queryKey: ['atlas-modules'], queryFn: fetchModules });
  const [reason, setReason] = useState('');

  const change = useMutation({
    mutationFn: (body: Parameters<typeof changeSchool>[1]) => changeSchool(schoolId, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(['atlas-school', schoolId], updated);
      void queryClient.invalidateQueries({ queryKey: ['atlas-schools'] });
      setReason('');
    },
  });

  if (!school.data)
    return school.error ? (
      <ErrorNote error={school.error} />
    ) : (
      <p className="text-fg-muted" role="status">
        {t('app.loading')}
      </p>
    );

  const data = school.data;
  const enabled = new Set(data.enabledModules);
  const canChange = data.status === 'ACTIVE' || data.status === 'SUSPENDED';
  const nextStatus = data.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';

  const toggleModule = (code: string): void => {
    const wanted = new Set(enabled);
    if (wanted.has(code)) wanted.delete(code);
    else wanted.add(code);
    change.mutate({ enabledModules: [...wanted] });
  };
  const submitStatus = (event: FormEvent): void => {
    event.preventDefault();
    change.mutate({ status: nextStatus, reason: reason.trim() });
  };

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/atlas"
        className="flex items-center gap-1.5 self-start text-sm text-primary underline"
      >
        <BackIcon className="size-4" aria-hidden />
        {t('atlas.school.back')}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">
          <span className="highlight">{data.name}</span>
        </h1>
        <span className="text-sm text-fg-muted">{data.code}</span>
        <StatusBadge tone={STATUS_TONES[data.status]}>
          {t(`atlas.status.${data.status}`)}
        </StatusBadge>
      </div>
      <ErrorNote error={change.error} />

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="facts-title" className="card flex flex-col gap-3 p-5">
          <h2 id="facts-title" className="text-lg font-semibold">
            {t('atlas.school.facts')}
          </h2>
          <Facts school={data} />
          {data.usage ? null : (
            <p className="text-sm text-fg-muted">{t('atlas.school.provisioning')}</p>
          )}
        </section>

        <section aria-labelledby="modules-title" className="card flex flex-col gap-3 p-5">
          <div>
            <h2 id="modules-title" className="text-lg font-semibold">
              {t('atlas.school.modules')}
            </h2>
            <p className="text-sm text-fg-muted">{t('atlas.school.modulesHelp')}</p>
          </div>
          <ErrorNote error={modules.error} />
          <ul className="grid gap-2 sm:grid-cols-2">
            {(modules.data ?? []).map((item) => (
              <li key={item.code}>
                <label className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-(--primary)"
                    checked={item.isCore || enabled.has(item.code)}
                    disabled={item.isCore || !canChange || change.isPending}
                    onChange={() => toggleModule(item.code)}
                  />
                  <span className="flex-1">
                    {i18n.language.startsWith('en') ? item.nameEn : item.nameFr}
                  </span>
                  {item.isCore ? (
                    <StatusBadge tone="neutral">{t('atlas.school.core')}</StatusBadge>
                  ) : null}
                </label>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {canChange ? <CreditForm school={data} /> : null}

      {canChange ? (
        <form onSubmit={submitStatus} className="card flex flex-col gap-3 p-5">
          <div>
            <h2 className="text-lg font-semibold">{t(`atlas.school.${nextStatus}.title`)}</h2>
            <p className="text-sm text-fg-muted">{t(`atlas.school.${nextStatus}.help`)}</p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span>
              {t('atlas.school.reason')}
              <RequiredMark />
            </span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              maxLength={500}
              required
              className="rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2.5 font-normal text-fg"
            />
          </label>
          <div>
            <button
              type="submit"
              className="btn"
              disabled={change.isPending || reason.trim().length < 3}
            >
              {t(`atlas.school.${nextStatus}.submit`)}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
