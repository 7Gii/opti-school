import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { sha256 } from '../../src/common/auth/sessions.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic } from '../../src/db/tenant.js';
import { invitePlatformUser } from '../../src/modules/atlas-auth/atlas-auth.service.js';
import { ensureBootstrapOperator } from '../../src/modules/atlas-auth/bootstrap.service.js';
import { changeOperatorStatus } from '../../src/modules/atlas-auth/operators.service.js';

// The e-mails are caught instead of sent: the tests read the code and the link in them.
const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    outbox.push(mail);
    return Promise.resolve();
  },
}));

const PASSWORD = 'a-long-enough-password';
const FIRST = 'first@operators.example.org';
const SECOND = 'second@operators.example.org';
let server: Server;
let base: string;
let firstId = '';
let secondId = '';

interface Reply {
  status: number;
  body: Record<string, unknown>;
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
    cookie: setCookie ? (setCookie.split(';')[0] ?? null) : null,
  };
}

const mailsTo = (template: string, to: string): Mail[] =>
  outbox.filter((item) => item.template === template && item.to === to);
const lastMail = (template: string, to: string): Mail => {
  const mail = mailsTo(template, to).at(-1);
  if (!mail) throw new Error(`No e-mail ${template}`);
  return mail;
};
const tokenIn = (mail: Mail): string => /token=([\w-]+)/.exec(mail.text)?.[1] ?? '';

/** Password, then the e-mail code: the access token and the refresh cookie. */
async function signIn(
  email: string,
  password = PASSWORD,
): Promise<{ token: string; cookie: string }> {
  const first = await call('POST', '/auth/login', { body: { email, password } });
  expect(first.status).toBe(200);
  const code = /(\d{6})/.exec(lastMail('ATLAS_MFA_CODE', email).text)?.[1];
  const session = await call('POST', '/auth/mfa/verify', {
    body: { challengeId: first.body.challengeId, code },
  });
  expect(session.status).toBe(200);
  return { token: session.body.accessToken as string, cookie: session.cookie ?? '' };
}

async function activeOperator(email: string): Promise<string> {
  const profile = await invitePlatformUser(
    { email, firstName: 'Op', lastName: email.split('@')[0] ?? 'x' },
    { correlationId: 'test-operators' },
  );
  const accepted = await call('POST', '/auth/invitation/accept', {
    body: { token: tokenIn(lastMail('ATLAS_INVITATION', email)), password: PASSWORD },
  });
  expect(accepted.status).toBe(204);
  return profile.platformUserId;
}

/**
 * Runs `check` while the operators of the other test files cannot sign in, then gives them back:
 * the files run one after the other, so nothing else sees the platform meanwhile.
 */
async function withOnlyOperators(keep: string[], check: () => Promise<void>): Promise<void> {
  const others = await withPublic((db) =>
    db.query<{ platform_user_id: string }>(
      `UPDATE platform_users SET status = 'DISABLED'
        WHERE status = 'ACTIVE' AND NOT (platform_user_id = ANY($1::uuid[]))
        RETURNING platform_user_id`,
      [keep],
    ),
  );
  try {
    await check();
  } finally {
    await withPublic((db) =>
      db.query(
        `UPDATE platform_users SET status = 'ACTIVE' WHERE platform_user_id = ANY($1::uuid[])`,
        [others.rows.map((row) => row.platform_user_id)],
      ),
    );
  }
}

async function auditOf(entityId: string) {
  const logs = await withPublic((db) =>
    db.query<{
      action: string;
      actor_id: string;
      description: string;
      before_state: unknown;
      after_state: unknown;
    }>(
      `SELECT action, actor_id, description, before_state, after_state FROM platform_audit_logs
        WHERE entity = 'platform_users' AND entity_id = $1 ORDER BY occurred_at`,
      [entityId],
    ),
  );
  return logs.rows;
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  firstId = await activeOperator(FIRST);
  secondId = await activeOperator(SECOND);
});

