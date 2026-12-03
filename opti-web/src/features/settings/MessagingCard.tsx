import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { TextField } from '../../components/TextField';
import { formatAmount, formatDate } from '../../lib/format';
import { authedRequest } from '../auth/session';

interface Credit {
  balance: number;
  currencyCode: string;
  monthSpent: number;
  alertThreshold: number | null;
  rates: { SMS: number | null; WHATSAPP: number | null };
  purchases: { amount: number; reference: string | null; createdAt: string }[];
}

const KEY = ['messaging-credit'];

/** Message credit of the school (US-26): balance, month, prices, alert threshold, purchases. */
export function MessagingCard() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const credit = useQuery({
    queryKey: KEY,
    queryFn: () => authedRequest<Credit>('/api/v1/school/messaging/credit'),
  });
  const [threshold, setThreshold] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (value: number | null) =>
      authedRequest<Credit>('/api/v1/school/messaging/credit/alert', {
        method: 'PUT',
        body: { threshold: value },
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(KEY, saved);
      setThreshold(null);
    },
  });

  const data = credit.data;
  const money = (amount: number): string =>
    formatAmount(amount, data?.currencyCode ?? 'GNF', i18n.language);
  const typed = threshold ?? data?.alertThreshold?.toString() ?? '';
  const parsed = typed.trim() === '' ? null : Number(typed.replace(',', '.'));
  const valid = parsed === null || (Number.isFinite(parsed) && parsed > 0);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (valid) save.mutate(parsed);
  };

  return (
    <section aria-labelledby="messaging-title" className="card flex flex-col gap-4 p-5">
      <div>
        <h2 id="messaging-title" className="text-lg font-semibold">
          {t('settings.messaging.title')}
        </h2>
        <p className="text-sm text-fg-muted">{t('settings.messaging.help')}</p>
      </div>
      <ErrorNote error={credit.error ?? save.error} />
      {data ? (
        <>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[13rem_1fr]">
            <dt className="text-fg-muted">{t('settings.messaging.balance')}</dt>
            <dd className="font-display text-xl font-bold">{money(data.balance)}</dd>
            <dt className="text-fg-muted">{t('settings.messaging.monthSpent')}</dt>
            <dd className="font-medium">{money(data.monthSpent)}</dd>
            <dt className="text-fg-muted">{t('settings.messaging.smsPrice')}</dt>
            <dd className="font-medium">
              {data.rates.SMS === null ? t('settings.messaging.noPrice') : money(data.rates.SMS)}
            </dd>
            <dt className="text-fg-muted">{t('settings.messaging.whatsappPrice')}</dt>
            <dd className="font-medium">
              {data.rates.WHATSAPP === null
                ? t('settings.messaging.noPrice')
                : money(data.rates.WHATSAPP)}
            </dd>
          </dl>

          <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
            <div className="min-w-56 flex-1">
              <TextField
                label={t('settings.messaging.threshold', { currency: data.currencyCode })}
                help={t('settings.messaging.thresholdHelp')}
                inputMode="decimal"
                value={typed}
                onChange={(event) => setThreshold(event.target.value)}
                aria-invalid={!valid}
              />
            </div>
            <button
              type="submit"
              className="btn mb-6"
              disabled={!valid || save.isPending || threshold === null}
            >
              {t('settings.messaging.saveThreshold')}
            </button>
          </form>

          <div>
            <h3 className="text-sm font-semibold">{t('settings.messaging.purchases')}</h3>
            {data.purchases.length === 0 ? (
              <p className="mt-1 text-sm text-fg-muted">{t('settings.messaging.noPurchase')}</p>
            ) : (
              <ul className="mt-1 divide-y divide-border text-sm">
                {data.purchases.map((purchase) => (
                  <li
                    key={`${purchase.createdAt}-${purchase.reference ?? ''}`}
                    className="flex flex-wrap justify-between gap-x-4 py-1.5"
                  >
                    <span>
                      {formatDate(purchase.createdAt, i18n.language)}
                      {purchase.reference ? (
                        <span className="text-fg-muted">{` · ${purchase.reference}`}</span>
                      ) : null}
                    </span>
                    <span className="font-medium">{money(purchase.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
