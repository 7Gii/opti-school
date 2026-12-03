import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic } from '../../src/db/tenant.js';
import {
  ensureTestPlatformUser,
  invitePlatformUser,
} from '../../src/modules/atlas-auth/atlas-auth.service.js';

// The e-mails are caught instead of sent: the tests read the code and the link in them.
const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    outbox.push(mail);
    return Promise.resolve();
  },
}));

const EMAIL = 'operator@example.org';
const PASSWORD = 'a-long-enough-password';
let server: Server;
let base: string;

interface Reply {
  status: number;
  body: Record<string, unknown>;
  headers: Headers;
  cookie: string | null;
}

async function call(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; token?: string; cookie?: string | null } = {},
): Promise<Reply> {
  const response = await fetch(`${base}/api/v1/atlas${path}`, {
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
    headers: response.headers,
    cookie: setCookie ? (setCookie.split(';')[0] ?? null) : null,
  };
}

const lastMail = (template: string): Mail => {
  const mail = outbox.findLast((item) => item.template === template);
  if (!mail) throw new Error(`No e-mail ${template}`);
  return mail;
};

async function signIn(): Promise<Reply> {
  const first = await call('POST', '/auth/login', { body: { email: EMAIL, password: PASSWORD } });
  const code = /(\d{6})/.exec(lastMail('ATLAS_MFA_CODE').text)?.[1];
  return call('POST', '/auth/mfa/verify', { body: { challengeId: first.body.challengeId, code } });
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await invitePlatformUser(
    { email: EMAIL, firstName: 'Ada', lastName: 'Operator' },
    { correlationId: 'test-invite' },
  );
  const token = /token=([\w-]+)/.exec(lastMail('ATLAS_INVITATION').text)?.[1];
  const accepted = await call('POST', '/auth/invitation/accept', {
    body: { token, password: PASSWORD },
  });
  expect(accepted.status).toBe(204);
  const replayed = await call('POST', '/auth/invitation/accept', {
    body: { token, password: PASSWORD },
  });
  expect(replayed.body.code).toBe('LINK_INVALID');
});

beforeEach(async () => {
  // Every test starts with an empty limiter and no session.
  await redis().flushdb();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('Atlas sign-in (TP-07)', () => {
  it('asks for the e-mail code after the password, then opens the session', async () => {
    const first = await call('POST', '/auth/login', { body: { email: EMAIL, password: PASSWORD } });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ mfaRequired: true });
    expect(first.body.accessToken).toBeUndefined();
    expect(first.cookie).toBeNull();

    const code = /(\d{6})/.exec(lastMail('ATLAS_MFA_CODE').text)?.[1] ?? '';
    const wrong = await call('POST', '/auth/mfa/verify', {
      body: { challengeId: first.body.challengeId, code: code === '000000' ? '000001' : '000000' },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('MFA_CODE_INVALID');

    const session = await call('POST', '/auth/mfa/verify', {
      body: { challengeId: first.body.challengeId, code },
    });
    expect(session.status).toBe(200);
    expect(session.body.user).toMatchObject({ email: EMAIL, role: 'PLATFORM_OPERATOR' });
    expect(session.body.refreshToken).toBeUndefined();
    const setCookie = session.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/api/v1/atlas/auth');

    // The code works once.
    const again = await call('POST', '/auth/mfa/verify', {
      body: { challengeId: first.body.challengeId, code },
    });
    expect(again.status).toBe(401);

    const me = await call('GET', '/me', { token: session.body.accessToken as string });
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ firstName: 'Ada' });
  });

  it('answers the same for an unknown e-mail and a wrong password', async () => {
    const unknown = await call('POST', '/auth/login', {
      body: { email: 'nobody@example.org', password: PASSWORD },
    });
    const wrong = await call('POST', '/auth/login', {
      body: { email: EMAIL, password: 'not-the-password' },
    });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses the token of a school account, and no token at all', async () => {
    const schoolToken = await signAccessToken({
      kind: 'SCHOOL_USER',
      userId: '11111111-1111-4111-8111-111111111111',
      schoolId: '22222222-2222-4222-8222-222222222222',
    });
    expect((await call('GET', '/me', { token: schoolToken })).status).toBe(403);
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', { token: 'not-a-token' })).status).toBe(401);
  });

  it('renews the session once per refresh token and ends it at sign-out', async () => {
    const session = await signIn();
    const renewed = await call('POST', '/auth/refresh', { cookie: session.cookie });
    expect(renewed.status).toBe(200);
    expect(renewed.body.accessToken).toBeTypeOf('string');
    expect(renewed.cookie).not.toBe(session.cookie);

    const replayed = await call('POST', '/auth/refresh', { cookie: session.cookie });
    expect(replayed.status).toBe(401);

    expect((await call('POST', '/auth/logout', { cookie: renewed.cookie })).status).toBe(204);
    expect((await call('POST', '/auth/refresh', { cookie: renewed.cookie })).status).toBe(401);
    expect((await call('POST', '/auth/refresh')).status).toBe(401);
  });

  it('audits the sign-ins and the refusals without the e-mail', async () => {
    await signIn();
    await call('POST', '/auth/login', { body: { email: EMAIL, password: 'not-the-password' } });
    const logs = await withPublic((db) =>
      db.query<{ action: string; outcome: string; description: string }>(
        `SELECT action, outcome, description FROM platform_audit_logs
          WHERE action IN ('LOGIN', 'LOGIN_FAILED') ORDER BY occurred_at DESC LIMIT 2`,
      ),
    );
    expect(logs.rows.map((row) => `${row.action}:${row.outcome}`).sort()).toEqual([
      'LOGIN:SUCCESS',
      'LOGIN_FAILED:DENIED',
    ]);
    expect(logs.rows.every((row) => !row.description.includes('@'))).toBe(true);
  });

  it('lets a test account in without password or code, and only a test account', async () => {
    await ensureTestPlatformUser();
    const accounts = await call('GET', '/auth/test-accounts');
    expect(accounts.body.items).toEqual([expect.objectContaining({ email: 'atlas@opti.test' })]);
    const session = await call('POST', '/auth/test-login', { body: { email: 'atlas@opti.test' } });
    expect(session.status).toBe(200);
    expect((await call('POST', '/auth/test-login', { body: { email: EMAIL } })).status).toBe(404);
  });
});

describe('limiter (TP-08)', () => {
  it('refuses the sixth attempt in 15 minutes with Retry-After', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const reply = await call('POST', '/auth/login', {
        body: { email: EMAIL, password: 'not-the-password' },
      });
      expect(reply.status).toBe(401);
    }
    const blocked = await call('POST', '/auth/login', {
      body: { email: EMAIL, password: PASSWORD },
    });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(900);
  });
});
