import { createHash } from 'node:crypto';

export interface Identifier {
  kind: 'EMAIL' | 'PHONE';
  /** Lower case e-mail, or phone in E.164. */
  value: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9][0-9]{6,14}$/;

const phoneDigits = (text: string): string => text.replace(/[\s().-]/g, '');

/**
 * Reads what a person types: an e-mail, or a phone number. A number typed without its
 * international prefix takes callingCode, the one of the country of the school; with a null
 * callingCode it is refused, as there is no default country (decision of 04/12/2026). Null when
 * it is neither. Only an e-mail identifies an account at sign-in; a phone is a contact detail.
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
 * Key of public.login_directory: the directory tells in which schools an e-mail has an account
 * without holding the e-mail itself.
 */
export function identifierHash(identifier: Identifier): string {
  return createHash('sha256').update(`opti-login:${identifier.value}`).digest('hex');
}