beforeEach(async () => {
  // Every test starts with an empty limiter and no session.
  await redis().flushdb();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('operators of the Atlas console (TP-62)', () => {
  it('invites an operator from the console, who sets its own password from the link', async () => {
    const { token } = await signIn(FIRST);
    const email = 'third@operators.example.org';
    const invited = await call('POST', '/operators', {
      token,
      body: { email: email.toUpperCase(), firstName: 'Third', lastName: 'Operator' },
    });
    expect(invited.status).toBe(201);
    expect(invited.body).toMatchObject({ email, status: 'INVITED', lastLoginAt: null });
    const id = invited.body.platformUserId as string;

    const list = await call('GET', '/operators', { token });
    const items = list.body.items as { platformUserId: string; status: string }[];
    expect(items.find((item) => item.platformUserId === id)?.status).toBe('INVITED');
    expect(JSON.stringify(list.body)).not.toContain('passwordHash');

    const taken = await call('POST', '/operators', {
      token,
      body: { email: SECOND, firstName: 'Copy', lastName: 'Operator' },
    });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('EMAIL_TAKEN');

    // The first link lost: a new one, and both work until one is used.
    const firstLink = tokenIn(lastMail('ATLAS_INVITATION', email));
    expect((await call('POST', `/operators/${id}/invitation`, { token })).status).toBe(204);
    expect(mailsTo('ATLAS_INVITATION', email)).toHaveLength(2);
    const accepted = await call('POST', '/auth/invitation/accept', {
      body: { token: firstLink, password: PASSWORD },
    });
    expect(accepted.status).toBe(204);
    const again = await call('POST', `/operators/${id}/invitation`, { token });
    expect(again.body.code).toBe('USER_NOT_INVITED');

    const audit = await auditOf(id);
    expect(audit.map((row) => row.description)).toEqual([
      'Atlas operator invited (console)',
      'Atlas invitation sent again',
      'Atlas password set from the invitation',
    ]);
    expect(audit[0]?.actor_id).toBe(firstId);
    expect(audit.every((row) => !row.description.includes('@'))).toBe(true);
  });

  it('disables an operator at once: sessions, token and sign-in; then gives it back', async () => {
    const first = await signIn(FIRST);
    const second = await signIn(SECOND);
    expect((await call('GET', '/me', { token: second.token })).status).toBe(200);

    const disabled = await call('POST', `/operators/${secondId}/disable`, { token: first.token });
    expect(disabled.status).toBe(200);
    expect(disabled.body.status).toBe('DISABLED');
    // The access token of 15 minutes and the refresh cookie stop at once.
    expect((await call('GET', '/me', { token: second.token })).status).toBe(401);
    expect((await call('GET', '/operators', { token: second.token })).status).toBe(401);
    expect((await call('POST', '/auth/refresh', { cookie: second.cookie })).status).toBe(401);
    const login = await call('POST', '/auth/login', {
      body: { email: SECOND, password: PASSWORD },
    });
    expect(login.body.code).toBe('INVALID_CREDENTIALS');
    // Nor does a forgotten password give it back.
    expect((await call('POST', '/auth/forgot-password', { body: { email: SECOND } })).status).toBe(
      204,
    );
    expect(mailsTo('ATLAS_PASSWORD_RESET', SECOND)).toHaveLength(0);

    const twice = await call('POST', `/operators/${secondId}/disable`, { token: first.token });
    expect(twice.body.code).toBe('TRANSITION_NOT_ALLOWED');

    const enabled = await call('POST', `/operators/${secondId}/enable`, { token: first.token });
    expect(enabled.body.status).toBe('ACTIVE');
    await signIn(SECOND);

    const changes = (await auditOf(secondId)).filter((row) => row.action === 'STATUS_CHANGE');
    expect(changes.map((row) => [row.before_state, row.after_state])).toEqual([
      [{ status: 'ACTIVE' }, { status: 'DISABLED' }],
      [{ status: 'DISABLED' }, { status: 'ACTIVE' }],
    ]);
    expect(changes.every((row) => row.actor_id === firstId)).toBe(true);
  });

  it('never lets an invitation link give a disabled account back', async () => {
    const { token } = await signIn(FIRST);
    const email = 'fourth@operators.example.org';
    const invited = await call('POST', '/operators', {
      token,
      body: { email, firstName: 'Fourth', lastName: 'Operator' },
    });
    const id = invited.body.platformUserId as string;
    const link = tokenIn(lastMail('ATLAS_INVITATION', email));

    expect((await call('POST', `/operators/${id}/disable`, { token })).body.status).toBe(
      'DISABLED',
    );
    expect((await call('POST', `/operators/${id}/invitation`, { token })).body.code).toBe(
      'USER_NOT_INVITED',
    );
    const accepted = await call('POST', '/auth/invitation/accept', {
      body: { token: link, password: PASSWORD },
    });
    expect(accepted.body.code).toBe('LINK_INVALID');

    // Given back without a password, it is invited again and receives a new link.
    expect((await call('POST', `/operators/${id}/enable`, { token })).body.status).toBe('INVITED');
    expect((await call('POST', `/operators/${id}/invitation`, { token })).status).toBe(204);
  });

  it('refuses a change of its own access, and never leaves the platform without operator', async () => {
    const { token } = await signIn(FIRST);
    const self = await call('POST', `/operators/${firstId}/disable`, { token });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('OPERATOR_SELF_CHANGE');
    expect(
      (await call('POST', `/operators/${crypto.randomUUID()}/disable`, { token })).status,
    ).toBe(404);
    expect((await call('POST', '/operators/not-an-id/disable', { token })).status).toBe(400);

    // Two operators who disable each other at the same moment: the second change finds the
    // first one done, and the platform keeps one operator.
    await withOnlyOperators([firstId, secondId], async () => {
      await changeOperatorStatus(
        { platformUserId: firstId, correlationId: 'test-race' },
        secondId,
        'DISABLED',
      );
      await expect(
        changeOperatorStatus(
          { platformUserId: secondId, correlationId: 'test-race' },
          firstId,
          'DISABLED',
        ),
      ).rejects.toMatchObject({ code: 'LAST_OPERATOR' });
      await changeOperatorStatus(
        { platformUserId: firstId, correlationId: 'test-race' },
        secondId,
        'ENABLED',
      );
    });
  });

  it('refuses the token of a school account, and no token at all', async () => {
    const schoolToken = await signAccessToken({
      kind: 'SCHOOL_USER',
      userId: '11111111-1111-4111-8111-111111111111',
      schoolId: '22222222-2222-4222-8222-222222222222',
    });
    expect((await call('GET', '/operators', { token: schoolToken })).status).toBe(403);
    expect((await call('GET', '/operators')).status).toBe(401);
    const unknown = await signAccessToken({
      kind: 'PLATFORM_USER',
      userId: crypto.randomUUID(),
      schoolId: null,
    });
    expect((await call('GET', '/operators', { token: unknown })).status).toBe(401);
  });
});

describe('forgotten password of an operator (TP-62)', () => {
  it('answers the same for any e-mail, and sends a link of 1 hour to an active account', async () => {
    const before = outbox.length;
    const unknown = await call('POST', '/auth/forgot-password', {
      body: { email: 'nobody@operators.example.org' },
    });
    const known = await call('POST', '/auth/forgot-password', { body: { email: FIRST } });
    expect(unknown.status).toBe(204);
    expect(known.status).toBe(204);
    expect(outbox.slice(before).map((mail) => mail.template)).toEqual(['ATLAS_PASSWORD_RESET']);

    const token = tokenIn(lastMail('ATLAS_PASSWORD_RESET', FIRST));
    const ttl = await redis().ttl(`opti:link:atlas-password-reset:${sha256(token)}`);
    expect(ttl).toBeGreaterThan(3500);
    expect(ttl).toBeLessThanOrEqual(3600);
  });

  it('sets the new password once and closes every session', async () => {
    const session = await signIn(SECOND);
    await call('POST', '/auth/forgot-password', { body: { email: SECOND } });
    const token = tokenIn(lastMail('ATLAS_PASSWORD_RESET', SECOND));

    // A refused password does not use the link.
    const weak = await call('POST', '/auth/reset-password', { body: { token, password: 'short' } });
    expect(weak.body.code).toBe('PASSWORD_POLICY');
    const newPassword = 'another-long-password';
    const reset = await call('POST', '/auth/reset-password', {
      body: { token, password: newPassword },
    });
    expect(reset.status).toBe(204);
    const replayed = await call('POST', '/auth/reset-password', {
      body: { token, password: newPassword },
    });
    expect(replayed.body.code).toBe('LINK_INVALID');

    expect((await call('POST', '/auth/refresh', { cookie: session.cookie })).status).toBe(401);
    const old = await call('POST', '/auth/login', { body: { email: SECOND, password: PASSWORD } });
    expect(old.body.code).toBe('INVALID_CREDENTIALS');
    await signIn(SECOND, newPassword);

    const audit = await auditOf(secondId);
    expect(audit.map((row) => row.description)).toContain('Atlas password set from a reset link');
  });
});

describe('first operator of the start-up variables (TP-62)', () => {
  const config = (email: string) => ({
    ATLAS_BOOTSTRAP_EMAIL: email,
    ATLAS_BOOTSTRAP_FIRST_NAME: 'Boot',
    ATLAS_BOOTSTRAP_LAST_NAME: 'Operator',
  });

  it('does nothing once an operator can sign in', async () => {
    const email = 'boot@operators.example.org';
    expect(await ensureBootstrapOperator(config(email))).toBe('SKIP');
    const found = await withPublic((db) =>
      db.query('SELECT 1 FROM platform_users WHERE email = $1', [email]),
    );
    expect(found.rowCount).toBe(0);
    expect(mailsTo('ATLAS_INVITATION', email)).toHaveLength(0);
  });

  it('sends a fresh link while the first operator has not set its password', async () => {
    const email = 'pending@operators.example.org';
    const pending = await invitePlatformUser(
      { email, firstName: 'Pending', lastName: 'Operator' },
      { correlationId: 'test-bootstrap' },
    );
    await withOnlyOperators([], async () => {
      expect(await ensureBootstrapOperator(config(email))).toBe('RESEND');
    });
    expect(mailsTo('ATLAS_INVITATION', email)).toHaveLength(2);
    const audit = await auditOf(pending.platformUserId);
    expect(audit.at(-1)?.description).toBe('Atlas invitation sent again (start-up variables)');
  });
});
