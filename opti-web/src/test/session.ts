import { vi } from 'vitest';

import { type Me, useSession } from '../features/auth/session';

export const DIRECTOR: Me = {
  user: {
    userId: 'u-1',
    firstName: 'Awa',
    lastName: 'Demo',
    email: 'awa@example.org',
    phone: null,
    themeCode: null,
    displayMode: 'SYSTEM',
    menu: { order: [], hidden: [] },
  },
  school: {
    schoolId: 's-1',
    code: 'DEMO',
    name: 'École de démonstration',
    defaultTheme: 'encre',
    enabledModules: ['DASHBOARD', 'STUDENTS', 'FEES', 'PAYMENTS', 'RECOVERY'],
    allowedThemes: [],
    brandTokens: null,
    hasLogo: false,
    registrationNumberMode: 'GENERATED' as 'GENERATED' | 'FREE',
  },
  roles: ['DIRECTOR'],
  mandates: [],
  permissions: [
    'CLASS_READ',
    'STUDENT_READ',
    'FEE_READ',
    'PAYMENT_READ',
    'RECOVERY_READ',
    'USER_MANAGE',
    'USER_SELF_ROLES',
    'SCHOOL_SETTINGS_MANAGE',
  ],
};

/** GET /school for the DIRECTOR fixture: no brand colour, no logo, every theme offered. */
export const PROFILE = {
  displayName: DIRECTOR.school.name,
  defaultTheme: 'encre',
  allowedThemes: [] as string[],
  brandColor: null as string | null,
  brandTokens: null,
  hasLogo: false,
  registrationNumberMode: 'GENERATED' as 'GENERATED' | 'FREE',
};

/** Opens a session in memory, as after a sign-in. */
export function signedInAs(me: Me = DIRECTOR): void {
  useSession.setState({ status: 'signedIn', accessToken: 'test-token', me });
}

export function jsonReply(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export interface ApiCall {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

/** Stands in for the API: one answer per path under /api/v1, and the calls it received. */
export function mockApi(routes: Record<string, (call: ApiCall) => Response>): ApiCall[] {
  const calls: ApiCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const call: ApiCall = {
        method: init?.method ?? 'GET',
        path: new URL(url).pathname.replace('/api/v1', ''),
        query: Object.fromEntries(new URL(url).searchParams),
        // A file upload travels as FormData: its content is not read here.
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
      };
      calls.push(call);
      // The shell asks for the school years on every screen: none, unless the test says so.
      const route =
        routes[call.path] ??
        (call.path === '/years'
          ? () => jsonReply(200, { items: [] })
          : () => jsonReply(401, { code: 'UNAUTHENTICATED' }));
      return Promise.resolve(route(call));
    }),
  );
  return calls;
}
