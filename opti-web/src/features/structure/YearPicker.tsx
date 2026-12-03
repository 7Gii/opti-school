import { useTranslation } from 'react-i18next';

import { SearchableSelect } from '../../components/SearchableSelect';
import { useActiveYear, useYearChoice, useYears } from './structure-api';

/** School year of the top bar (US-02): every screen filters on it. */
export function YearPicker() {
  const { t } = useTranslation();
  const years = useYears().data ?? [];
  const active = useActiveYear();
  const choose = useYearChoice((state) => state.choose);
  if (years.length === 0) return null;
  return (
    <SearchableSelect
      label={t('years.active')}
      hideLabel
      className="w-40"
      options={years.map((year) => ({
        value: year.schoolYearId,
        label: year.label,
        hint: t(`years.status.${year.status}`),
      }))}
      value={active?.schoolYearId ?? null}
      onChange={(yearId) => choose(yearId)}
    />
  );
}
