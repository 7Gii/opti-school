import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'PRLA:DIRECTOR';
const ACCOUNTANT = 'PRLA:ACCOUNTANT';
const TEACHER = 'PRLA:TEACHER';
// November 2026 has 21 days from Monday to Friday.
const MONTH = '2026-11';

type Line = {
  staffMemberId: string;
  baseSalary: string | null;
  advanceAmount: string;
  payment: Record<string, unknown> | null;
};

const hire = (firstName: string, phone: string, more: object = {}): Promise<Reply> =>
  h.call('POST', '/staff', DIRECTOR, {
    kind: 'EMPLOYEE',
    firstName,
    lastName: 'Agent',
    jobTitle: 'Gardien',
    gender: 'MALE',
    phone,
    email: `staff${phone.replace(/\D/g, '')}@example.org`,
    ...more,
  });

const line = async (name: string): Promise<Line | undefined> =>
  ((await h.call('GET', `/payroll?month=${MONTH}`, ACCOUNTANT)).body.lines as Line[]).find(
    (item) => item.staffMemberId === h.id(name),
  );

async function movements(): Promise<{ direction: string; category: string; amount: string }[]> {
  const result = await h.db('PRLA', (db) =>
    db.query<{ direction: string; category: string; amount: string }>(
      `SELECT direction, category, amount::text FROM cash_movements WHERE status = 'VALIDATED'
        ORDER BY created_at, direction`,
    ),
  );
  return result.rows;
}

