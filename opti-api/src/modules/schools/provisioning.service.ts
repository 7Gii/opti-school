import { z } from 'zod';

import { type AuditEntry, recordPlatform, record } from '../../common/audit/audit.js';
import { findCountry } from '../../common/countries.js';
import { AppError } from '../../common/errors/app-error.js';
import { migrateTenant } from '../../db/migrate.js';
import { SCHOOL_CODE_PATTERN, tenantSchemaFor } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';

export const provisionSchoolInput = z.object({
  // Lower case (decision of 05/12/2026): a code given in capitals is lowered.
  code: z.string().trim().toLowerCase().regex(SCHOOL_CODE_PATTERN),
  name: z.string().trim().min(2).max(200),
  // No default country (decision of 04/12/2026): the time zone and the currency follow it.
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  defaultTheme: z
    .string()
    .regex(/^[a-z]{3,30}$/)
    .default('encre'),
  enabledModules: z.array(z.string().regex(/^[A-Z][A-Z_]{1,39}$/)).default([]),
  // ATLAS stays in the table for the schools opened before 04/12/2026; Atlas opens none since.
  registeredVia: z.enum(['SELF_REGISTRATION', 'SEED']),
});
export type ProvisionSchoolInput = z.input<typeof provisionSchoolInput>;

export interface ProvisioningActor {
  actorId: string;
  actorKind: AuditEntry['actorKind'];
  correlationId?: string | null;
}

export interface ProvisionedSchool {
  schoolId: string;
  code: string;
  schema: string;
  status: string;
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_VIOLATION
  );
}

/**
 * Provisions a school (USR section 7, US-55 and the seed): row PROVISIONING, schema and tenant
 * migrations, profile, then ACTIVE. Each step is its own transaction; a failure leaves the
 * school in PROVISIONING, visible in Atlas, never half ACTIVE.
 */
export async function provisionSchool(
  raw: ProvisionSchoolInput,
  actor: ProvisioningActor,
): Promise<ProvisionedSchool> {
  const input = provisionSchoolInput.parse(raw);
  const country = findCountry(input.countryCode);
  if (!country) throw new AppError('COUNTRY_UNKNOWN', 400, 'Unknown country');
  const schema = tenantSchemaFor(input.code);

  const created = await withPublic(async (db) => {
    // Core modules are always on; the others must exist and be active in the catalogue.
    const modules = await db.query<{ module_code: string }>(
      `SELECT module_code FROM module_catalog
        WHERE is_active AND (is_core OR module_code = ANY($1::varchar[]))
        ORDER BY sort_order`,
      [input.enabledModules],
    );
    const known = new Set(modules.rows.map((row) => row.module_code));
    const unknown = input.enabledModules.filter((code) => !known.has(code));
    if (unknown.length > 0)
      throw new AppError('MODULE_UNKNOWN', 400, 'Unknown module', { modules: unknown });

    const theme = await db.query('SELECT 1 FROM themes WHERE theme_code = $1 AND is_active', [
      input.defaultTheme,
    ]);
    if (theme.rowCount === 0) throw new AppError('THEME_UNKNOWN', 400, 'Unknown theme');

    let inserted;
    try {
      inserted = await db.query<{ school_id: string; status: string }>(
        `INSERT INTO schools (code, name, country_code, timezone, currency_code, default_theme,
           enabled_modules, registered_via, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
         RETURNING school_id, status`,
        [
          input.code,
          input.name,
          country.code,
          country.timezone,
          country.currencyCode,
          input.defaultTheme,
          [...known],
          input.registeredVia,
          actor.actorId,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AppError('SCHOOL_CODE_TAKEN', 409, 'School code already used');
      throw error;
    }
    const row = inserted.rows[0];
    if (!row) throw new Error('School insert returned no row');
    await recordPlatform(db, {
      action: 'CREATE',
      entity: 'school',
      entityId: row.school_id,
      schoolId: row.school_id,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      dataClass: 'D1_OPERATIONAL',
      description: `School ${input.code} created in PROVISIONING (${input.registeredVia})`,
      afterState: { code: input.code, status: row.status, modules: [...known] },
      correlationId: actor.correlationId,
    });
    return row;
  });

  await migrateTenant(schema);

  await withTenant({ schema }, async (db) => {
    const profile = await db.query<{ school_profile_id: string }>(
      `INSERT INTO school_profile (display_name, default_theme, created_by, updated_by)
       VALUES ($1, $2, $3, $3)
       RETURNING school_profile_id`,
      [input.name, input.defaultTheme, actor.actorId],
    );
    await record(db, {
      action: 'CREATE',
      entity: 'school_profile',
      entityId: profile.rows[0]?.school_profile_id,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      dataClass: 'D0_PUBLIC',
      description: 'School profile created at provisioning',
      correlationId: actor.correlationId,
    });
  });

  return withPublic(async (db) => {
    const activated = await db.query<{ status: string }>(
      `UPDATE schools SET status = 'ACTIVE', updated_at = now(), updated_by = $2
        WHERE school_id = $1 AND status = 'PROVISIONING'
        RETURNING status`,
      [created.school_id, actor.actorId],
    );
    if (activated.rowCount !== 1)
      throw new AppError('SCHOOL_STATE_CONFLICT', 409, 'School left PROVISIONING meanwhile');
    await recordPlatform(db, {
      action: 'STATUS_CHANGE',
      entity: 'school',
      entityId: created.school_id,
      schoolId: created.school_id,
      actorId: actor.actorId,
      actorKind: actor.actorKind,
      dataClass: 'D1_OPERATIONAL',
      description: `School ${input.code} provisioned`,
      beforeState: { status: 'PROVISIONING' },
      afterState: { status: 'ACTIVE' },
      correlationId: actor.correlationId,
    });
    return { schoolId: created.school_id, code: input.code, schema, status: 'ACTIVE' };
  });
}
