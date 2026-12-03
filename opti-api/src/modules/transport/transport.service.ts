import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { schoolToday } from '../fees/dues.service.js';
import { assertYearWritable } from '../structure/year.service.js';

// The fleet and the tariffs are operational data; a driver is named by its account only.
const fleetAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D1_OPERATIONAL' as const,
  correlationId,
});

export interface Bus {
  busId: string;
  name: string;
  registrationPlate: string;
  make: string | null;
  model: string | null;
  capacity: number;
  mileageKm: number | null;
  driverUserId: string | null;
  driverName: string | null;
  inServiceOn: string | null;
  notes: string | null;
  isActive: boolean;
}

interface BusRow {
  bus_id: string;
  name: string;
  registration_plate: string;
  make: string | null;
  model: string | null;
  capacity: number;
  mileage_km: number | null;
  driver_user_id: string | null;
  driver_name: string | null;
  in_service_on: string | null;
  notes: string | null;
  is_active: boolean;
}

const BUS_SELECT = `SELECT b.bus_id, b.name, b.registration_plate, b.make, b.model, b.capacity,
       b.mileage_km, b.driver_user_id,
       nullif(concat_ws(' ', u.first_name, u.last_name), '') AS driver_name,
       to_char(b.in_service_on, 'YYYY-MM-DD') AS in_service_on, b.notes, b.is_active
  FROM buses b LEFT JOIN users u ON u.user_id = b.driver_user_id`;

const toBus = (row: BusRow): Bus => ({
  busId: row.bus_id,
  name: row.name,
  registrationPlate: row.registration_plate,
  make: row.make,
  model: row.model,
  capacity: row.capacity,
  mileageKm: row.mileage_km,
  driverUserId: row.driver_user_id,
  driverName: row.driver_name,
  inServiceOn: row.in_service_on,
  notes: row.notes,
  isActive: row.is_active,
});

export const listBuses = (school: SchoolContext): Promise<Bus[]> =>
  withTenant(school, async (db) => {
    const rows = await db.query<BusRow>(`${BUS_SELECT} ORDER BY b.is_active DESC, lower(b.name)`);
    return rows.rows.map(toBus);
  });

async function selectBus(db: Db, busId: string): Promise<Bus> {
  const found = await db.query<BusRow>(`${BUS_SELECT} WHERE b.bus_id = $1`, [busId]);
  const row = found.rows[0];
  if (!row) throw notFound();
  return toBus(row);
}

/** Accounts of role DRIVER, the only ones a bus is given to (US-41). */
export const listDrivers = (school: SchoolContext): Promise<{ userId: string; name: string }[]> =>
  withTenant(school, async (db) => {
    const rows = await db.query<{ user_id: string; name: string }>(
      `SELECT u.user_id, concat_ws(' ', u.first_name, u.last_name) AS name
         FROM users u JOIN role_assignments r ON r.user_id = u.user_id AND r.is_active
        WHERE r.role_code = 'DRIVER' AND u.is_active AND u.status <> 'DISABLED'
        ORDER BY lower(u.last_name), lower(u.first_name)`,
    );
    return rows.rows.map((row) => ({ userId: row.user_id, name: row.name }));
  });

async function assertDriver(db: Db, userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  const found = await db.query(
    `SELECT 1 FROM users u JOIN role_assignments r ON r.user_id = u.user_id AND r.is_active
      WHERE u.user_id = $1 AND r.role_code = 'DRIVER' AND u.is_active`,
    [userId],
  );
  if (!found.rowCount)
    throw new AppError('BUS_DRIVER_INVALID', 400, 'The driver must be a DRIVER account');
}

export interface BusInput {
  name: string;
  registrationPlate: string;
  make?: string | null;
  model?: string | null;
  capacity: number;
  mileageKm?: number | null;
  driverUserId?: string | null;
  inServiceOn?: string | null;
  notes?: string | null;
}

const plateTaken = (error: unknown): never => {
  if (isUniqueViolation(error))
    throw new AppError('BUS_PLATE_TAKEN', 409, 'A bus already has this registration plate');
  throw error;
};

const text = (value: string | null | undefined): string | null => value?.trim() || null;

