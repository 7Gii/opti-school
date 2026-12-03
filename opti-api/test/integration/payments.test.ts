import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'PAYA:DIRECTOR';
const ACCOUNTANT = 'PAYA:ACCOUNTANT';
const TEACHER = 'PAYA:TEACHER';

type Dues = {
  lines: {
    feeTypeId: string;
    paidAmount: string;
    pendingAmount: string;
    remainingAmount: string;
    situation: string;
  }[];
  totals: Record<string, string>;
};

const dues = async (name: string): Promise<Dues> =>
  (await h.call('GET', `/enrollments/${h.id(name)}/dues`, ACCOUNTANT)).body as unknown as Dues;

const pay = (
  name: string,
  items: Record<string, string>,
  more: Record<string, unknown> = {},
  who = ACCOUNTANT,
): Promise<Reply> =>
  h.call('POST', '/payments', who, {
    enrollmentId: h.id(name),
    items: Object.entries(items).map(([fee, amount]) => ({
      feeTypeId: h.id(`fee:${fee}`),
      amount,
    })),
    ...more,
  });

const daysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function movements(): Promise<{ direction: string; status: string; amount: string }[]> {
  const result = await h.db('PAYA', (db) =>
    db.query<{ direction: string; status: string; amount: string }>(
      'SELECT direction, status, amount::text FROM cash_movements ORDER BY created_at, direction',
    ),
  );
  return result.rows;
}

beforeAll(async () => {
  await h.start();
  await h.open('PAYA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER']);
  await h.open('PAYB', ['DIRECTOR']);
  await h.structure('PAYA', ['CP A']);
  await h.feeType(ACCOUNTANT, 'Inscription', 'REGISTRATION');
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION');
  await h.feeType(ACCOUNTANT, 'Reinscription', 'RE_REGISTRATION');
  await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, ACCOUNTANT, {
    items: [
      { feeTypeId: h.id('fee:Inscription'), amount: '250000' },
      { feeTypeId: h.id('fee:Tranche 1'), amount: '1000000' },
      { feeTypeId: h.id('fee:Reinscription'), amount: '150000' },
    ],
  });
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620200001');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620200002');
});

afterAll(() => h.stop());

describe('quick payment and receipts (TP-29)', () => {
  it('records a payment of several fees with one receipt and a pending cash movement', async () => {
    const reply = await pay(
      'Awa',
      { Inscription: '250000', 'Tranche 1': '400000.50' },
      { method: 'MOBILE_MONEY', mobileOperator: 'Operator X', transactionReference: 'TX-1' },
    );
    expect(reply.status).toBe(201);
    expect(reply.body).toMatchObject({
      receiptNumber: 'R26-000001',
      status: 'PENDING_VALIDATION',
      amount: '650000.50',
      currencyCode: 'GNF',
      method: 'MOBILE_MONEY',
      mobileOperator: 'Operator X',
      isBackdated: false,
      recordedBy: 'ACCOUNTANT PAYA',
      className: 'CP A',
      remainingAmount: '599999.50',
    });
    expect(reply.body.lines).toHaveLength(2);
    h.ids.first = reply.body.paymentId as string;
    expect(await movements()).toEqual([
      { direction: 'IN', status: 'PENDING', amount: '650000.50' },
    ]);
  });

  it('counts a pending payment in what remains to collect, not in what is paid', async () => {
    const all = await dues('Awa');
    expect(all.totals).toMatchObject({
      paidAmount: '0.00',
      pendingAmount: '650000.50',
      remainingAmount: '599999.50',
    });
    expect(all.lines.find((line) => line.feeTypeId === h.id('fee:Inscription'))?.situation).toBe(
      'UNPAID',
    );
  });

  it('refuses a payment above what remains, a fee not owed and a repeated fee', async () => {
    expect((await pay('Awa', { 'Tranche 1': '599999.51' })).body.code).toBe('PAYMENT_ABOVE_DUE');
    expect((await pay('Awa', { Inscription: '1' })).body.code).toBe('PAYMENT_ABOVE_DUE');
    expect((await pay('Awa', { Reinscription: '1000' })).body.code).toBe('FEE_NOT_OWED');
    expect((await pay('Awa', { 'Tranche 1': '0' })).status).toBe(400);
    expect((await pay('Awa', { 'Tranche 1': '-5' })).status).toBe(400);
    const twice = await h.call('POST', '/payments', ACCOUNTANT, {
      enrollmentId: h.id('Awa'),
      items: [
        { feeTypeId: h.id('fee:Tranche 1'), amount: '10' },
        { feeTypeId: h.id('fee:Tranche 1'), amount: '10' },
      ],
    });
    expect(twice.body.code).toBe('FEE_NOT_OWED');
    // A refusal takes no receipt number: the next receipt follows the first.
    const next = await pay('Binta', { Inscription: '100000' });
    expect(next.body.receiptNumber).toBe('R26-000002');
    expect(next.body.method).toBeNull();
    h.ids.second = next.body.paymentId as string;
  });

  it('keeps recording to PAYMENT_RECORD and reading to PAYMENT_READ', async () => {
    expect((await pay('Awa', { 'Tranche 1': '10' }, {}, TEACHER)).status).toBe(403);
    expect((await h.call('GET', `/payments/${h.id('first')}`, TEACHER)).status).toBe(403);
    expect(
      (await h.call('POST', '/payments/query', TEACHER, { yearId: h.id('year') })).status,
    ).toBe(403);
    expect((await h.call('GET', `/payments/${h.id('first')}`, 'PAYB:DIRECTOR')).status).toBe(404);
    expect((await pay('Awa', { 'Tranche 1': '10' }, {}, 'PAYB:DIRECTOR')).body.code).toBe(
      'ENROLLMENT_UNKNOWN',
    );
  });
});

