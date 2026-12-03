import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'WAVA:DIRECTOR';
const ACCOUNTANT = 'WAVA:ACCOUNTANT';
const TEACHER = 'WAVA:TEACHER';

type Line = {
  feeTypeId: string;
  grossAmount: string;
  waivedAmount: string;
  expectedAmount: string;
  remainingAmount: string;
  situation: string;
};
type Dues = { currencyCode: string; lines: Line[]; totals: Record<string, string> };

async function dues(name: string): Promise<Dues> {
  const reply = await h.call('GET', `/enrollments/${h.id(name)}/dues`, ACCOUNTANT);
  expect(reply.status).toBe(200);
  return reply.body as unknown as Dues;
}
const line = (all: Dues, fee: string): Line | undefined =>
  all.lines.find((item) => item.feeTypeId === h.id(`fee:${fee}`));

beforeAll(async () => {
  await h.start();
  await h.open('WAVA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER']);
  await h.open('WAVB', ['DIRECTOR']);
  await h.structure('WAVA', ['CP A', 'CP B']);
  await h.feeType(ACCOUNTANT, 'Inscription', 'REGISTRATION');
  await h.feeType(ACCOUNTANT, 'Reinscription', 'RE_REGISTRATION');
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION');
  await h.feeType(ACCOUNTANT, 'Tranche 2', 'TUITION');
  await h.feeType(ACCOUNTANT, 'Assurance', 'INSURANCE');
  await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, ACCOUNTANT, {
    items: [
      { feeTypeId: h.id('fee:Inscription'), amount: '250000' },
      { feeTypeId: h.id('fee:Reinscription'), amount: '150000' },
      { feeTypeId: h.id('fee:Tranche 1'), amount: '1000000' },
      { feeTypeId: h.id('fee:Tranche 2'), amount: '999999.99' },
      { feeTypeId: h.id('fee:Assurance'), amount: '50000' },
    ],
  });
  await h.student(ACCOUNTANT, 'Awa', 'CP A', '+224620100001');
  await h.student(ACCOUNTANT, 'Binta', 'CP A', '+224620100002');
  await h.student(ACCOUNTANT, 'Coumba', 'CP A', '+224620100003');
  await h.student(ACCOUNTANT, 'Dalanda', 'CP B', '+224620100004');
});

afterAll(() => h.stop());

