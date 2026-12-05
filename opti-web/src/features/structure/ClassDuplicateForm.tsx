import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { ACADEMICS_KEY } from '../academics/academics-api';
import { hasPermission, useSession } from '../auth/session';
import { FEE_GRID_KEY } from '../fees/fees-api';
import { capacityBody, capacityField, classNameField, proposeClassName } from './class-fields';
import {
  CLASSES_KEY,
  type ClassDuplicate,
  duplicateClass,
  fetchClassNames,
  type SchoolClass,
  YEARS_KEY,
} from './structure-api';

const duplicateSchema = z.object({ name: classNameField, capacity: capacityField });
type DuplicateInput = z.infer<typeof duplicateSchema>;

interface ClassDuplicateFormProps {
  source: SchoolClass;
  onDone: () => void;
}

/**
 * Duplicate of a class within its year (decision of 05/12/2026): the name is proposed from the
 * names the year holds, the capacity from the class; the API copies the level, the subjects and
 * the fees, never the students nor the teachers.
 */
export function ClassDuplicateForm({ source, onDone }: ClassDuplicateFormProps) {
  // The names sharing the start of this one are enough to find the next free letter.
  const stem = source.name.trim().replace(/\s+\S+$/, '');
  const names = useQuery({
    queryKey: [...CLASSES_KEY, 'names', source.schoolYearId, stem],
    queryFn: () => fetchClassNames(source.schoolYearId, stem),
  });
  if (!names.data) return <ErrorNote error={names.error} />;
  return (
    <DuplicateFields
      source={source}
      proposal={proposeClassName(source.name, names.data)}
      onDone={onDone}
    />
  );
}

function DuplicateFields({
  source,
  proposal,
  onDone,
}: ClassDuplicateFormProps & { proposal: string }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const me = useSession((state) => state.me);
  const [result, setResult] = useState<ClassDuplicate | null>(null);
  const form = useForm<DuplicateInput>({
    resolver: zodResolver(duplicateSchema),
    defaultValues: {
      name: proposal,
      capacity: source.capacity ? String(source.capacity) : '',
    },
  });
  const save = useMutation({
    mutationFn: (input: DuplicateInput) =>
      duplicateClass(source.classId, {
        name: input.name,
        capacity: capacityBody(input.capacity),
      }),
    onSuccess: async (done) => {
      setResult(done);
      await Promise.all(
        [CLASSES_KEY, YEARS_KEY, FEE_GRID_KEY, ACADEMICS_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });

  if (result)
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm">
          {t('classes.duplicate.done', {
            name: result.name,
            subjects: t('classes.copy.subjects', { count: result.subjectCount }),
            fees: t('classes.copy.fees', { count: result.feeCount }),
          })}
        </p>
        <div>
          <button type="button" className="btn" onClick={onDone}>
            {t('common.close')}
          </button>
        </div>
      </div>
    );

  // What follows the class depends on the rights of the account, as the API decides it.
  const kept = [
    t('classes.duplicate.keepsLevel', {
      level: source.levelName,
      section: t(`sections.${source.sectionCode}`),
    }),
    ...(hasPermission(me, 'ACADEMICS_MANAGE') ? [t('classes.duplicate.keepsSubjects')] : []),
    ...(hasPermission(me, 'FEE_MANAGE') ? [t('classes.duplicate.keepsFees')] : []),
  ];
  const keeps = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(kept);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((input) => save.mutate(input))(event)}
    >
      <p className="text-sm text-fg-muted">
        {t('classes.duplicate.intro', { name: source.name, keeps })}
      </p>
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
          {t('classes.duplicate.submit')}
        </button>
      </div>
    </form>
  );
}
