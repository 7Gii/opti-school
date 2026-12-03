import { useTranslation } from 'react-i18next';

import { formatMoney } from '../lib/format';

interface MoneyAmountProps {
  /** Decimal amount as the API sends it (NUMERIC): a string keeps every digit. */
  amount: number | string;
  currencyCode: string;
  className?: string;
}

/** An amount with its currency, grouped by thousands in the language of the screen (US-04). */
export function MoneyAmount({ amount, currencyCode, className = '' }: MoneyAmountProps) {
  const { i18n } = useTranslation();
  return (
    <span className={`whitespace-nowrap tabular-nums ${className}`}>
      {formatMoney(amount, currencyCode, i18n.language)}
    </span>
  );
}