describe('what an enrollment owes, waivers and prorata (TP-28)', () => {
  it('owes the grid of its class: registration for a new student, never re-registration', async () => {
    const all = await dues('Awa');
    expect(all.currencyCode).toBe('GNF');
    expect(all.lines.map((item) => item.feeTypeId)).toEqual([
      h.id('fee:Inscription'),
      h.id('fee:Tranche 1'),
      h.id('fee:Tranche 2'),
      h.id('fee:Assurance'),
    ]);
    expect(all.totals).toMatchObject({
      grossAmount: '2299999.99',
      waivedAmount: '0.00',
      expectedAmount: '2299999.99',
      paidAmount: '0.00',
      remainingAmount: '2299999.99',
    });
    expect(all.lines.every((item) => item.situation === 'UNPAID')).toBe(true);
    // A class without a grid owes nothing.
    expect((await dues('Dalanda')).lines).toEqual([]);
  });

  it('follows a change of the grid at once', async () => {
    await h.call('PUT', `/classes/${h.id('class:CP A')}/fees`, ACCOUNTANT, {
      items: [{ feeTypeId: h.id('fee:Assurance'), amount: '60000' }],
    });
    expect(line(await dues('Awa'), 'Assurance')?.expectedAmount).toBe('60000.00');
  });

  it('keeps the waivers to the director and the prorata to whoever manages the fees', async () => {
    const grant = { kind: 'PROTECTED_REGISTRATION', enrollmentId: h.id('Awa') };
    expect((await h.call('POST', '/waivers', ACCOUNTANT, grant)).status).toBe(403);
    expect((await h.call('POST', '/waivers', TEACHER, grant)).status).toBe(403);
    expect(
      (await h.call('POST', '/prorata-types', TEACHER, { name: 'Demi', rate: '50' })).status,
    ).toBe(403);
    expect((await h.call('GET', `/enrollments/${h.id('Awa')}/dues`, TEACHER)).status).toBe(403);
    expect((await h.call('GET', `/waivers?yearId=${h.id('year')}`, TEACHER)).status).toBe(403);
  });

  it('protects a registration: the registration is no longer owed', async () => {
    const granted = await h.call('POST', '/waivers', DIRECTOR, {
      kind: 'PROTECTED_REGISTRATION',
      enrollmentId: h.id('Awa'),
      reason: 'Staff child',
    });
    expect(granted.status).toBe(201);
    h.ids.protection = (granted.body.waiverIds as string[])[0] ?? '';
    const registration = line(await dues('Awa'), 'Inscription');
    expect(registration).toMatchObject({
      waivedAmount: '250000.00',
      expectedAmount: '0.00',
      situation: 'EXEMPT',
    });
    expect(
      (
        await h.call('POST', '/waivers', DIRECTOR, {
          kind: 'PROTECTED_REGISTRATION',
          enrollmentId: h.id('Awa'),
        })
      ).body.code,
    ).toBe('WAIVER_EXISTS');
  });

  it('grants a discount on one fee type, never above the fee', async () => {
    const body = {
      kind: 'DISCOUNT',
      enrollmentId: h.id('Awa'),
      feeTypeId: h.id('fee:Tranche 1'),
    };
    expect(
      (await h.call('POST', '/waivers', DIRECTOR, { ...body, amount: '1000000.01' })).body.code,
    ).toBe('DISCOUNT_TOO_HIGH');
    expect((await h.call('POST', '/waivers', DIRECTOR, { ...body, amount: '0' })).status).toBe(400);
    expect((await h.call('POST', '/waivers', DIRECTOR, { ...body, amount: '200000' })).status).toBe(
      201,
    );
    expect(line(await dues('Awa'), 'Tranche 1')).toMatchObject({
      waivedAmount: '200000.00',
      expectedAmount: '800000.00',
      situation: 'UNPAID',
    });
  });

  it('offers installments by a scholarship: those named, or every tuition installment', async () => {
    expect(
      (
        await h.call('POST', '/waivers', DIRECTOR, {
          kind: 'SCHOLARSHIP',
          enrollmentId: h.id('Binta'),
          feeTypeIds: [h.id('fee:Assurance')],
        })
      ).body.code,
    ).toBe('FEE_TYPE_UNKNOWN');
    const named = await h.call('POST', '/waivers', DIRECTOR, {
      kind: 'SCHOLARSHIP',
      enrollmentId: h.id('Binta'),
      feeTypeIds: [h.id('fee:Tranche 2')],
    });
    expect(named.status).toBe(201);
    let all = await dues('Binta');
    expect(line(all, 'Tranche 2')?.situation).toBe('EXEMPT');
    expect(line(all, 'Tranche 1')?.expectedAmount).toBe('1000000.00');
    await h.call('POST', '/waivers', DIRECTOR, {
      kind: 'SCHOLARSHIP',
      enrollmentId: h.id('Coumba'),
    });
    all = await dues('Coumba');
    expect(line(all, 'Tranche 1')?.situation).toBe('EXEMPT');
    expect(line(all, 'Tranche 2')?.situation).toBe('EXEMPT');
    // Registration and insurance stay owed by a scholarship holder.
    expect(all.totals.expectedAmount).toBe('310000.00');
  });

  it('applies a prorata to each tuition installment only, rounded to the cent', async () => {
    const type = await h.call('POST', '/prorata-types', ACCOUNTANT, {
      name: 'Tiers',
      rate: '33.33',
    });
    expect(type.status).toBe(201);
    h.ids.third = type.body.prorataTypeId as string;
    expect(
      (await h.call('POST', '/prorata-types', ACCOUNTANT, { name: 'tiers', rate: '40' })).body.code,
    ).toBe('PRORATA_TYPE_EXISTS');
    expect(
      (await h.call('POST', '/prorata-types', ACCOUNTANT, { name: 'Tout', rate: '100' })).status,
    ).toBe(400);
    const assigned = await h.call('POST', '/prorata-types/assign', ACCOUNTANT, {
      prorataTypeId: h.id('third'),
      enrollmentIds: [h.id('Awa'), h.id('Binta')],
    });
    expect(assigned.body).toEqual({ assigned: 2 });
    const all = await dues('Awa');
    // 33.33 % of 1 000 000 is owed, less the discount of 200 000.
    expect(line(all, 'Tranche 1')).toMatchObject({
      waivedAmount: '866700.00',
      expectedAmount: '133300.00',
    });
    // 33.33 % of 999 999.99 is 333 300.00 once rounded.
    expect(line(all, 'Tranche 2')?.expectedAmount).toBe('333300.00');
    expect(line(all, 'Assurance')?.expectedAmount).toBe('60000.00');
  });

  it('replaces a prorata by another and keeps the former in the history', async () => {
    const half = await h.call('POST', '/prorata-types', ACCOUNTANT, { name: 'Demi', rate: '50' });
    await h.call('POST', '/prorata-types/assign', ACCOUNTANT, {
      prorataTypeId: half.body.prorataTypeId,
      enrollmentIds: [h.id('Binta')],
    });
    expect(line(await dues('Binta'), 'Tranche 1')?.expectedAmount).toBe('500000.00');
    const history = (
      await h.call(
        'GET',
        `/waivers?yearId=${h.id('year')}&kind=PRORATA&enrollmentId=${h.id('Binta')}`,
        ACCOUNTANT,
      )
    ).body.items as { isActive: boolean; rate: string; prorataTypeName: string }[];
    expect(history.map((item) => [item.isActive, item.rate])).toEqual([
      [true, '50.00'],
      [false, '33.33'],
    ]);
    const active = (
      await h.call(
        'GET',
        `/waivers?yearId=${h.id('year')}&kind=PRORATA&activeOnly=true`,
        ACCOUNTANT,
      )
    ).body.items as unknown[];
    expect(active).toHaveLength(2);
  });

  it('revokes a waiver with a reason, by whoever may grant its kind', async () => {
    const path = `/waivers/${h.id('protection')}/revoke`;
    expect((await h.call('POST', path, ACCOUNTANT, { reason: 'No longer staff' })).status).toBe(
      403,
    );
    expect((await h.call('POST', path, DIRECTOR, {})).status).toBe(400);
    expect((await h.call('POST', path, DIRECTOR, { reason: 'No longer staff' })).status).toBe(204);
    expect((await h.call('POST', path, DIRECTOR, { reason: 'Again' })).body.code).toBe(
      'WAIVER_REVOKED',
    );
    expect(line(await dues('Awa'), 'Inscription')?.expectedAmount).toBe('250000.00');
    // The accountant revokes a prorata.
    const prorata = (
      await h.call(
        'GET',
        `/waivers?yearId=${h.id('year')}&kind=PRORATA&activeOnly=true&enrollmentId=${h.id('Awa')}`,
        ACCOUNTANT,
      )
    ).body.items as { waiverId: string }[];
    expect(
      (
        await h.call('POST', `/waivers/${prorata[0]?.waiverId ?? ''}/revoke`, ACCOUNTANT, {
          reason: 'Full year after all',
        })
      ).status,
    ).toBe(204);
    expect(line(await dues('Awa'), 'Tranche 1')?.expectedAmount).toBe('800000.00');
  });

  it('keeps the schools apart and audits without any name', async () => {
    expect((await h.call('GET', `/enrollments/${h.id('Awa')}/dues`, 'WAVB:DIRECTOR')).status).toBe(
      404,
    );
    expect(
      (
        await h.call('POST', '/waivers', 'WAVB:DIRECTOR', {
          kind: 'PROTECTED_REGISTRATION',
          enrollmentId: h.id('Awa'),
        })
      ).body.code,
    ).toBe('ENROLLMENT_UNKNOWN');
    const audit = await h.db('WAVA', (db) =>
      db.query<{ content: string }>(
        `SELECT concat(description, before_state::text, after_state::text) AS content
           FROM audit_logs WHERE entity = 'waivers'`,
      ),
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(8);
    expect(audit.rows.some((row) => /Testeur|Awa|Binta/.test(row.content))).toBe(false);
  });
});
