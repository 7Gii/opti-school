import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { loadSchool } from '../../src/common/auth/school-context.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { AppError } from '../../src/common/errors/app-error.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import type * as Brevo from '../../src/common/messaging/brevo.js';
import { type OutgoingMessage } from '../../src/common/messaging/brevo.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic, withTenant } from '../../src/db/tenant.js';
import { ensureTestPlatformUser } from '../../src/modules/atlas-auth/atlas-auth.service.js';
import { processOutbox, statusUrlOf } from '../../src/modules/messaging/message.service.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser } from '../../src/modules/users/user.service.js';

const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    outbox.push(mail);
    return Promise.resolve();
  },
}));

// Brevo is replaced: the tests decide what each send answers and read what left.
const provider = vi.hoisted(() => ({
  sent: [] as OutgoingMessage[],
  fail: null as null | 'REFUSED' | 'DOWN',
}));
vi.mock('../../src/common/messaging/brevo.js', async (original) => ({
  ...(await original<typeof Brevo>()),
  sendMessage: (message: OutgoingMessage) => {
    if (provider.fail === 'REFUSED')
      return Promise.reject(new AppError('MESSAGE_REFUSED', 422, 'refused'));
    if (provider.fail === 'DOWN') return Promise.reject(new AppError('SERVICE_UNAVAILABLE', 503));
    provider.sent.push(message);
    return Promise.resolve({
      providerMessageId: `brevo-${provider.sent.length}`,
      simulated: false,
    });
  },
}));