/** Adds a bus to the fleet (US-41). */
export async function createBus(
  school: SchoolContext,
  actor: Actor,
  input: BusInput,
  correlationId: string,
): Promise<Bus> {
  try {
    return await withTenant(school, async (db) => {
      await assertDriver(db, input.driverUserId);
      const created = await db.query<{ bus_id: string }>(
        `INSERT INTO buses (name, registration_plate, make, model, capacity, mileage_km,
                            driver_user_id, in_service_on, notes, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING bus_id`,
        [
          input.name.trim(),
          input.registrationPlate.trim().toUpperCase(),
          text(input.make),
          text(input.model),
          input.capacity,
          input.mileageKm ?? null,
          input.driverUserId ?? null,
          input.inServiceOn ?? null,
          text(input.notes),
          actor.userId,
        ],
      );
      const id = created.rows[0]?.bus_id ?? '';
      await record(db, {
        ...fleetAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'buses',
        entityId: id,
        description: 'Bus added to the fleet',
        afterState: { capacity: input.capacity, hasDriver: Boolean(input.driverUserId) },
      });
      return selectBus(db, id);
    });
  } catch (error) {
    return plateTaken(error);
  }
}

/** Changes a bus, its driver, or takes it out of service. */
export async function updateBus(
  school: SchoolContext,
  actor: Actor,
  busId: string,
  change: Partial<BusInput> & { isActive?: boolean },
  correlationId: string,
): Promise<Bus> {
  try {
    return await withTenant(school, async (db) => {
      const before = await selectBus(db, busId);
      if (change.driverUserId !== undefined) await assertDriver(db, change.driverUserId);
      await db.query(
        `UPDATE buses SET name = $2, registration_plate = $3, make = $4, model = $5,
                capacity = $6, mileage_km = $7, driver_user_id = $8, in_service_on = $9,
                notes = $10, is_active = $11, updated_at = now(), updated_by = $12
          WHERE bus_id = $1`,
        [
          busId,
          change.name?.trim() ?? before.name,
          change.registrationPlate?.trim().toUpperCase() ?? before.registrationPlate,
          change.make === undefined ? before.make : text(change.make),
          change.model === undefined ? before.model : text(change.model),
          change.capacity ?? before.capacity,
          change.mileageKm === undefined ? before.mileageKm : change.mileageKm,
          change.driverUserId === undefined ? before.driverUserId : change.driverUserId,
          change.inServiceOn === undefined ? before.inServiceOn : change.inServiceOn,
          change.notes === undefined ? before.notes : text(change.notes),
          change.isActive ?? before.isActive,
          actor.userId,
        ],
      );
      await record(db, {
        ...fleetAudit(actor, correlationId),
        action: change.isActive === false ? 'STATUS_CHANGE' : 'UPDATE',
        entity: 'buses',
        entityId: busId,
        description: 'Bus changed',
        afterState: { changedFields: Object.keys(change) },
      });
      return selectBus(db, busId);
    });
  } catch (error) {
    return plateTaken(error);
  }
}

export interface BusZone {
  busZoneId: string;
  name: string;
  monthAmount: string;
  quarterAmount: string;
  yearAmount: string;
  currencyCode: string;
  isActive: boolean;
}

export const listZones = (school: SchoolContext, schoolYearId: string): Promise<BusZone[]> =>
  withTenant(school, async (db) => {
    const rows = await db.query<{
      bus_zone_id: string;
      name: string;
      month_amount: string;
      quarter_amount: string;
      year_amount: string;
      currency_code: string;
      is_active: boolean;
    }>(
      `SELECT bus_zone_id, name, month_amount::text, quarter_amount::text, year_amount::text,
              currency_code, is_active
         FROM bus_zones WHERE school_year_id = $1 ORDER BY lower(name)`,
      [schoolYearId],
    );
    return rows.rows.map((row) => ({
      busZoneId: row.bus_zone_id,
      name: row.name,
      monthAmount: row.month_amount,
      quarterAmount: row.quarter_amount,
      yearAmount: row.year_amount,
      currencyCode: row.currency_code,
      isActive: row.is_active,
    }));
  });

export interface ZoneInput {
  name: string;
  monthAmount: string;
  quarterAmount: string;
  yearAmount: string;
}

const zoneTaken = (error: unknown): never => {
  if (isUniqueViolation(error))
    throw new AppError('BUS_ZONE_EXISTS', 409, 'A zone of this year has this name');
  throw error;
};

