import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import {
  forgetSchool,
  loadSchool,
  type SchoolContext,
} from '../../src/common/auth/school-context.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic, withTenant } from '../../src/db/tenant.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser, sendInvitation } from '../../src/modules/users/user.service.js';

const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    outbox.push(mail);
    return Promise.resolve();
  },
}));

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };
const PASSWORD = 'a-long-enough-password';
const DIRECTOR = 'director@north.example.org';
const SHARED_EMAIL = 'shared@example.org';
const SHARED_PHONE = '+224620000042';
let server: Server;
let base: string;
let north: SchoolContext;
let south: SchoolContext;

interface Reply {
  status: number;
  body: Record<string, unknown>;
  cookie: string | null;
}

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { body?: unknown; token?: string; cookie?: string | null } = {},
): Promise<Reply> {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  const setCookie = response.headers.get('set-cookie');
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    cookie: setCookie ? (setCookie.split(';')[0] ?? null) : null,
  };
}

const lastMail = (template: string): Mail => {
  const mail = outbox.findLast((item) => item.template === template);
  if (!mail) throw new Error(`No e-mail ${template}`);
  return mail;
};
const tokenIn = (mail: Mail): string => /token=([\w-]+)/.exec(mail.text)?.[1] ?? '';

async function open(
  schoolCode: string,
  modules: string[],
  countryCode = 'GN',
): Promise<SchoolContext> {
  const school = await provisionSchool(
    {
      code: schoolCode,
      name: `School ${schoolCode}`,
      countryCode,
      registeredVia: 'SEED',
      enabledModules: modules,
    },
    system,
  );
  const context = await loadSchool(school.schoolId);
  if (!context) throw new Error('School not loaded');
  return context;
}

/** Creates an invited account, then sets its password through the link it received. */
async function join(
  school: SchoolContext,
  input: { email: string; phone?: string; roles: Parameters<typeof createUser>[1]['roles'] },
): Promise<string> {
  const user = await createUser(
    school,
    { firstName: 'Test', lastName: input.roles[0] ?? 'User', ...input },
    { ...system, status: 'INVITED' },
  );
  await sendInvitation(school, user);
  const accepted = await call('POST', '/auth/set-password', {
    body: { token: tokenIn(lastMail('SCHOOL_INVITATION')), password: PASSWORD },
  });
  expect(accepted.status).toBe(204);
  return user.userId;
}

/** Signs in and returns the access token, going through the e-mail code when it is asked. */
async function signIn(email: string, schoolId?: string): Promise<Reply> {
  let step = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  if (step.body.next === 'CHOOSE_SCHOOL')
    step = await call('POST', '/auth/choose-school', {
      body: { selectionToken: step.body.selectionToken, schoolId },
    });
  if (step.body.next === 'MFA') {
    const code = /(\d{6})/.exec(lastMail('SCHOOL_MFA_CODE').text)?.[1];
    step = await call('POST', '/auth/mfa/verify', {
      body: { challengeId: step.body.challengeId, code },
    });
  }
  return step;
}

let directorId: string;
let accountantId: string;

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // NORTH has the staff module; SOUTH keeps the core modules only.
  north = await open('north', ['STAFF']);
  south = await open('south', []);
  directorId = await join(north, { email: DIRECTOR, roles: ['DIRECTOR'] });
  accountantId = await join(north, {
    email: SHARED_EMAIL,
    phone: SHARED_PHONE,
    roles: ['ACCOUNTANT'],
  });
  await join(north, { email: 'teacher@north.example.org', roles: ['TEACHER'] });
  await join(south, { email: SHARED_EMAIL, phone: SHARED_PHONE, roles: ['TEACHER'] });
  await join(south, { email: 'director@south.example.org', roles: ['DIRECTOR'] });
});

