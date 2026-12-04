import { createHash } from 'node:crypto';

export interface Identifier {
  kind: 'EMAIL' | 'PHONE';
  /** Lower case e-mail, or phone in E.164. */
  value: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9][0-9]{6,14}$/;
const NATIONAL_NUMBER = /^[0-9]{6,15}$/;

const phoneDigits = (text: string): string => text.replace(/[\s().-]/g, '');

/**
 * Reads what a person types: an e-mail, or a phone number. A number typed without its
 * international prefix takes callingCode, the one of the country of the school. Where no school
 * is known yet (sign-in, forgotten password) callingCode is null and such a number is refused:
 * there is no default country (decision of 04/12/2026). Null when it is neither.
 */
export function normalizeIdentifier(raw: string, callingCode: string | null): Identifier | null {
  const text = raw.trim();
  if (text.includes('@')) {
    return EMAIL.test(text) && text.length <= 254
      ? { kind: 'EMAIL', value: text.toLowerCase() }
      : null;
  }
  let digits = phoneDigits(text);
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith('+')) {
    if (!callingCode) return null;
    digits = `+${callingCode}${digits.replace(/^0+/, '')}`;
  }
  return E164.test(digits) ? { kind: 'PHONE', value: digits } : null;
}

/** Phone number in E.164 from what a person types, null when it is not a phone number. */
export function normalizePhone(raw: string, callingCode: string | null): string | null {
  if (raw.includes('@')) return null;
  return normalizeIdentifier(raw, callingCode)?.value ?? null;
}

/**
 * Whether the text is a phone number typed without its international prefix, so that a screen
 * where no school is known yet can ask for it instead of answering as for a wrong password.
 */
export function lacksCallingCode(raw: string): boolean {
  const digits = phoneDigits(raw.trim());
  return NATIONAL_NUMBER.test(digits) && !digits.startsWith('00');
}

/**
 * Key of public.login_directory: the directory tells in which schools an identifier has an
 * account without holding the phone number or the e-mail itself.
 */
export function identifierHash(identifier: Identifier): string {
  return createHash('sha256').update(`opti-login:${identifier.value}`).digest('hex');
}
