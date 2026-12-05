import { readdirSync } from 'node:fs';
import { type AddressInfo } from 'node:net';
import { type Server } from 'node:http';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic, withTenant } from '../../src/db/tenant.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';

const system = {
  actorId: SYSTEM_ACTOR_ID,
  actorKind: 'SYSTEM' as const,
  correlationId: 'test-provisioning',
};
let server: Server;
let base: string;

beforeAll(async () => {
  await migrateAll();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closePool();
});

describe('migrations', () => {
  it('are idempotent', async () => {
    const again = await migrateAll();
    expect(again.public).toEqual([]);
  });

  it('seed the 10 themes and the module catalogue', async () => {
    const counts = await withPublic((db) =>
      db.query<{ themes: string; modules: string }>(
        'SELECT (SELECT count(*) FROM themes) AS themes, (SELECT count(*) FROM module_catalog) AS modules',
      ),
    );
    expect(Number(counts.rows[0]?.themes)).toBe(10);
    expect(Number(counts.rows[0]?.modules)).toBe(13);
  });
});

describe('school provisioning', () => {
  it('creates the schema, the profile and the audit, then activates the school', async () => {
    const school = await provisionSchool(
      {
        code: 'ALPHA',
        name: 'École Alpha',
        countryCode: 'GN',
        registeredVia: 'SEED',
        enabledModules: ['ACADEMICS'],
      },
      system,
    );
    // A code given in capitals is stored in lower case (decision of 05/12/2026).
    expect(school).toMatchObject({ code: 'alpha', schema: 'tenant_alpha', status: 'ACTIVE' });

    const profile = await withTenant({ schema: 'tenant_alpha' }, (db) =>
      db.query<{ display_name: string }>('SELECT display_name FROM school_profile'),
    );
    expect(profile.rows).toEqual([{ display_name: 'École Alpha' }]);

    const audit = await withPublic((db) =>
      db.query<{ action: string }>(
        'SELECT action FROM platform_audit_logs WHERE school_id = $1 ORDER BY occurred_at, action',
        [school.schoolId],
      ),
    );
    expect(audit.rows.map((row) => row.action).toSorted()).toEqual(['CREATE', 'STATUS_CHANGE']);
  });

  it('refuses a code already used', async () => {
    await expect(
      provisionSchool(
        { code: 'ALPHA', name: 'Autre', countryCode: 'GN', registeredVia: 'SEED' },
        system,
      ),
    ).rejects.toMatchObject({
      code: 'SCHOOL_CODE_TAKEN',
    });
  });

  it('refuses an unknown module', async () => {
    await expect(
      provisionSchool(
        {
          code: 'BETA',
          name: 'Beta',
          countryCode: 'GN',
          registeredVia: 'SEED',
          enabledModules: ['FORUM'],
        },
        system,
      ),
    ).rejects.toMatchObject({
      code: 'MODULE_UNKNOWN',
    });
  });

  it('takes the time zone and the currency of the country, and refuses an unknown one', async () => {
    const school = await provisionSchool(
      { code: 'DELTA', name: 'École Delta', countryCode: 'SN', registeredVia: 'SEED' },
      system,
    );
    const row = await withPublic((db) =>
      db.query<{ country_code: string; timezone: string; currency_code: string }>(
        'SELECT country_code, timezone, currency_code FROM schools WHERE school_id = $1',
        [school.schoolId],
      ),
    );
    expect(row.rows).toEqual([
      { country_code: 'SN', timezone: 'Africa/Dakar', currency_code: 'XOF' },
    ]);
    await expect(
      provisionSchool(
        { code: 'EPSILON', name: 'Epsilon', countryCode: 'FR', registeredVia: 'SEED' },
        system,
      ),
    ).rejects.toMatchObject({ code: 'COUNTRY_UNKNOWN' });
  });

  it('has no default country in the table', async () => {
    // The insert names no country: the table must refuse it rather than assume one.
    await expect(
      withPublic((db) =>
        db.query(
          `INSERT INTO schools (code, name, created_by, updated_by)
           VALUES ('ZETA', 'Zeta', $1, $1)`,
          [system.actorId],
        ),
      ),
    ).rejects.toMatchObject({ code: '23502' });
  });

  it('keeps each school in its own schema', async () => {
    await provisionSchool(
      { code: 'GAMMA', name: 'École Gamma', countryCode: 'GN', registeredVia: 'SEED' },
      system,
    );
    const names = await withTenant({ schema: 'tenant_gamma' }, (db) =>
      db.query<{ display_name: string }>('SELECT display_name FROM school_profile'),
    );
    expect(names.rows).toEqual([{ display_name: 'École Gamma' }]);
  });
});

describe('audit logs', () => {
  it('are append-only', async () => {
    await expect(
      withTenant({ schema: 'tenant_alpha' }, (db) =>
        db.query("UPDATE audit_logs SET description = 'x'"),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(withPublic((db) => db.query('DELETE FROM platform_audit_logs'))).rejects.toThrow(
      /append-only/,
    );
  });
});

describe('message credit ledger', () => {
  it('refuses a send recorded as a credit', async () => {
    const school = await withPublic((db) =>
      db.query<{ school_id: string }>("SELECT school_id FROM schools WHERE code = 'alpha'"),
    );
    await expect(
      withPublic((db) =>
        db.query(
          `INSERT INTO message_credit_ledger (school_id, entry_type, amount, currency_code, channel, created_by, updated_by)
           VALUES ($1, 'SEND', 100, 'GNF', 'SMS', $2, $2)`,
          [school.rows[0]?.school_id, SYSTEM_ACTOR_ID],
        ),
      ),
    ).rejects.toThrow(/ck_message_credit_ledger_sign/);
  });
});

describe('HTTP', () => {
  it('GET /health answers with the stage', async () => {
    const response = await fetch(`${base}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', stage: 'development' });
    expect(response.headers.get('x-correlation-id')).toBeTruthy();
  });

  it('GET /health/tenant reaches the schema of the school', async () => {
    const response = await fetch(`${base}/health/tenant`, {
      headers: { 'X-School-Code': 'ALPHA' },
    });
    const body = (await response.json()) as { migrations: number };
    expect(body).toMatchObject({ status: 'ok', school: 'alpha', schoolStatus: 'ACTIVE' });
    // Every tenant migration of the repository, whatever their number.
    expect(body.migrations).toBe(readdirSync('migrations/tenant').length);
  });

  it('GET /health/tenant answers NOT_FOUND for an unknown school', async () => {
    const response = await fetch(`${base}/health/tenant`, { headers: { 'X-School-Code': 'NOPE' } });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('GET /api/v1/app-info reports the emulations', async () => {
    const body = (await (await fetch(`${base}/api/v1/app-info`)).json()) as {
      emulation: Record<string, boolean>;
    };
    expect(body.emulation.testAccounts).toBe(true);
  });

  it('GET /api/v1/themes lists the 10 themes in order', async () => {
    const body = (await (await fetch(`${base}/api/v1/themes`)).json()) as {
      items: { code: string }[];
    };
    expect(body.items.map((item) => item.code)).toEqual([
      'encre',
      'violette',
      'gomme',
      'recre',
      'crayon',
      'surligneur',
      'tableau',
      'craie',
      'cartable',
      'ardoise',
    ]);
  });

  it('an unknown route answers a stable code', async () => {
    const response = await fetch(`${base}/api/v1/nothing`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
});
