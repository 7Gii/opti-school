import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { MANDATE_PERMISSIONS, type MandateLevel } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { findUserById } from '../users/user.repository.js';

export interface Mandate {
  mandateId: string;
  userId: string;
  moduleCode: string;
  level: MandateLevel;
  startsOn: string;
  endsOn: string | null;
  status: 'ACTIVE' | 'REVOKED';
  grantedBy: string;
  reason: string | null;
}

/** A mandate as the screen lists it (US-37): who holds it, who granted it, how it ended. */
export interface MandateEntry extends Mandate {
  holderName: string;
  grantedByName: string;
  grantedAt: string;
  revokedAt: string | null;
  revokedByName: string | null;
  revocationReason: string | null;
}

interface Row {
  mandate_id: string;
  user_id: string;
  module_code: string;
  mandate_level: MandateLevel;
  starts_on: string;
  ends_on: string | null;
  status: Mandate['status'];
  granted_by: string;
  reason: string | null;
}

const COLUMNS = `mandate_id, user_id, module_code, mandate_level, starts_on::text, ends_on::text,
  status, granted_by, reason`;

const toMandate = (row: Row): Mandate => ({
  mandateId: row.mandate_id,
  userId: row.user_id,
  moduleCode: row.module_code,
  level: row.mandate_level,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  status: row.status,
  grantedBy: row.granted_by,
  reason: row.reason,
});

export interface MandatableModule {
  moduleCode: string;
  /** Permissions each level lends, as the registry defines them. */
  levels: Record<MandateLevel, readonly string[]>;
}

/** Modules a mandate may cover here: mandatable in the registry and switched on for the school. */
export const mandatableModules = (enabledModules: ReadonlySet<string>): MandatableModule[] =>
  Object.entries(MANDATE_PERMISSIONS)
    .filter(([moduleCode]) => enabledModules.has(moduleCode))
    .map(([moduleCode, levels]) => ({ moduleCode, levels }));

/** Every mandate of the school, the latest first: the history of US-37. */
export function listMandates(school: SchoolContext): Promise<MandateEntry[]> {
  return withTenant(school, async (db: Db) => {
    const result = await db.query<
      Row & {
        holder_name: string;
        granted_by_name: string;
        created_at: Date;
        revoked_at: Date | null;
        revoked_by_name: string | null;
        revocation_reason: string | null;
      }
    >(
      `SELECT m.mandate_id, m.user_id, m.module_code, m.mandate_level, m.starts_on::text,
              m.ends_on::text, m.status, m.granted_by, m.reason, m.created_at, m.revoked_at,
              m.revocation_reason,
              concat_ws(' ', h.first_name, h.last_name) AS holder_name,
              concat_ws(' ', g.first_name, g.last_name) AS granted_by_name,
              nullif(concat_ws(' ', r.first_name, r.last_name), '') AS revoked_by_name
         FROM mandates m
         JOIN users h ON h.user_id = m.user_id
         JOIN users g ON g.user_id = m.granted_by
         LEFT JOIN users r ON r.user_id = m.revoked_by
        ORDER BY m.created_at DESC`,
    );
    return result.rows.map((row) => ({
      ...toMandate(row),
      holderName: row.holder_name,
      grantedByName: row.granted_by_name,
      grantedAt: row.created_at.toISOString(),
      revokedAt: row.revoked_at?.toISOString() ?? null,
      revokedByName: row.revoked_by_name,
      revocationReason: row.revocation_reason,
    }));
  });
}

/**
 * Grants a mandate (US-37): the permissions of a module, at a level, for a period. Never to
 * oneself, only on a module that can be mandated and that the school has switched on.
 */
export function grantMandate(
  school: SchoolContext,
  actor: Actor,
  input: {
    userId: string;
    moduleCode: string;
    level: MandateLevel;
    startsOn: string;
    endsOn?: string | null;
    reason?: string | null;
  },
  correlationId: string,
): Promise<Mandate> {
  if (input.userId === actor.userId)
    throw new AppError('MANDATE_SELF', 403, 'Nobody grants a mandate to oneself');
  if (!MANDATE_PERMISSIONS[input.moduleCode] || !actor.enabledModules.has(input.moduleCode))
    throw new AppError('MODULE_NOT_MANDATABLE', 400, 'This module cannot be mandated here');
  if (input.endsOn && input.endsOn < input.startsOn)
    throw new AppError('VALIDATION_FAILED', 400, 'The mandate ends before it starts');

  return withTenant(school, async (db) => {
    const holder = await findUserById(db, input.userId);
    if (!holder || !holder.isActive || holder.status === 'DISABLED')
      throw new AppError('NOT_FOUND', 404);
    const result = await db.query<Row>(
      `INSERT INTO mandates (user_id, module_code, mandate_level, starts_on, ends_on, granted_by,
         reason, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $6, $6) RETURNING ${COLUMNS}`,
      [
        input.userId,
        input.moduleCode,
        input.level,
        input.startsOn,
        input.endsOn ?? null,
        actor.userId,
        input.reason ?? null,
      ],
    );
    const mandate = toMandate(result.rows[0] as Row);
    await record(db, {
      action: 'PERMISSION_CHANGE',
      entity: 'mandates',
      entityId: mandate.mandateId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: `Mandate ${mandate.moduleCode} ${mandate.level} granted`,
      reason: input.reason,
      afterState: mandate,
      correlationId,
    });
    return mandate;
  });
}

/** Ends a mandate at once, with its reason; the row stays as the history. */
export function revokeMandate(
  school: SchoolContext,
  actor: Actor,
  mandateId: string,
  reason: string,
  correlationId: string,
): Promise<Mandate> {
  return withTenant(school, async (db) => {
    const held = await db.query<{ user_id: string }>(
      'SELECT user_id FROM mandates WHERE mandate_id = $1 FOR UPDATE',
      [mandateId],
    );
    // An account never changes its own mandates (rules.md section 12).
    if (held.rows[0]?.user_id === actor.userId)
      throw new AppError('MANDATE_SELF', 403, 'Nobody changes a mandate of oneself');
    const result = await db.query<Row>(
      `UPDATE mandates SET status = 'REVOKED', revoked_at = now(), revoked_by = $2,
         revocation_reason = $3, updated_at = now(), updated_by = $2
        WHERE mandate_id = $1 AND status = 'ACTIVE' RETURNING ${COLUMNS}`,
      [mandateId, actor.userId, reason],
    );
    const row = result.rows[0];
    if (!row) throw new AppError('NOT_FOUND', 404);
    const mandate = toMandate(row);
    await record(db, {
      action: 'PERMISSION_CHANGE',
      entity: 'mandates',
      entityId: mandate.mandateId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: `Mandate ${mandate.moduleCode} ${mandate.level} revoked`,
      reason,
      beforeState: { status: 'ACTIVE' },
      afterState: { status: 'REVOKED' },
      correlationId,
    });
    return mandate;
  });
}
