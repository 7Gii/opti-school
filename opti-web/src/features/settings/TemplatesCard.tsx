import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorNote } from '../../components/ErrorNote';
import { RequiredMark } from '../../components/RequiredMark';
import { StatusBadge } from '../../components/StatusBadge';
import { authedRequest } from '../auth/session';

interface Template {
  code: string;
  variables: string[];
  defaultBody: string;
  body: string;
  isCustom: boolean;
}

const KEY = ['messaging-templates'];
const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

function TemplateEditor({ template }: { template: Template }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const body = draft ?? template.body;
  const save = useMutation({
    mutationFn: (value: string | null) =>
      authedRequest<{ items: Template[] }>(`/api/v1/messaging/templates/${template.code}`, {
        method: 'PUT',
        body: { body: value },
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(KEY, saved.items);
      setDraft(null);
    },
  });
  // Said before the save: a variable the kind does not declare will be refused.
  const unknown = [...body.matchAll(PLACEHOLDER)]
    .map((match) => match[1] ?? '')
    .filter((name) => !template.variables.includes(name));

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="font-semibold">
          {t(`settings.templates.kinds.${template.code}`)}
          <RequiredMark />
        </label>
        <StatusBadge tone={template.isCustom ? 'info' : 'neutral'}>
          {template.isCustom ? t('settings.templates.custom') : t('settings.templates.default')}
        </StatusBadge>
      </div>
      <textarea
        id={id}
        value={body}
        onChange={(event) => setDraft(event.target.value)}
        rows={3}
        maxLength={1000}
        required
        aria-invalid={unknown.length > 0}
        aria-describedby={`${id}-variables`}
        className="rounded-xl border-[1.5px] border-input-border bg-surface px-3.5 py-2.5 text-sm text-fg"
      />
      <p id={`${id}-variables`} className="text-xs text-fg-muted">
        {t('settings.templates.variables')}{' '}
        {template.variables.map((name) => `{{${name}}}`).join('  ')}
      </p>
      {unknown.length > 0 ? (
        <p className="text-xs font-medium text-danger">
          {t('settings.templates.unknown', { names: unknown.join(', ') })}
        </p>
      ) : null}
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn"
          disabled={draft === null || unknown.length > 0 || !body.trim() || save.isPending}
          onClick={() => save.mutate(body)}
        >
          {t('settings.templates.save')}
        </button>
        {template.isCustom ? (
          <button
            type="button"
            className="text-sm text-primary underline"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            {t('settings.templates.reset')}
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Message bodies of the school: each kind keeps its declared variables, nothing else. */
export function TemplatesCard() {
  const { t } = useTranslation();
  const templates = useQuery({
    queryKey: KEY,
    queryFn: async () =>
      (await authedRequest<{ items: Template[] }>('/api/v1/messaging/templates')).items,
  });

  return (
    <section aria-labelledby="templates-title" className="card flex flex-col gap-4 p-5">
      <div>
        <h2 id="templates-title" className="text-lg font-semibold">
          {t('settings.templates.title')}
        </h2>
        <p className="text-sm text-fg-muted">{t('settings.templates.help')}</p>
      </div>
      <ErrorNote error={templates.error} />
      <ul className="flex flex-col gap-3">
        {(templates.data ?? []).map((template) => (
          <TemplateEditor key={template.code} template={template} />
        ))}
      </ul>
    </section>
  );
}
