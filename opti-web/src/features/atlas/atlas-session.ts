import { create } from 'zustand';

import { ApiError, requestJson } from '../../lib/api';

export interface AtlasUser {
  platformUserId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'PLATFORM_OPERATOR';
}

interface SessionReply {
  mfaRequired: false;
  accessToken: string;
  user: AtlasUser;
}
type LoginReply = SessionReply | { mfaRequired: true; challengeId: string };

interface AtlasSessionState {
  /** unknown until the refresh cookie was tried once. */
  status: 'unknown' | 'signedIn' | 'signedOut';
  accessToken: string | null;
  user: AtlasUser | null;
}

/**
 * Session of the Atlas operator. The access token lives in memory only, never in the browser
 * storage; a reload gets a new one from the refresh cookie (rules.md section 6).
 */
export const useAtlasSession = create<AtlasSessionState>()(() => ({
  status: 'unknown',
  accessToken: null,
  user: null,
}));

const AUTH = '/api/v1/atlas/auth';
const post = <T>(path: string, body?: unknown): Promise<T> =>
  requestJson<T>(`${AUTH}${path}`, { method: 'POST', body, withCredentials: true });

function open(reply: SessionReply): void {
  useAtlasSession.setState({
    status: 'signedIn',
    accessToken: reply.accessToken,
    user: reply.user,
  });
}

/** Password step: opens the session, or returns the challenge of the e-mail code. */
export async function signIn(email: string, password: string): Promise<string | null> {
  const reply = await post<LoginReply>('/login', { email, password });
  if (reply.mfaRequired) return reply.challengeId;
  open(reply);
  return null;
}

export async function verifyCode(challengeId: string, code: string): Promise<void> {
  open(await post<SessionReply>('/mfa/verify', { challengeId, code }));
}

export async function signInAsTestAccount(email: string): Promise<void> {
  open(await post<SessionReply>('/test-login', { email }));
}

/** Test accounts of the picker; an empty list where the emulation is off (production). */
export async function fetchTestAccounts(): Promise<AtlasUser[]> {
  try {
    return (await requestJson<{ items: AtlasUser[] }>(`${AUTH}/test-accounts`)).items;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}

let renewing: Promise<void> | null = null;

/** New access token from the refresh cookie; concurrent callers share one request. */
function renew(): Promise<void> {
  renewing ??= post<SessionReply>('/refresh')
    .then(open)
    .finally(() => {
      renewing = null;
    });
  return renewing;
}

/** Tries the refresh cookie when the page loads without a session. */
export async function restoreSession(): Promise<void> {
  if (useAtlasSession.getState().status !== 'unknown') return;
  await renew().catch(() => {
    useAtlasSession.setState({ status: 'signedOut', accessToken: null, user: null });
  });
}

export async function signOut(): Promise<void> {
  await post<undefined>('/logout').catch(() => undefined);
  useAtlasSession.setState({ status: 'signedOut', accessToken: null, user: null });
}

export const acceptInvitation = (token: string, password: string): Promise<void> =>
  post<undefined>('/invitation/accept', { token, password });

/** Forgotten password: the same answer whether the e-mail has an account or not. */
export const requestPasswordReset = (email: string): Promise<void> =>
  post<undefined>('/forgot-password', { email });

export const resetPassword = (token: string, password: string): Promise<void> =>
  post<undefined>('/reset-password', { token, password });

/**
 * Calls a route of the Atlas console with the access token; an expired token is renewed once,
 * and a session that cannot be renewed is closed.
 */
export async function atlasRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT'; body?: unknown } = {},
): Promise<T> {
  const send = (): Promise<T> =>
    requestJson<T>(`/api/v1/atlas${path}`, {
      ...options,
      token: useAtlasSession.getState().accessToken,
    });
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error;
    try {
      await renew();
    } catch {
      useAtlasSession.setState({ status: 'signedOut', accessToken: null, user: null });
      throw error;
    }
    return send();
  }
}
