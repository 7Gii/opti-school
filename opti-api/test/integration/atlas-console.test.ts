import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { env } from '../../src/config/env.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic } from '../../src/db/tenant.js';
import { ensureTestPlatformUser } from '../../src/modules/atlas-auth/atlas-auth.service.js';

// The e-mails are caught instead of sent; one address makes the mailer fail on purpose.
const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    if (mail.to.startsWith('bounce@')) return Promise.reject(new Error('mailer down'));
    outbox.push(mail);
    return Promise.resolve();
  },
}));

const PASSWORD = 'a-long-enough-password';
let server: Server;
let base: string;
let operator: string;

interface Reply {
  status: number;
  body: Record<string, unknown>;
  headers: Headers;
}

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    headers: response.headers,
  };
}

const lastMail = (template: string): Mail => {
  const mail = outbox.findLast((item) => item.template === template);
  if (!mail) throw new Error(`No e-mail ${template}`);
  return mail;
};

const registration = (code: string, email: string): Record<string, string> => ({
  schoolName: `School ${code}`,
  code,
  countryCode: 'GN',
  firstName: 'Mariama',
  lastName: 'Director',
  email,
  password: PASSWORD,
});

async function openFromAtlas(code: string, email: string): Promise<Reply> {
  return call('POST', '/atlas/schools', {
    token: operator,
    body: {
      code,
      name: `School ${code}`,
      countryCode: 'GN',
      enabledModules: ['CANTEEN'],
      director: { firstName: 'Fatou', lastName: 'Director', email },
    },
  });
}

/** The invited director sets a password from the link, then signs in. */
async function directorToken(email: string): Promise<string> {
  const token = /token=([\w-]+)/.exec(lastMail('SCHOOL_INVITATION').text)?.[1];
  const set = await call('POST', '/auth/set-password', { body: { token, password: PASSWORD } });
  expect(set.status).toBe(204);
  return sessionOf(email);
}

async function sessionOf(email: string): Promise<string> {
  const first = await call('POST', '/auth/login', {
    body: { identifier: email, password: PASSWORD },
  });
  if (first.body.next !== 'MFA') return first.body.accessToken as string;
  const code = /(\d{6})/.exec(lastMail('SCHOOL_MFA_CODE').text)?.[1];
  const session = await call('POST', '/auth/mfa/verify', {
    body: { challengeId: first.body.challengeId, code },
  });
  return session.body.accessToken as string;
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await ensureTestPlatformUser();
  const user = await withPublic((db) =>
    db.query<{ platform_user_id: string }>(
      "SELECT platform_user_id FROM platform_users WHERE email = 'atlas@opti.test'",
    ),
  );
  operator = await signAccessToken({
    kind: 'PLATFORM_USER',
    userId: user.rows[0]?.platform_user_id ?? '',
    schoolId: null,
  });
});

