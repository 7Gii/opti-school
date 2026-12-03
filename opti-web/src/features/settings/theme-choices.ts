import { useAppearance } from '../../stores/appearance.store';
import { readBrandTokens } from '../../theme/brand';
import { THEME_CODES, type ThemeCode } from '../../theme/themes';
import { useSession } from '../auth/session';

/**
 * Themes the account may pick: those its school offers (all ten when the school chose none),
 * the one it already has, and the colours of the school when it has a brand colour.
 */
export function useThemeChoices(): { codes: ThemeCode[]; hasBrand: boolean } {
  const school = useSession((state) => state.me?.school);
  const theme = useAppearance((state) => state.theme);
  const followsSchool = useAppearance((state) => state.followsSchool);
  const allowed = school?.allowedThemes ?? [];
  return {
    codes: THEME_CODES.filter(
      (code) =>
        allowed.length === 0 || allowed.includes(code) || (code === theme && !followsSchool),
    ),
    hasBrand: readBrandTokens(school?.brandTokens) !== null,
  };
}
