export const SERVICES = ['CANTEEN', 'DAYCARE', 'TRANSPORT'] as const;
export type Service = (typeof SERVICES)[number];
export const FORMULAS = ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'] as const;
export type Formula = (typeof FORMULAS)[number];

/** A period of a subscription, both days included, written YYYY-MM-DD. */
export interface Period {
  startsOn: string;
  endsOn: string;
}

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);
const text = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = (date: string, days: number): string => {
  const next = day(date);
  next.setUTCDate(next.getUTCDate() + days);
  return text(next);
};
/** Last day of the month that comes `months` months after the month of the date. */
const endOfMonth = (date: string, months = 0): string => {
  const at = day(date);
  return text(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months + 1, 0)));
};
const min = (...dates: string[]): string => dates.reduce((a, b) => (a < b ? a : b));

/** Last day of the period of a formula that starts on a date. */
function periodEnd(formula: Formula, startsOn: string): string {
  // A week ends on Sunday, a month on its last day.
  if (formula === 'WEEK') return addDays(startsOn, 7 - (day(startsOn).getUTCDay() || 7));
  if (formula === 'MONTH') return endOfMonth(startsOn);
  // The quarter counts three calendar months from the month it starts in.
  if (formula === 'QUARTER') return endOfMonth(startsOn, 2);
  return startsOn;
}

/**
 * Amount of a day of daycare (US-38): the first bracket the child was picked up before; after
 * the last one, the last one. Null without any bracket.
 */
export function daycareAmount(
  brackets: readonly { pickedUpBefore: string; amount: string }[],
  pickedUpAt: string,
): string | null {
  const ordered = brackets.toSorted((a, b) => a.pickedUpBefore.localeCompare(b.pickedUpBefore));
  return (
    ordered.find((bracket) => pickedUpAt < bracket.pickedUpBefore)?.amount ??
    ordered.at(-1)?.amount ??
    null
  );
}

/**
 * Periods of a subscription that are owed on a day (US-39, US-42): every week, month or
 * quarter that has started, from the first day of the subscription to its end, within the
 * school year; the whole year at once for the YEAR formula. A period started is owed in full.
 * The DAY formula has no period: its days come from the check-ins.
 */
export function owedPeriods(
  formula: Formula,
  subscription: { startsOn: string; endsOn: string | null },
  today: string,
  yearEndsOn: string,
): Period[] {
  if (formula === 'DAY') return [];
  const last = min(subscription.endsOn ?? yearEndsOn, yearEndsOn);
  if (subscription.startsOn > today || subscription.startsOn > last) return [];
  if (formula === 'YEAR') return [{ startsOn: subscription.startsOn, endsOn: last }];
  const periods: Period[] = [];
  let startsOn = subscription.startsOn;
  while (startsOn <= today && startsOn <= last) {
    const endsOn = periodEnd(formula, startsOn);
    periods.push({ startsOn, endsOn: min(endsOn, last) });
    startsOn = addDays(endsOn, 1);
  }
  return periods;
}
