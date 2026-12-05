import { type AppStage, type Env } from './env.js';

/**
 * Emulations stand in for a real service outside production (rules.md section 11). Each flag
 * depends on APP_STAGE only: production turns every one of them off, with no other switch.
 */
export interface Emulation {
  /** DEMO school with one account per role, and the Atlas test account. */
  testAccounts: boolean;
  /** E-mails written to the logs when BREVO_API_KEY is absent. */
  mailLog: boolean;
  /** SMS and WhatsApp written to the logs when BREVO_API_KEY is absent. */
  messagingLog: boolean;
  /** Test accounts may sign in without a second factor. */
  mfaOptional: boolean;
  /** Files on the disk of the host (STORAGE_DRIVER=local). */
  localStorageDriver: boolean;
  /** Files served unscanned (SKIPPED) when CLAMAV_HOST is absent. */
  antivirusOptional: boolean;
  /** /register without the Cloudflare Turnstile check when its two keys are not both set. */
  captchaOptional: boolean;
}

export function emulationFor(
  stage: AppStage,
  config: Pick<
    Env,
    | 'BREVO_API_KEY'
    | 'STORAGE_DRIVER'
    | 'CLAMAV_HOST'
    | 'TURNSTILE_SITE_KEY'
    | 'TURNSTILE_SECRET_KEY'
  >,
): Emulation {
  const allowed = stage !== 'production';
  return {
    testAccounts: allowed,
    mailLog: allowed && !config.BREVO_API_KEY,
    messagingLog: allowed && !config.BREVO_API_KEY,
    mfaOptional: allowed,
    localStorageDriver: allowed && config.STORAGE_DRIVER === 'local',
    antivirusOptional: allowed && !config.CLAMAV_HOST,
    captchaOptional: allowed && !(config.TURNSTILE_SITE_KEY && config.TURNSTILE_SECRET_KEY),
  };
}
