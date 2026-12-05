import { Router } from 'express';

import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { emulationFor } from '../../config/emulation.js';
import { isValidSchoolCode, normalizeSchoolCode, tenantSchemaFor } from '../../db/schema-names.js';
import { withPublic, withTenant } from '../../db/tenant.js';
import { captchaSiteKey } from '../../common/captcha/turnstile.js';
import { knownCountries } from '../../common/countries.js';
import { findSchoolByCode } from '../schools/school.repository.js';

export const healthRouter = Router();

function version(): string {
  return env().APP_VERSION ?? process.env.GIT_REV ?? 'dev';
}

/** Liveness and database reachability; reports the deployed commit (CI health check). */
healthRouter.get('/health', async (_req, res) => {
  await withPublic((db) => db.query('SELECT 1'));
  res.json({ status: 'ok', version: version(), stage: env().APP_STAGE });
});

/** Reachability of one school schema (operations); the school comes from X-School-Code. */
healthRouter.get('/health/tenant', async (req, res) => {
  const code = normalizeSchoolCode(req.get('x-school-code') ?? '');
  if (!isValidSchoolCode(code)) throw new AppError('SCHOOL_CODE_REQUIRED', 400);
  const school = await withPublic((db) => findSchoolByCode(db, code));
  if (!school) throw new AppError('NOT_FOUND', 404);
  const migrations = await withTenant({ schema: tenantSchemaFor(code) }, (db) =>
    db.query<{ count: string }>('SELECT count(*) AS count FROM schema_migrations'),
  );
  res.json({
    status: 'ok',
    school: school.code,
    schoolStatus: school.status,
    migrations: Number(migrations.rows[0]?.count ?? 0),
  });
});

/** Stage and emulation flags read by the web app (rules.md section 11). */
healthRouter.get('/api/v1/app-info', (_req, res) => {
  const config = env();
  res.json({
    stage: config.APP_STAGE,
    version: version(),
    emulation: emulationFor(config.APP_STAGE, config),
    // /register is the only way a school is opened, always open (decision of 04/12/2026).
    selfRegistration: {
      // Countries open to registration, with the currency a school inherits from its country.
      countries: knownCountries().map(({ code, currencyCode }) => ({ code, currencyCode })),
      // Cloudflare Turnstile site key (public); null when the check is off (emulation).
      captchaSiteKey: captchaSiteKey(),
    },
  });
});
