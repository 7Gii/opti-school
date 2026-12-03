import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { Pencil } from '../../components/Pencil';
import { ApiError } from '../../lib/api';
import { useDebounced } from '../../lib/use-debounced';
import { type BrandTokens, tokensToStyle } from '../../theme/brand';
import { authedRequest, refreshMe } from '../auth/session';
import { PROFILE_KEY, type SchoolProfile } from '../school/school-api';

interface BrandReply {
  brandColor: string | null;
  brandTokens: BrandTokens | null;
}

const HEX = /^#[0-9a-f]{6}$/i;
const REASONS = ['COLOR_WITHOUT_HUE', 'CONTRAST_UNREACHABLE'];

const sendBrand = (color: string | null, dryRun: boolean): Promise<BrandReply> =>
  authedRequest<BrandReply>('/api/v1/school/brand', { method: 'PUT', body: { color, dryRun } });

/** Why the API refused the colour, when it said so. */
function refusalReason(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'BRAND_COLOR_REFUSED') return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' && REASONS.includes(reason) ? reason : 'CONTRAST_UNREACHABLE';
}

function Sample({ label, tokens }: { label: string; tokens: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <figure
      style={tokensToStyle(tokens)}
      className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-border bg-bg p-4 text-fg"
    >
      <figcaption className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
        {label}
      </figcaption>
      <Pencil className="w-full" />
      <p className="font-display font-semibold text-primary">{t('appearance.preview.line')}</p>
      <div>
        <span className="btn">{t('appearance.preview.button')}</span>
      </div>
    </figure>
  );
}

/**
 * Brand colour of the school: the API derives a whole theme from it, or refuses it with its
 * reason. The preview asks without saving (dryRun).
 */
export function BrandColorForm({ profile }: { profile: SchoolProfile }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [color, setColor] = useState(profile.brandColor ?? '');
  const typed = useDebounced(color.trim().toLowerCase(), 300);
  const isHex = HEX.test(typed);

  const preview = useQuery({
    queryKey: ['brand-preview', typed],
    queryFn: () => sendBrand(typed, true),
    enabled: isHex,
    retry: false,
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: (value: string | null) => sendBrand(value, false),
    onSuccess: async (saved) => {
      queryClient.setQueryData<SchoolProfile>(PROFILE_KEY, (before) =>
        before ? { ...before, ...saved } : before,
      );
      if (!saved.brandColor) setColor('');
      await refreshMe();
    },
  });
  const reason = refusalReason(preview.error);
  const tokens = isHex ? preview.data?.brandTokens : null;

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-5">
      <div>
        <h3 className="font-semibold">{t('settings.identity.brand.title')}</h3>
        <p className="text-sm text-fg-muted">{t('settings.identity.brand.help')}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">
            {t('settings.identity.brand.color')}
          </label>
          <input
            id={id}
            value={color}
            onChange={(event) => setColor(event.target.value)}
            placeholder="#1a5fb4"
            maxLength={7}
            spellCheck={false}
            aria-invalid={color !== '' && !HEX.test(color.trim())}
            className="w-32 rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2.5 font-mono text-fg placeholder:text-fg-muted"
          />
        </div>
        <input
          type="color"
          value={HEX.test(color.trim()) ? color.trim().toLowerCase() : '#000000'}
          onChange={(event) => setColor(event.target.value)}
          aria-label={t('settings.identity.brand.pick')}
          title={t('settings.identity.brand.pick')}
          className="h-11 w-14 cursor-pointer rounded-xl border-[1.5px] border-input-border bg-surface p-1"
        />
      </div>
      {reason ? (
        <p
          role="alert"
          className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
        >
          {t(`settings.identity.brand.reasons.${reason}`)}
        </p>
      ) : (
        <ErrorNote error={isHex ? preview.error : null} />
      )}
      {tokens ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Sample label={t('appearance.modes.light')} tokens={tokens.light} />
          <Sample label={t('appearance.modes.dark')} tokens={tokens.dark} />
        </div>
      ) : null}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn"
          disabled={!tokens || typed === profile.brandColor || save.isPending}
          onClick={() => save.mutate(typed)}
        >
          {t('settings.identity.brand.save')}
        </button>
        {profile.brandColor ? (
          <button
            type="button"
            className="rounded-full px-3 py-2 text-sm font-medium text-danger hover:bg-danger-soft"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            {t('settings.identity.brand.remove')}
          </button>
        ) : null}
        {profile.brandColor && typed === profile.brandColor ? (
          <span role="status" className="text-sm text-fg-muted">
            {t('settings.identity.brand.active')}
          </span>
        ) : null}
      </div>
    </div>
  );
}
