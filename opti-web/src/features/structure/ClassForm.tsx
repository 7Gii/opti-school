import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { SearchableSelect } from '../../components/SearchableSelect';
import { authedRequest } from '../auth/session';
import { CLASSES_KEY, type SchoolClass, type Section, YEARS_KEY } from './structure-api';

const classSchema = z.object({
  // Chosen first, it narrows the levels; the API needs the level only.
  sectionId: z.string().min(1, 'required'),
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
 * Adds a class to the year, or changes its level, name and capacity. The section is chosen
 * first, then a level of that section (decision of 05/12/2026).
 */
export function ClassForm({ yearId, sections, current, onDone }: ClassFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<ClassInput>({
    resolver: zodResolver(classSchema),
    defaultValues: {
      sectionId: current?.sectionId ?? '',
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
  const sectionOptions = sections
    .filter((section) => section.isActive || section.sectionId === current?.sectionId)
    .map((section) => ({ value: section.sectionId, label: t(`sections.${section.code}`) }));
  const sectionId = useWatch({ control: form.control, name: 'sectionId' });
  const chosenSection = sections.find((section) => section.sectionId === sectionId);
  const levels = (chosenSection?.levels ?? [])
    .filter((level) => level.isActive || level.levelId === current?.levelId)
    .map((level) => ({ value: level.levelId, label: level.name }));

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((input) => save.mutate(input))(event)}
    >
      <Controller
        control={form.control}
        name="sectionId"
        render={({ field, fieldState }) => (
          <SearchableSelect
            label={t('classes.section')}
            options={sectionOptions}
            value={field.value || null}
            onChange={(value) => {
              field.onChange(value ?? '');
              // A level of another section does not stay chosen.
              form.setValue('levelId', '');
            }}
            error={fieldState.error ? t('validation.required') : undefined}
            required
          />
        )}
      />
      <Controller
        control={form.control}
        name="levelId"
        render={({ field, fieldState }) => (
          <SearchableSelect
            label={t('classes.level')}
            options={levels}
            placeholder={chosenSection ? undefined : t('classes.sectionFirst')}
            emptyLabel={
              chosenSection
                ? t('classes.noLevelInSection', {
                    section: t(`sections.${chosenSection.code}`),
                  })
                : t('classes.sectionFirst')
            }
            value={field.value || null}
            onChange={(value) => field.onChange(value ?? '')}
            error={fieldState.error ? t('validation.required') : undefined}
            required
          />
        )}
      />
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
  );
}