beforeEach(async () => {
  await redis().flushdb();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('Atlas console (TP-15)', () => {
  it('refuses a school token and an anonymous call on every console route', async () => {
    expect((await call('GET', '/atlas/schools')).status).toBe(401);
    const school = await signAccessToken({
      kind: 'SCHOOL_USER',
      userId: '11111111-1111-4111-8111-111111111111',
      schoolId: '22222222-2222-4222-8222-222222222222',
    });
    for (const path of ['/atlas/schools', '/atlas/modules', '/atlas/themes', '/atlas/countries'])
      expect((await call('GET', path, { token: school })).status).toBe(403);
  });

  it('opens a school with its invited director, who signs in and sees the modules', async () => {
    const created = await openFromAtlas('ATLASONE', 'head@atlasone.example.org');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      code: 'ATLASONE',
      status: 'ACTIVE',
      registeredVia: 'ATLAS',
      currencyCode: 'GNF',
      timezone: 'Africa/Conakry',
      messageCredit: { balance: 0 },
    });
    expect(created.body.enabledModules).toContain('CANTEEN');
    expect((created.body.usage as { accounts: number }).accounts).toBe(1);

    const taken = await openFromAtlas('ATLASONE', 'other@atlasone.example.org');
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('SCHOOL_CODE_TAKEN');

    const token = await directorToken('head@atlasone.example.org');
    const me = await call('GET', '/me', { token });
    expect(me.status).toBe(200);
    expect((me.body.school as { enabledModules: string[] }).enabledModules).toContain('CANTEEN');

    const audit = await withPublic((db) =>
      db.query<{ actor_kind: string }>(
        `SELECT actor_kind FROM platform_audit_logs WHERE school_id = $1 AND action = 'CREATE'`,
        [created.body.schoolId],
      ),
    );
    expect(audit.rows[0]?.actor_kind).toBe('PLATFORM_USER');
  });

  it('switches a module off and on; a core module stays on; an unknown one is refused', async () => {
    const created = await openFromAtlas('ATLASMOD', 'head@atlasmod.example.org');
    const schoolId = created.body.schoolId as string;
    const modules = (await call('GET', '/atlas/modules', { token: operator })).body.items as {
      code: string;
      isCore: boolean;
    }[];
    const core = modules.filter((item) => item.isCore).map((item) => item.code);
    expect(core.length).toBeGreaterThan(0);

    const off = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { enabledModules: [] },
    });
    expect(off.status).toBe(200);
    expect(off.body.enabledModules).toEqual(core);

    const unknown = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { enabledModules: ['NOT_A_MODULE'] },
    });
    expect(unknown.body.code).toBe('MODULE_UNKNOWN');

    const on = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { enabledModules: ['TRANSPORT'] },
    });
    expect(on.body.enabledModules).toEqual(expect.arrayContaining([...core, 'TRANSPORT']));
    const logged = await withPublic((db) =>
      db.query(
        `SELECT 1 FROM platform_audit_logs WHERE school_id = $1 AND action = 'CONFIG_PUBLISH'`,
        [schoolId],
      ),
    );
    expect(logged.rowCount).toBe(2);
  });

  it('suspends a school with a reason: sessions and sign-in refused, then reopened', async () => {
    const email = 'head@atlassus.example.org';
    const created = await openFromAtlas('ATLASSUS', email);
    const schoolId = created.body.schoolId as string;
    const token = await directorToken(email);

    const noReason = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { status: 'SUSPENDED' },
    });
    expect(noReason.body.code).toBe('REASON_REQUIRED');

    const suspended = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { status: 'SUSPENDED', reason: 'Unpaid subscription' },
    });
    expect(suspended.body.status).toBe('SUSPENDED');
    expect((await call('GET', '/me', { token })).body.code).toBe('SCHOOL_SUSPENDED');
    const login = await call('POST', '/auth/login', {
      body: { identifier: email, password: PASSWORD },
    });
    expect(login.body.code).toBe('INVALID_CREDENTIALS');

    const reopened = await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { status: 'ACTIVE', reason: 'Paid' },
    });
    expect(reopened.body.status).toBe('ACTIVE');
    expect((await call('GET', '/me', { token })).status).toBe(200);
    const trail = await withPublic((db) =>
      db.query<{ reason: string }>(
        `SELECT reason FROM platform_audit_logs
          WHERE school_id = $1 AND action = 'STATUS_CHANGE' AND reason IS NOT NULL
          ORDER BY created_at`,
        [schoolId],
      ),
    );
    expect(trail.rows.map((row) => row.reason)).toEqual(['Unpaid subscription', 'Paid']);
  });

  it('withdraws a theme from the catalogue, never the default one', async () => {
    const kept = await call('PATCH', '/atlas/themes/encre', {
      token: operator,
      body: { isActive: false },
    });
    expect(kept.body.code).toBe('THEME_DEFAULT_REQUIRED');
    const withdrawn = await call('PATCH', '/atlas/themes/ardoise', {
      token: operator,
      body: { isActive: false },
    });
    const items = withdrawn.body.items as { code: string; isActive: boolean }[];
    expect(items.find((item) => item.code === 'ardoise')?.isActive).toBe(false);
    const offered = (await call('GET', '/themes')).body.items as { code: string }[];
    expect(offered.map((item) => item.code)).not.toContain('ardoise');
    await call('PATCH', '/atlas/themes/ardoise', { token: operator, body: { isActive: true } });
    expect(
      (await call('PATCH', '/atlas/themes/nothere', { token: operator, body: { isActive: true } }))
        .status,
    ).toBe(404);
  });
});

