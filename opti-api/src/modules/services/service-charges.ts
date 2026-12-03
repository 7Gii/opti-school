import { fromCents, toCents } from '../../common/money.js';
import { type Db } from '../../db/tenant.js';
import { type Formula, owedPeriods, type Service } from './service-periods.js';

/** One amount a student owes for a service: a period of its subscription, or a day. */
export interface ServiceCharge {
  service: Service;
  serviceSubscriptionId: string | null;
  kind: 'PERIOD' | 'DAY';
  startsOn: string;
  endsOn: string;
  amount: string;
}

interface SubscriptionRow {
  service_subscription_id: string;
  service: Service;
  formula: Formula;
  unit_amount: string | null;
  starts_on: string;
  ends_on: string | null;
  year_ends_on: string;
}

/**
 * Everything an enrollment owes for its services up to a day (US-39, US-42), computed from its
 * subscriptions and check-ins, never stored: each period started at the price agreed, each day
 * at the canteen for a subscription by the day, each day of daycare at the amount of its
 * bracket.
 */
export async function serviceCharges(
  db: Db,
  enrollmentId: string,
  today: string,
): Promise<ServiceCharge[]> {
  const subscriptions = await db.query<SubscriptionRow>(
    `SELECT s.service_subscription_id, s.service, s.formula, s.unit_amount::text,
            to_char(s.starts_on, 'YYYY-MM-DD') AS starts_on,
            to_char(s.ends_on, 'YYYY-MM-DD') AS ends_on,
            to_char(y.ends_on, 'YYYY-MM-DD') AS year_ends_on
       FROM service_subscriptions s JOIN school_years y ON y.school_year_id = s.school_year_id
      WHERE s.enrollment_id = $1`,
    [enrollmentId],
  );
  const charges: ServiceCharge[] = [];
  for (const row of subscriptions.rows)
    for (const period of owedPeriods(
      row.formula,
      { startsOn: row.starts_on, endsOn: row.ends_on },
      today,
      row.year_ends_on,
    ))
      charges.push({
        service: row.service,
        serviceSubscriptionId: row.service_subscription_id,
        kind: 'PERIOD',
        ...period,
        amount: row.unit_amount ?? '0.00',
      });
  const canteenDays = await db.query<{ day: string; amount: string; id: string }>(
    `SELECT to_char(c.served_on, 'YYYY-MM-DD') AS day, s.unit_amount::text AS amount,
            s.service_subscription_id AS id
       FROM canteen_checkins c
       JOIN service_subscriptions s ON s.enrollment_id = c.enrollment_id AND s.service = 'CANTEEN'
            AND s.formula = 'DAY' AND c.served_on >= s.starts_on
            AND (s.ends_on IS NULL OR c.served_on <= s.ends_on)
      WHERE c.enrollment_id = $1 AND c.is_present AND c.served_on <= $2::date`,
    [enrollmentId, today],
  );
  for (const row of canteenDays.rows)
    charges.push({
      service: 'CANTEEN',
      serviceSubscriptionId: row.id,
      kind: 'DAY',
      startsOn: row.day,
      endsOn: row.day,
      amount: row.amount,
    });
  const daycareDays = await db.query<{ day: string; amount: string }>(
    `SELECT to_char(attended_on, 'YYYY-MM-DD') AS day, amount::text FROM daycare_checkins
      WHERE enrollment_id = $1 AND is_active AND attended_on <= $2::date`,
    [enrollmentId, today],
  );
  for (const row of daycareDays.rows)
    charges.push({
      service: 'DAYCARE',
      serviceSubscriptionId: null,
      kind: 'DAY',
      startsOn: row.day,
      endsOn: row.day,
      amount: row.amount,
    });
  return charges.toSorted((a, b) => a.startsOn.localeCompare(b.startsOn));
}

/** Sum of charges, as a decimal string. */
export const totalOf = (charges: readonly ServiceCharge[]): string =>
  fromCents(charges.reduce((sum, charge) => sum + toCents(charge.amount), 0n));
