import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { withPublic } from '../../src/db/tenant.js';
import { setRate, topUp } from '../../src/modules/messaging/credit.service.js';
import {
  applyLatePenalties,
  messageAmount,
  sendScheduledReminders,
} from '../../src/modules/recovery/reminder.service.js';
import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'RECA:DIRECTOR';
const ACCOUNTANT = 'RECA:ACCOUNTANT';
const TEACHER = 'RECA:TEACHER';
const operator = { userId: SYSTEM_ACTOR_ID, correlationId: 'test' };

const pay = async (name: string, items: Record<string, string>): Promise<string> => {
  const reply = await h.call('POST', '/payments', ACCOUNTANT, {
    enrollmentId: h.id(name),
    method: 'CASH',
    items: Object.entries(items).map(([fee, amount]) => ({
      feeTypeId: h.id(`fee:${fee}`),
      amount,
    })),
  });
  expect(reply.status).toBe(201);
  return reply.body.paymentId as string;
};
const overview = (who = ACCOUNTANT): Promise<Reply> =>
  h.call('GET', `/recovery/overview?yearId=${h.id('year')}`, who);
const messages = async (): Promise<
  { body: string; recipient_phone: string; template_code: string }[]
> =>
  (
    await h.db('RECA', (db) =>
      db.query<{ body: string; recipient_phone: string; template_code: string }>(
        'SELECT body, recipient_phone, template_code FROM message_logs ORDER BY created_at, recipient_phone',
      ),
    )
  ).rows;

beforeAll(async () => {
  await h.start();
  await h.open('RECA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER']);
  await h.open('RECB', ['DIRECTOR']);
  await h.structure('RECA', ['CP A', 'CP B', 'CP C']);
  await h.feeType(ACCOUNTANT, 'Inscription', 'REGISTRATION');
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION', {
    dueOn: '2026-11-15',
    reminderDays: 5,
    penaltyRate: '10',
  });
  await h.feeType(ACCOUNTANT, 'Tranche 2', 'TUITION');
  for (const name of ['CP A', 'CP B'])
    await h.call('PUT', `/classes/${h.id(`class:${name}`)}/fees`, ACCOUNTANT, {
      items: [
        { feeTypeId: h.id('fee:Inscription'), amount: '100000' },
        { feeTypeId: h.id('fee:Tranche 1'), amount: '500000' },
        { feeTypeId: h.id('fee:Tranche 2'), amount: '400000' },
      ],
    });
  // CP A: Awa settles everything, Binta pays a part, Coumba nothing, Dalanda holds a scholarship.
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620300001');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620300002');
  await h.student(ACCOUNTANT, 'Coumba', 'CP A', '+224620300003');
  await h.student(ACCOUNTANT, 'Dalanda', 'CP A', '+224620300004');
  await h.student(ACCOUNTANT, 'Elise', 'CP B', '+224620300005');
  await h.call('POST', '/waivers', DIRECTOR, {
    kind: 'SCHOLARSHIP',
    enrollmentId: h.id('Dalanda'),
  });
  await h.call('POST', '/waivers', DIRECTOR, {
    kind: 'PROTECTED_REGISTRATION',
    enrollmentId: h.id('Dalanda'),
  });
  await h.call('POST', '/waivers', DIRECTOR, {
    kind: 'DISCOUNT',
    enrollmentId: h.id('Binta'),
    feeTypeId: h.id('fee:Tranche 2'),
    amount: '100000',
  });
  h.ids.payAwa = await pay('Awa', {
    Inscription: '100000',
    'Tranche 1': '500000',
    'Tranche 2': '400000',
  });
  h.ids.payBinta = await pay('Binta', { Inscription: '100000', 'Tranche 1': '200000' });
  h.ids.payElise = await pay('Elise', { Inscription: '50000' });
  await h.call('POST', '/payments/validate', ACCOUNTANT, {
    ids: [h.id('payAwa'), h.id('payBinta')],
  });
});

afterAll(async () => {
  // The rate lives in the platform schema: removed so that the other files start without one.
  await withPublic((db) => db.query("DELETE FROM message_rates WHERE country_code = 'GN'"));
  await h.stop();
});