let server: Server;
let base: string;
let operator: string;
let director: string;
let accountant: string;
let teacher: string;
let schoolId: string;
const SCHEMA = { schema: 'tenant_msgone' };

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  options: { body?: unknown; token?: string } = {},
): Promise<Reply> {
  const url = path.startsWith('http') ? path : `${base}/api/v1${path}`;
  const response = await fetch(url, {
    method,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

const reminder = (
  phone: string,
  name = 'Awa',
): { phone: string; variables: Record<string, string> } => ({
  phone,
  variables: { student_first_name: name, amount_due: '150 000 GNF', due_date: '15/12/2026' },
});

const send = (recipients: unknown[], extra: Record<string, unknown> = {}): Promise<Reply> =>
  call('POST', '/messages', {
    token: accountant,
    body: { channel: 'SMS', templateCode: 'PAYMENT_REMINDER', recipients, ...extra },
  });

const balance = async (): Promise<number> =>
  (await call('GET', '/school/messaging/credit', { token: director })).body.balance as number;

const topUp = (amount: number, reference: string): Promise<Reply> =>
  call('POST', `/atlas/schools/${schoolId}/credits`, {
    token: operator,
    body: { amount, reference },
  });

async function logs(): Promise<
  { status: string; body: string; is_refunded: boolean; message_log_id: string }[]
> {
  const result = await withTenant(SCHEMA, (db) =>
    db.query<{ status: string; body: string; is_refunded: boolean; message_log_id: string }>(
      'SELECT status, body, is_refunded, message_log_id FROM message_logs ORDER BY created_at, recipient_phone',
    ),
  );
  return result.rows;
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  // The rates are shared by the platform: another test file may have set one before this one.
  await withPublic((db) => db.query('DELETE FROM message_rates'));
  // The outbox worker walks every active school: the schools of the other files step aside.
  await withPublic((db) => db.query("UPDATE schools SET status = 'SUSPENDED'"));
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await ensureTestPlatformUser();
  const platformUser = await withPublic((db) =>
    db.query<{ platform_user_id: string }>(
      "SELECT platform_user_id FROM platform_users WHERE email = 'atlas@opti.test'",
    ),
  );
  operator = await signAccessToken({
    kind: 'PLATFORM_USER',
    userId: platformUser.rows[0]?.platform_user_id ?? '',
    schoolId: null,
  });

  const school = await provisionSchool(
    {
      code: 'MSGONE',
      name: 'Messaging School',
      enabledModules: ['MESSAGING'],
      countryCode: 'GN',
      registeredVia: 'ATLAS',
    },
    { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' },
  );
  schoolId = school.schoolId;
  const context = await loadSchool(schoolId);
  if (!context) throw new Error('School not loaded');
  const account = async (
    email: string,
    role: 'DIRECTOR' | 'ACCOUNTANT' | 'TEACHER',
  ): Promise<string> => {
    const user = await createUser(
      context,
      { firstName: role, lastName: 'Test', email, roles: [role] },
      { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM', status: 'ACTIVE' },
    );
    return signAccessToken({ kind: 'SCHOOL_USER', userId: user.userId, schoolId });
  };
  director = await account('director@msgone.example.org', 'DIRECTOR');
  accountant = await account('accountant@msgone.example.org', 'ACCOUNTANT');
  teacher = await account('teacher@msgone.example.org', 'TEACHER');
});

beforeEach(() => {
  provider.fail = null;
  provider.sent.length = 0;
  outbox.length = 0;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('message credit and sends (TP-18)', () => {
  it('refuses a send without a rate, then without credit', async () => {
    const noRate = await send([reminder('620000001')]);
    expect(noRate.status).toBe(409);
    expect(noRate.body.code).toBe('MESSAGE_RATE_NOT_SET');

    const rates = await call('PUT', '/atlas/message-rates', {
      token: operator,
      body: { countryCode: 'GN', channel: 'SMS', unitPrice: 250 },
    });
    expect(rates.status).toBe(200);
    expect(rates.body.items).toContainEqual({
      countryCode: 'GN',
      channel: 'SMS',
      currencyCode: 'GNF',
      unitPrice: 250,
    });
    expect((await call('PUT', '/atlas/message-rates', { token: director, body: {} })).status).toBe(
      403,
    );

    const noCredit = await send([reminder('620000001')]);
    expect(noCredit.body.code).toBe('CREDIT_INSUFFICIENT');
    expect(noCredit.body.details).toMatchObject({ cost: 250, balance: 0, currencyCode: 'GNF' });
    expect(await logs()).toEqual([]);
  });

  it('credits the school from Atlas, once per payment reference', async () => {
    const credited = await topUp(1000, 'PAY-0001');
    expect(credited.status).toBe(201);
    expect(credited.body).toEqual({ balance: 1000, currencyCode: 'GNF' });
    expect((await topUp(1000, 'PAY-0001')).body.code).toBe('CREDIT_REFERENCE_USED');
    expect((await topUp(-5, 'PAY-0002')).status).toBe(400);
    expect(
      (
        await call('POST', `/atlas/schools/${schoolId}/credits`, {
          token: director,
          body: { amount: 5, reference: 'PAY-0003' },
        })
      ).status,
    ).toBe(403);

    const credit = await call('GET', '/school/messaging/credit', { token: director });
    expect(credit.body).toMatchObject({
      balance: 1000,
      currencyCode: 'GNF',
      monthSpent: 0,
      rates: { SMS: 250, WHATSAPP: null },
    });
    expect(credit.body.purchases).toMatchObject([{ amount: 1000, reference: 'PAY-0001' }]);
    const audit = await withPublic((db) =>
      db.query(
        `SELECT 1 FROM platform_audit_logs WHERE school_id = $1 AND entity = 'message_credit_ledger'`,
        [schoolId],
      ),
    );
    expect(audit.rowCount).toBe(1);
  });

  it('estimates without debiting, then debits, queues and sends; invalid numbers are left out', async () => {
    const recipients = [
      reminder('620 00 00 01'),
      reminder('12'),
      { phone: '620000003', variables: {} },
      reminder('+224620000004', 'Binta'),
    ];
    const estimate = await send(recipients, { dryRun: true });
    expect(estimate.status).toBe(200);
    expect(estimate.body).toMatchObject({ queued: 0, cost: 500, balance: 1000, dryRun: true });
    expect(await balance()).toBe(1000);

    const queued = await send(recipients);
    expect(queued.status).toBe(202);
    expect(queued.body).toMatchObject({ queued: 2, cost: 500, balance: 500 });
    expect(queued.body.excluded).toEqual([
      { index: 1, reason: 'PHONE_INVALID' },
      { index: 2, reason: 'VARIABLE_MISSING' },
    ]);
    expect(await balance()).toBe(500);
    expect((await logs()).map((row) => row.status)).toEqual(['QUEUED', 'QUEUED']);
    expect(provider.sent).toEqual([]);

    expect(await processOutbox()).toBe(2);
    expect(provider.sent.map((message) => message.to).sort()).toEqual([
      '+224620000001',
      '+224620000004',
    ]);
    expect(provider.sent[0]?.text).toContain('Messaging School : rappel, 150 000 GNF');
    expect(provider.sent[0]?.statusUrl).toContain('/api/v1/messaging/webhooks/brevo?');
    expect((await logs()).map((row) => row.status)).toEqual(['SENT', 'SENT']);
    expect(await processOutbox()).toBe(0);

    const journal = await call('GET', '/messages', { token: accountant });
    expect(journal.body.items).toHaveLength(2);
    expect((journal.body.items as { cost: number }[])[0]).toMatchObject({
      cost: 250,
      status: 'SENT',
      channel: 'SMS',
    });
    const credit = await call('GET', '/school/messaging/credit', { token: director });
    expect(credit.body.monthSpent).toBe(500);
  });

  it('records the delivery status sent back by Brevo; a failure refunds once', async () => {
    const [first, second] = await logs();
    if (!first || !second) throw new Error('Two messages expected');
    const delivered = await call(
      'POST',
      statusUrlOf(schoolId, first.message_log_id).replace(/^https?:\/\/[^/]+/, base),
      {
        body: { msg_status: 'delivered' },
      },
    );
    expect(delivered.status).toBe(204);
    const forged = statusUrlOf(schoolId, first.message_log_id)
      .replace(/^https?:\/\/[^/]+/, base)
      .replace(first.message_log_id, second.message_log_id);
    expect((await call('POST', forged, { body: { msg_status: 'hard_bounce' } })).status).toBe(403);

    const bounce = statusUrlOf(schoolId, second.message_log_id).replace(/^https?:\/\/[^/]+/, base);
    expect((await call('POST', bounce, { body: { msg_status: 'hard_bounce' } })).status).toBe(204);
    expect((await call('POST', bounce, { body: { event: 'hardBounce' } })).status).toBe(204);
    // A late failure never undoes a delivery, and a soft bounce is no verdict.
    await call(
      'POST',
      statusUrlOf(schoolId, first.message_log_id).replace(/^https?:\/\/[^/]+/, base),
      { body: { msg_status: 'rejected' } },
    );

    expect((await logs()).map((row) => [row.status, row.is_refunded])).toEqual([
      ['DELIVERED', false],
      ['FAILED', true],
    ]);
    expect(await balance()).toBe(750);
    const refunds = await withPublic((db) =>
      db.query(
        `SELECT 1 FROM message_credit_ledger WHERE school_id = $1 AND entry_type = 'REFUND'`,
        [schoolId],
      ),
    );
    expect(refunds.rowCount).toBe(1);
  });

  it('refunds a message Brevo refuses, and retries later when Brevo is down', async () => {
    provider.fail = 'REFUSED';
    expect((await send([reminder('620000010')])).body.balance).toBe(500);
    await processOutbox();
    expect(await balance()).toBe(750);
    expect((await logs()).at(-1)).toMatchObject({ status: 'FAILED', is_refunded: true });

    provider.fail = 'DOWN';
    await send([reminder('620000011')]);
    expect(await processOutbox()).toBe(1);
    expect((await logs()).at(-1)?.status).toBe('QUEUED');
    // Not due yet: the next attempt waits.
    expect(await processOutbox()).toBe(0);
    expect(await balance()).toBe(500);
    const pending = await withTenant(SCHEMA, (db) =>
      db.query<{ attempt_count: number; last_error_code: string }>(
        `SELECT attempt_count, last_error_code FROM outbox_events WHERE status = 'PENDING'`,
      ),
    );
    expect(pending.rows).toEqual([{ attempt_count: 1, last_error_code: 'SERVICE_UNAVAILABLE' }]);

    // Third failure in a row: the message fails for good and its cost comes back.
    provider.fail = 'DOWN';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await withTenant(SCHEMA, (db) =>
        db.query(`UPDATE outbox_events SET next_attempt_at = now() WHERE status = 'PENDING'`),
      );
      await processOutbox();
    }
    expect((await logs()).at(-1)).toMatchObject({ status: 'FAILED', is_refunded: true });
    expect(await balance()).toBe(750);
  });

  it('warns the director once under the threshold; a recharge arms the alert again', async () => {
    const set = await call('PUT', '/school/messaging/credit/alert', {
      token: director,
      body: { threshold: 600 },
    });
    expect(set.body.alertThreshold).toBe(600);
    expect(
      (
        await call('PUT', '/school/messaging/credit/alert', {
          token: accountant,
          body: { threshold: 1 },
        })
      ).status,
    ).toBe(403);

    await send([reminder('620000020')]);
    expect(
      outbox.filter((mail) => mail.template === 'MESSAGE_CREDIT_LOW').map((mail) => mail.to),
    ).toEqual(['director@msgone.example.org']);
    await send([reminder('620000021')]);
    expect(outbox.filter((mail) => mail.template === 'MESSAGE_CREDIT_LOW')).toHaveLength(1);

    await topUp(1000, 'PAY-0004');
    const armed = await withTenant(SCHEMA, (db) =>
      db.query<{ alerted: Date | null }>(
        'SELECT message_credit_alerted_at AS alerted FROM school_profile',
      ),
    );
    expect(armed.rows[0]?.alerted).toBeNull();
    await send([reminder('620000022')]);
    expect(outbox.filter((mail) => mail.template === 'MESSAGE_CREDIT_LOW')).toHaveLength(1);
    await processOutbox();
  });

  it('refuses whoever lacks the permission, and everyone once the module is off', async () => {
    const refused = await call('POST', '/messages', {
      token: teacher,
      body: {
        channel: 'SMS',
        templateCode: 'PAYMENT_REMINDER',
        recipients: [reminder('620000030')],
      },
    });
    expect(refused.status).toBe(403);
    expect((await call('GET', '/messages', { token: teacher })).status).toBe(403);
    expect((await send([reminder('620000030')], { templateCode: 'NOT_A_KIND' })).body.code).toBe(
      'TEMPLATE_UNKNOWN',
    );

    await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { enabledModules: [] },
    });
    expect((await send([reminder('620000030')])).body.code).toBe('MODULE_DISABLED');
    expect((await call('GET', '/school/messaging/credit', { token: director })).body.code).toBe(
      'MODULE_DISABLED',
    );
    await call('PATCH', `/atlas/schools/${schoolId}`, {
      token: operator,
      body: { enabledModules: ['MESSAGING'] },
    });
  });
});

describe('message templates (TP-19)', () => {
  it('lists the kinds with their declared variables and default body', async () => {
    const list = await call('GET', '/messaging/templates', { token: accountant });
    const absence = (
      list.body.items as { code: string; variables: string[]; isCustom: boolean }[]
    ).find((item) => item.code === 'ABSENCE_ALERT');
    expect(absence).toMatchObject({
      variables: ['student_first_name', 'absence_date', 'school_name'],
      isCustom: false,
    });
  });

  it('refuses an undeclared variable; the body of the school is the one sent', async () => {
    const undeclared = await call('PUT', '/messaging/templates/ABSENCE_ALERT', {
      token: director,
      body: { body: '{{student_first_name}} doit {{amount_due}}' },
    });
    expect(undeclared.status).toBe(400);
    expect(undeclared.body.code).toBe('TEMPLATE_VARIABLE_UNKNOWN');
    expect(undeclared.body.details).toEqual({ variables: ['amount_due'] });
    expect(
      (
        await call('PUT', '/messaging/templates/ABSENCE_ALERT', {
          token: accountant,
          body: { body: 'x' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('PUT', '/messaging/templates/UNKNOWN_KIND', {
          token: director,
          body: { body: 'x' },
        })
      ).status,
    ).toBe(404);

    const saved = await call('PUT', '/messaging/templates/PAYMENT_REMINDER', {
      token: director,
      body: { body: 'Bonjour, {{amount_due}} pour {{student_first_name}} avant le {{due_date}}.' },
    });
    expect(
      (saved.body.items as { code: string; isCustom: boolean }[]).find(
        (item) => item.code === 'PAYMENT_REMINDER',
      )?.isCustom,
    ).toBe(true);
    await send([reminder('620000040', 'Kadiatou')]);
    expect((await logs()).at(-1)?.body).toBe(
      'Bonjour, 150 000 GNF pour Kadiatou avant le 15/12/2026.',
    );

    const reset = await call('PUT', '/messaging/templates/PAYMENT_REMINDER', {
      token: director,
      body: { body: null },
    });
    expect(
      (reset.body.items as { code: string; isCustom: boolean }[]).find(
        (item) => item.code === 'PAYMENT_REMINDER',
      )?.isCustom,
    ).toBe(false);
  });
});
