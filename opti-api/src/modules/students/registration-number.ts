/** What a school may type as a registration number (US-08), once in upper case. */
export const REGISTRATION_NUMBER = /^[A-Z0-9-]{3,18}$/;

/** Upper case without the spaces around: the form the database stores and compares. */
export const normalizeRegistrationNumber = (raw: string): string => raw.trim().toUpperCase();

/**
 * Letter that closes a generated number: it changes when one digit is mistyped or two
 * neighbours are swapped, so a wrong number seldom names another student.
 */
export function checkLetter(digits: string): string {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1)
    sum += (digits.charCodeAt(index) - 48) * (index + 1);
  return String.fromCharCode(65 + (sum % 26));
}

/** Two-digit year of the start of the school year the student enters. */
export const yearCode = (startsOn: string): string => startsOn.slice(2, 4);

/**
 * Generated registration number: two-digit year, rank of the student in that year on at least
 * four digits, check letter (for example 260123 followed by its letter).
 */
export function formatRegistrationNumber(code: string, rank: number): string {
  const digits = `${code}${String(rank).padStart(4, '0')}`;
  return `${digits}${checkLetter(digits)}`;
}
