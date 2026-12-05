import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { RowAction, RowActions } from '../../components/RowActions';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { AddIcon, DeactivateIcon, RestoreIcon } from '../../icons';
import { authedRequest } from '../auth/session';
import { type Level, type Section, SECTIONS_KEY, useSections } from './structure-api';

const levelSchema = z.object({
  sectionId: z.uuid('required'),
  name: z.string().trim().min(1, 'required').max(60, 'tooLong'),
});
type LevelInput = z.infer<typeof levelSchema>;

/** Creates a level; opened from the line of a section, the section is already chosen. */
function LevelForm({
  sections,
  sectionId,
  onDone,
}: {
  sections: Section[];
  sectionId?: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<LevelInput>({
    resolver: zodResolver(levelSchema),
    defaultValues: { sectionId: sectionId ?? '', name: '' },
  });
  const create = useMutation({
    mutationFn: (level: LevelInput) =>
      authedRequest<{ items: Section[] }>('/api/v1/levels', { method: 'POST', body: level }),
    onSuccess: (saved) => {
      queryClient.setQueryData(SECTIONS_KEY, saved.items);
      onDone();
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((level) => create.mutate(level))(event)}
    >
      <Controller
        control={form.control}
        name="sectionId"
        render={({ field, fieldState }) => (
          <SearchableSelect
            label={t('levels.section')}
            options={sections
              .filter((section) => section.isActive)
              .map((section) => ({
                value: section.sectionId,
                label: t(`sections.${section.code}`),
              }))}
            value={field.value || null}
            onChange={(value) => field.onChange(value ?? '')}
            error={fieldState.error ? t('validation.required') : undefined}
            required
          />
        )}
      />
      <FormField
        label={t('levels.name')}
        help={t('levels.nameHelp')}
        required
        error={form.formState.errors.name}
        {...form.register('name')}
      />
      <ErrorNote error={create.error} />
      <div>
        <button type="submit" className="btn" disabled={create.isPending}>
          {t('levels.create')}
        </button>
      </div>
    </form>
  );
}

/** Sections the school teaches and the levels of each (US-02). */
export function LevelsCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const sections = useSections();
  const [isAdding, setIsAdding] = useState(false);
  // The section whose line asked for a new level (decision of 05/12/2026).
  const [addingTo, setAddingTo] = useState<Section | null>(null);
  const change = useMutation({
    mutationFn: (target: { path: string; isActive: boolean }) =>
      authedRequest<{ items: Section[] }>(target.path, {
        method: 'PATCH',
        body: { isActive: target.isActive },
      }),
    onSuccess: (saved) => queryClient.setQueryData(SECTIONS_KEY, saved.items),
  });
  const toggleLevel = (level: Level): void =>
    change.mutate({ path: `/api/v1/levels/${level.levelId}`, isActive: !level.isActive });

  return (
    <section aria-labelledby="levels-title" className="card flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="levels-title" className="text-lg font-semibold">
            {t('levels.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('levels.help')}</p>
        </div>
        <button type="button" className="btn" onClick={() => setIsAdding(true)}>
          <AddIcon className="size-4" aria-hidden />
          {t('levels.add')}
        </button>
      </div>
      <ErrorNote error={sections.error ?? change.error} />
      <ul className="flex flex-col">
        {sections.data?.map((section) => (
          <li
            key={section.sectionId}
            className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-display font-semibold">{t(`sections.${section.code}`)}</span>
              <StatusBadge tone={section.isActive ? 'success' : 'neutral'}>
                {section.isActive ? t('levels.taught') : t('levels.notTaught')}
              </StatusBadge>
              <span className="ml-auto">
                <RowActions>
                  {/* A level is added to a section the school teaches. */}
                  {section.isActive ? (
                    <RowAction
                      icon={AddIcon}
                      label={t('levels.addTo', { section: t(`sections.${section.code}`) })}
                      onClick={() => setAddingTo(section)}
                    />
                  ) : null}
                  <RowAction
                    icon={section.isActive ? DeactivateIcon : RestoreIcon}
                    label={
                      section.isActive
                        ? t('levels.switchOff', { section: t(`sections.${section.code}`) })
                        : t('levels.switchOn', { section: t(`sections.${section.code}`) })
                    }
                    tone={section.isActive ? 'danger' : 'default'}
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({
                        path: `/api/v1/sections/${section.sectionId}`,
                        isActive: !section.isActive,
                      })
                    }
                  />
                </RowActions>
              </span>
            </div>
            {section.levels.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('levels.none')}</p>
            ) : (
              <div
                role="group"
                aria-label={t('levels.of', { section: t(`sections.${section.code}`) })}
                className="flex flex-wrap gap-2"
              >
                {section.levels.map((level) => (
                  <button
                    key={level.levelId}
                    type="button"
                    role="switch"
                    aria-checked={level.isActive}
                    title={level.isActive ? t('levels.levelOn') : t('levels.levelOff')}
                    disabled={change.isPending}
                    onClick={() => toggleLevel(level)}
                    className={`rounded-full border-[1.5px] px-3 py-1 text-sm ${level.isActive ? 'border-pastel-fg bg-pastel font-medium text-pastel-fg' : 'border-input-border bg-surface text-fg-muted line-through'}`}
                  >
                    {level.name}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {isAdding && sections.data ? (
        <Modal title={t('levels.add')} onClose={() => setIsAdding(false)}>
          <LevelForm sections={sections.data} onDone={() => setIsAdding(false)} />
        </Modal>
      ) : null}
      {addingTo && sections.data ? (
        <Modal
          title={t('levels.addTo', { section: t(`sections.${addingTo.code}`) })}
          onClose={() => setAddingTo(null)}
        >
          <LevelForm
            sections={sections.data}
            sectionId={addingTo.sectionId}
            onDone={() => setAddingTo(null)}
          />
        </Modal>
      ) : null}
    </section>
  );
}
