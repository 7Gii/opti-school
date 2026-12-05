import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { FileButton } from '../../components/FileButton';
import { FormField } from '../../components/FormField';
import { SearchableSelect } from '../../components/SearchableSelect';
import { OkIcon } from '../../icons';
import { ApiError } from '../../lib/api';
import { PICTURE_ACCEPT } from '../../lib/pictures';
import { useSession } from '../auth/session';
import { CLASSES_KEY, fetchClasses, type SchoolYear } from '../structure/structure-api';
import {
  GENDERS,
  type KnownGuardian,
  lookupGuardian,
  registerStudent,
  RELATIONSHIPS,
  sendStudentPhoto,
  type Student,
  STUDENTS_KEY,
} from './students-api';

const today = (): string => new Date().toISOString().slice(0, 10);
const name = (max: number) => z.string().trim().min(1, 'required').max(max, 'tooLong');
const optional = (max: number) => z.string().trim().max(max, 'tooLong');

const enrollmentSchema = z.object({
  // Checked against the choice of the school at submission (free numbers only).
  registrationNumber: z
    .string()
    .trim()
    .regex(/^([A-Za-z0-9-]{3,18})?$/, 'registrationNumber'),
  firstName: name(100),
  lastName: name(100),
  gender: z.enum(['MALE', 'FEMALE'], 'required'),
  bornOn: z
    .string()
    .min(1, 'required')
    .refine((date) => date >= '1950-01-01' && date < today(), 'pastDate'),
  birthPlace: name(120),
  fatherFirstName: name(100),
  motherFullName: name(200),
  neighborhood: optional(120),
  healthNotes: optional(1000),
  guardianPhone: z
    .string()
    .trim()
    .min(1, 'required')
    .regex(/^\+?[0-9\s().-]{6,24}$/, 'phone'),
  guardianName: name(200),
  guardianOccupation: optional(120),
  relationship: z.enum(['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER'], 'required'),
  classId: z.uuid('required'),
  isBoarding: z.boolean(),
});
type EnrollmentInput = z.infer<typeof enrollmentSchema>;

const EMPTY: Partial<EnrollmentInput> = {
  registrationNumber: '',
  firstName: '',
  lastName: '',
  bornOn: '',
  birthPlace: '',
  fatherFirstName: '',
  motherFullName: '',
  neighborhood: '',
  healthNotes: '',
  guardianPhone: '',
  guardianName: '',
  guardianOccupation: '',
  relationship: 'GUARDIAN',
  classId: '',
  isBoarding: false,
};

export interface EnrollmentResult {
  student: Student;
  /** The student is enrolled but the photo could not be saved. */
  photoFailed: boolean;
}

interface EnrollmentFormProps {
  year: SchoolYear;
  onDone: (result: EnrollmentResult) => void;
}

/**
 * Enrollment of a new student in a class of the year (US-08). A guardian already known under
 * the phone number typed is attached instead of being copied.
 */