beforeEach(async () => {
  await redis().flushdb();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('school sign-in (TP-09)', () => {
  it('invites by a link that works once and refuses a short password', async () => {
    const user = await createUser(
      north,
      { firstName: 'New', lastName: 'Staff', email: 'new@north.example.org', roles: ['DRIVER'] },
      { ...system, status: 'INVITED' },
    );
    await sendInvitation(north, user);
    const token = tokenIn(lastMail('SCHOOL_INVITATION'));

    const before = await call('POST', '/auth/login', {
      body: { email: 'new@north.example.org', password: PASSWORD },
    });
    expect(before.body.code).toBe('INVALID_CREDENTIALS');

    const short = await call('POST', '/auth/set-password', { body: { token, password: 'short' } });
    expect(short.body.code).toBe('PASSWORD_POLICY');
    expect(
      (await call('POST', '/auth/set-password', { body: { token, password: PASSWORD } })).status,
    ).toBe(204);
    const again = await call('POST', '/auth/set-password', { body: { token, password: PASSWORD } });
    expect(again.body.code).toBe('LINK_INVALID');

    const session = await signIn('new@north.example.org');
    expect(session.body.next).toBe('SESSION');
  });

  it('signs in by e-mail, with the code for a director', async () => {
    const first = await call('POST', '/auth/login', {
      body: { email: DIRECTOR.toUpperCase(), password: PASSWORD },
    });
    expect(first.body.next).toBe('MFA');
    expect(first.cookie).toBeNull();

    const director = await signIn(DIRECTOR);
    expect(director.body.next).toBe('SESSION');
    expect(director.body.refreshToken).toBeUndefined();
    expect(director.cookie).toMatch(/^opti_refresh=/);

    const me = await call('GET', '/me', { token: director.body.accessToken as string });
    expect(me.body).toMatchObject({ roles: ['DIRECTOR'], school: { code: 'north' } });
  });

  it('answers the same for an unknown identifier and a wrong password', async () => {
    const unknown = await call('POST', '/auth/login', {
      body: { email: 'nobody@north.example.org', password: PASSWORD },
    });
    const wrong = await call('POST', '/auth/login', {
      body: { email: DIRECTOR, password: 'not-the-password' },
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('sends a reset link of one use without saying whether the identifier exists', async () => {
    const known = await call('POST', '/auth/forgot-password', { body: { email: DIRECTOR } });
    const unknown = await call('POST', '/auth/forgot-password', {
      body: { email: 'nobody@example.org' },
    });
    expect(known.status).toBe(204);
    expect(unknown.status).toBe(204);

    const session = await signIn(DIRECTOR);
    const token = tokenIn(lastMail('SCHOOL_PASSWORD_RESET'));
    expect(
      (await call('POST', '/auth/set-password', { body: { token, password: PASSWORD } })).status,
    ).toBe(204);
    // A new password ends every session of the account.
    expect((await call('POST', '/auth/refresh', { cookie: session.cookie })).status).toBe(401);
  });

  it('renews and ends a session through the refresh cookie', async () => {
    const session = await signIn('teacher@north.example.org');
    const renewed = await call('POST', '/auth/refresh', { cookie: session.cookie });
    expect(renewed.body.accessToken).toBeTypeOf('string');
    expect((await call('POST', '/auth/refresh', { cookie: session.cookie })).status).toBe(401);
    expect((await call('POST', '/auth/logout', { cookie: renewed.cookie })).status).toBe(204);
    expect((await call('POST', '/auth/refresh', { cookie: renewed.cookie })).status).toBe(401);
  });
});

describe('sign-in by e-mail only (04/12/2026)', () => {
  it('refuses a phone number at sign-in and for a forgotten password', async () => {
    const login = await call('POST', '/auth/login', {
      body: { email: SHARED_PHONE, password: PASSWORD },
    });
    expect(login.status).toBe(400);
    expect(login.body.code).toBe('VALIDATION_FAILED');
    const reset = await call('POST', '/auth/forgot-password', { body: { email: SHARED_PHONE } });
    expect(reset.status).toBe(400);
  });

  it('requires an e-mail for every account', async () => {
    const director = await signIn(DIRECTOR);
    const invite = await call('POST', '/users', {
      token: director.body.accessToken as string,
      body: { firstName: 'No', lastName: 'Mail', phone: '+224620000099', roles: ['TEACHER'] },
    });
    expect(invite.status).toBe(400);
    expect(invite.body.code).toBe('VALIDATION_FAILED');
  });

  it('keeps the phone as a contact, under the calling code of the school, never in the directory', async () => {
    const dakar = await open('dakar', [], 'SN');
    expect(dakar).toMatchObject({ countryCode: 'SN', callingCode: '221' });
    const userId = await join(dakar, {
      email: 'teacher@dakar.example.org',
      phone: '77 123 45 67',
      roles: ['TEACHER'],
    });
    const stored = await withTenant(dakar, (db) =>
      db.query<{ phone_e164: string }>('SELECT phone_e164 FROM users WHERE user_id = $1', [userId]),
    );
    expect(stored.rows).toEqual([{ phone_e164: '+221771234567' }]);
    const entries = await withPublic((db) =>
      db.query('SELECT 1 FROM login_directory WHERE user_id = $1', [userId]),
    );
    expect(entries.rowCount).toBe(1);
    const signedIn = await signIn('teacher@dakar.example.org');
    expect(signedIn.body.accessToken).toBeTypeOf('string');
  });
});

describe('one account, two schools (TP-10)', () => {
  it('asks which school, then shows the data of that school only', async () => {
    const step = await call('POST', '/auth/login', {
      body: { email: SHARED_EMAIL, password: PASSWORD },
    });
    expect(step.body.next).toBe('CHOOSE_SCHOOL');
    expect((step.body.schools as { code: string }[]).map((school) => school.code)).toEqual([
      'north',
      'south',
    ]);

    const inSouth = await signIn(SHARED_EMAIL, south.schoolId);
    const me = await call('GET', '/me', { token: inSouth.body.accessToken as string });
    expect(me.body).toMatchObject({ school: { code: 'south' }, roles: ['TEACHER'] });

    const director = await signIn('director@south.example.org');
    const users = await call('GET', '/users', { token: director.body.accessToken as string });
    const emails = (users.body.items as { email: string | null }[]).map((user) => user.email);
    expect(emails).toContain('director@south.example.org');
    expect(emails).not.toContain(DIRECTOR);
  });

  it('signs in to the school of the link without asking which one (05/12/2026)', async () => {
    const step = await call('POST', '/auth/login', {
      body: { email: SHARED_EMAIL, password: PASSWORD, schoolCode: 'SOUTH' },
    });
    expect(step.body.next).toBe('SESSION');
    const me = await call('GET', '/me', { token: step.body.accessToken as string });
    expect(me.body).toMatchObject({ school: { code: 'south' } });

    // An account of another school is refused like a wrong password.
    const elsewhere = await call('POST', '/auth/login', {
      body: { email: 'director@south.example.org', password: PASSWORD, schoolCode: 'north' },
    });
    expect(elsewhere.status).toBe(401);
    expect(elsewhere.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('gives the name of an open school only, for its sign-in page', async () => {
    const found = await call('GET', '/auth/schools/North');
    expect(found.status).toBe(200);
    expect(found.body).toEqual({ code: 'north', name: 'School north' });
    expect((await call('GET', '/auth/schools/nowhere')).status).toBe(404);
    expect((await call('GET', '/auth/schools/1bad')).status).toBe(404);
  });

  it('points the e-mails at the sign-in of the school, with the code spaced out', async () => {
    // The last invitation may come from any school of this file: its own code is in its link.
    const invitation = lastMail('SCHOOL_INVITATION');
    const [schoolLine] = invitation.text.split('\n');
    expect(invitation.text).toContain(`/ecole/${schoolLine?.replace('School ', '') ?? ''}`);
    expect(invitation.html).toContain('Créer mon mot de passe');
    await call('POST', '/auth/login', { body: { email: DIRECTOR, password: PASSWORD } });
    const mfa = lastMail('SCHOOL_MFA_CODE');
    const code = /(\d{6})/.exec(mfa.text)?.[1] ?? '';
    expect(mfa.html).toContain(`${code.slice(0, 3)} ${code.slice(3)}`);
  });

  it('refuses a school the password did not open', async () => {
    const step = await call('POST', '/auth/login', {
      body: { email: SHARED_EMAIL, password: PASSWORD },
    });
    const other = await call('POST', '/auth/choose-school', {
      body: { selectionToken: step.body.selectionToken, schoolId: crypto.randomUUID() },
    });
    expect(other.status).toBe(401);
  });
});

describe('refusal by default (TP-11)', () => {
  it('refuses a role without the permission and an Atlas token', async () => {
    const teacher = await signIn('teacher@north.example.org');
    const token = teacher.body.accessToken as string;
    expect((await call('GET', '/users', { token })).body.code).toBe('FORBIDDEN');
    const invite = await call('POST', '/users', {
      token,
      body: { firstName: 'X', lastName: 'Y', email: 'x@north.example.org', roles: ['DIRECTOR'] },
    });
    expect(invite.status).toBe(403);

    const atlas = await signAccessToken({
      kind: 'PLATFORM_USER',
      userId: crypto.randomUUID(),
      schoolId: null,
    });
    expect((await call('GET', '/me', { token: atlas })).status).toBe(403);
    expect((await call('GET', '/me')).status).toBe(401);
  });

  it('does not announce or allow a module the school has not switched on', async () => {
    const southDirector = await signIn('director@south.example.org');
    const me = await call('GET', '/me', { token: southDirector.body.accessToken as string });
    const permissions = me.body.permissions as string[];
    expect(permissions).toContain('STUDENT_MANAGE');
    expect(permissions).not.toContain('STAFF_MANAGE');

    const northDirector = await signIn(DIRECTOR);
    const northMe = await call('GET', '/me', { token: northDirector.body.accessToken as string });
    expect(northMe.body.permissions).toContain('STAFF_MANAGE');
  });

  it('closes a suspended school to its sessions and to new sign-ins', async () => {
    const session = await signIn('teacher@north.example.org');
    const token = session.body.accessToken as string;
    await withPublic((db) =>
      db.query("UPDATE schools SET status = 'SUSPENDED' WHERE school_id = $1", [north.schoolId]),
    );
    await forgetSchool(north.schoolId);
    try {
      expect((await call('GET', '/me', { token })).body.code).toBe('SCHOOL_SUSPENDED');
      const login = await call('POST', '/auth/login', {
        body: { email: 'teacher@north.example.org', password: PASSWORD },
      });
      expect(login.body.code).toBe('INVALID_CREDENTIALS');
      expect((await call('POST', '/auth/refresh', { cookie: session.cookie })).status).toBe(401);
    } finally {
      await withPublic((db) =>
        db.query("UPDATE schools SET status = 'ACTIVE' WHERE school_id = $1", [north.schoolId]),
      );
      await forgetSchool(north.schoolId);
    }
  });
});

describe('mandates (TP-12)', () => {
  const day = (offset: number): string =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  it('lends the permissions of a module during its period only, and never to oneself', async () => {
    const director = (await signIn(DIRECTOR)).body.accessToken as string;
    const accountant = (await signIn(SHARED_EMAIL, north.schoolId)).body.accessToken as string;
    const permissions = async (): Promise<string[]> =>
      (await call('GET', '/me', { token: accountant })).body.permissions as string[];

    expect(await permissions()).not.toContain('STAFF_READ');

    const self = await call('POST', '/mandates', {
      token: director,
      body: { userId: directorId, moduleCode: 'STAFF', level: 'MANAGE', startsOn: day(0) },
    });
    expect(self.body.code).toBe('MANDATE_SELF');
    const byAccountant = await call('POST', '/mandates', {
      token: accountant,
      body: { userId: directorId, moduleCode: 'STAFF', level: 'READ', startsOn: day(0) },
    });
    expect(byAccountant.body.code).toBe('FORBIDDEN');
    const notMandatable = await call('POST', '/mandates', {
      token: director,
      body: { userId: accountantId, moduleCode: 'PAYMENTS', level: 'READ', startsOn: day(0) },
    });
    expect(notMandatable.body.code).toBe('MODULE_NOT_MANDATABLE');

    const future = await call('POST', '/mandates', {
      token: director,
      body: {
        userId: accountantId,
        moduleCode: 'STAFF',
        level: 'MANAGE',
        startsOn: day(5),
        endsOn: day(9),
      },
    });
    expect(future.status).toBe(201);
    expect(await permissions()).not.toContain('STAFF_READ');

    const current = await call('POST', '/mandates', {
      token: director,
      body: {
        userId: accountantId,
        moduleCode: 'STAFF',
        level: 'READ',
        startsOn: day(-1),
        endsOn: day(3),
        reason: 'Leave of the HR officer',
      },
    });
    expect(current.status).toBe(201);
    expect(await permissions()).toContain('STAFF_READ');
    expect(await permissions()).not.toContain('HR_RULES_MANAGE');

    const revoked = await call('POST', `/mandates/${current.body.mandateId as string}/revoke`, {
      token: director,
      body: { reason: 'Back from leave' },
    });
    expect(revoked.body.status).toBe('REVOKED');
    expect(await permissions()).not.toContain('STAFF_READ');

    const logs = await withTenant(north, (db) =>
      db.query<{ description: string }>(
        `SELECT description FROM audit_logs WHERE action = 'PERMISSION_CHANGE' ORDER BY occurred_at`,
      ),
    );
    expect(logs.rows.map((row) => row.description)).toEqual([
      'Mandate STAFF MANAGE granted',
      'Mandate STAFF READ granted',
      'Mandate STAFF READ revoked',
    ]);
  });
});

describe('appearance on the account (US-45)', () => {
  it('keeps the theme and the mode of the account and refuses an unknown theme', async () => {
    const token = (await signIn('teacher@north.example.org')).body.accessToken as string;
    const saved = await call('PATCH', '/me', {
      token,
      body: { themeCode: 'gomme', displayMode: 'DARK' },
    });
    expect(saved.body.user).toMatchObject({ themeCode: 'gomme', displayMode: 'DARK' });
    const again = await call('GET', '/me', { token });
    expect(again.body.user).toMatchObject({ themeCode: 'gomme', displayMode: 'DARK' });
    const unknown = await call('PATCH', '/me', { token, body: { themeCode: 'fluo' } });
    expect(unknown.body.code).toBe('THEME_UNKNOWN');
  });
});
