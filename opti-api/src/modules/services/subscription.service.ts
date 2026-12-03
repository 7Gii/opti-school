import { record } from '../../common/audit/audit.js';
import { type Actor, authorize } from '../../common/auth/authorize.js';
import { type Permission } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { fromCents, toCents } from '../../common/money.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { schoolToday, serviceDueLines } from '../fees/dues.service.js';
import { ensureServiceFeeType } from '../fees/fee.service.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';
import { assertYearWritable } from '../structure/year.service.js';
import { serviceCharges } from './service-charges.js';
import { type Formula, type Service } from './service-periods.js';

// A subscription names a student: identifiers, services and dates only in the audit log.
const subscriptionAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D2_PERSONAL' as const,
  correlationId,
});

/**
 * Permission that reads or manages a service: the canteen covers the daycare. The subscribers
 * of the transport and their payments are read by the office, never by a driver.
 */
export function servicePermission(service: Service, write: boolean): Permission {
  if (service === 'TRANSPORT') return write ? 'TRANSPORT_MANAGE' : 'TRANSPORT_OVERSEE';
  return write ? 'CANTEEN_MANAGE' : 'CANTEEN_READ';
}

export interface Subscription {
  serviceSubscriptionId: string;
  enrollmentId: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  className: string;
  service: Service;
  formula: Formula;
  unitAmount: string | null;
  currencyCode: string;
  startsOn: string;
  endsOn: string | null;
  endReason: string | null;
  canteenCategoryName: string | null;
  busRouteId: string | null;
  busRouteName: string | null;
  busStopName: string | null;
  busZoneName: string | null;
}

interface SubscriptionRow {
  service_subscription_id: string;
  enrollment_id: string;
  student_id: string;
  first_name: string;
  last_name: string;
  registration_number: string;
  class_name: string;
  service: Service;
  formula: Formula;
  unit_amount: string | null;
  currency_code: string;
  starts_on: string;
  ends_on: string | null;
  end_reason: string | null;
  category_name: string | null;
  bus_route_id: string | null;
  route_name: string | null;
  stop_name: string | null;
  zone_name: string | null;
}

const SELECT = `SELECT s.service_subscription_id, s.enrollment_id, e.student_id, st.first_name,
       st.last_name, st.registration_number, c.name AS class_name, s.service, s.formula,
       s.unit_amount::text, s.currency_code, to_char(s.starts_on, 'YYYY-MM-DD') AS starts_on,
       to_char(s.ends_on, 'YYYY-MM-DD') AS ends_on, s.end_reason, cc.name AS category_name,
       s.bus_route_id, r.name AS route_name, bs.name AS stop_name, z.name AS zone_name
  FROM service_subscriptions s
  JOIN enrollments e ON e.enrollment_id = s.enrollment_id
  JOIN students st ON st.student_id = e.student_id
  JOIN classes c ON c.class_id = e.class_id
  LEFT JOIN canteen_categories cc ON cc.canteen_category_id = s.canteen_category_id
  LEFT JOIN bus_routes r ON r.bus_route_id = s.bus_route_id
  LEFT JOIN bus_stops bs ON bs.bus_stop_id = s.bus_stop_id
  LEFT JOIN bus_zones z ON z.bus_zone_id = s.bus_zone_id`;

const toSubscription = (row: SubscriptionRow): Subscription => ({
  serviceSubscriptionId: row.service_subscription_id,
  enrollmentId: row.enrollment_id,
  studentId: row.student_id,
  studentName: `${row.first_name} ${row.last_name}`,
  registrationNumber: row.registration_number,
  className: row.class_name,
  service: row.service,
  formula: row.formula,
  unitAmount: row.unit_amount,
  currencyCode: row.currency_code,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  endReason: row.end_reason,
  canteenCategoryName: row.category_name,
  busRouteId: row.bus_route_id,
  busRouteName: row.route_name,
  busStopName: row.stop_name,
  busZoneName: row.zone_name,
});

