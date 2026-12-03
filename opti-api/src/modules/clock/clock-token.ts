import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

/**
 * The QR code of the entrance changes every minute, and a scan holds for three minutes: a
 * photo of the code sent to someone away from the school is soon worth nothing (US-36).
 */
export const QR_STEP_SECONDS = 60;
const ACCEPTED_STEPS = 3;

// A key of its own, derived from JWT_SECRET (required in production). Without it, outside
// production, a random key of the process: never a value written in the code.
let fallbackKey: Buffer | undefined;
function key(): Buffer {
  const secret = env().JWT_SECRET;
  if (secret) return createHmac('sha256', secret).update('clock-qr').digest();
  fallbackKey ??= randomBytes(32);
  return fallbackKey;
}

/** Number of the minute a moment falls in. */
export const clockStep = (nowMs: number): number => Math.floor(nowMs / 1000 / QR_STEP_SECONDS);

const signature = (schoolId: string, step: number): string =>
  createHmac('sha256', key())
    .update(`clock-qr:${schoolId}:${String(step)}`)
    .digest('base64url');

/** Token of the QR code: the minute and a signature of the school and that minute. */
export const clockToken = (schoolId: string, step: number): string =>
  `${String(step)}.${signature(schoolId, step)}`;

/** Refuses a token of another school, a forged one, or one older than three minutes. */
export function assertClockToken(schoolId: string, token: string, nowMs: number): void {
  const [stepText = '', given = ''] = token.split('.');
  if (!/^\d{1,12}$/.test(stepText)) throw new AppError('CLOCK_QR_INVALID', 400);
  const step = Number(stepText);
  const expected = Buffer.from(signature(schoolId, step));
  const received = Buffer.from(given);
  if (expected.length !== received.length || !timingSafeEqual(expected, received))
    throw new AppError('CLOCK_QR_INVALID', 400);
  const age = clockStep(nowMs) - step;
  if (age < 0 || age >= ACCEPTED_STEPS)
    throw new AppError('CLOCK_QR_EXPIRED', 400, 'The QR code is no longer valid');
}