describe('Self-registration (TP-16)', () => {
  it('opens the school ACTIVE with its director, who signs in with the chosen password', async () => {
    const email = 'head@regone.example.org';
    expect((await call('GET', '/auth/register/code-available?code=regone')).body.available).toBe(
      true,
    );
    const created = await call('POST', '/auth/register', {
      body: registration('REGONE', email),
      headers: { 'idempotency-key': 'key-of-the-first-registration' },
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ code: 'REGONE', welcomeMailSent: true });
    expect(lastMail('SCHOOL_WELCOME').to).toBe(email);
    expect(lastMail('SCHOOL_WELCOME').text).not.toContain(PASSWORD);
    expect((await call('GET', '/auth/register/code-available?code=REGONE')).body.available).toBe(
      false,
    );

    // A double click replays the first answer instead of failing on the taken code.
    const replayed = await call('POST', '/auth/register', {
      body: registration('REGONE', email),
      headers: { 'idempotency-key': 'key-of-the-first-registration' },
    });
    expect(replayed.status).toBe(201);
    expect(replayed.body.schoolId).toBe(created.body.schoolId);

    const details = await call('GET', `/atlas/schools/${created.body.schoolId as string}`, {
      token: operator,
    });
    expect(details.body).toMatchObject({ status: 'ACTIVE', registeredVia: 'SELF_REGISTRATION' });

    const me = await call('GET', '/me', { token: await sessionOf(email) });
    expect(me.body.roles).toEqual(['DIRECTOR']);
  });

  it('says when the welcome e-mail did not leave; the school is open all the same', async () => {
    const created = await call('POST', '/auth/register', {
      body: registration('REGMAIL', 'bounce@regmail.example.org'),
    });
    expect(created.status).toBe(201);
    expect(created.body.welcomeMailSent).toBe(false);
  });

  it('refuses a taken code, a closed country and a weak password', async () => {
    const taken = await call('POST', '/auth/register', {
      body: registration('REGONE', 'second@regone.example.org'),
    });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('SCHOOL_CODE_TAKEN');
    const closed = await call('POST', '/auth/register', {
      // Every country of the catalogue is open (04/12/2026): only one outside it is refused.
      body: { ...registration('REGCLOSED', 'head@regclosed.example.org'), countryCode: 'FR' },
    });
    expect(closed.body.code).toBe('COUNTRY_NOT_OPEN');
    const weak = await call('POST', '/auth/register', {
      body: { ...registration('REGWEAK', 'head@regweak.example.org'), password: 'short' },
    });
    expect(weak.status).toBe(400);
    for (const code of ['REGCLOSED', 'REGWEAK'])
      expect((await call('GET', `/auth/register/code-available?code=${code}`)).body.available).toBe(
        true,
      );
  });

  it('limits the attempts to 5 per 15 minutes', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reply = await call('POST', '/auth/register', {
        body: registration('REGONE', 'limited@regone.example.org'),
      });
      expect(reply.body.code).toBe('SCHOOL_CODE_TAKEN');
    }
    const blocked = await call('POST', '/auth/register', {
      body: registration('REGONE', 'limited@regone.example.org'),
    });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('is closed when the flag is off, and announces it', async () => {
    const config = env() as { SELF_REGISTRATION_ENABLED: boolean };
    config.SELF_REGISTRATION_ENABLED = false;
    try {
      const reply = await call('POST', '/auth/register', {
        body: registration('REGOFF', 'head@regoff.example.org'),
      });
      expect(reply.status).toBe(403);
      expect(reply.body.code).toBe('REGISTRATION_CLOSED');
      expect((await call('GET', '/auth/register/code-available?code=REGOFF')).status).toBe(403);
      const info = await call('GET', '/app-info');
      expect(info.body.selfRegistration).toMatchObject({ enabled: false });
    } finally {
      config.SELF_REGISTRATION_ENABLED = true;
    }
    const info = await call('GET', '/app-info');
    expect(info.body.selfRegistration).toEqual({
      enabled: true,
      countries: ['GN', 'BJ', 'BF', 'CI', 'ML', 'NE', 'SN', 'TG'].map((code) => ({
        code,
        currencyCode: code === 'GN' ? 'GNF' : 'XOF',
      })),
    });
  });
});

