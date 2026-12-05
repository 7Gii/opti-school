import { create } from 'zustand';

import { ApiError, requestJson } from '../../lib/api';
import { useAppearance } from '../../stores/appearance.store';
import { installBrandTheme, readBrandTokens } from '../../theme/brand';
import { DEFAULT_THEME, type DisplayMode, isThemeCode } from '../../theme/themes';

export type ApiDisplayMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface Me {
  user: {
    userId: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    themeCode: string | null;
    displayMode: ApiDisplayMode;
    /** Menu as the account arranged it (US-03): ordered paths and hidden paths. */
    menu: { order: string[]; hidden: string[] };
  };
  school: {
    schoolId: string;
    code: string;
    name: string;
    defaultTheme: string;
    enabledModules: string[];
    /** Empty: the ten themes are offered. */
    allowedThemes: string[];
    /** Theme derived from the brand colour of the school, when it has one. */
    brandTokens: unknown;
    hasLogo: boolean;
    registrationNumberMode: 'GENERATED' | 'FREE';
  };
  roles: string[];
  mandates: { moduleCode: string; level: 'READ' | 'MANAGE' }[];
  permissions: string[];
}

export interface SchoolChoice {
  schoolId: string;
  code: string;
  name: string;
}

/** What the sign-in asks next: nothing (session open), the e-mail code, or which school. */
export type LoginStep =
  | { next: 'SESSION' }
  | { next: 'MFA'; challengeId: string }
  | { next: 'CHOOSE_SCHOOL'; selectionToken: string; schools: SchoolChoice[] };

type StepReply = { next: 'SESSION'; accessToken: string } | Exclude<LoginStep, { next: 'SESSION' }>;

interface SessionState {
  /** unknown until the refresh cookie was tried once. */
  status: 'unknown' | 'signedIn' | 'signedOut';
  accessToken: string | null;
  me: Me | null;
}

/**
 * Session of a school account. The access token and the profile live in memory only, never in
 * the browser storage; a reload gets them back from the refresh cookie (rules.md section 6).
 */
export const useSession = create<SessionState>()(() => ({
  status: 'unknown',
  accessToken: null,
  me: null,
}));

/** True when the account holds the permission (the server decides again on every call). */
export const hasPermission = (me: Me | null, permission: string): boolean =>
  me?.permissions.includes(permission) ?? false;

const AUTH = '/api/v1/auth';
const post = <T>(path: string, body?: unknown): Promise<T> =>
  requestJson<T>(`${AUTH}${path}`, { method: 'POST', body, withCredentials: true });

const toStoreMode = (mode: ApiDisplayMode): DisplayMode =>
  mode === 'LIGHT' ? 'light' : mode === 'DARK' ? 'dark' : 'system';
const toApiMode = (mode: DisplayMode): ApiDisplayMode =>
  mode === 'light' ? 'LIGHT' : mode === 'dark' ? 'DARK' : 'SYSTEM';

/**
 * The account decides: its theme, else the brand colour of its school, else the default theme
 * of the school, else the one of the app.
 */
function applyAccountAppearance(me: Me): void {
  const brand = readBrandTokens(me.school.brandTokens);
  installBrandTheme(brand);
  const theme = [me.user.themeCode, me.school.defaultTheme].find(isThemeCode) ?? DEFAULT_THEME;
  useAppearance.setState({
    theme,
    mode: toStoreMode(me.user.displayMode),
    followsSchool: brand !== null && me.user.themeCode === null,
  });
}

async function openSession(accessToken: string): Promise<void> {
  const me = await requestJson<Me>('/api/v1/me', { token: accessToken });
  applyAccountAppearance(me);
  useSession.setState({ status: 'signedIn', accessToken, me });
}

async function follow(reply: StepReply): Promise<LoginStep> {
  if (reply.next !== 'SESSION') return reply;
  await openSession(reply.accessToken);
  return { next: 'SESSION' };
}

/**
 * Sign-in by e-mail only (decision of 04/12/2026): a phone number is a contact detail. From the
 * page of a school (/ecole/<code>), only that school is tried.
 */