/** A fare zone of the year, priced by the month, the quarter and the year (US-41). */
export async function saveZone(
  school: SchoolContext,
  actor: Actor,
  target: { schoolYearId: string } | { busZoneId: string },
  input: Partial<ZoneInput> & { isActive?: boolean },
  correlationId: string,
): Promise<BusZone[]> {
  let yearId = '';
  try {
    await withTenant(school, async (db) => {
      let id: string;
      if ('schoolYearId' in target) {
        yearId = target.schoolYearId;
        await assertYearWritable(db, yearId);
        const created = await db.query<{ bus_zone_id: string }>(
          `INSERT INTO bus_zones (school_year_id, name, month_amount, quarter_amount, year_amount,
                                  currency_code, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING bus_zone_id`,
          [
            yearId,
            input.name?.trim(),
            input.monthAmount,
            input.quarterAmount,
            input.yearAmount,
            school.currencyCode,
            actor.userId,
          ],
        );
        id = created.rows[0]?.bus_zone_id ?? '';
      } else {
        const found = await db.query<{ school_year_id: string }>(
          'SELECT school_year_id FROM bus_zones WHERE bus_zone_id = $1 FOR UPDATE',
          [target.busZoneId],
        );
        if (!found.rows[0]) throw notFound();
        yearId = found.rows[0].school_year_id;
        await assertYearWritable(db, yearId);
        id = target.busZoneId;
        await db.query(
          `UPDATE bus_zones SET name = COALESCE($2, name),
                  month_amount = COALESCE($3, month_amount),
                  quarter_amount = COALESCE($4, quarter_amount),
                  year_amount = COALESCE($5, year_amount), is_active = COALESCE($6, is_active),
                  updated_at = now(), updated_by = $7
            WHERE bus_zone_id = $1`,
          [
            id,
            input.name?.trim() ?? null,
            input.monthAmount ?? null,
            input.quarterAmount ?? null,
            input.yearAmount ?? null,
            input.isActive ?? null,
            actor.userId,
          ],
        );
      }
      await record(db, {
        ...fleetAudit(actor, correlationId),
        action: 'schoolYearId' in target ? 'CREATE' : 'UPDATE',
        entity: 'bus_zones',
        entityId: id,
        description: 'Fare zone saved',
        afterState: input,
      });
    });
  } catch (error) {
    zoneTaken(error);
  }
  return listZones(school, yearId);
}

export interface BusStop {
  busStopId: string;
  rank: number;
  name: string;
  morningAt: string | null;
  eveningAt: string | null;
  busZoneId: string | null;
  busZoneName: string | null;
}

export interface BusRoute {
  busRouteId: string;
  busId: string;
  busName: string;
  name: string;
  monthlyAmount: string;
  currencyCode: string;
  morningDepartsAt: string | null;
  eveningDepartsAt: string | null;
  isActive: boolean;
  riderCount: number;
  stops: BusStop[];
}

