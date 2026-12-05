import { describe, expect, it } from 'vitest';

import { emulationFor } from './emulation.js';

const bare = {
  BREVO_API_KEY: undefined,
  STORAGE_DRIVER: 'local' as const,
  CLAMAV_HOST: undefined,
  TURNSTILE_SITE_KEY: undefined,
  TURNSTILE_SECRET_KEY: undefined,
};

describe('emulationFor', () => {
  it('turns every emulation off in production', () => {
    const flags = emulationFor('production', bare);
    expect(Object.values(flags).every((flag) => !flag)).toBe(true);
  });

  it('keeps the emulations on staging when the real service is absent', () => {
    const flags = emulationFor('staging', bare);
    expect(flags).toEqual({
      testAccounts: true,
      mailLog: true,
      messagingLog: true,
      mfaOptional: true,
      localStorageDriver: true,
      antivirusOptional: true,
      captchaOptional: true,
    });
  });

  it('uses the real service as soon as it is configured', () => {
    const flags = emulationFor('development', {
      BREVO_API_KEY: 'fictitious-key',
      STORAGE_DRIVER: 'gcs',
      CLAMAV_HOST: 'localhost',
      TURNSTILE_SITE_KEY: 'fictitious-site-key',
      TURNSTILE_SECRET_KEY: 'fictitious-secret-key',
    });
    expect(flags.mailLog).toBe(false);
    expect(flags.localStorageDriver).toBe(false);
    expect(flags.antivirusOptional).toBe(false);
    expect(flags.captchaOptional).toBe(false);
  });
});
