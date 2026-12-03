/** Same shape as the API: an upper case letter, then letters, digits or underscores (3 to 20). */
export const SCHOOL_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,19}$/;

/** What the person types becomes a code as it goes: upper case, nothing but the allowed signs. */
export const toSchoolCode = (typed: string): string =>
  typed
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 20);

/** Longest name kept whole as a code; beyond it, the initials read better. */
const WHOLE_NAME_MAX = 12;

/**
 * Code proposed from the name of the school, which the person may still change: the name
 * itself when it is short ("GS Ibrasy" gives GSIBRASY), else its initials ("Groupe scolaire
 * Elhadj Ibrahima Sylla" gives GSEIS); two long words keep the last one whole ("Lycee
 * Montaigne" gives LMONTAIGNE). Accents are dropped, and a code never starts with a digit.
 */
export function suggestSchoolCode(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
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
