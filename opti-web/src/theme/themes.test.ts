import { isThemeCode, resolveMode, THEME_CODES } from './themes';

describe('themes', () => {
  it('knows the 10 codes of the catalogue', () => {
    expect(THEME_CODES).toHaveLength(10);
    expect(isThemeCode('craie')).toBe(true);
    expect(isThemeCode('neon')).toBe(false);
  });

  it('resolves the automatic mode from the system preference', () => {
    expect(resolveMode('system', true)).toBe('dark');
    expect(resolveMode('system', false)).toBe('light');
    expect(resolveMode('light', true)).toBe('light');
  });
});
