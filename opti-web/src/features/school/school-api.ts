import { useQuery } from '@tanstack/react-query';

import { type BrandTokens } from '../../theme/brand';
import { authedRequest, useSession } from '../auth/session';

export interface SchoolProfile {
  displayName: string;
  defaultTheme: string;
  /** Empty: the ten themes are offered. */
  allowedThemes: string[];
  brandColor: string | null;
  brandTokens: BrandTokens | null;
  hasLogo: boolean;
  registrationNumberMode: RegistrationNumberMode;
}

/** GENERATED: the school numbers its students; FREE: the number is typed at enrollment. */
export type RegistrationNumberMode = 'GENERATED' | 'FREE';

export const PROFILE_KEY = ['school-profile'];
export const LOGO_KEY = ['school-logo'];

export const fetchProfile = (): Promise<SchoolProfile> =>
  authedRequest<SchoolProfile>('/api/v1/school');

/** Signed link to the logo of the school, renewed before its 15 minutes end; null without logo. */
export function useSchoolLogo(): string | null {
  const hasLogo = useSession((state) => state.me?.school.hasLogo ?? false);
  const logo = useQuery({
    queryKey: LOGO_KEY,
    queryFn: () => authedRequest<{ logo: { url: string } | null }>('/api/v1/school/logo-url'),
    enabled: hasLogo,
    staleTime: 10 * 60_000,
    refetchInterval: 10 * 60_000,
  });
  return hasLogo ? (logo.data?.logo?.url ?? null) : null;
}