async function selectSubscription(db: Db, id: string): Promise<Subscription> {
  const found = await db.query<SubscriptionRow>(`${SELECT} WHERE s.service_subscription_id = $1`, [
    id,
  ]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return toSubscription(row);
}

/**
 * Refuses a change that would leave a service owing less than what was already paid for it
 * (validated or waiting): a period or a day paid is never taken back silently.
 */
export async function assertServiceNotOverpaid(
  db: Db,
  school: SchoolContext,
  enrollmentId: string,
  service: Service,
): Promise<void> {
  const year = await db.query<{ school_year_id: string }>(
    'SELECT school_year_id FROM enrollments WHERE enrollment_id = $1',
    [enrollmentId],
  );
  const yearId = year.rows[0]?.school_year_id;
  if (!yearId) throw notFound();
  const line = (
    await serviceDueLines(db, enrollmentId, yearId, await schoolToday(db, school.timezone))
  ).find((candidate) => candidate.category === service);
  if (line && toCents(line.paidAmount) + toCents(line.pendingAmount) > toCents(line.expectedAmount))
    throw new AppError('SERVICE_ALREADY_PAID', 409, 'This change would undo what was paid');
}

interface Price {
  formula: Formula;
  unitAmount: string | null;
  canteenCategoryId: string | null;
  busRouteId: string | null;
  busStopId: string | null;
  busZoneId: string | null;
}

async function canteenPrice(db: Db, classId: string, formula: Formula): Promise<Price> {
  if (!['DAY', 'WEEK', 'MONTH'].includes(formula))
    throw new AppError('SUBSCRIPTION_FORMULA_INVALID', 400, 'The canteen is by day, week or month');
  const found = await db.query<{ id: string; day: string; week: string; month: string }>(
    `SELECT k.canteen_category_id AS id, k.day_amount::text AS day, k.week_amount::text AS week,
            k.month_amount::text AS month
       FROM canteen_class_categories a
       JOIN canteen_categories k ON k.canteen_category_id = a.canteen_category_id AND k.is_active
      WHERE a.class_id = $1 AND a.is_active`,
    [classId],
  );
  const category = found.rows[0];
  if (!category)
    throw new AppError('CANTEEN_CATEGORY_MISSING', 409, 'The class has no canteen category');
  const amount =
    formula === 'DAY' ? category.day : formula === 'WEEK' ? category.week : category.month;
  return {
    formula,
    unitAmount: amount,
    canteenCategoryId: category.id,
    busRouteId: null,
    busStopId: null,
    busZoneId: null,
  };
}

async function transportPrice(
  db: Db,
  schoolYearId: string,
  formula: Formula,
  busRouteId: string | undefined,
  busStopId: string | undefined,
): Promise<Price> {
  if (!['MONTH', 'QUARTER', 'YEAR'].includes(formula))
    throw new AppError('SUBSCRIPTION_FORMULA_INVALID', 400, 'The bus is by month, quarter or year');
  const route = await db.query<{ monthly: string }>(
    `SELECT r.monthly_amount::text AS monthly FROM bus_routes r
       JOIN buses b ON b.bus_id = r.bus_id AND b.is_active
      WHERE r.bus_route_id = $1 AND r.school_year_id = $2 AND r.is_active`,
    [busRouteId ?? null, schoolYearId],
  );
  if (!route.rows[0]) throw new AppError('BUS_ROUTE_UNKNOWN', 400, 'Unknown route for this year');
  let zone: { id: string; month: string; quarter: string; year: string } | undefined;
  if (busStopId) {
    const stop = await db.query<{
      id: string | null;
      month: string;
      quarter: string;
      year: string;
    }>(
      `SELECT z.bus_zone_id AS id, z.month_amount::text AS month,
              z.quarter_amount::text AS quarter, z.year_amount::text AS year
         FROM bus_stops s LEFT JOIN bus_zones z ON z.bus_zone_id = s.bus_zone_id AND z.is_active
        WHERE s.bus_stop_id = $1 AND s.bus_route_id = $2 AND s.is_active`,
      [busStopId, busRouteId],
    );
    if (!stop.rows[0]) throw new AppError('BUS_STOP_UNKNOWN', 400, 'The stop is not on this route');
    const found = stop.rows[0];
    if (found.id) zone = { ...found, id: found.id };
  }
  // The zone of the stop prices the subscription; without one, the monthly fee of the route.
  if (formula !== 'MONTH' && !zone)
    throw new AppError('BUS_ZONE_REQUIRED', 409, 'A quarter or a year is priced by a fare zone');
  const unitAmount = zone
    ? formula === 'MONTH'
      ? zone.month
      : formula === 'QUARTER'
        ? zone.quarter
        : zone.year
    : route.rows[0].monthly;
  return {
    formula,
    unitAmount,
    canteenCategoryId: null,
    busRouteId: busRouteId ?? null,
    busStopId: busStopId ?? null,
    busZoneId: zone?.id ?? null,
  };
}

export interface SubscriptionInput {
  enrollmentId: string;
  service: Service;
  formula: Formula;
  startsOn: string;
  busRouteId?: string;
  busStopId?: string;
}

/**
 * Subscribes a student to a service (US-39, US-42) at the price of the day: the canteen
 * category of its class, the daycare brackets, the zone of its stop or the fee of its route.
 * One subscription at a time per service; each period started is then owed.
 */
export function createSubscription(
  school: SchoolContext,
  actor: Actor,
  input: SubscriptionInput,
  correlationId: string,
): Promise<Subscription> {
  authorize(actor, servicePermission(input.service, true));
  return withTenant(school, async (db) => {
    const found = await db.query<{
      school_year_id: string;
      class_id: string;
      status: string;
      in_year: boolean;
    }>(
      `SELECT e.school_year_id, e.class_id, e.status,
              $2::date BETWEEN y.starts_on AND y.ends_on AS in_year
         FROM enrollments e JOIN school_years y ON y.school_year_id = e.school_year_id
        WHERE e.enrollment_id = $1 FOR UPDATE OF e`,
      [input.enrollmentId, input.startsOn],
    );
    const enrollment = found.rows[0];
    if (!enrollment) throw new AppError('ENROLLMENT_UNKNOWN', 400, 'Unknown enrollment');
    await assertYearWritable(db, enrollment.school_year_id);
    if (enrollment.status !== 'ACTIVE')
      throw new AppError('ENROLLMENT_INACTIVE', 409, 'The enrollment is not active');
    if (!enrollment.in_year)
      throw new AppError('SUBSCRIPTION_OUT_OF_YEAR', 400, 'The start is outside the school year');
    const overlap = await db.query(
      `SELECT 1 FROM service_subscriptions
        WHERE enrollment_id = $1 AND service = $2 AND (ends_on IS NULL OR ends_on >= $3::date)`,
      [input.enrollmentId, input.service, input.startsOn],
    );
    if (overlap.rowCount)
      throw new AppError('SUBSCRIPTION_OVERLAP', 409, 'The student already has this service then');
    let price: Price;
    if (input.service === 'CANTEEN')
      price = await canteenPrice(db, enrollment.class_id, input.formula);
    else if (input.service === 'TRANSPORT')
      price = await transportPrice(
        db,
        enrollment.school_year_id,
        input.formula,
        input.busRouteId,
        input.busStopId,
      );
    else {
      const brackets = await db.query(
        'SELECT 1 FROM daycare_brackets WHERE school_year_id = $1 AND is_active',
        [enrollment.school_year_id],
      );
      if (!brackets.rowCount)
        throw new AppError('DAYCARE_TARIFF_MISSING', 409, 'The daycare has no bracket this year');
      price = {
        formula: 'DAY',
        unitAmount: null,
        canteenCategoryId: null,
        busRouteId: null,
        busStopId: null,
        busZoneId: null,
      };
    }
    await ensureServiceFeeType(
      db,
      enrollment.school_year_id,
      input.service,
      actor.userId,
      correlationId,
    );
    let id: string | undefined;
    try {
      const created = await db.query<{ service_subscription_id: string }>(
        `INSERT INTO service_subscriptions (enrollment_id, school_year_id, service, formula,
                                            unit_amount, currency_code, starts_on,
                                            canteen_category_id, bus_route_id, bus_stop_id,
                                            bus_zone_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
         RETURNING service_subscription_id`,
        [
          input.enrollmentId,
          enrollment.school_year_id,
          input.service,
          price.formula,
          price.unitAmount,
          school.currencyCode,
          input.startsOn,
          price.canteenCategoryId,
          price.busRouteId,
          price.busStopId,
          price.busZoneId,
          actor.userId,
        ],
      );
      id = created.rows[0]?.service_subscription_id;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AppError('SUBSCRIPTION_OVERLAP', 409, 'The student already has this service');
      throw error;
    }
    if (!id) throw new Error('Subscription not created');
    await record(db, {
      ...subscriptionAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'service_subscriptions',
      entityId: id,
      description: `Subscription to the service ${input.service} created`,
      afterState: {
        enrollmentId: input.enrollmentId,
        service: input.service,
        formula: price.formula,
        startsOn: input.startsOn,
      },
    });
    return selectSubscription(db, id);
  });
}

/**
 * Ends a subscription on a day, with its reason: the periods after it are no longer owed. A
 * period already paid is never taken back (SERVICE_ALREADY_PAID).
 */
export function endSubscription(
  school: SchoolContext,
  actor: Actor,
  serviceSubscriptionId: string,
  input: { endsOn: string; reason: string },
  correlationId: string,
): Promise<Subscription> {
  return withTenant(school, async (db) => {
    // The enrollment first, as a payment does: an end and a payment never cross.
    const owner = await db.query<{ enrollment_id: string }>(
      'SELECT enrollment_id FROM service_subscriptions WHERE service_subscription_id = $1',
      [serviceSubscriptionId],
    );
    if (!owner.rows[0]) throw notFound();
    await db.query('SELECT 1 FROM enrollments WHERE enrollment_id = $1 FOR UPDATE', [
      owner.rows[0].enrollment_id,
    ]);
    const found = await db.query<{
      enrollment_id: string;
      school_year_id: string;
      service: Service;
      starts_on: string;
      ends_on: string | null;
    }>(
      `SELECT enrollment_id, school_year_id, service, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
              to_char(ends_on, 'YYYY-MM-DD') AS ends_on
         FROM service_subscriptions WHERE service_subscription_id = $1 FOR UPDATE`,
      [serviceSubscriptionId],
    );
    const subscription = found.rows[0];
    if (!subscription) throw notFound();
    authorize(actor, servicePermission(subscription.service, true));
    await assertYearWritable(db, subscription.school_year_id);
    if (subscription.ends_on)
      throw new AppError('SUBSCRIPTION_ENDED', 409, 'The subscription has already ended');
    if (input.endsOn < subscription.starts_on)
      throw new AppError('VALIDATION_FAILED', 400, 'The subscription ends before it starts');
    await db.query(
      `UPDATE service_subscriptions SET ends_on = $2, end_reason = $3, updated_at = now(),
              updated_by = $4 WHERE service_subscription_id = $1`,
      [serviceSubscriptionId, input.endsOn, input.reason.trim(), actor.userId],
    );
    await assertServiceNotOverpaid(db, school, subscription.enrollment_id, subscription.service);
    await record(db, {
      ...subscriptionAudit(actor, correlationId),
      action: 'STATUS_CHANGE',
      entity: 'service_subscriptions',
      entityId: serviceSubscriptionId,
      description: `Subscription to the service ${subscription.service} ended`,
      reason: input.reason.trim(),
      beforeState: { endsOn: null },
      afterState: { endsOn: input.endsOn },
    });
    return selectSubscription(db, serviceSubscriptionId);
  });
}

export interface SubscriptionQuery {
  schoolYearId: string;
  service: Service;
  classId?: string;
  busRouteId?: string;
  isOpen?: boolean;
  search?: string;
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

/** Subscriptions to a service in a year (US-39, US-42); the name searched travels in the body. */
export function listSubscriptions(
  school: SchoolContext,
  actor: Actor,
  query: SubscriptionQuery,
  correlationId: string,
): Promise<{ items: Subscription[]; total: number }> {
  authorize(actor, servicePermission(query.service, false));
  return withTenant(school, async (db) => {
    const filters = ['s.school_year_id = $1', 's.service = $2'];
    const values: unknown[] = [query.schoolYearId, query.service];
    const add = (sql: string, value: unknown): void => {
      values.push(value);
      filters.push(sql.replaceAll('?', `$${values.length}`));
    };
    if (query.classId) add('e.class_id = ?', query.classId);
    if (query.busRouteId) add('s.bus_route_id = ?', query.busRouteId);
    if (query.isOpen !== undefined)
      add(
        `(s.ends_on IS NULL OR s.ends_on >= (now() AT TIME ZONE ?)::date) = ${query.isOpen ? 'TRUE' : 'FALSE'}`,
        school.timezone,
      );
    if (query.search?.trim())
      add(
        `(st.registration_number ILIKE ? OR concat_ws(' ', st.first_name, st.last_name) ILIKE ?
          OR concat_ws(' ', st.last_name, st.first_name) ILIKE ?)`,
        `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`,
      );
    const where = `WHERE ${filters.join(' AND ')}`;
    const counted = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM service_subscriptions s
         JOIN enrollments e ON e.enrollment_id = s.enrollment_id
         JOIN students st ON st.student_id = e.student_id ${where}`,
      values,
    );
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<SubscriptionRow>(
      `${SELECT} ${where}
        ORDER BY lower(c.name), lower(st.last_name), lower(st.first_name), s.starts_on DESC
        LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        ...subscriptionAudit(actor, correlationId),
        action: 'EXPORT',
        entity: 'service_subscriptions',
        description: `Subscriptions to the service ${query.service} exported`,
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          hasClass: Boolean(query.classId),
          hasSearch: Boolean(query.search?.trim()),
        },
      });
    return { items: rows.rows.map(toSubscription), total: counted.rows[0]?.total ?? 0 };
  });
}

