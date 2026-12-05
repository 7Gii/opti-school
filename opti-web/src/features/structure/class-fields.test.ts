import { describe, expect, it } from 'vitest';

import { proposeClassName } from './class-fields';

describe('Name proposed for a duplicate of a class', () => {
  it('moves the last letter on, skipping the names taken whatever their case', () => {
    expect(proposeClassName('7e A', ['7e A'])).toBe('7e B');
    expect(proposeClassName('7e A', ['7e A', '7E b', '7e C'])).toBe('7e D');
    expect(proposeClassName('cp a', ['cp a'])).toBe('cp b');
  });

  it('moves the last number on', () => {
    expect(proposeClassName('6e 1', ['6e 1', '6e 2'])).toBe('6e 3');
  });

  it('gives the letter B to a name without one', () => {
    expect(proposeClassName('CM2', ['CM2'])).toBe('CM2 B');
    expect(proposeClassName('Terminale SE', ['Terminale SE'])).toBe('Terminale SE B');
  });

  it('proposes nothing when no letter is left or the name grows too long', () => {
    expect(proposeClassName('7e Z', ['7e Z'])).toBe('');
    expect(proposeClassName('x'.repeat(59), [])).toBe('');
  });
});
