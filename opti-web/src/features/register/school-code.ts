/**
 * Same shape as the API: a lower case letter, then letters, digits or underscores (3 to 20).
 * Codes are lower case (decision of 05/12/2026).
 */
export const SCHOOL_CODE_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;

/** What the person types becomes a code as it goes: lower case, nothing but the allowed signs. */
export const toSchoolCode = (typed: string): string =>
  typed
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);

/** Longest name kept whole as a code; beyond it, the initials read better. */
const WHOLE_NAME_MAX = 12;

/**
 * Code proposed from the name of the school, which the person may still change: the name
 * itself when it is short ("GS Ibrasy" gives gsibrasy), else its initials ("Groupe scolaire
 * Elhadj Ibrahima Sylla" gives gseis); two long words keep the last one whole ("Lycee
 * Montaigne" gives lmontaigne). Accents are dropped, and a code never starts with a digit.
 */
export function suggestSchoolCode(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
  const whole = words.join('');
  const initials = words.map((word) => word.charAt(0)).join('');
  const picked =
    whole.length <= WHOLE_NAME_MAX
      ? whole
      : initials.length >= 3
        ? initials
        : `${initials.slice(0, -1)}${words.at(-1) ?? ''}`;
  return picked.replace(/^[0-9]+/, '').slice(0, 20);
}
