import { type Db } from '../../db/tenant.js';

/** Actor of the tasks and of the provisioning steps that no person performs. */
export const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'STATUS_CHANGE'
  | 'READ'
  | 'EXPORT'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'ACCOUNT_RECOVERY'
  | 'PERMISSION_CHANGE'
  | 'CONFIG_PUBLISH'
  | 'ACCESS_DENIED'
  | 'BACKDATE'
  | 'REVERSAL';

export type DataClass =
  'D0_PUBLIC' | 'D1_OPERATIONAL' | 'D2_PERSONAL' | 'D3_HR_PAYROLL' | 'D4_AGGREGATED';

export interface AuditEntry {
  action: AuditAction;
  outcome?: 'SUCCESS' | 'DENIED' | 'FAILED';
  entity: string;
  entityId?: string | null;
  actorId: string;
  actorKind: 'SCHOOL_USER' | 'PLATFORM_USER' | 'SYSTEM';
  dataClass: DataClass;
  /** English, without personal content (rules.md sections 4 and 14). */
  description: string;
  reason?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
  correlationId?: string | null;
}

function values(entry: AuditEntry): unknown[] {
  return [
    entry.action,
    entry.outcome ?? 'SUCCESS',
    entry.entity,
    entry.entityId ?? null,
    entry.actorId,
    entry.actorKind,
    entry.dataClass,
    entry.description,
    entry.reason ?? null,
    entry.beforeState === undefined ? null : JSON.stringify(entry.beforeState),
    entry.afterState === undefined ? null : JSON.stringify(entry.afterState),
    entry.correlationId ?? null,
  ];
}

/**
 * Writes one entry of the audit log of the school, in the transaction of the mutation it
 * describes (db comes from withTenant). The only writer of audit_logs.
 */
export async function record(db: Db, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (action, outcome, entity, entity_id, actor_id, actor_kind, data_class,
       description, reason, before_state, after_state, correlation_id, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $5, $5)`,
    values(entry),
  );
}

/** Same for the platform log (public.platform_audit_logs), with the school concerned if any. */
export async function recordPlatform(
  db: Db,
  entry: AuditEntry & { schoolId?: string | null },
): Promise<void> {
  await db.query(
    `INSERT INTO public.platform_audit_logs (action, outcome, entity, entity_id, actor_id, actor_kind,
       data_class, description, reason, before_state, after_state, correlation_id, school_id,
       created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $5, $5)`,
    [...values(entry), entry.schoolId ?? null],
  );
}
