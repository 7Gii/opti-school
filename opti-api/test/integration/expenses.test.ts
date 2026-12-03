import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { updateSchool } from '../../src/modules/atlas/atlas-schools.service.js';
import { Harness, type Reply } from './harness.js';

const h = new Harness();
const DIRECTOR = 'EXPA:DIRECTOR';
const ACCOUNTANT = 'EXPA:ACCOUNTANT';
const TEACHER = 'EXPA:TEACHER';
const today = new Date().toISOString().slice(0, 10);

type Expense = { expenseId: string; status: string; amount: string; typeName: string };

const spend = (amount: string, description: string, more: object = {}): Promise<Reply> =>
  h.call('POST', '/expenses', ACCOUNTANT, {
    yearId: h.id('year'),
    expenseTypeId: h.id('type:staff'),
    amount,
    spentOn: today,
    description,
    method: 'CASH',
    ...more,
  });

async function movements(): Promise<{ direction: string; category: string; amount: string }[]> {
  const result = await h.db('EXPA', (db) =>
    db.query<{ direction: string; category: string; amount: string }>(
      `SELECT direction, category, amount::text FROM cash_movements WHERE status = 'VALIDATED'
        ORDER BY created_at, direction`,
    ),
  );
  return result.rows;
}

beforeAll(async () => {
  await h.start();
  await h.open('EXPA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['EXPENSES']);
  await h.open('EXPB', ['DIRECTOR']);
  await h.structure('EXPA', ['CP A']);
  const types = (await h.call('GET', '/expense-types', ACCOUNTANT)).body.items as {
    expenseTypeId: string;
    accountCode: string;
  }[];
  h.ids['type:staff'] = types.find((type) => type.accountCode === '62100000')?.expenseTypeId ?? '';
  h.ids['type:rent'] = types.find((type) => type.accountCode === '61300000')?.expenseTypeId ?? '';
});

afterAll(async () => {
  await h.stop();
});

describe('TP-43 expenses: entry, validation, analysis (US-27 to US-29)', () => {
  it('refuses the module switched off and the role without the permission', async () => {
    expect((await h.call('GET', '/expense-types', 'EXPB:DIRECTOR')).body.code).toBe(
      'MODULE_DISABLED',
    );
    expect((await h.call('GET', '/expense-types', TEACHER)).status).toBe(403);
    expect((await h.call('POST', '/expenses/query', TEACHER, {})).status).toBe(403);
  });

  it('lets the school edit its expense types', async () => {
    const created = await h.call('POST', '/expense-types', ACCOUNTANT, {
      accountCode: '60100000',
      name: 'Achats de craie',
    });
    expect(created.status).toBe(201);
    const twice = await h.call('POST', '/expense-types', ACCOUNTANT, {
      accountCode: '60100000',
      name: 'Autre',
    });
    expect(twice.body.code).toBe('EXPENSE_TYPE_TAKEN');
    const off = await h.call(
      'PATCH',
      `/expense-types/${String(created.body.expenseTypeId)}`,
      ACCOUNTANT,
      { isActive: false },
    );
    expect(off.body.isActive).toBe(false);
    const refused = await spend('1000', 'Craie', {
      expenseTypeId: created.body.expenseTypeId,
    });
    expect(refused.body.code).toBe('EXPENSE_TYPE_UNKNOWN');
  });

  it('records a pending expense that moves no cash', async () => {
    const created = await spend('250000.00', 'Salaire du gardien');
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('PENDING_VALIDATION');
    expect(created.body.typeName).toBe('Charge du personnel');
    h.ids.first = created.body.expenseId as string;
    expect(await movements()).toEqual([]);
    const future = await spend('10', 'Demain', { spentOn: '2099-01-01' });
    expect(future.body.code).toBe('EXPENSE_DATE_IN_FUTURE');
    expect((await spend('0', 'Rien')).status).toBe(400);
  });

  it('edits a pending expense only when the central administration allowed it', async () => {
    const path = `/expenses/${h.id('first')}`;
    const refused = await h.call('PATCH', path, ACCOUNTANT, { amount: '260000' });
    expect(refused.body.code).toBe('EXPENSE_EDIT_DISABLED');
    await updateSchool(
      h.schools.EXPA?.schoolId ?? '',
      { expenseEditEnabled: true },
      { userId: SYSTEM_ACTOR_ID, correlationId: 'test' },
    );
    const edited = await h.call('PATCH', path, ACCOUNTANT, { amount: '260000' });
    expect(edited.status).toBe(200);
    expect(edited.body.amount).toBe('260000.00');
  });

  it('validates as the director only, all or nothing, and takes the cash out', async () => {
    const second = await spend('40000', 'Loyer du mois', { expenseTypeId: h.id('type:rent') });
    h.ids.second = second.body.expenseId as string;
    const ids = [h.id('first'), h.id('second')];
    expect((await h.call('POST', '/expenses/validate', ACCOUNTANT, { ids })).status).toBe(403);
    const done = await h.call('POST', '/expenses/validate', DIRECTOR, { ids });
    expect(done.body.validated).toBe(2);
    expect(await movements()).toEqual([
      { direction: 'OUT', category: 'EXPENSE', amount: '260000.00' },
      { direction: 'OUT', category: 'EXPENSE', amount: '40000.00' },
    ]);
    const third = await spend('5000', 'Petit achat');
    h.ids.third = third.body.expenseId as string;
    const mixed = await h.call('POST', '/expenses/validate', DIRECTOR, {
      ids: [h.id('first'), h.id('third')],
    });
    expect(mixed.body.code).toBe('EXPENSE_NOT_PENDING');
    const edit = await h.call('PATCH', `/expenses/${h.id('first')}`, ACCOUNTANT, { amount: '1' });
    expect(edit.body.code).toBe('EXPENSE_NOT_PENDING');
  });

  it('never rewrites a validated expense, even in SQL', async () => {
    await expect(
      h.db('EXPA', (db) =>
        db.query('UPDATE expenses SET amount = 1 WHERE expense_id = $1', [h.id('first')]),
      ),
    ).rejects.toThrow(/never rewritten/);
    await expect(
      h.db('EXPA', (db) => db.query('DELETE FROM expenses WHERE expense_id = $1', [h.id('third')])),
    ).rejects.toThrow(/never deleted/);
  });

  it('cancels a pending expense and reverses a validated one, with a reason', async () => {
    const path = (name: string): string => `/expenses/${h.id(name)}/cancel`;
    expect((await h.call('POST', path('third'), ACCOUNTANT, {})).status).toBe(400);
    const cancelled = await h.call('POST', path('third'), ACCOUNTANT, {
      reason: 'Saisie en double',
    });
    expect(cancelled.body.status).toBe('CANCELLED');
    const refused = await h.call('POST', path('second'), ACCOUNTANT, { reason: 'Erreur de type' });
    expect(refused.status).toBe(403);
    const reversed = await h.call('POST', path('second'), DIRECTOR, { reason: 'Erreur de type' });
    expect(reversed.body.status).toBe('REVERSED');
    expect((await movements()).at(-1)).toEqual({
      direction: 'IN',
      category: 'EXPENSE_REVERSAL',
      amount: '40000.00',
    });
    const again = await h.call('POST', path('second'), DIRECTOR, { reason: 'Encore une fois' });
    expect(again.body.code).toBe('EXPENSE_CLOSED');
    const audit = await h.db('EXPA', (db) =>
      db.query<{ action: string }>(
        `SELECT action FROM audit_logs WHERE entity = 'expenses' AND entity_id = $1
          ORDER BY created_at`,
        [h.id('second')],
      ),
    );
    expect(audit.rows.map((row) => row.action)).toEqual(['CREATE', 'STATUS_CHANGE', 'REVERSAL']);
  });

  it('lists, filters and analyses the expenses', async () => {
    await spend('10000', 'Transport du directeur', { expenseTypeId: h.id('type:rent') });
    const all = await h.call('POST', '/expenses/query', ACCOUNTANT, { yearId: h.id('year') });
    expect(all.body.total).toBe(4);
    expect(all.body.editEnabled).toBe(true);
    const pending = await h.call('POST', '/expenses/query', ACCOUNTANT, {
      status: 'PENDING_VALIDATION',
      search: 'transport',
    });
    expect((pending.body.items as Expense[]).map((item) => item.amount)).toEqual(['10000.00']);
    const stats = await h.call('POST', '/expenses/stats', DIRECTOR, { from: today, to: today });
    expect(stats.body).toMatchObject({
      count: 2,
      totalAmount: '270000.00',
      validatedAmount: '260000.00',
      pendingAmount: '10000.00',
      averageAmount: '135000.00',
      largestAmount: '260000.00',
      evolution: [{ period: today, amount: '270000.00' }],
    });
    expect(
      (stats.body.byType as { accountCode: string }[]).map((type) => type.accountCode),
    ).toEqual(['62100000', '61300000']);
    expect((stats.body.top as unknown[]).length).toBe(2);
    const exported = await h.call('POST', '/expenses/query', ACCOUNTANT, { export: 'CSV' });
    expect(exported.status).toBe(200);
    const audit = await h.db('EXPA', (db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE entity = 'expenses' AND action = 'EXPORT'`),
    );
    expect(audit.rowCount).toBe(1);
  });
});