describe('cash register and journal of movements (TP-32)', () => {
  it('makes the balance from the validated movements only', async () => {
    const summary = await h.call('GET', `/cash/summary?yearId=${h.id('year')}`, ACCOUNTANT);
    expect(summary.body).toMatchObject({
      currencyCode: 'GNF',
      balance: '1300000.00',
      pendingInAmount: '50000.00',
      today: { inAmount: '1300000.00', outAmount: '0.00' },
      month: { inAmount: '1300000.00', outAmount: '0.00' },
      byCategory: [{ category: 'STUDENT_PAYMENT', direction: 'IN', amount: '1300000.00' }],
      byMethod: [{ method: 'CASH', amount: '1300000.00' }],
    });
    expect(summary.body.lastMovements).toHaveLength(3);
    expect(summary.body.monthly).toHaveLength(1);
  });

  it('takes a reversal out of the balance by an opposite movement', async () => {
    const extra = await pay('Coumba', { Inscription: '100000' });
    await h.call('POST', '/payments/validate', ACCOUNTANT, { ids: [extra] });
    await h.call('POST', `/payments/${extra}/cancel`, DIRECTOR, { reason: 'Wrong student' });
    const summary = await h.call('GET', `/cash/summary?yearId=${h.id('year')}`, ACCOUNTANT);
    expect(summary.body).toMatchObject({
      balance: '1300000.00',
      today: { inAmount: '1400000.00', outAmount: '100000.00' },
      byCategory: [
        { category: 'STUDENT_PAYMENT', direction: 'IN', amount: '1400000.00' },
        { category: 'PAYMENT_REVERSAL', direction: 'OUT', amount: '100000.00' },
      ],
    });
  });

  it('lists the movements of a period with their agent and the totals by type', async () => {
    const journal = await h.call('POST', '/cash/movements/query', ACCOUNTANT, {
      yearId: h.id('year'),
      status: 'VALIDATED',
    });
    expect(journal.body.total).toBe(4);
    expect(journal.body.totals).toEqual([
      { category: 'STUDENT_PAYMENT', direction: 'IN', count: 3, amount: '1400000.00' },
      { category: 'PAYMENT_REVERSAL', direction: 'OUT', count: 1, amount: '100000.00' },
    ]);
    expect((journal.body.items as { agent: string }[])[0]?.agent).toBe('DIRECTOR RECA');
    const none = await h.call('POST', '/cash/movements/query', ACCOUNTANT, {
      yearId: h.id('year'),
      to: '2020-01-01',
    });
    expect(none.body.total).toBe(0);
    const exported = await h.call('POST', '/cash/movements/query', ACCOUNTANT, {
      yearId: h.id('year'),
      export: 'PDF',
    });
    expect(exported.body.items).toHaveLength(5);
    expect((await h.call('GET', `/cash/summary?yearId=${h.id('year')}`, TEACHER)).status).toBe(403);
    expect(
      (await h.call('POST', '/cash/movements/query', TEACHER, { yearId: h.id('year') })).status,
    ).toBe(403);
    const foreign = await h.call('GET', `/cash/summary?yearId=${h.id('year')}`, 'RECB:DIRECTOR');
    expect(foreign.body.balance).toBe('0.00');
  });
});

describe('recovery by class and students by situation (TP-33)', () => {
  it('counts headcount, waivers and money by class, by section and in total', async () => {
    const reply = await overview();
    const classA = (reply.body.classes as Record<string, unknown>[]).find(
      (item) => item.className === 'CP A',
    );
    expect(classA).toMatchObject({
      studentCount: 4,
      newCount: 4,
      returningCount: 0,
      scholarshipCount: 1,
      protectedCount: 1,
      settledCount: 1,
      partialCount: 1,
      unpaidCount: 1,
      noFeesCount: 1,
      grossAmount: '4000000.00',
      scholarshipAmount: '900000.00',
      protectionAmount: '100000.00',
      discountAmount: '100000.00',
      prorataAmount: '0.00',
      expectedAmount: '2900000.00',
      paidAmount: '1300000.00',
      remainingAmount: '1600000.00',
      rate: 45,
    });
    const classC = (reply.body.classes as Record<string, unknown>[]).find(
      (item) => item.className === 'CP C',
    );
    expect(classC).toMatchObject({ studentCount: 0, expectedAmount: '0.00', rate: 0 });
    // Elise paid 50 000 that nobody validated: expected, not paid.
    expect(reply.body.total).toMatchObject({
      studentCount: 5,
      expectedAmount: '3900000.00',
      paidAmount: '1300000.00',
      remainingAmount: '2600000.00',
      rate: 33,
    });
    expect(reply.body.sections).toEqual([
      expect.objectContaining({ sectionCode: 'PRIMARY', studentCount: 5 }),
    ]);
    expect(reply.body.feeTypes).toEqual([
      expect.objectContaining({ name: 'Inscription', expectedAmount: '400000.00', rate: 50 }),
      expect.objectContaining({ name: 'Tranche 1', expectedAmount: '2000000.00', rate: 35 }),
      expect.objectContaining({ name: 'Tranche 2', expectedAmount: '1500000.00', rate: 27 }),
    ]);
  });

  it('lists the students of a class by situation, with what remains', async () => {
    const list = (body: Record<string, unknown>): Promise<Reply> =>
      h.call('POST', '/recovery/students/query', ACCOUNTANT, { yearId: h.id('year'), ...body });
    const all = await list({ classId: h.id('class:CP A'), sort: 'remaining', direction: 'desc' });
    expect(
      (all.body.items as { studentName: string; situation: string; remainingAmount: string }[]).map(
        (item) => [item.studentName, item.situation, item.remainingAmount],
      ),
    ).toEqual([
      ['Coumba Testeur', 'UNPAID', '1000000.00'],
      ['Binta Testeur', 'PARTIAL', '600000.00'],
      ['Awa Testeur', 'SETTLED', '0.00'],
      ['Dalanda Testeur', 'NO_FEES', '0.00'],
    ]);
    expect((await list({ situation: 'UNPAID' })).body.total).toBe(2);
    expect((await list({ situation: 'PARTIAL', search: 'binta' })).body.total).toBe(1);
    const byFee = await list({ feeTypeId: h.id('fee:Tranche 1'), situation: 'SETTLED' });
    expect((byFee.body.items as { studentName: string }[]).map((item) => item.studentName)).toEqual(
      ['Awa Testeur'],
    );
    const exported = await list({ situation: 'UNPAID', export: 'XLSX' });
    expect(exported.body.items).toHaveLength(2);
    const audit = await h.db('RECA', (db) =>
      db.query<{ after_state: { rowCount: number; situation: string } }>(
        `SELECT after_state FROM audit_logs WHERE entity = 'recovery' AND action = 'EXPORT'`,
      ),
    );
    expect(audit.rows[0]?.after_state).toMatchObject({ rowCount: 2, situation: 'UNPAID' });
  });

  it('keeps the recovery to RECOVERY_READ and the schools apart', async () => {
    expect((await overview(TEACHER)).status).toBe(403);
    expect(
      (await h.call('POST', '/recovery/students/query', TEACHER, { yearId: h.id('year') })).status,
    ).toBe(403);
    expect((await overview('RECB:DIRECTOR')).body.total).toMatchObject({ studentCount: 0 });
  });
});

