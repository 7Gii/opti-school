import { z } from 'zod';

/** Longest class name the API accepts. */
const NAME_MAX = 60;

export const classNameField = z.string().trim().min(1, 'required').max(NAME_MAX, 'tooLong');

/** Places of a class, 1 to 500; an empty field is a class without a set capacity. */
export const capacityField = z
  .string()
  .trim()
  .regex(/^([1-9][0-9]{0,2})?$/, 'positiveInteger')
  .refine((value) => value === '' || Number(value) <= 500, 'positiveInteger');

export const capacityBody = (capacity: string): number | null =>
  capacity === '' ? null : Number(capacity);

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = UPPER.toLowerCase();

/**
 * Name proposed for the duplicate of a class (decision of 05/12/2026): its last letter or number
 * moves on, skipping the names the year already holds (7e A gives 7e B, 6e 1 gives 6e 2); a name
 * without either gets the letter B (CM2 gives CM2 B). Empty when nothing is free: the user types
 * the name.
 */
export function proposeClassName(name: string, taken: string[]): string {
  const used = new Set(taken.map((value) => value.trim().toLowerCase()));
  const isFree = (candidate: string): boolean =>
    candidate.length <= NAME_MAX && !used.has(candidate.toLowerCase());
  const trimmed = name.trim();

  const numbered = /^(.*\s)(\d{1,3})$/.exec(trimmed);
  if (numbered) {
    const stem = numbered[1] ?? '';
    for (let next = Number(numbered[2]) + 1; next < 1000; next += 1)
      if (isFree(`${stem}${String(next)}`)) return `${stem}${String(next)}`;
    return '';
  }

  const lettered = /^(.*\s)([A-Za-z])$/.exec(trimmed);
  const stem = lettered ? (lettered[1] ?? '') : `${trimmed} `;
  const last = lettered?.[2] ?? 'A';
  const alphabet = LOWER.includes(last) ? LOWER : UPPER;
  for (const letter of alphabet.slice(alphabet.indexOf(last) + 1))
    if (isFree(`${stem}${letter}`)) return `${stem}${letter}`;
  return '';
}