/** Routes of a year with their stops and the students riding them today (US-41). */
export function listRoutes(
  school: SchoolContext,
  schoolYearId: string,
  driverUserId?: string,
): Promise<BusRoute[]> {
  return withTenant(school, async (db) => {
    const today = await schoolToday(db, school.timezone);
    const routes = await db.query<{
      bus_route_id: string;
      bus_id: string;
      bus_name: string;
      name: string;
      monthly_amount: string;
      currency_code: string;
      morning_departs_at: string | null;
      evening_departs_at: string | null;
      is_active: boolean;
      rider_count: number;
    }>(
      `SELECT r.bus_route_id, r.bus_id, b.name AS bus_name, r.name, r.monthly_amount::text,
              r.currency_code,
              to_char(r.morning_departs_at, 'HH24:MI') AS morning_departs_at,
              to_char(r.evening_departs_at, 'HH24:MI') AS evening_departs_at, r.is_active,
              (SELECT count(*)::int FROM service_subscriptions s
                WHERE s.bus_route_id = r.bus_route_id AND s.starts_on <= $2::date
                  AND (s.ends_on IS NULL OR s.ends_on >= $2::date)) AS rider_count
         FROM bus_routes r JOIN buses b ON b.bus_id = r.bus_id
        WHERE r.school_year_id = $1 AND ($3::uuid IS NULL OR b.driver_user_id = $3)
        ORDER BY r.is_active DESC, lower(r.name)`,
      [schoolYearId, today, driverUserId ?? null],
    );
    const stops = await db.query<{
      bus_stop_id: string;
      bus_route_id: string;
      rank: number;
      name: string;
      morning_at: string | null;
      evening_at: string | null;
      bus_zone_id: string | null;
      zone_name: string | null;
    }>(
      `SELECT s.bus_stop_id, s.bus_route_id, s.rank, s.name,
              to_char(s.morning_at, 'HH24:MI') AS morning_at,
              to_char(s.evening_at, 'HH24:MI') AS evening_at, s.bus_zone_id, z.name AS zone_name
         FROM bus_stops s LEFT JOIN bus_zones z ON z.bus_zone_id = s.bus_zone_id
        WHERE s.school_year_id = $1 AND s.is_active ORDER BY s.rank`,
      [schoolYearId],
    );
    return routes.rows.map((route) => ({
      busRouteId: route.bus_route_id,
      busId: route.bus_id,
      busName: route.bus_name,
      name: route.name,
      monthlyAmount: route.monthly_amount,
      currencyCode: route.currency_code,
      morningDepartsAt: route.morning_departs_at,
      eveningDepartsAt: route.evening_departs_at,
      isActive: route.is_active,
      riderCount: route.rider_count,
      stops: stops.rows
        .filter((stop) => stop.bus_route_id === route.bus_route_id)
        .map((stop) => ({
          busStopId: stop.bus_stop_id,
          rank: stop.rank,
          name: stop.name,
          morningAt: stop.morning_at,
          eveningAt: stop.evening_at,
          busZoneId: stop.bus_zone_id,
          busZoneName: stop.zone_name,
        })),
    }));
  });
}

export interface StopInput {
  busStopId?: string;
  name: string;
  morningAt?: string | null;
  eveningAt?: string | null;
  busZoneId?: string | null;
}

export interface RouteInput {
  busId: string;
  name: string;
  monthlyAmount: string;
  morningDepartsAt?: string | null;
  eveningDepartsAt?: string | null;
  stops: StopInput[];
}

/**
 * Stops of a route in the order given: those named by their id keep it (the subscriptions point
 * to them), the new ones are added, the others are switched off.
 */