export const signIn = async (
  email: string,
  password: string,
  schoolCode?: string,
): Promise<LoginStep> =>
  follow(
    await post<StepReply>('/login', { email, password, ...(schoolCode ? { schoolCode } : {}) }),
  );

export const chooseSchool = async (selectionToken: string, schoolId: string): Promise<LoginStep> =>
  follow(await post<StepReply>('/choose-school', { selectionToken, schoolId }));

export const verifyCode = async (challengeId: string, code: string): Promise<LoginStep> =>
  follow(await post<StepReply>('/mfa/verify', { challengeId, code }));

export const signInAsTestAccount = async (email: string): Promise<LoginStep> =>
  follow(await post<StepReply>('/test-login', { email }));

export interface TestAccount {
  email: string;
  name: string;
  roles: string[];
}

/** Test accounts of the picker; an empty list where the emulation is off (production). */
export async function fetchTestAccounts(): Promise<TestAccount[]> {
  try {
    return (await requestJson<{ items: TestAccount[] }>(`${AUTH}/test-accounts`)).items;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}

function close(): void {
  installBrandTheme(null);
  useAppearance.setState({ followsSchool: false });
  useSession.setState({ status: 'signedOut', accessToken: null, me: null });
}

let renewing: Promise<void> | null = null;

/** New access token from the refresh cookie; concurrent callers share one request. */
function renew(): Promise<void> {
  renewing ??= post<StepReply>('/refresh')
    .then(async (reply) => {
      if (reply.next !== 'SESSION') throw new ApiError('UNAUTHENTICATED', 401);
      await openSession(reply.accessToken);
    })
    .finally(() => {
      renewing = null;
    });
  return renewing;
}

/** Tries the refresh cookie when the page loads without a session. */
export async function restoreSession(): Promise<void> {
  if (useSession.getState().status !== 'unknown') return;
  await renew().catch(close);
}

export async function signOut(): Promise<void> {
  await post<undefined>('/logout').catch(() => undefined);
  close();
}

/**
 * Calls a school route with the access token; an expired token is renewed once, and a session
 * that cannot be renewed is closed.
 */
export async function authedRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const send = (): Promise<T> =>
    requestJson<T>(path, { ...options, token: useSession.getState().accessToken });
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
    try {
      await renew();
    } catch {
      close();
      throw error;
    }
    return send();
  }
}

/** Reads the session again after the identity of the school changed. */
export async function refreshMe(): Promise<void> {
  const me = await authedRequest<Me>('/api/v1/me');
  applyAccountAppearance(me);
  useSession.setState({ me });
}

/**
 * Keeps the theme and the mode on the account (US-45), so they follow it on every device. An
 * account that follows the colours of its school keeps no theme of its own.
 */
export async function saveAppearance(
  theme: string,
  mode: DisplayMode,
  followsSchool = false,
): Promise<void> {
  const { me } = useSession.getState();
  if (!me) return;
  const displayMode = toApiMode(mode);
  const hasBrand = readBrandTokens(me.school.brandTokens) !== null;
  const wanted = followsSchool ? null : theme;
  const current = me.user.themeCode ?? (hasBrand ? null : me.school.defaultTheme);
  if (current === wanted && me.user.displayMode === displayMode) return;
  const saved = await authedRequest<Me>('/api/v1/me', {
    method: 'PATCH',
    body: { themeCode: wanted, displayMode },
  });
  useSession.setState({ me: saved });
}

/** Keeps the order and the hidden entries of the menu on the account (US-03). */
export async function saveMenu(menu: { order: string[]; hidden: string[] }): Promise<void> {
  const saved = await authedRequest<Me>('/api/v1/me', { method: 'PATCH', body: { menu } });
  useSession.setState({ me: saved });
}

export const requestPasswordReset = (email: string): Promise<void> =>
  post<undefined>('/forgot-password', { email });

export const setPasswordFromLink = (token: string, password: string): Promise<void> =>
  post<undefined>('/set-password', { token, password });
