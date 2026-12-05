import { describe, expect, it } from 'vitest';

import { parseEnv } from './env.js';

const production = {
  APP_STAGE: 'production',
  JWT_SECRET: 'x'.repeat(48),
  STORAGE_DRIVER: 'gcs',
  MANAGED_GCS_BUCKET: 'sst-files',
  BREVO_API_KEY: 'fictitious-key',
  CLAMAV_HOST: 'opti-clamav.web',
  TURNSTILE_SITE_KEY: 'fictitious-site-key',
  TURNSTILE_SECRET_KEY: 'fictitious-secret-key',
};

describe('parseEnv', () => {
  it('applies the local development defaults', () => {
    const env = parseEnv({});
    expect(env.APP_STAGE).toBe('development');
    expect(env.PORT).toBe(3320);
    expect(env.STORAGE_KEY_PREFIX).toBe('opti-school/');
    expect(env.STORAGE_URL_TTL_SECONDS).toBe(900);
  });

  it('accepts a complete production configuration', () => {
    expect(parseEnv(production).APP_STAGE).toBe('production');
  });

  it.each([
    'JWT_SECRET',
    'MANAGED_GCS_BUCKET',
    'BREVO_API_KEY',
    'CLAMAV_HOST',
    'TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
  ])('refuses production without %s', (key) => {
    expect(() => parseEnv({ ...production, [key]: '' })).toThrow(key);
  });

  it('refuses the local storage driver in production', () => {
    expect(() => parseEnv({ ...production, STORAGE_DRIVER: 'local' })).toThrow('STORAGE_DRIVER');
  });

  it('asks for the names of the first Atlas operator with its e-mail', () => {
    expect(() => parseEnv({ ATLAS_BOOTSTRAP_EMAIL: 'first@example.org' })).toThrow(
      'ATLAS_BOOTSTRAP_FIRST_NAME',
    );
    expect(() => parseEnv({ ATLAS_BOOTSTRAP_EMAIL: 'not-an-address' })).toThrow(
      'ATLAS_BOOTSTRAP_EMAIL',
    );
    const config = parseEnv({
      ATLAS_BOOTSTRAP_EMAIL: 'first@example.org',
      ATLAS_BOOTSTRAP_FIRST_NAME: 'Awa',
      ATLAS_BOOTSTRAP_LAST_NAME: 'Diallo',
    });
    expect(config.ATLAS_BOOTSTRAP_EMAIL).toBe('first@example.org');
    expect(parseEnv({ ATLAS_BOOTSTRAP_EMAIL: '' }).ATLAS_BOOTSTRAP_EMAIL).toBeUndefined();
  });

  it('refuses a key prefix without its final slash', () => {
    expect(() => parseEnv({ STORAGE_KEY_PREFIX: 'opti-school' })).toThrow('STORAGE_KEY_PREFIX');
  });
});