export function EnrollmentForm({ year, onDone }: EnrollmentFormProps) {
  const { t } = useTranslation();
  const photoId = useId();
  const queryClient = useQueryClient();
  const isFreeNumber = useSession((state) => state.me?.school.registrationNumberMode === 'FREE');
  const [photo, setPhoto] = useState<File | null>(null);
  const [known, setKnown] = useState<KnownGuardian | null>(null);
  const form = useForm<EnrollmentInput>({
    resolver: zodResolver(enrollmentSchema),
    defaultValues: EMPTY,
  });
  const classes = useQuery({
    queryKey: [...CLASSES_KEY, 'options', year.schoolYearId],
    queryFn: () =>
      fetchClasses(year.schoolYearId, null, {
        search: '',
        sort: null,
        direction: 'asc',
        page: 1,
        pageSize: 100,
      }),
  });

  // The preview lives in memory only and is released with the form.
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const attach = (guardian: KnownGuardian | null): void => {
    setKnown(guardian);
    if (!guardian) return;
    form.setValue('guardianName', guardian.fullName, { shouldValidate: true });
    form.setValue('guardianOccupation', guardian.occupation ?? '');
  };
  const lookup = useMutation({ mutationFn: lookupGuardian, onSuccess: attach });

  const save = useMutation({
    mutationFn: async (input: EnrollmentInput): Promise<EnrollmentResult> => {
      const guardian = known
        ? { guardianId: known.guardianId, relationship: input.relationship }
        : {
            fullName: input.guardianName,
            phone: input.guardianPhone,
            occupation: input.guardianOccupation || null,
            relationship: input.relationship,
          };
      const student = await registerStudent({
        ...(isFreeNumber ? { registrationNumber: input.registrationNumber } : {}),
        firstName: input.firstName,
        lastName: input.lastName,
        gender: input.gender,
        bornOn: input.bornOn,
        birthPlace: input.birthPlace,
        fatherFirstName: input.fatherFirstName,
        motherFullName: input.motherFullName,
        neighborhood: input.neighborhood || null,
        healthNotes: input.healthNotes || null,
        guardian,
        classId: input.classId,
        isBoarding: input.isBoarding,
      });
      if (!photo) return { student, photoFailed: false };
      try {
        return { student: await sendStudentPhoto(student.studentId, photo), photoFailed: false };
      } catch {
        return { student, photoFailed: true };
      }
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: STUDENTS_KEY });
      onDone(result);
    },
    onError: (error) => {
      // The number belongs to a guardian recorded meanwhile: the form attaches it.
      if (error instanceof ApiError && error.code === 'GUARDIAN_EXISTS')
        lookup.mutate(form.getValues('guardianPhone'));
    },
  });

  const submit = form.handleSubmit((input) => {
    if (isFreeNumber && input.registrationNumber === '') {
      form.setError('registrationNumber', { type: 'required', message: 'required' });
      return;
    }
    save.mutate(input);
  });
  const errors = form.formState.errors;
  const phoneField = form.register('guardianPhone', {
    onChange: () => setKnown(null),
    onBlur: (event: { target: { value: string } }) => {
      const phone = event.target.value.trim();
      if (/^\+?[0-9\s().-]{6,24}$/.test(phone)) lookup.mutate(phone);
    },
  });
  const options = (classes.data?.items ?? []).map((item) => ({
    value: item.classId,
    label: item.name,
    hint: `${item.levelName} · ${t(`sections.${item.sectionCode}`)}`,
  }));

  return (
    <form noValidate className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
      <fieldset className="card flex flex-col gap-4 p-5">
        <legend className="float-left text-lg font-semibold">{t('enrollment.student')}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {isFreeNumber ? (
            <FormField
              label={t('enrollment.registrationNumber')}
              required
              help={t('enrollment.registrationNumberHelp')}
              autoCapitalize="characters"
              error={errors.registrationNumber}
              {...form.register('registrationNumber')}
            />
          ) : (
            <p className="rounded-xl bg-pastel px-3.5 py-2.5 text-sm text-pastel-fg sm:col-span-2">
              {t('enrollment.generatedNumber')}
            </p>
          )}
          <FormField
            label={t('enrollment.firstName')}
            required
            autoComplete="off"
            error={errors.firstName}
            {...form.register('firstName')}
          />
          <FormField
            label={t('enrollment.lastName')}
            required
            autoComplete="off"
            error={errors.lastName}
            {...form.register('lastName')}
          />
          <Controller
            control={form.control}
            name="gender"
            render={({ field, fieldState }) => (
              <ChoicePills
                label={t('enrollment.gender')}
                required
                options={GENDERS.map((value) => ({ value, label: t(`genders.${value}`) }))}
                value={field.value ?? null}
                onChange={field.onChange}
                error={fieldState.error ? t('validation.required') : undefined}
              />
            )}
          />
          <FormField
            label={t('enrollment.bornOn')}
            required
            type="date"
            max={today()}
            error={errors.bornOn}
            {...form.register('bornOn')}
          />
          <FormField
            label={t('enrollment.birthPlace')}
            required
            error={errors.birthPlace}
            {...form.register('birthPlace')}
          />
          <FormField
            label={t('enrollment.neighborhood')}
            error={errors.neighborhood}
            {...form.register('neighborhood')}
          />
        </div>
        <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
          <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border-[1.5px] border-border bg-surface text-center text-xs text-fg-muted">
            {preview ? (
              <img
                src={preview}
                alt={t('enrollment.photoAlt')}
                className="size-full object-cover"
              />
            ) : (
              t('enrollment.noPhoto')
            )}
          </span>
          <div className="flex flex-col gap-1.5">
            <span id={`${photoId}-label`} className="text-sm font-medium">
              {t('enrollment.photo')}
            </span>
            <FileButton
              label={photo ? t('enrollment.changePhoto') : t('enrollment.choosePhoto')}
              accept={PICTURE_ACCEPT}
              describedBy={`${photoId}-label ${photoId}-help`}
              onFile={setPhoto}
            />
            <p id={`${photoId}-help`} className="text-xs text-fg-muted">
              {t('enrollment.photoHelp')}
            </p>
          </div>
        </div>
      </fieldset>

      <fieldset className="card flex flex-col gap-4 p-5">
        <legend className="float-left text-lg font-semibold">{t('enrollment.parents')}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('enrollment.fatherFirstName')}
            required
            error={errors.fatherFirstName}
            {...form.register('fatherFirstName')}
          />
          <FormField
            label={t('enrollment.motherFullName')}
            required
            error={errors.motherFullName}
            {...form.register('motherFullName')}
          />
        </div>
      </fieldset>

      <fieldset className="card flex flex-col gap-4 p-5">
        <legend className="float-left text-lg font-semibold">{t('enrollment.guardian')}</legend>
        <p className="text-sm text-fg-muted">{t('enrollment.guardianHelp')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('enrollment.guardianPhone')}
            required
            type="tel"
            inputMode="tel"
            autoComplete="off"
            error={errors.guardianPhone}
            {...phoneField}
          />
          <FormField
            label={t('enrollment.guardianName')}
            required
            autoComplete="off"
            readOnly={known !== null}
            error={errors.guardianName}
            {...form.register('guardianName')}
          />
          <FormField
            label={t('enrollment.guardianOccupation')}
            readOnly={known !== null}
            error={errors.guardianOccupation}
            {...form.register('guardianOccupation')}
          />
          <Controller
            control={form.control}
            name="relationship"
            render={({ field, fieldState }) => (
              <ChoicePills
                label={t('enrollment.relationship')}
                required
                options={RELATIONSHIPS.map((value) => ({
                  value,
                  label: t(`relationships.${value}`),
                }))}
                value={field.value ?? null}
                onChange={field.onChange}
                error={fieldState.error ? t('validation.required') : undefined}
              />
            )}
          />
        </div>
        {known ? (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl bg-info-soft px-3 py-2 text-sm font-medium text-info"
          >
            <OkIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('enrollment.guardianKnown')}
          </p>
        ) : null}
      </fieldset>

      <fieldset className="card flex flex-col gap-4 p-5">
        <legend className="float-left text-lg font-semibold">
          {t('enrollment.classOf', { year: year.label })}
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Controller
            control={form.control}
            name="classId"
            render={({ field, fieldState }) => (
              <SearchableSelect
                label={t('enrollment.class')}
                required
                options={options}
                value={field.value || null}
                onChange={(value) => field.onChange(value ?? '')}
                error={fieldState.error ? t('validation.required') : undefined}
              />
            )}
          />
          <label className="flex items-center gap-2.5 self-end pb-2.5 text-sm font-medium">
            <input type="checkbox" className="size-4" {...form.register('isBoarding')} />
            {t('enrollment.boarding')}
          </label>
        </div>
        <FormField
          label={t('enrollment.healthNotes')}
          help={t('enrollment.healthNotesHelp')}
          error={errors.healthNotes}
          {...form.register('healthNotes')}
        />
      </fieldset>

      <ErrorNote error={classes.error ?? save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('enrollment.submit')}
        </button>
      </div>
    </form>
  );
}
