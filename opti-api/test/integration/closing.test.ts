import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'CLO:DIRECTOR';
const ACCOUNTANT = 'CLO:ACCOUNTANT';
const TEACHER = 'CLO:TEACHER';

type Item = { code: string; count: number; isBlocking: boolean };
type Period = {
  gradingPeriodId: string;
  rank: number;
  name: string;
  weight: string;
  startsOn: string;
  endsOn: string;
  status: string;
};
type Section = { sectionId: string; sectionCode: string; rules: object; periods: Period[] };

const check = () => h.call('GET', `/years/${h.id('year')}/closing-check`, DIRECTOR);
const codes = (items: unknown): [string, number, boolean][] =>
  (items as Item[]).map((item) => [item.code, item.count, item.isBlocking]);
const primary = async (): Promise<Section> => {
  const sections = (await h.call('GET', `/grading/settings?yearId=${h.id('year')}`, DIRECTOR)).body
    .sections as Section[];
  const found = sections.find((section) => section.sectionCode === 'PRIMARY');
  if (!found) throw new Error('No primary section');
  return found;
};
const openPeriodsInTable = async (): Promise<number> => {
  const found = await h.db('CLO', (db) =>
    db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM grading_periods
        WHERE school_year_id = $1 AND status = 'OPEN' AND is_active`,
      [h.id('year')],
    ),
  );
  return found.rows[0]?.count ?? 0;
};

beforeAll(async () => {
  await h.start();
  await h.open(
    'CLO',
    ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'],
    ['EXPENSES', 'STAFF', 'PAYROLL', 'ACADEMICS'],
  );
  await h.structure('CLO', ['CP A']);
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620000401');
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION');
  await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, ACCOUNTANT, {
    items: [{ feeTypeId: h.id('fee:Tranche 1'), amount: '100000' }],
  });
  const paid = await h.call('POST', '/payments', ACCOUNTANT, {
    enrollmentId: h.id('Awa'),
    items: [{ feeTypeId: h.id('fee:Tranche 1'), amount: '10000' }],
    method: 'CASH',
  });
  h.ids.payment = paid.body.paymentId as string;
  const today = await h.db('CLO', (db) =>
    db.query<{ today: string }>(
      `SELECT to_char((now() AT TIME ZONE 'Africa/Conakry')::date, 'YYYY-MM-DD') AS today`,
    ),
  );
  const types = (await h.call('GET', '/expense-types', ACCOUNTANT)).body.items as {
    expenseTypeId: string;
  }[];
  const spent = await h.call('POST', '/expenses', ACCOUNTANT, {
    yearId: h.id('year'),
    expenseTypeId: types[0]?.expenseTypeId,
    amount: '5000',
    spentOn: today.rows[0]?.today,
    description: 'Craie',
    method: 'CASH',
  });
  h.ids.expense = spent.body.expenseId as string;
  await h.call('POST', '/grading/settings/propose', DIRECTOR, { yearId: h.id('year') });
  const staff = await h.call('POST', '/staff', DIRECTOR, {
    kind: 'EMPLOYEE',
    firstName: 'Gardien',
    lastName: 'Agent',
    jobTitle: 'Gardien',
    gender: 'MALE',
    phone: '+224620000402',
    email: 'guard@closing.example.org',
  });
  await h.call('PUT', `/payroll/staff/${String(staff.body.staffMemberId)}/salary`, ACCOUNTANT, {
    baseSalary: '1000000',
  });
  await h.call('POST', '/salary-advances', ACCOUNTANT, {
    yearId: h.id('year'),
    staffMemberId: staff.body.staffMemberId,
    amount: '100000',
    payrollMonth: '2026-11',
  });
});

afterAll(async () => {
  await h.stop();
});

describe('TP-56 closing of the school year (step 7.4)', () => {
  it('lists what the year leaves open, the blocking points first', async () => {
    const read = await check();
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ canClose: false, lastMonth: '2027-07', status: 'OPEN' });
    expect(codes(read.body.items)).toEqual([
      ['PENDING_PAYMENTS', 1, true],
      ['PENDING_EXPENSES', 1, true],
      // The proposal opens the periods of the four sections (3 + 3 + 3 + 2), but only the
      // primary section has a class: its three periods are the only ones to hold grades.
      ['OPEN_PERIODS', 3, true],
      ['UNPAID_LAST_MONTH', 1, false],
      ['PENDING_ADVANCES', 1, false],
      ['NOT_REENROLLED', 1, false],
      ['BEFORE_END_DATE', 1, false],
    ]);
    expect((await h.call('GET', `/years/${h.id('year')}/closing-check`, TEACHER)).status).toBe(403);
    expect((await h.call('GET', `/years/${h.id('year')}/closing-check`, ACCOUNTANT)).status).toBe(
      403,
    );
  });

  it('refuses the closing while a point blocks it, and writes nothing', async () => {
    const refused = await h.call('POST', `/years/${h.id('year')}/close`, DIRECTOR, {
      reason: 'Fin de l annee',
    });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SCHOOL_YEAR_CLOSE_BLOCKED');
    expect(
      ((refused.body.details as { blockers: Item[] }).blockers ?? []).map((item) => item.code),
    ).toEqual(['PENDING_PAYMENTS', 'PENDING_EXPENSES', 'OPEN_PERIODS']);
    const year = await h.db('CLO', (db) =>
      db.query<{ status: string }>('SELECT status FROM school_years WHERE school_year_id = $1', [
        h.id('year'),
      ]),
    );
    expect(year.rows[0]?.status).toBe('OPEN');
  });

  it('never counts a period removed from the rules: it stays inactive and can no longer close', async () => {
    const section = await primary();
    const third = section.periods.find((period) => period.rank === 3);
    const saved = await h.call('PUT', '/grading/settings', DIRECTOR, {
      yearId: h.id('year'),
      sectionId: section.sectionId,
      ...section.rules,
      periods: section.periods
        .filter((period) => period.rank < 3)
        .map(({ rank, name, weight, startsOn, endsOn }) => ({
          rank,
          name,
          weight,
          startsOn,
          endsOn,
        })),
    });
    expect(saved.status).toBe(200);
    const removed = await h.db('CLO', (db) =>
      db.query<{ is_active: boolean; status: string }>(
        'SELECT is_active, status FROM grading_periods WHERE grading_period_id = $1',
        [third?.gradingPeriodId],
      ),
    );
    expect(removed.rows[0]).toEqual({ is_active: false, status: 'OPEN' });
    const refused = await h.call(
      'POST',
      `/grading/periods/${String(third?.gradingPeriodId)}/close`,
      DIRECTOR,
      {},
    );
    expect(refused.status).toBe(404);
    expect(codes((await check()).body.items)).toContainEqual(['OPEN_PERIODS', 2, true]);
  });

  it('closes once the receipts, the expenses and the periods are settled, the warnings aside', async () => {
    await h.call('POST', '/payments/validate', ACCOUNTANT, { ids: [h.id('payment')] });
    await h.call('POST', '/expenses/validate', DIRECTOR, { ids: [h.id('expense')] });
    // Only the periods the results of a class can close: those of the primary section.
    for (const period of (await primary()).periods)
      if (period.status === 'OPEN')
        await h.call('POST', `/grading/periods/${period.gradingPeriodId}/close`, DIRECTOR, {});
    const ready = await check();
    expect(ready.body.canClose).toBe(true);
    expect(codes(ready.body.items).every(([, , isBlocking]) => !isBlocking)).toBe(true);
    // The sections without class keep their 3 + 3 + 2 periods open: they never blocked.
    expect(await openPeriodsInTable()).toBe(8);
    const closed = await h.call('POST', `/years/${h.id('year')}/close`, DIRECTOR, {
      reason: 'Fin de l annee',
    });
    expect(closed.body).toMatchObject({ status: 'CLOSED', closeReason: 'Fin de l annee' });
    // The next year opens by hand; the closed one never closes twice.
    expect((await check()).body.canClose).toBe(false);
    const again = await h.call('POST', `/years/${h.id('year')}/close`, DIRECTOR, {
      reason: 'Encore',
    });
    expect(again.body.code).toBe('TRANSITION_NOT_ALLOWED');
  });
});
