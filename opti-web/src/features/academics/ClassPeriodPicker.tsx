import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ChoicePills } from '../../components/ChoicePills';
import { SearchableSelect } from '../../components/SearchableSelect';
import {
  type AcademicClass,
  type GradingPeriod,
  type GradingRules,
  useAcademicChoice,
  useAcademicClasses,
  useGrading,
} from './academics-api';

export const ANNUAL = 'ANNUAL';

export interface ClassPeriod {
  classes: AcademicClass[] | undefined;
  schoolClass: AcademicClass | null;
  rules: GradingRules | null;
  periods: GradingPeriod[];
  /** Null when the whole year is looked at, or while nothing can be chosen. */
  period: GradingPeriod | null;
  isAnnual: boolean;
  error: unknown;
}

/**
 * Class and period the screen looks at: the first class one may read and the first open period
 * until a choice is made. The choice follows the account from one tab to the next.
 */
export function useClassPeriod(yearId: string | null, withAnnual = false): ClassPeriod {
  const classes = useAcademicClasses(yearId);
  const grading = useGrading(yearId);
  const choice = useAcademicChoice();
  const schoolClass =
    classes.data?.find((item) => item.classId === choice.classId) ?? classes.data?.[0] ?? null;
  const section = grading.data?.find((item) => item.sectionId === schoolClass?.sectionId);
  const periods = section?.periods ?? [];
  const isAnnual = withAnnual && choice.periodId === ANNUAL;
  const period = isAnnual
    ? null
    : (periods.find((item) => item.gradingPeriodId === choice.periodId) ??
      periods.find((item) => item.status === 'OPEN') ??
      periods[0] ??
      null);
  return {
    classes: classes.data,
    schoolClass,
    rules: section?.rules ?? null,
    periods,
    period,
    isAnnual,
    error: classes.error ?? grading.error,
  };
}

/** The two choices every academics screen starts from. */
export function ClassPeriodPicker({
  state,
  withAnnual = false,
  children,
}: {
  state: ClassPeriod;
  withAnnual?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const choose = useAcademicChoice((store) => store.choose);
  return (
    <div className="card flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end gap-4">
        <SearchableSelect
          className="min-w-56"
          label={t('academics.class')}
          options={(state.classes ?? []).map((item) => ({
            value: item.classId,
            label: item.className,
            hint: t(`sections.${item.sectionCode}`),
          }))}
          value={state.schoolClass?.classId ?? null}
          onChange={(classId) => choose({ classId, periodId: null })}
        />
        {children}
      </div>
      {state.periods.length > 0 ? (
        <ChoicePills
          label={t('academics.period')}
          options={[
            ...state.periods.map((period) => ({
              value: period.gradingPeriodId,
              label:
                period.status === 'CLOSED'
                  ? t('academics.periodClosed', { name: period.name })
                  : period.name,
            })),
            ...(withAnnual ? [{ value: ANNUAL, label: t('academics.annual') }] : []),
          ]}
          value={state.isAnnual ? ANNUAL : (state.period?.gradingPeriodId ?? null)}
          onChange={(periodId) => choose({ periodId })}
        />
      ) : null}
    </div>
  );
}
