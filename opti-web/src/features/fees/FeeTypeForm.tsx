import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import {
  createFeeType,
  FEE_CATEGORIES,
  FEE_GRID_KEY,
  type FeeType,
  updateFeeType,
} from './fees-api';

const schema = z
  .object({
    name: z.string().trim().min(1, 'required').max(80, 'tooLong'),
    category: z.enum(FEE_CATEGORIES, 'required'),
    dueOn: z.string(),
    reminderDays: z.string().regex(/^(|[1-9]|[1-5]\d|60)$/, 'reminderDays'),
    penaltyRate: z
      .string()
      .regex(/^(|\d{1,3}([.,]\d{1,2})?)$/, 'rate')
      .refine((value) => value === '' || (toRate(value) > 0 && toRate(value) <= 100), 'rate'),
  })
  // Without a due date there is neither reminder nor penalty (US-16).
  .refine((fee) => fee.dueOn !== '' || fee.reminderDays === '', {
    path: ['reminderDays'],
    message: 'dueDateFirst',
  })
  .refine((fee) => fee.dueOn !== '' || fee.penaltyRate === '', {
    path: ['penaltyRate'],
    message: 'dueDateFirst',
  });
type Input = z.infer<typeof schema>;

function toRate(text: string): number {
  return Number(text.replace(',', '.'));
}

interface FeeTypeFormProps {
  yearId: string;
  current?: FeeType;
  onDone: () => void;
}

/** A fee type of the year: its name, who owes it, and its optional schedule (US-15, US-16). */
export function FeeTypeForm({ yearId, current, onDone }: FeeTypeFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const form = useForm<Input>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: current?.name ?? '',
      category: current?.category,
      dueOn: current?.dueOn ?? '',
      reminderDays: current?.reminderDays ? String(current.reminderDays) : '',
      penaltyRate: current?.penaltyRate ? String(Number(current.penaltyRate)) : '',
    },
  });
  const save = useMutation({
    mutationFn: (fee: Input) => {
      const body = {
        name: fee.name,
        dueOn: fee.dueOn || null,
        reminderDays: fee.reminderDays ? Number(fee.reminderDays) : null,
        penaltyRate: fee.penaltyRate ? fee.penaltyRate.replace(',', '.') : null,
      };
      return current
        ? updateFeeType(current.feeTypeId, body)
        : createFeeType(yearId, { ...body, category: fee.category });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: FEE_GRID_KEY });
      onDone();
    },
  });
  const errors = form.formState.errors;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((fee) => save.mutate(fee))(event)}
    >
      <FormField
        label={t('fees.type.name')}
        required
        error={errors.name}
        {...form.register('name')}
      />
      {current ? (
        <p className="text-sm text-fg-muted">
          {t('fees.type.categoryFixed', { category: t(`fees.categories.${current.category}`) })}
        </p>
      ) : (
        <Controller
          control={form.control}
          name="category"
          render={({ field, fieldState }) => (
            <ChoicePills
              label={t('fees.type.category')}
              required
              options={FEE_CATEGORIES.map((category) => ({
                value: category,
                label: t(`fees.categories.${category}`),
              }))}
              value={field.value ?? null}
              onChange={field.onChange}
              error={fieldState.error ? t('validation.required') : undefined}
            />
          )}
        />
      )}
      <FormField
        type="date"
        label={t('fees.type.dueOn')}
        help={t('fees.type.dueOnHelp')}
        error={errors.dueOn}
        {...form.register('dueOn')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          inputMode="numeric"
          label={t('fees.type.reminderDays')}
          help={t('fees.type.reminderDaysHelp')}
          error={errors.reminderDays}
          {...form.register('reminderDays')}
        />
        <FormField
          inputMode="decimal"
          label={t('fees.type.penaltyRate')}
          help={t('fees.type.penaltyRateHelp')}
          error={errors.penaltyRate}
          {...form.register('penaltyRate')}
        />
      </div>
      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {current ? t('common.save') : t('fees.type.create')}
        </button>
      </div>
    </form>
  );
}