describe('Atlas dashboard (TP-17)', () => {
  it('lists the schools with status, origin and last activity; search and filter', async () => {
    const all = await call('GET', '/atlas/schools', { token: operator });
    const schools = all.body.schools as {
      code: string;
      status: string;
      lastActivityAt: string | null;
      registeredVia: string;
    }[];
    expect(schools.map((item) => item.code)).toEqual(
      expect.arrayContaining(['ATLASONE', 'ATLASMOD', 'ATLASSUS', 'REGONE', 'REGMAIL']),
    );
    expect(schools.find((item) => item.code === 'REGONE')?.lastActivityAt).not.toBeNull();
    expect(schools.find((item) => item.code === 'REGMAIL')?.lastActivityAt).toBeNull();
    // Other files share the database and may have suspended their schools (messaging.test.ts):
    // the count is checked against the active schools of the list, whatever ran before.
    expect((all.body.counts as { ACTIVE: number }).ACTIVE).toBe(
      schools.filter((item) => item.status === 'ACTIVE').length,
    );

    const found = await call('GET', '/atlas/schools?search=regm', { token: operator });
    expect((found.body.schools as { code: string }[]).map((item) => item.code)).toEqual([
      'REGMAIL',
    ]);
    // The filter keeps exactly the suspended schools of the full list, whatever the other files
    // suspended before this one; ATLASSUS was reopened above, so it is not among them.
    const suspended = await call('GET', '/atlas/schools?status=SUSPENDED', { token: operator });
    const suspendedCodes = (suspended.body.schools as { code: string }[]).map((item) => item.code);
    expect(suspendedCodes).toEqual(
      schools.filter((item) => item.status === 'SUSPENDED').map((item) => item.code),
    );
    expect(suspendedCodes).not.toContain('ATLASSUS');
    // The percent sign is a character to look for, never a wildcard.
    const literal = await call('GET', '/atlas/schools?search=%25', { token: operator });
    expect(literal.body.schools).toEqual([]);
  });

  it('shows the message credit and the storage of a school', async () => {
    const list = await call('GET', '/atlas/schools?search=ATLASONE', { token: operator });
    const schoolId = (list.body.schools as { schoolId: string }[])[0]?.schoolId ?? '';
    await withPublic((db) =>
      db.query(
        `INSERT INTO message_credit_ledger (school_id, entry_type, amount, currency_code, reference, created_by, updated_by)
         VALUES ($1, 'PURCHASE', 50000, 'GNF', 'TEST-1', $2, $2), ($1, 'SEND', -1200, 'GNF', 'TEST-2', $2, $2)`,
        [schoolId, '00000000-0000-0000-0000-000000000000'],
      ),
    );
    const details = await call('GET', `/atlas/schools/${schoolId}`, { token: operator });
    expect(details.body.messageCredit).toEqual({ balance: 48800, currencyCode: 'GNF' });
    expect(details.body.usage).toMatchObject({ accounts: 1, fileCount: 0, usedBytes: 0 });
    expect((details.body.usage as { migrations: number }).migrations).toBeGreaterThan(0);
    expect(
      (
        await call('GET', '/atlas/schools/33333333-3333-4333-8333-333333333333', {
          token: operator,
        })
      ).status,
    ).toBe(404);
  });
});
