import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { SearchableSelect } from '../../components/SearchableSelect';
import { authedRequest } from '../auth/session';
import { LevelForm } from './LevelsCard';
import { CLASSES_KEY, type SchoolClass, type Section, YEARS_KEY } from './structure-api';

const classSchema = z.object({
  levelId: z.uuid('required'),
  name: z.string().trim().min(1, 'required').max(60, 'tooLong'),
  // An empty field is a class without a set capacity.
  capacity: z
    .string()
    .trim()
    .regex(/^([1-9][0-9]{0,2})?$/, 'positiveInteger')
    .refine((value) => value === '' || Number(value) <= 500, 'positiveInteger'),
});
type ClassInput = z.infer<typeof classSchema>;

interface ClassFormProps {
  yearId: string;
  sections: Section[];
  /** The class to change; absent to add one. */
  current?: SchoolClass;
  onDone: () => void;
}

/**
 * Adds a class to the year, or changes its level, name and capacity. A class belongs to a level:
 * when the school has none yet, the form says so and creates the first one in place, and a
 * missing level can always be added from here (decision of 05/12/2026).
 */
export function ClassForm({ yearId, sections, current, onDone }: ClassFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<ClassInput>({
    resolver: zodResolver(classSchema),
    defaultValues: {
      levelId: current?.levelId ?? '',
      name: current?.name ?? '',
      capacity: current?.capacity ? String(current.capacity) : '',
    },
  });
  const save = useMutation({
    mutationFn: (input: ClassInput) => {
      const body = {
        levelId: input.levelId,
        name: input.name,
        capacity: input.capacity === '' ? null : Number(input.capacity),
      };
      return current
        ? authedRequest<SchoolClass>(`/api/v1/classes/${current.classId}`, {
            method: 'PATCH',
            body,
          })
        : authedRequest<SchoolClass>('/api/v1/classes', {
            method: 'POST',
            body: { ...body, schoolYearId: yearId },
          });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
        queryClient.invalidateQueries({ queryKey: YEARS_KEY }),
      ]);
      onDone();
    },
  });
  const [isAddingLevel, setIsAddingLevel] = useState(false);
  const levels = sections
    .filter((section) => section.isActive)
    .flatMap((section) =>
      section.levels
        .filter((level) => level.isActive || level.levelId === current?.levelId)
        .map((level) => ({
          value: level.levelId,
          label: level.name,
          hint: t(`sections.${section.code}`),
        })),
    );

  const hasNoLevel = levels.length === 0;
  // A form of its own, beside the form of the class: a form never sits inside another.
  const levelBlock =
    hasNoLevel || isAddingLevel ? (
      <section
        aria-label={t('levels.add')}
        className="flex flex-col gap-3 rounded-xl border-[1.5px] border-border bg-surface-2 p-4"
      >
        <p className="text-sm">
          {hasNoLevel ? t('classes.noLevelYet') : t('classes.addLevelHelp')}
        </p>
        <LevelForm
          sections={sections}
          onDone={(levelId) => {
            setIsAddingLevel(false);
            if (levelId) form.setValue('levelId', levelId, { shouldValidate: true });
          }}
          onCancel={hasNoLevel ? undefined : () => setIsAddingLevel(false)}
        />
      </section>
    ) : null;
  if (hasNoLevel) return levelBlock;

  return (
    <div className="flex flex-col gap-4">
      {levelBlock}
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => void form.handleSubmit((input) => save.mutate(input))(event)}
      >
        <Controller
          control={form.control}
          name="levelId"
          render={({ field, fieldState }) => (
            <SearchableSelect
              label={t('classes.level')}
              options={levels}
              value={field.value || null}
              onChange={(value) => field.onChange(value ?? '')}
              error={fieldState.error ? t('validation.required') : undefined}
              required
            />
          )}
        />
        {isAddingLevel ? null : (
          <button
            type="button"
            className="-mt-2 self-start text-sm text-primary underline"
            onClick={() => setIsAddingLevel(true)}
          >
            {t('classes.addLevel')}
          </button>
        )}
        <FormField
          label={t('classes.name')}
          required
          error={form.formState.errors.name}
          {...form.register('name')}
        />
        <FormField
          label={t('classes.capacity')}
          help={t('classes.capacityHelp')}
          inputMode="numeric"
          error={form.formState.errors.capacity}
          {...form.register('capacity')}
        />
        <ErrorNote error={save.error} />
        <div>
          <button type="submit" className="btn" disabled={save.isPending}>
            {current ? t('classes.save') : t('classes.create')}
          </button>
        </div>
      </form>
    </div>
  );
}
