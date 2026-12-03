import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { ChoicePills } from '../../components/ChoicePills';
import { ErrorNote } from '../../components/ErrorNote';
import { FormField } from '../../components/FormField';
import { SearchableSelect } from '../../components/SearchableSelect';
import { TabPanel, Tabs } from '../../components/Tabs';
import { CLASSES_KEY, fetchClasses } from '../structure/structure-api';
import {
  GENDERS,
  RELATIONSHIPS,
  type Student,
  type StudentEnrollment,
  studentKey,
  STUDENTS_KEY,
  updateStudent,
} from './students-api';

const today = (): string => new Date().toISOString().slice(0, 10);
const name = (max: number) => z.string().trim().min(1, 'required').max(max, 'tooLong');
const optional = (max: number) => z.string().trim().max(max, 'tooLong');

const editSchema = z.object({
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
  classId: z.string(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  isBoarding: z.boolean(),
});
type EditInput = z.infer<typeof editSchema>;

type EditTab = 'student' | 'guardian' | 'class';
// Fields of each tab: a refused form opens the first tab that holds an error.
const TAB_FIELDS: Record<EditTab, readonly (keyof EditInput)[]> = {
  student: [
    'firstName',
    'lastName',
    'gender',
    'bornOn',
    'birthPlace',
    'neighborhood',
    'fatherFirstName',
    'motherFullName',
    'healthNotes',
  ],
  guardian: ['guardianPhone', 'guardianName', 'guardianOccupation', 'relationship'],
  class: ['classId', 'status', 'isBoarding'],
};

interface StudentEditFormProps {
  student: Student;
  /** Enrollment of a year still open to changes; absent, only the file is edited. */
  enrollment: StudentEnrollment | null;
  onDone: () => void;
}

/**
 * Changes the file of a student (US-13): identity and parents, guardian, class and status, one
 * tab each so the dialog stays short. The three tabs are one form, saved together.
 */
export function StudentEditForm({ student, enrollment, onDone }: StudentEditFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tabsId = useId();
  const [tab, setTab] = useState<EditTab>('student');
  const guardian = student.guardians.find((item) => item.isPrimary) ?? null;
  const tabs = (
    [
      'student',
      ...(guardian ? (['guardian'] as const) : []),
      ...(enrollment ? (['class'] as const) : []),
    ] as const
  ).map((value) => ({ value, label: t(`studentFile.tabs.${value}`) }));
  const form = useForm<EditInput>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      firstName: student.firstName,
      lastName: student.lastName,
      gender: student.gender,
      bornOn: student.bornOn,
      birthPlace: student.birthPlace,
      fatherFirstName: student.fatherFirstName,
      motherFullName: student.motherFullName,
      neighborhood: student.neighborhood ?? '',
      healthNotes: student.healthNotes ?? '',
      guardianPhone: guardian?.phone ?? '',
      guardianName: guardian?.fullName ?? '',
      guardianOccupation: guardian?.occupation ?? '',
      relationship: guardian?.relationship ?? 'GUARDIAN',
      classId: enrollment?.classId ?? '',
      status: enrollment?.status ?? 'ACTIVE',
      isBoarding: enrollment?.isBoarding ?? false,
    },
  });
  const yearId = enrollment?.schoolYearId ?? null;
  const classes = useQuery({
    queryKey: [...CLASSES_KEY, 'options', yearId],
    queryFn: () =>
      fetchClasses(yearId ?? '', null, {
        search: '',
        sort: null,
        direction: 'asc',
        page: 1,
        pageSize: 100,
      }),
    enabled: yearId !== null,
  });
  const save = useMutation({
    mutationFn: (input: EditInput) =>
      updateStudent(student.studentId, {
        firstName: input.firstName,
        lastName: input.lastName,
        gender: input.gender,
        bornOn: input.bornOn,
        birthPlace: input.birthPlace,
        fatherFirstName: input.fatherFirstName,
        motherFullName: input.motherFullName,
        neighborhood: input.neighborhood || null,
        healthNotes: input.healthNotes || null,
        ...(guardian
          ? {
              guardian: {
                fullName: input.guardianName,
                // The number is sent only when it changes: it is the identity of the guardian.
                ...(input.guardianPhone !== guardian.phone ? { phone: input.guardianPhone } : {}),
                occupation: input.guardianOccupation || null,
                relationship: input.relationship,
              },
            }
          : {}),
        ...(enrollment && input.classId
          ? {
              enrollment: {
                yearId: enrollment.schoolYearId,
                classId: input.classId,
                status: input.status,
                isBoarding: input.isBoarding,
              },
            }
          : {}),
      }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(studentKey(student.studentId), saved);
      await queryClient.invalidateQueries({ queryKey: STUDENTS_KEY });
      onDone();
    },
  });
  const errors = form.formState.errors;

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) =>
        void form.handleSubmit(
          (input) => save.mutate(input),
          (invalid) => {
            const first = tabs.find((item) =>
              TAB_FIELDS[item.value].some((field) => invalid[field]),
            );
            if (first) setTab(first.value);
          },
        )(event)
      }
    >
      {tabs.length > 1 ? (
        <Tabs
          label={t('studentFile.tabs.label')}
          id={tabsId}
          tabs={tabs}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      <TabPanel id={tabsId} value="student" active={tab} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('enrollment.firstName')}
            required
            error={errors.firstName}
            {...form.register('firstName')}
          />
          <FormField
            label={t('enrollment.lastName')}
            required
            error={errors.lastName}
            {...form.register('lastName')}
          />
          <Controller
            control={form.control}
            name="gender"
            render={({ field }) => (
              <ChoicePills
                label={t('enrollment.gender')}
                required
                options={GENDERS.map((value) => ({ value, label: t(`genders.${value}`) }))}
                value={field.value}
                onChange={field.onChange}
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
        <FormField
          label={t('enrollment.healthNotes')}
          help={t('enrollment.healthNotesHelp')}
          error={errors.healthNotes}
          {...form.register('healthNotes')}
        />
      </TabPanel>

      {guardian ? (
        <TabPanel id={tabsId} value="guardian" active={tab} className="flex flex-col gap-4">
          <p className="text-xs text-fg-muted">{t('studentFile.guardianShared')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('enrollment.guardianPhone')}
              required
              type="tel"
              inputMode="tel"
              error={errors.guardianPhone}
              {...form.register('guardianPhone')}
            />
            <FormField
              label={t('enrollment.guardianName')}
              required
              error={errors.guardianName}
              {...form.register('guardianName')}
            />
            <FormField
              label={t('enrollment.guardianOccupation')}
              error={errors.guardianOccupation}
              {...form.register('guardianOccupation')}
            />
            <Controller
              control={form.control}
              name="relationship"
              render={({ field }) => (
                <ChoicePills
                  label={t('enrollment.relationship')}
                  required
                  options={RELATIONSHIPS.map((value) => ({
                    value,
                    label: t(`relationships.${value}`),
                  }))}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
          </div>
        </TabPanel>
      ) : null}

      {enrollment ? (
        <TabPanel id={tabsId} value="class" active={tab} className="flex flex-col gap-4">
          <p className="font-semibold">
            {t('enrollment.classOf', { year: enrollment.schoolYearLabel })}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="classId"
              render={({ field }) => (
                <SearchableSelect
                  label={t('enrollment.class')}
                  required
                  options={(classes.data?.items ?? []).map((item) => ({
                    value: item.classId,
                    label: item.name,
                    hint: t(`sections.${item.sectionCode}`),
                  }))}
                  value={field.value || null}
                  onChange={(value) => field.onChange(value ?? enrollment.classId)}
                />
              )}
            />
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <ChoicePills
                  label={t('students.columns.status')}
                  required
                  options={(['ACTIVE', 'INACTIVE'] as const).map((value) => ({
                    value,
                    label: t(`students.statuses.${value}`),
                  }))}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <label className="flex items-center gap-2.5 text-sm font-medium">
              <input type="checkbox" className="size-4" {...form.register('isBoarding')} />
              {t('enrollment.boarding')}
            </label>
          </div>
        </TabPanel>
      ) : null}

      <ErrorNote error={save.error} />
      <div>
        <button type="submit" className="btn" disabled={save.isPending}>
          {t('studentFile.save')}
        </button>
      </div>
    </form>
  );
}