describe('reminders, late penalties and manual reminders (TP-34)', () => {
  const school = () => {
    const found = h.schools.RECA;
    if (!found) throw new Error('School missing');
    return found;
  };

  it('writes amounts as a guardian reads them', () => {
    expect(messageAmount('1500000.00', 'GNF')).toBe('1 500 000 GNF');
    expect(messageAmount('999.50', 'XOF')).toBe('999,50 XOF');
  });

  it('estimates a manual reminder without sending, and refuses it without credit', async () => {
    await setRate({ countryCode: 'GN', channel: 'SMS', unitPrice: 250 }, operator);
    const body = { yearId: h.id('year'), channel: 'SMS', classId: h.id('class:CP A') };
    expect((await h.call('POST', '/recovery/reminders', TEACHER, body)).status).toBe(403);
    const estimate = await h.call('POST', '/recovery/reminders', ACCOUNTANT, {
      ...body,
      dryRun: true,
    });
    expect(estimate.body).toMatchObject({
      dryRun: true,
      studentCount: 2,
      queued: 2,
      excludedCount: 0,
      cost: 500,
      balance: 0,
    });
    expect(await messages()).toEqual([]);
    expect((await h.call('POST', '/recovery/reminders', ACCOUNTANT, body)).body.code).toBe(
      'CREDIT_INSUFFICIENT',
    );
    expect(await messages()).toEqual([]);
  });

  it('reminds the guardians of the students who owe, with the declared content only', async () => {
    await topUp(school().schoolId, { amount: 5000, reference: 'PAY-REC-1' }, operator);
    const sent = await h.call('POST', '/recovery/reminders', ACCOUNTANT, {
      yearId: h.id('year'),
      channel: 'SMS',
      classId: h.id('class:CP A'),
    });
    expect(sent.body).toMatchObject({ dryRun: false, queued: 2, cost: 500, balance: 4500 });
    const logged = await messages();
    expect(logged.map((item) => item.recipient_phone)).toEqual(['+224620300002', '+224620300003']);
    // The due date of the first installment is passed: the overdue template speaks.
    expect(logged[0]).toMatchObject({
      template_code: 'PAYMENT_OVERDUE',
      body: "School RECA : l'échéance du 15/11/2026 est dépassée, 600 000 GNF restent dus pour Binta.",
    });
    const one = await h.call('POST', '/recovery/reminders', ACCOUNTANT, {
      yearId: h.id('year'),
      channel: 'SMS',
      enrollmentIds: [h.id('Awa'), h.id('Elise')],
      feeTypeId: h.id('fee:Tranche 2'),
    });
    // Awa owes nothing; Elise owes the second installment, which has no due date.
    expect(one.body).toMatchObject({ studentCount: 1, queued: 1 });
    expect((await messages()).at(-1)).toMatchObject({
      template_code: 'PAYMENT_BALANCE',
      body: 'School RECA : 400 000 GNF restent à régler pour la scolarité de Elise.',
    });
  });

  it('reminds every day from D-5 to the due date, once a day, only the lines still owed', async () => {
    const before = (await messages()).length;
    expect(await sendScheduledReminders(school(), '2026-11-09')).toEqual({
      queued: 0,
      blockedBy: null,
    });
    const first = await sendScheduledReminders(school(), '2026-11-10');
    // Binta, Coumba and Elise owe the first installment; Awa settled it, Dalanda is exempt.
    expect(first).toEqual({ queued: 3, blockedBy: null });
    expect(await sendScheduledReminders(school(), '2026-11-10')).toEqual({
      queued: 0,
      blockedBy: null,
    });
    expect((await sendScheduledReminders(school(), '2026-11-15')).queued).toBe(3);
    expect((await sendScheduledReminders(school(), '2026-11-16')).queued).toBe(0);
    const logged = await messages();
    expect(logged).toHaveLength(before + 6);
    expect(logged.at(-1)?.template_code).toBe('PAYMENT_REMINDER');
    expect(
      logged.some((item) => item.body.includes('300 000 GNF') && item.body.includes('Binta')),
    ).toBe(true);
  });

  it('stops the scheduled reminders without credit and says why', async () => {
    const reply = await h.db('RECA', (db) =>
      db.query<{ balance: string }>(
        'SELECT sum(amount)::text AS balance FROM public.message_credit_ledger WHERE school_id = $1',
        [school().schoolId],
      ),
    );
    expect(reply.rows[0]?.balance).toBe('2750.00');
    await setRate({ countryCode: 'GN', channel: 'SMS', unitPrice: 5000 }, operator);
    expect(await sendScheduledReminders(school(), '2026-11-12')).toEqual({
      queued: 0,
      blockedBy: 'CREDIT_INSUFFICIENT',
    });
    await setRate({ countryCode: 'GN', channel: 'SMS', unitPrice: 250 }, operator);
  });

  it('adds the late penalty once, the day after the due date, on what remained', async () => {
    expect(await applyLatePenalties(school(), '2026-11-15')).toBe(0);
    // Binta 300 000, Coumba 500 000, Elise 500 000 still owed on the first installment.
    expect(await applyLatePenalties(school(), '2026-11-16')).toBe(3);
    expect(await applyLatePenalties(school(), '2026-11-17')).toBe(0);
    const dues = await h.call('GET', `/enrollments/${h.id('Binta')}/dues`, ACCOUNTANT);
    const line = (dues.body.lines as Record<string, string>[]).find(
      (item) => item.feeTypeId === h.id('fee:Tranche 1'),
    );
    expect(line).toMatchObject({
      penaltyAmount: '30000.00',
      expectedAmount: '530000.00',
      remainingAmount: '330000.00',
    });
    const audit = await h.db('RECA', (db) =>
      db.query<{ actor_kind: string; after_state: { amount: string } }>(
        `SELECT actor_kind, after_state FROM audit_logs WHERE entity = 'late_penalties'
          ORDER BY (after_state->>'amount')::numeric`,
      ),
    );
    expect(audit.rows.map((row) => [row.actor_kind, row.after_state.amount])).toEqual([
      ['SYSTEM', '30000.00'],
      ['SYSTEM', '50000.00'],
      ['SYSTEM', '50000.00'],
    ]);
    await expect(
      h.db('RECA', (db) => db.query('UPDATE late_penalties SET amount = 1')),
    ).rejects.toThrow();
  });
});

