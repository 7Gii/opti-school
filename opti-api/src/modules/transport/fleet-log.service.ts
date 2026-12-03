import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { schoolToday } from '../fees/dues.service.js';

export type FleetLogKind = 'FUEL' | 'MAINTENANCE';

export interface FleetLog {
  fleetLogId: string;
  kind: FleetLogKind;
  busId: string;
  occurredOn: string;
  /** Fuel: liters; maintenance: what was done. */
  liters: string | null;
  description: string | null;
  garage: string | null;
  amount: string;
  currencyCode: string;
  mileageKm: number | null;
  notes: string | null;
  isActive: boolean;
  cancelReason: string | null;
}

const TABLES = {
  FUEL: { table: 'fuel_logs', id: 'fuel_log_id', day: 'filled_on' },
  MAINTENANCE: { table: 'maintenance_logs', id: 'maintenance_log_id', day: 'performed_on' },
} as const;

async function assertBus(db: Db, busId: string): Promise<void> {
  const found = await db.query('SELECT 1 FROM buses WHERE bus_id = $1 FOR UPDATE', [busId]);
  if (!found.rowCount) throw new AppError('BUS_UNKNOWN', 400, 'Unknown bus');
}

/** Fuel and maintenance of a bus, the latest first (US-42). */
export const listFleetLogs = (school: SchoolContext, busId: string): Promise<FleetLog[]> =>
  withTenant(school, (db) => selectFleetLogs(db, busId));

async function selectFleetLogs(db: Db, busId: string): Promise<FleetLog[]> {
  const fuel = await db.query<{
    id: string;
    day: string;
    liters: string;
    amount: string;
    currency_code: string;
    mileage_km: number | null;
    notes: string | null;
    is_active: boolean;
    cancel_reason: string | null;
  }>(
    `SELECT fuel_log_id AS id, to_char(filled_on, 'YYYY-MM-DD') AS day, liters::text,
              amount::text, currency_code, mileage_km, notes, is_active, cancel_reason
         FROM fuel_logs WHERE bus_id = $1`,
    [busId],
  );
  const maintenance = await db.query<{
    id: string;
    day: string;
    description: string;
    garage: string | null;
    amount: string;
    currency_code: string;
    mileage_km: number | null;
    is_active: boolean;
    cancel_reason: string | null;
  }>(
    `SELECT maintenance_log_id AS id, to_char(performed_on, 'YYYY-MM-DD') AS day, description,
              garage, amount::text, currency_code, mileage_km, is_active, cancel_reason
         FROM maintenance_logs WHERE bus_id = $1`,
    [busId],
  );
  const logs: FleetLog[] = [
    ...fuel.rows.map((row) => ({
      fleetLogId: row.id,
      kind: 'FUEL' as const,
      busId,
      occurredOn: row.day,
      liters: row.liters,
      description: null,
      garage: null,
      amount: row.amount,
      currencyCode: row.currency_code,
      mileageKm: row.mileage_km,
      notes: row.notes,
      isActive: row.is_active,
      cancelReason: row.cancel_reason,
    })),
    ...maintenance.rows.map((row) => ({
      fleetLogId: row.id,
      kind: 'MAINTENANCE' as const,
      busId,
      occurredOn: row.day,
      liters: null,
      description: row.description,
      garage: row.garage,
      amount: row.amount,
      currencyCode: row.currency_code,
      mileageKm: row.mileage_km,
      notes: null,
      isActive: row.is_active,
      cancelReason: row.cancel_reason,
    })),
  ];
  return logs.toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn));
}

export interface FleetLogInput {
  occurredOn: string;
  amount: string;
  mileageKm?: number | null;
  liters?: string;
  description?: string;
  garage?: string | null;
  notes?: string | null;
}

/**
 * Records a fuel or a maintenance of a bus (US-42), never in the future. A mileage beyond the
 * one of the bus moves it forward. The money itself goes out through the expenses.
 */
export function addFleetLog(
  school: SchoolContext,
  actor: Actor,
  busId: string,
  kind: FleetLogKind,
  input: FleetLogInput,
  correlationId: string,
): Promise<FleetLog[]> {
  return withTenant(school, async (db) => {
    await assertBus(db, busId);
    if (input.occurredOn > (await schoolToday(db, school.timezone)))
      throw new AppError(
        'VALIDATION_FAILED',
        400,
        'A fuel or a maintenance is never in the future',
      );
    const created =
      kind === 'FUEL'
        ? await db.query<{ id: string }>(
            `INSERT INTO fuel_logs (bus_id, filled_on, liters, amount, currency_code, mileage_km,
                                    notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING fuel_log_id AS id`,
            [
              busId,
              input.occurredOn,
              input.liters,
              input.amount,
              school.currencyCode,
              input.mileageKm ?? null,
              input.notes?.trim() || null,
              actor.userId,
            ],
          )
        : await db.query<{ id: string }>(
            `INSERT INTO maintenance_logs (bus_id, performed_on, description, amount,
                                           currency_code, mileage_km, garage, created_by,
                                           updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING maintenance_log_id AS id`,
            [
              busId,
              input.occurredOn,
              input.description?.trim(),
              input.amount,
              school.currencyCode,
              input.mileageKm ?? null,
              input.garage?.trim() || null,
              actor.userId,
            ],
          );
    if (input.mileageKm)
      await db.query(
        `UPDATE buses SET mileage_km = $2, updated_at = now(), updated_by = $3
          WHERE bus_id = $1 AND (mileage_km IS NULL OR mileage_km < $2)`,
        [busId, input.mileageKm, actor.userId],
      );
    await record(db, {
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      action: 'CREATE',
      entity: TABLES[kind].table,
      entityId: created.rows[0]?.id,
      description: kind === 'FUEL' ? 'Fuel of a bus recorded' : 'Maintenance of a bus recorded',
      afterState: { busId, occurredOn: input.occurredOn, amount: input.amount },
      correlationId,
    });
    return selectFleetLogs(db, busId);
  });
}

/** Cancels a fuel or a maintenance entered by mistake, with its reason; it stays listed. */
export function cancelFleetLog(
  school: SchoolContext,
  actor: Actor,
  kind: FleetLogKind,
  fleetLogId: string,
  reason: string,
  correlationId: string,
): Promise<{ fleetLogId: string; busId: string }> {
  const { table, id } = TABLES[kind];
  return withTenant(school, async (db) => {
    const updated = await db.query<{ bus_id: string }>(
      `UPDATE ${table} SET is_active = FALSE, cancel_reason = $2, updated_at = now(),
              updated_by = $3
        WHERE ${id} = $1 AND is_active RETURNING bus_id`,
      [fleetLogId, reason.trim(), actor.userId],
    );
    const busId = updated.rows[0]?.bus_id;
    if (!busId) throw notFound();
    await record(db, {
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      action: 'STATUS_CHANGE',
      entity: table,
      entityId: fleetLogId,
      description: kind === 'FUEL' ? 'Fuel of a bus cancelled' : 'Maintenance of a bus cancelled',
      reason: reason.trim(),
      beforeState: { isActive: true },
      afterState: { isActive: false },
      correlationId,
    });
    return { fleetLogId, busId };
  });
}
