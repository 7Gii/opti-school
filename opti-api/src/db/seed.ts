import { SYSTEM_ACTOR_ID } from '../common/audit/audit.js';
import { loadSchool } from '../common/auth/school-context.js';
import { env } from '../config/env.js';
import { emulationFor } from '../config/emulation.js';
import { closeRedis } from '../common/redis.js';
import { ensureDemoAccounts } from '../modules/auth/auth.service.js';
import { ensureTestPlatformUser } from '../modules/atlas-auth/atlas-auth.service.js';
import { provisionSchool } from '../modules/schools/provisioning.service.js';
import { findSchoolByCode } from '../modules/schools/school.repository.js';
import { migrateAll } from './migrate.js';
import { closePool } from './pool.js';
import { withPublic, withTenant } from './tenant.js';

// The DEMO school is a test fixture (emulation testAccounts): never created in production.
try {
  const config = env();
  if (!emulationFor(config.APP_STAGE, config).testAccounts) {
    throw new Error('The DEMO school is not created in production');
  }
  await migrateAll();
  const existing = await withPublic((db) => findSchoolByCode(db, 'DEMO'));
  if (existing) {
    console.log(`DEMO already exists (${existing.status})`);
  } else {
    const school = await provisionSchool(
      {
        code: 'DEMO',
        name: 'École de démonstration',
        // The DEMO school stands for G.S IBRASY, the school this product was first written for.
        countryCode: 'GN',
        registeredVia: 'SEED',
        enabledModules: [
          'ACADEMICS',
          'EXPENSES',
          'STAFF',
          'PAYROLL',
          'CANTEEN',
          'TRANSPORT',
          'MESSAGING',
        ],
      },
      { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' },
    );
    console.log(`DEMO provisioned in ${school.schema} (${school.status})`);
  }
  const created = await ensureTestPlatformUser();
  console.log(`Atlas test account atlas@opti.test ${created ? 'created' : 'already exists'}`);
  console.log(
    `DEMO test accounts created: ${await ensureDemoAccounts()} (one per role, @opti.test)`,
  );
  // Demonstration figures only (never production): a rate for Guinea and a first credit, so
  // that the messaging screens of DEMO have something to show. Real rates are set in Atlas.
  const demo = await withPublic(async (db) => {
    await db.query(
      `INSERT INTO message_rates (country_code, channel, unit_price, currency_code, created_by, updated_by)
       VALUES ('GN', 'SMS', 250, 'GNF', $1, $1), ('GN', 'WHATSAPP', 150, 'GNF', $1, $1)
       ON CONFLICT (country_code, channel) DO NOTHING`,
      [SYSTEM_ACTOR_ID],
    );
    const credited = await db.query(
      `INSERT INTO message_credit_ledger
         (school_id, entry_type, amount, currency_code, reference, created_by, updated_by)
       SELECT school_id, 'PURCHASE', 100000, currency_code, 'SEED-DEMO', $1, $1
         FROM schools WHERE code = 'DEMO'
       ON CONFLICT (school_id, reference) WHERE entry_type = 'PURCHASE' DO NOTHING`,
      [SYSTEM_ACTOR_ID],
    );
    return credited.rowCount ?? 0;
  });
  console.log(`DEMO message credit: ${demo === 1 ? 'credited (demo figures)' : 'already there'}`);
  // Demonstration structure: the open year, the levels of the USR (section 13) and a few classes.
  const demoRow = await withPublic((db) => findSchoolByCode(db, 'DEMO'));
  const demoSchool = demoRow ? await loadSchool(demoRow.school_id) : null;
  if (demoSchool) {
    const LEVELS: Record<string, string[]> = {
      KINDERGARTEN: ['Petite section', 'Moyenne section', 'Grande section'],
      PRIMARY: ['1re année', '2e année', '3e année', '4e année', '5e année', '6e année'],
      MIDDLE_SCHOOL: ['7e année', '8e année', '9e année', '10e année'],
      HIGH_SCHOOL: ['11e année', '12e année', 'Terminale'],
    };
    const seeded = await withTenant(demoSchool, async (db) => {
      if ((await db.query('SELECT 1 FROM school_years')).rowCount) return 0;
      const year = await db.query<{ school_year_id: string }>(
        `INSERT INTO school_years (label, starts_on, ends_on, status, opened_at, created_by, updated_by)
         VALUES ('2026-2027', '2026-10-01', '2027-07-15', 'OPEN', now(), $1, $1)
         RETURNING school_year_id`,
        [SYSTEM_ACTOR_ID],
      );
      let classCount = 0;
      for (const [sectionCode, names] of Object.entries(LEVELS)) {
        for (const [index, name] of names.entries()) {
          const level = await db.query<{ level_id: string }>(
            `INSERT INTO levels (section_id, name, sort_order, created_by, updated_by)
             SELECT section_id, $2, $3, $4, $4 FROM sections WHERE section_code = $1
             RETURNING level_id`,
            [sectionCode, name, index + 1, SYSTEM_ACTOR_ID],
          );
          for (const letter of sectionCode === 'KINDERGARTEN' ? ['A'] : ['A', 'B']) {
            await db.query(
              `INSERT INTO classes (school_year_id, level_id, name, capacity, created_by, updated_by)
               VALUES ($1, $2, $3, 40, $4, $4)`,
              [
                year.rows[0]?.school_year_id,
                level.rows[0]?.level_id,
                `${name} ${letter}`,
                SYSTEM_ACTOR_ID,
              ],
            );
            classCount += 1;
          }
        }
      }
      return classCount;
    });
    console.log(`DEMO structure: ${seeded ? `${seeded} classes created` : 'already there'}`);
  }
} catch (error) {
  console.error('Seed failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([closePool(), closeRedis()]);
}
