import { createHash } from 'node:crypto';

import { env } from '../../config/env.js';

export interface Identifier {
  kind: 'EMAIL' | 'PHONE';
  /** Lower case e-mail, or phone in E.164. */
  value: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9][0-9]{6,14}$/;

/**
 * Reads what a person types to sign in: an e-mail, or a phone number with or without its
 * international prefix (the default calling code is then assumed). Null when it is neither.
 */
export function normalizeIdentifier(raw: string): Identifier | null {
  const text = raw.trim();
  if (text.includes('@')) {
    return EMAIL.test(text) && text.length <= 254
      ? { kind: 'EMAIL', value: text.toLowerCase() }
      : null;
  }
  let digits = text.replace(/[\s().-]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith('+'))
    digits = `+${env().DEFAULT_CALLING_CODE}${digits.replace(/^0+/, '')}`;
  return E164.test(digits) ? { kind: 'PHONE', value: digits } : null;
}

/** Phone number in E.164 from what a person types, null when it is not a phone number. */
export function normalizePhone(raw: string): string | null {
  if (raw.includes('@')) return null;
  return normalizeIdentifier(raw)?.value ?? null;
}

/**
 * Key of public.login_directory: the directory tells in which schools an identifier has an
 * account without holding the phone number or the e-mail itself.
 */
export function identifierHash(identifier: Identifier): string {
  return createHash('sha256').update(`opti-login:${identifier.value}`).digest('hex');
}