describe('receipt numbers and backdating (TP-30)', () => {
  it('numbers concurrent payments without a gap nor a repeat, never above what is owed', async () => {
    // Eight payments of 100 000 at once on a remainder of 599 999.50: five pass, three do not.
    const replies = await Promise.all(
      Array.from({ length: 8 }, () => pay('Awa', { 'Tranche 1': '100000' })),
    );
    const passed = replies.filter((reply) => reply.status === 201);
    expect(passed).toHaveLength(5);
    expect(replies.filter((reply) => reply.body.code === 'PAYMENT_ABOVE_DUE')).toHaveLength(3);
    const ranks = await h.db('PAYA', (db) =>
      db.query<{ receipt_rank: number }>('SELECT receipt_rank FROM payments ORDER BY receipt_rank'),
    );
    expect(ranks.rows.map((row) => row.receipt_rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect((await dues('Awa')).totals.remainingAmount).toBe('99999.50');
  });

  it('backdates with a reason, marks the payment, and audits it', async () => {
    expect((await pay('Binta', { Inscription: '1000' }, { paidOn: daysAgo(3) })).body.code).toBe(
      'BACKDATE_REASON_REQUIRED',
    );
    expect(
      (await pay('Binta', { Inscription: '1000' }, { paidOn: daysAgo(-2), backdateReason: 'x' }))
        .body.code,
    ).toBe('PAYMENT_DATE_IN_FUTURE');
    const backdated = await pay(
      'Binta',
      { Inscription: '1000' },
      { paidOn: daysAgo(3), backdateReason: 'Paid on Friday, entered on Monday' },
    );
    expect(backdated.status).toBe(201);
    expect(backdated.body).toMatchObject({ isBackdated: true, paidOn: daysAgo(3) });
    const audit = await h.db('PAYA', (db) =>
      db.query<{ reason: string }>(
        `SELECT reason FROM audit_logs WHERE action = 'BACKDATE' AND entity_id = $1`,
        [backdated.body.paymentId],
      ),
    );
    expect(audit.rows).toEqual([{ reason: 'Paid on Friday, entered on Monday' }]);
  });

  it('backdates beyond the delay of the school only with the dedicated permission', async () => {
    const old = { paidOn: daysAgo(30), backdateReason: 'Late entry of a paper receipt' };
    expect((await pay('Binta', { Inscription: '1000' }, old)).status).toBe(403);
    const allowed = await pay('Binta', { Inscription: '1000' }, old, DIRECTOR);
    expect(allowed.status).toBe(201);
    expect(allowed.body.isBackdated).toBe(true);
  });
});

describe('validation, cancellation and reversal of receipts (TP-31)', () => {
  it('lists the pending receipts with their total', async () => {
    const pending = await h.call('POST', '/payments/query', ACCOUNTANT, {
      yearId: h.id('year'),
      status: 'PENDING_VALIDATION',
    });
    expect(pending.body.total).toBe(9);
    expect(pending.body.totalAmount).toBe('1252000.50');
    const found = await h.call('POST', '/payments/query', ACCOUNTANT, {
      yearId: h.id('year'),
      search: 'R26-000002',
    });
    expect(found.body.items).toEqual([
      expect.objectContaining({ receiptNumber: 'R26-000002', studentName: 'Binta Testeur' }),
    ]);
  });

  it('validates a batch: only then does it count as paid and in the cash balance', async () => {
    expect(
      (await h.call('POST', '/payments/validate', TEACHER, { ids: [h.id('first')] })).status,
    ).toBe(403);
    const validated = await h.call('POST', '/payments/validate', ACCOUNTANT, {
      ids: [h.id('first'), h.id('second')],
    });
    expect(validated.body).toEqual({ validated: 2 });
    const all = await dues('Awa');
    expect(all.totals).toMatchObject({ paidAmount: '650000.50', pendingAmount: '500000.00' });
    expect(all.lines.find((line) => line.feeTypeId === h.id('fee:Inscription'))?.situation).toBe(
      'SETTLED',
    );
    expect(all.lines.find((line) => line.feeTypeId === h.id('fee:Tranche 1'))?.situation).toBe(
      'PARTIAL',
    );
    const receipt = await h.call('GET', `/payments/${h.id('first')}`, ACCOUNTANT);
    expect(receipt.body).toMatchObject({ status: 'VALIDATED', validatedBy: 'ACCOUNTANT PAYA' });
  });

  it('validates all or nothing when a receipt is no longer pending', async () => {
    const pending = (
      await h.call('POST', '/payments/query', ACCOUNTANT, {
        yearId: h.id('year'),
        status: 'PENDING_VALIDATION',
        enrollmentId: h.id('Awa'),
      })
    ).body.items as { paymentId: string }[];
    h.ids.third = pending[0]?.paymentId ?? '';
    h.ids.fourth = pending[1]?.paymentId ?? '';
    const mixed = await h.call('POST', '/payments/validate', ACCOUNTANT, {
      ids: [h.id('third'), h.id('first')],
    });
    expect(mixed.body.code).toBe('PAYMENT_NOT_PENDING');
    expect((await h.call('GET', `/payments/${h.id('third')}`, ACCOUNTANT)).body.status).toBe(
      'PENDING_VALIDATION',
    );
  });

  it('cancels a pending receipt with a reason: it no longer counts and keeps its number', async () => {
    const path = `/payments/${h.id('third')}/cancel`;
    expect((await h.call('POST', path, ACCOUNTANT, {})).status).toBe(400);
    const cancelled = await h.call('POST', path, ACCOUNTANT, { reason: 'Entered twice' });
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', closeReason: 'Entered twice' });
    expect((await h.call('POST', path, ACCOUNTANT, { reason: 'Again' })).body.code).toBe(
      'PAYMENT_CLOSED',
    );
    expect((await dues('Awa')).totals.pendingAmount).toBe('400000.00');
    // The number of the cancelled receipt is never given again.
    const next = await pay('Awa', { 'Tranche 1': '100000' });
    expect(next.body.receiptNumber).toBe('R26-000010');
  });

  it('reverses a validated receipt by an opposite movement, with PAYMENT_REVERSE only', async () => {
    const path = `/payments/${h.id('first')}/cancel`;
    expect((await h.call('POST', path, ACCOUNTANT, { reason: 'Wrong student' })).status).toBe(403);
    const reversed = await h.call('POST', path, DIRECTOR, { reason: 'Wrong student' });
    expect(reversed.body).toMatchObject({ status: 'REVERSED', closeReason: 'Wrong student' });
    expect((await dues('Awa')).totals.paidAmount).toBe('0.00');
    const cash = await h.db('PAYA', (db) =>
      db.query<{ direction: string; status: string; amount: string; source_type: string }>(
        `SELECT direction, status, amount::text, source_type FROM cash_movements
          WHERE source_id = $1 ORDER BY direction`,
        [h.id('first')],
      ),
    );
    expect(cash.rows).toEqual([
      { direction: 'IN', status: 'VALIDATED', amount: '650000.50', source_type: 'PAYMENT' },
      {
        direction: 'OUT',
        status: 'VALIDATED',
        amount: '650000.50',
        source_type: 'PAYMENT_REVERSAL',
      },
    ]);
    const audit = await h.db('PAYA', (db) =>
      db.query<{ action: string; reason: string }>(
        `SELECT action, reason FROM audit_logs WHERE action = 'REVERSAL' AND entity_id = $1`,
        [h.id('first')],
      ),
    );
    expect(audit.rows).toEqual([{ action: 'REVERSAL', reason: 'Wrong student' }]);
  });

  it('never lets a settled movement, an allocation or a receipt number be rewritten', async () => {
    const attempts = [
      "UPDATE cash_movements SET amount = 1 WHERE status = 'VALIDATED'",
      "DELETE FROM cash_movements WHERE status = 'VALIDATED'",
      "UPDATE cash_movements SET status = 'PENDING' WHERE status = 'CANCELLED'",
      "UPDATE cash_movements SET amount = amount + 1 WHERE status = 'PENDING'",
      'UPDATE payment_allocations SET amount = 1',
      'DELETE FROM payment_allocations',
      "UPDATE payments SET receipt_number = 'R26-000001' WHERE receipt_rank = 2",
      "UPDATE payments SET status = 'VALIDATED' WHERE status = 'PENDING_VALIDATION'",
    ];
    for (const sql of attempts) await expect(h.db('PAYA', (db) => db.query(sql))).rejects.toThrow();
  });

  it('audits every step without any name', async () => {
    const audit = await h.db('PAYA', (db) =>
      db.query<{ content: string }>(
        `SELECT concat(description, reason, before_state::text, after_state::text) AS content
           FROM audit_logs WHERE entity = 'payments'`,
      ),
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(15);
    expect(audit.rows.some((row) => /Testeur|Awa|Binta/.test(row.content))).toBe(false);
  });
});
