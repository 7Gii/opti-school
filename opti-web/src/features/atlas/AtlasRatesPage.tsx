import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RowAction, RowActions } from '../../components/RowActions';
import { ValidateIcon } from '../../icons';
import { countryName } from '../../lib/format';

import { fetchRates, type MessageRate, saveRate } from './atlas-api';

const KEY = ['atlas-rates'];

function RateRow({ rate }: { rate: MessageRate }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? rate.unitPrice?.toString() ?? '';
  const price = Number(value.replace(',', '.'));
  const valid = value.trim() !== '' && Number.isFinite(price) && price > 0;
  const save = useMutation({
    mutationFn: () =>
      saveRate({ countryCode: rate.countryCode, channel: rate.channel, unitPrice: price }),
    onSuccess: (items) => {
      queryClient.setQueryData(KEY, items);
      setTyped(null);
    },
  });
  const label = t('atlas.rates.priceOf', {
    channel: t(`atlas.rates.channels.${rate.channel}`),
    country: countryName(rate.countryCode, i18n.language),
  });

  return (
    <tr className="border-b border-border last:border-b-0">
      <th scope="row" className="px-4 py-3 font-semibold">
        {countryName(rate.countryCode, i18n.language)}
      </th>
      <td className="px-4 py-3">{t(`atlas.rates.channels.${rate.channel}`)}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <input
            inputMode="decimal"
            value={value}
            onChange={(event) => setTyped(event.target.value)}
            aria-label={label}
            aria-invalid={typed !== null && !valid}
            placeholder={t('atlas.rates.none')}
            className="w-28 rounded-xl border-[1.5px] border-input-border bg-surface px-3 py-1.5 text-fg placeholder:text-fg-muted"
          />
          <span className="text-fg-muted">{rate.currencyCode}</span>
        </div>
        <ErrorNote error={save.error} />
      </td>
      <td className="px-4 py-3">
        <RowActions>
          <RowAction
            icon={ValidateIcon}
            label={t('atlas.rates.save')}
            onClick={() => save.mutate()}
            disabled={typed === null || !valid || save.isPending}
          />
        </RowActions>
      </td>
    </tr>
  );
}

/** Price of one message by country and channel (USR section 12): no price, no send. */
export function AtlasRatesPage() {
  const { t } = useTranslation();
  const rates = useQuery({ queryKey: KEY, queryFn: fetchRates });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">
          <span className="highlight">{t('atlas.rates.title')}</span>
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{t('atlas.rates.intro')}</p>
      </div>
      <ErrorNote error={rates.error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <caption className="sr-only">{t('atlas.rates.title')}</caption>
          <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.schools.country')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.rates.channel')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('atlas.rates.price')}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                {t('table.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {(rates.data ?? []).map((rate) => (
              <RateRow key={`${rate.countryCode}-${rate.channel}`} rate={rate} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
