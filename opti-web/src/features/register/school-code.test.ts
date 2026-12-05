import { describe, expect, it } from 'vitest';

import { SCHOOL_CODE_PATTERN, suggestSchoolCode } from './school-code';

describe('code proposed from the name of a school', () => {
  it('keeps a short name whole, without accents, spaces or signs', () => {
    expect(suggestSchoolCode('GS Ibrasy')).toBe('gsibrasy');
    expect(suggestSchoolCode('École du Nord')).toBe('ecoledunord');
    expect(suggestSchoolCode("  L'Étoile  ")).toBe('letoile');
  });

  it('takes the initials of a long name, and keeps the last word when they are too few', () => {
    expect(suggestSchoolCode('Groupe scolaire Elhadj Ibrahima Sylla')).toBe('gseis');
    expect(suggestSchoolCode('Lycée Montaigne')).toBe('lmontaigne');
    expect(suggestSchoolCode('Internationale-Polytechnique')).toBe('ipolytechnique');
  });

  it('never starts with a digit nor goes past twenty signs, and says nothing of an empty name', () => {
    expect(suggestSchoolCode('2e Lycée')).toBe('elycee');
    expect(suggestSchoolCode('Institut Hyperextraordinairement')).toBe('ihyperextraordinaire');
    expect(suggestSchoolCode('   ')).toBe('');
    for (const name of ['GS Ibrasy', 'Groupe scolaire Elhadj Ibrahima Sylla', 'Lycée Montaigne'])
      expect(suggestSchoolCode(name)).toMatch(SCHOOL_CODE_PATTERN);
  });
});