async function saveStops(
  db: Db,
  actor: Actor,
  route: { busRouteId: string; schoolYearId: string },
  stops: readonly StopInput[],
): Promise<void> {
  for (const stop of stops)
    if (stop.busZoneId) {
      const zone = await db.query(
        'SELECT 1 FROM bus_zones WHERE bus_zone_id = $1 AND school_year_id = $2 AND is_active',
        [stop.busZoneId, route.schoolYearId],
      );
      if (!zone.rowCount) throw new AppError('BUS_ZONE_UNKNOWN', 400, 'Unknown zone for this year');
    }
  const kept = stops.flatMap((stop) => (stop.busStopId ? [stop.busStopId] : []));
  await db.query(
    `UPDATE bus_stops SET is_active = FALSE, updated_at = now(), updated_by = $3
      WHERE bus_route_id = $1 AND is_active AND NOT (bus_stop_id = ANY($2::uuid[]))`,
    [route.busRouteId, kept, actor.userId],
  );
  // Ranks are moved out of the way first, so that the new order never meets the old one.
  await db.query('UPDATE bus_stops SET rank = rank + 1000 WHERE bus_route_id = $1 AND is_active', [
    route.busRouteId,
  ]);
  for (const [index, stop] of stops.entries()) {
    const values = [
      stop.name.trim(),
      stop.morningAt ?? null,
      stop.eveningAt ?? null,
      stop.busZoneId ?? null,
      index + 1,
      actor.userId,
    ];
    if (stop.busStopId) {
      const updated = await db.query(
        `UPDATE bus_stops SET name = $2, morning_at = $3, evening_at = $4, bus_zone_id = $5,
                rank = $6, updated_at = now(), updated_by = $7
          WHERE bus_stop_id = $1 AND bus_route_id = $8 AND is_active`,
        [stop.busStopId, ...values, route.busRouteId],
      );
      if (!updated.rowCount)
        throw new AppError('BUS_STOP_UNKNOWN', 400, 'Unknown stop of this route');
    } else
      await db.query(
        `INSERT INTO bus_stops (bus_route_id, school_year_id, name, morning_at, evening_at,
                                bus_zone_id, rank, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
        [route.busRouteId, route.schoolYearId, ...values],
      );
  }
}

const routeTaken = (error: unknown): never => {
  if (isUniqueViolation(error))
    throw new AppError('BUS_ROUTE_EXISTS', 409, 'A route of this year has this name');
  throw error;
};

/** Creates or changes a route with its stops (US-41); a route always needs a bus in service. */
export async function saveRoute(
  school: SchoolContext,
  actor: Actor,
  target: { schoolYearId: string } | { busRouteId: string },
  input: Partial<RouteInput> & { isActive?: boolean },
  correlationId: string,
): Promise<BusRoute[]> {
  let yearId = '';
  try {
    await withTenant(school, async (db) => {
      if (input.busId) {
        const bus = await db.query('SELECT 1 FROM buses WHERE bus_id = $1 AND is_active', [
          input.busId,
        ]);
        if (!bus.rowCount) throw new AppError('BUS_UNKNOWN', 400, 'Unknown bus or out of service');
      }
      let id: string;
      if ('schoolYearId' in target) {
        yearId = target.schoolYearId;
        await assertYearWritable(db, yearId);
        const created = await db.query<{ bus_route_id: string }>(
          `INSERT INTO bus_routes (school_year_id, bus_id, name, monthly_amount, currency_code,
                                   morning_departs_at, evening_departs_at, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING bus_route_id`,
          [
            yearId,
            input.busId,
            input.name?.trim(),
            input.monthlyAmount,
            school.currencyCode,
            input.morningDepartsAt ?? null,
            input.eveningDepartsAt ?? null,
            actor.userId,
          ],
        );
        id = created.rows[0]?.bus_route_id ?? '';
      } else {
        const found = await db.query<{ school_year_id: string }>(
          'SELECT school_year_id FROM bus_routes WHERE bus_route_id = $1 FOR UPDATE',
          [target.busRouteId],
        );
        if (!found.rows[0]) throw notFound();
        yearId = found.rows[0].school_year_id;
        await assertYearWritable(db, yearId);
        id = target.busRouteId;
        await db.query(
          `UPDATE bus_routes SET bus_id = COALESCE($2, bus_id), name = COALESCE($3, name),
                  monthly_amount = COALESCE($4, monthly_amount),
                  morning_departs_at = CASE WHEN $5 THEN $6::time ELSE morning_departs_at END,
                  evening_departs_at = CASE WHEN $7 THEN $8::time ELSE evening_departs_at END,
                  is_active = COALESCE($9, is_active), updated_at = now(), updated_by = $10
            WHERE bus_route_id = $1`,
          [
            id,
            input.busId ?? null,
            input.name?.trim() ?? null,
            input.monthlyAmount ?? null,
            input.morningDepartsAt !== undefined,
            input.morningDepartsAt ?? null,
            input.eveningDepartsAt !== undefined,
            input.eveningDepartsAt ?? null,
            input.isActive ?? null,
            actor.userId,
          ],
        );
      }
      if (input.stops)
        await saveStops(db, actor, { busRouteId: id, schoolYearId: yearId }, input.stops);
      await record(db, {
        ...fleetAudit(actor, correlationId),
        action: 'schoolYearId' in target ? 'CREATE' : 'UPDATE',
        entity: 'bus_routes',
        entityId: id,
        description: 'Bus route saved',
        afterState: {
          changedFields: Object.keys(input),
          stopCount: input.stops?.length ?? null,
        },
      });
    });
  } catch (error) {
    routeTaken(error);
  }
  return listRoutes(school, yearId);
}

/**
 * Copies the zones and the routes (with their stops and fees) of a year into another (US-41),
 * leaving out those the target already has by name. Subscriptions are never copied.
 */
export function copyTariffs(
  school: SchoolContext,
  actor: Actor,
  input: { fromYearId: string; toYearId: string },
  correlationId: string,
): Promise<{ zones: number; routes: number }> {
  if (input.fromYearId === input.toYearId)
    throw new AppError('VALIDATION_FAILED', 400, 'The two years are the same');
  return withTenant(school, async (db) => {
    await assertYearWritable(db, input.toYearId);
    const zones = await db.query(
      `INSERT INTO bus_zones (school_year_id, name, month_amount, quarter_amount, year_amount,
                              currency_code, created_by, updated_by)
       SELECT $2, z.name, z.month_amount, z.quarter_amount, z.year_amount, z.currency_code, $3, $3
         FROM bus_zones z
        WHERE z.school_year_id = $1 AND z.is_active
          AND NOT EXISTS (SELECT 1 FROM bus_zones t WHERE t.school_year_id = $2
                             AND lower(t.name) = lower(z.name))`,
      [input.fromYearId, input.toYearId, actor.userId],
    );
    const routes = await db.query<{ bus_route_id: string; source_id: string }>(
      `INSERT INTO bus_routes (school_year_id, bus_id, name, monthly_amount, currency_code,
                               morning_departs_at, evening_departs_at, created_by, updated_by)
       SELECT $2, r.bus_id, r.name, r.monthly_amount, r.currency_code, r.morning_departs_at,
              r.evening_departs_at, $3, $3
         FROM bus_routes r JOIN buses b ON b.bus_id = r.bus_id AND b.is_active
        WHERE r.school_year_id = $1 AND r.is_active
          AND NOT EXISTS (SELECT 1 FROM bus_routes t WHERE t.school_year_id = $2
                             AND lower(t.name) = lower(r.name))
       RETURNING bus_route_id,
                 (SELECT s.bus_route_id FROM bus_routes s WHERE s.school_year_id = $1
                     AND lower(s.name) = lower(bus_routes.name)) AS source_id`,
      [input.fromYearId, input.toYearId, actor.userId],
    );
    for (const route of routes.rows)
      await db.query(
        `INSERT INTO bus_stops (bus_route_id, school_year_id, rank, name, morning_at, evening_at,
                                bus_zone_id, created_by, updated_by)
         SELECT $1, $2, s.rank, s.name, s.morning_at, s.evening_at,
                (SELECT t.bus_zone_id FROM bus_zones z JOIN bus_zones t
                     ON t.school_year_id = $2 AND lower(t.name) = lower(z.name)
                  WHERE z.bus_zone_id = s.bus_zone_id),
                $4, $4
           FROM bus_stops s WHERE s.bus_route_id = $3 AND s.is_active`,
        [route.bus_route_id, input.toYearId, route.source_id, actor.userId],
      );
    await record(db, {
      ...fleetAudit(actor, correlationId),
      action: 'CREATE',
      entity: 'bus_routes',
      description: 'Transport tariffs copied from another year',
      afterState: {
        fromYearId: input.fromYearId,
        toYearId: input.toYearId,
        zones: zones.rowCount ?? 0,
        routes: routes.rowCount ?? 0,
      },
    });
    return { zones: zones.rowCount ?? 0, routes: routes.rowCount ?? 0 };
  });
}

export interface Rider {
  studentName: string;
  className: string;
  busStopId: string | null;
}

/**
 * The routes a driver drives, with the students to pick up today and their stop: what the
 * driver needs, nothing more (no phone, no amount).
 */
export async function myRoutes(
  school: SchoolContext,
  actor: Actor,
  schoolYearId: string,
): Promise<(BusRoute & { riders: Rider[] })[]> {
  const routes = await listRoutes(school, schoolYearId, actor.userId);
  if (routes.length === 0) return [];
  return withTenant(school, async (db) => {
    const today = await schoolToday(db, school.timezone);
    const riders = await db.query<{
      bus_route_id: string;
      first_name: string;
      last_name: string;
      class_name: string;
      bus_stop_id: string | null;
    }>(
      `SELECT s.bus_route_id, st.first_name, st.last_name, c.name AS class_name, s.bus_stop_id
         FROM service_subscriptions s
         JOIN enrollments e ON e.enrollment_id = s.enrollment_id AND e.status = 'ACTIVE'
         JOIN students st ON st.student_id = e.student_id
         JOIN classes c ON c.class_id = e.class_id
        WHERE s.bus_route_id = ANY($1::uuid[]) AND s.starts_on <= $2::date
          AND (s.ends_on IS NULL OR s.ends_on >= $2::date)
        ORDER BY lower(st.last_name), lower(st.first_name)`,
      [routes.map((route) => route.busRouteId), today],
    );
    return routes.map((route) => ({
      ...route,
      riders: riders.rows
        .filter((rider) => rider.bus_route_id === route.busRouteId)
        .map((rider) => ({
          studentName: `${rider.first_name} ${rider.last_name}`,
          className: rider.class_name,
          busStopId: rider.bus_stop_id,
        })),
    }));
  });
}