beforeAll(async () => {
  await h.start();
  await h.open('PRLA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['STAFF', 'PAYROLL']);
  await h.structure('PRLA', ['CP A']);
});

afterAll(async () => {
  await h.stop();
});

describe('TP-44 staff sheets (US-30)', () => {
  it('numbers the sheets and keeps the phone unique', async () => {
    const first = await hire('Premier', '+224620000101');
    expect(first.status).toBe(201);
    expect(first.body.staffNumber).toBe('PRS-0001');
    expect(first.body.payrollGroup).toBe('MANAGEMENT');
    h.ids.first = first.body.staffMemberId as string;
    expect((await hire('Double', '+224620000101')).body.code).toBe('STAFF_PHONE_TAKEN');
    expect((await hire('Faux', 'abc@def')).status).toBe(400);
  });

  it('places a teacher in its section and derives the pay group', async () => {
    const missing = await hire('Prof', '+224620000102', { kind: 'TEACHER', jobTitle: 'Maitre' });
    expect(missing.body.code).toBe('STAFF_SECTION_REQUIRED');
    const teacher = await hire('Prof', '+224620000102', {
      kind: 'TEACHER',
      jobTitle: 'Maitre',
      sectionId: h.id('section'),
      userId: h.userIds['PRLA:TEACHER'],
    });
    expect(teacher.body).toMatchObject({
      staffNumber: 'PRS-0003',
      payrollGroup: 'PRIMARY',
      sectionCode: 'PRIMARY',
      userId: h.userIds['PRLA:TEACHER'],
    });
    h.ids.teacher = teacher.body.staffMemberId as string;
    const taken = await h.call('PATCH', `/staff/${h.id('first')}`, DIRECTOR, {
      userId: h.userIds['PRLA:TEACHER'],
    });
    expect(taken.body.code).toBe('STAFF_ACCOUNT_TAKEN');
  });

  it('keeps the sheets from who has no right, and the salary from who keeps the sheets only', async () => {
    expect((await h.call('POST', '/staff/query', TEACHER, {})).status).toBe(403);
    // The accountant runs the payroll but reaches the sheets only through a mandate.
    expect((await h.call('POST', '/staff/query', ACCOUNTANT, {})).status).toBe(403);
    expect((await hire('Refus', '+224620000109')).status).toBe(201);
    const list = await h.call('POST', '/staff/query', DIRECTOR, { search: 'prof' });
    expect(list.body.total).toBe(1);
    const sheet = await h.call('GET', `/staff/${h.id('teacher')}`, DIRECTOR);
    expect(sheet.body.documents).toEqual([]);
    expect(sheet.body.baseSalary).toBeNull();
  });

  it('changes a sheet, switches a person off and audits without personal content', async () => {
    const changed = await h.call('PATCH', `/staff/${h.id('first')}`, DIRECTOR, {
      jobTitle: 'Chef gardien',
      neighborhood: 'Quartier Test',
    });
    expect(changed.body.jobTitle).toBe('Chef gardien');
    const audit = await h.db('PRLA', (db) =>
      db.query<{ text: string }>(
        `SELECT concat(description, before_state::text, after_state::text) AS text
           FROM audit_logs WHERE entity = 'staff_members'`,
      ),
    );
    expect(audit.rows.length).toBeGreaterThan(2);
    for (const row of audit.rows) expect(row.text).not.toMatch(/Premier|Agent|62000|Quartier/);
  });
});

describe('TP-45 monthly pay and salary advances (US-32, US-33)', () => {
  const pay = (name: string, more: object = {}): Promise<Reply> =>
    h.call('POST', `/payroll/${MONTH}/pay`, ACCOUNTANT, {
      yearId: h.id('year'),
      staffMemberId: h.id(name),
      method: 'CASH',
      ...more,
    });
  const advance = (name: string, amount: string, more: object = {}): Promise<Reply> =>
    h.call('POST', '/salary-advances', ACCOUNTANT, {
      yearId: h.id('year'),
      staffMemberId: h.id(name),
      amount,
      payrollMonth: MONTH,
      method: 'CASH',
      ...more,
    });

  it('needs a salary before any pay or advance', async () => {
    expect((await pay('first')).body.code).toBe('PAYROLL_SALARY_MISSING');
    expect((await advance('first', '1000')).body.code).toBe('PAYROLL_SALARY_MISSING');
    const path = `/payroll/staff/${h.id('first')}/salary`;
    expect((await h.call('PUT', path, TEACHER, { baseSalary: '2100000' })).status).toBe(403);
    expect((await h.call('PUT', path, ACCOUNTANT, { baseSalary: '2100000' })).status).toBe(200);
    await h.call('PUT', `/payroll/staff/${h.id('teacher')}/salary`, ACCOUNTANT, {
      baseSalary: '1500000',
    });
    const sheet = await h.call('GET', `/payroll?month=${MONTH}&group=MANAGEMENT`, ACCOUNTANT);
    expect(sheet.body.workingDays).toBe(21);
    expect(
      (sheet.body.lines as Line[]).some((item) => item.staffMemberId === h.id('teacher')),
    ).toBe(false);
  });

  it('hands an advance that leaves the cash and waits for the pay of its month', async () => {
    const granted = await advance('first', '300000', { reason: 'Avance sur salaire' });
    expect(granted.status).toBe(201);
    expect(granted.body).toMatchObject({ status: 'GRANTED', payrollMonth: MONTH });
    h.ids.advance = granted.body.salaryAdvanceId as string;
    expect((await advance('first', '1800000')).body.code).toBe('ADVANCE_EXCEEDS_SALARY');
    expect(await movements()).toEqual([
      { direction: 'OUT', category: 'SALARY_ADVANCE', amount: '300000.00' },
    ]);
    expect((await line('first'))?.advanceAmount).toBe('300000.00');
  });

  it('pays the month: salary minus absences minus advances, once', async () => {
    expect((await pay('first', { absenceDays: 40 })).status).toBe(400);
    const paid = await pay('first', { absenceDays: 2 });
    expect(paid.status).toBe(201);
    // 2 100 000 / 21 days x 2 days = 200 000 of absence, 300 000 of advance.
    expect((await line('first'))?.payment).toMatchObject({
      workingDays: 21,
      absenceDeduction: '200000.00',
      advanceDeduction: '300000.00',
      netAmount: '1600000.00',
    });
    h.ids.payment = String((await line('first'))?.payment?.payrollPaymentId);
    expect((await movements()).at(-1)).toEqual({
      direction: 'OUT',
      category: 'PAYROLL',
      amount: '1600000.00',
    });
    expect((await pay('first')).body.code).toBe('PAYROLL_ALREADY_PAID');
    expect((await advance('first', '1000')).body.code).toBe('PAYROLL_ALREADY_PAID');
    const advances = await h.call('POST', '/salary-advances/query', ACCOUNTANT, { month: MONTH });
    expect((advances.body.items as { status: string }[]).map((item) => item.status)).toEqual([
      'DEDUCTED',
    ]);
    const cancel = await h.call('POST', `/salary-advances/${h.id('advance')}/cancel`, ACCOUNTANT, {
      reason: 'Trop tard',
    });
    expect(cancel.body.code).toBe('ADVANCE_CLOSED');
  });

  it('cancels a pay with a reason: the cash comes back and the advance waits again', async () => {
    const path = `/payroll/payments/${h.id('payment')}/cancel`;
    expect((await h.call('POST', path, ACCOUNTANT, {})).status).toBe(400);
    const cancelled = await h.call('POST', path, ACCOUNTANT, { reason: 'Erreur de jours' });
    expect(cancelled.body.status).toBe('CANCELLED');
    expect((await movements()).at(-1)).toEqual({
      direction: 'IN',
      category: 'PAYROLL_REVERSAL',
      amount: '1600000.00',
    });
    expect((await line('first'))?.payment).toBeNull();
    expect((await line('first'))?.advanceAmount).toBe('300000.00');
    expect((await h.call('POST', path, ACCOUNTANT, { reason: 'Encore' })).body.code).toBe(
      'PAYROLL_CLOSED',
    );
    await expect(
      h.db('PRLA', (db) => db.query('UPDATE payroll_payments SET net_amount = 1')),
    ).rejects.toThrow(/never changed/);
    const back = await h.call('POST', `/salary-advances/${h.id('advance')}/cancel`, ACCOUNTANT, {
      reason: 'Avance rendue',
    });
    expect(back.body.status).toBe('CANCELLED');
    expect((await movements()).at(-1)).toEqual({
      direction: 'IN',
      category: 'SALARY_ADVANCE_REVERSAL',
      amount: '300000.00',
    });
    expect((await pay('first')).status).toBe(201);
    expect((await line('first'))?.payment).toMatchObject({ netAmount: '2100000.00' });
  });

  it('keeps every amount out of the audit log of the payroll', async () => {
    const audit = await h.db('PRLA', (db) =>
      db.query<{ text: string }>(
        `SELECT concat(description, before_state::text, after_state::text) AS text
           FROM audit_logs WHERE entity IN ('payroll_payments', 'salary_advances')`,
      ),
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(5);
    for (const row of audit.rows) expect(row.text).not.toMatch(/2100000|1600000|300000/);
  });
});
