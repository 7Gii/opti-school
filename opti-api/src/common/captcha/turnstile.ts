import { env } from '../../config/env.js';
import { emulationFor } from '../../config/emulation.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;

/** Action given to the widget of /register; a token made for another page is refused. */
export const REGISTER_ACTION = 'register';

interface Siteverify {
  success: boolean;
  action?: string;
  'error-codes'?: string[];
}

/** Site key handed to the web app, null when the check is off (emulation captchaOptional). */
export function captchaSiteKey(): string | null {
  const config = env();
  if (emulationFor(config.APP_STAGE, config).captchaOptional) return null;
  return config.TURNSTILE_SITE_KEY ?? null;
}

/**
 * Checks the Cloudflare Turnstile token of a public form with siteverify (decision of
 * 05/12/2026). A token serves once. Without both keys outside production (emulation
 * captchaOptional) nothing is checked; production refuses to start without them. Cloudflare out
 * of reach refuses the request: the check never opens by default.
 */
export async function assertHuman(
  token: string | undefined,
  ip: string,
  action: string,
): Promise<void> {
  const config = env();
  if (emulationFor(config.APP_STAGE, config).captchaOptional) return;
  if (!token) throw new AppError('CAPTCHA_REQUIRED', 400, 'The anti-robot check is missing');
  let outcome: Siteverify;
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({
        secret: config.TURNSTILE_SECRET_KEY ?? '',
        response: token,
        remoteip: ip,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`siteverify answered ${response.status}`);
    outcome = (await response.json()) as Siteverify;
  } catch (error) {
    logger.error({ err: error }, 'Turnstile check out of reach');
    throw new AppError('CAPTCHA_UNAVAILABLE', 503, 'The anti-robot check is out of reach');
  }
  // The test keys of Cloudflare answer without an action: only a different one is refused.
  if (!outcome.success || (outcome.action && outcome.action !== action)) {
    logger.info({ errorCodes: outcome['error-codes'] ?? [] }, 'Turnstile check refused');
    throw new AppError('CAPTCHA_FAILED', 400, 'The anti-robot check failed');
  }
}