describe('finance dashboard (TP-35)', () => {
  it('shows the cascade from the full price to what is expected, with the penalties', async () => {
    const reply = await h.call('GET', `/dashboard/finance?yearId=${h.id('year')}`, ACCOUNTANT);
    expect(reply.body.total).toMatchObject({
      studentCount: 5,
      grossAmount: '5000000.00',
      scholarshipAmount: '900000.00',
      discountAmount: '100000.00',
      protectionAmount: '100000.00',
      prorataAmount: '0.00',
      penaltyAmount: '130000.00',
      expectedAmount: '4030000.00',
      paidAmount: '1300000.00',
      remainingAmount: '2730000.00',
      rate: 32,
      settledCount: 1,
      partialCount: 1,
      unpaidCount: 2,
      noFeesCount: 1,
    });
    const bySection = await h.call(
      'GET',
      `/dashboard/finance?yearId=${h.id('year')}&sectionId=${h.id('section')}`,
      DIRECTOR,
    );
    expect(bySection.body.total).toEqual(reply.body.total);
    expect(JSON.stringify(reply.body)).not.toMatch(/Testeur|Awa|Binta/);
    expect((await h.call('GET', `/dashboard/finance?yearId=${h.id('year')}`, TEACHER)).status).toBe(
      403,
    );
  });
});