export interface FollowUpPeriod {
  startsOn: string;
  endsOn: string;
  kind: 'PERIOD' | 'DAY';
  amount: string;
  /** Validated payments of the service, taken by the oldest periods first. */
  paidAmount: string;
  situation: 'SETTLED' | 'PARTIAL' | 'UNPAID';
}

/**
 * Follow-up of a subscription period by period (US-42): what each period owes and what the
 * validated payments of the service settle, the oldest first.
 */
export function subscriptionFollowUp(
  school: SchoolContext,
  actor: Actor,
  serviceSubscriptionId: string,
): Promise<{
  subscription: Subscription;
  periods: FollowUpPeriod[];
  owedAmount: string;
  paidAmount: string;
}> {
  return withTenant(school, async (db) => {
    const subscription = await selectSubscription(db, serviceSubscriptionId);
    authorize(actor, servicePermission(subscription.service, false));
    const year = await db.query<{ school_year_id: string }>(
      'SELECT school_year_id FROM enrollments WHERE enrollment_id = $1',
      [subscription.enrollmentId],
    );
    const today = await schoolToday(db, school.timezone);
    const charges = (await serviceCharges(db, subscription.enrollmentId, today)).filter(
      (charge) => charge.service === subscription.service,
    );
    const line = (
      await serviceDueLines(
        db,
        subscription.enrollmentId,
        year.rows[0]?.school_year_id ?? '',
        today,
      )
    ).find((candidate) => candidate.category === subscription.service);
    let left = toCents(line?.paidAmount ?? '0');
    const periods: FollowUpPeriod[] = [];
    let owed = 0n;
    let paid = 0n;
    for (const charge of charges) {
      const amount = toCents(charge.amount);
      const settled = left < amount ? left : amount;
      left -= settled;
      if (charge.serviceSubscriptionId !== serviceSubscriptionId && charge.service !== 'DAYCARE')
        continue;
      owed += amount;
      paid += settled;
      periods.push({
        startsOn: charge.startsOn,
        endsOn: charge.endsOn,
        kind: charge.kind,
        amount: charge.amount,
        paidAmount: fromCents(settled),
        situation: settled >= amount ? 'SETTLED' : settled > 0n ? 'PARTIAL' : 'UNPAID',
      });
    }
    return {
      subscription,
      periods,
      owedAmount: fromCents(owed),
      paidAmount: fromCents(paid),
    };
  });
}
