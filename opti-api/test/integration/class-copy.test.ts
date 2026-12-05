import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Harness } from './harness.js';

const h = new Harness();
const DIRECTOR = 'CPY:DIRECTOR';
const ACCOUNTANT = 'CPY:ACCOUNTANT';
const TEACHER = 'CPY:TEACHER';

const preview = (yearId: string, who = DIRECTOR) =>
  h.call('GET', `/years/${yearId}/class-copy`, who);
const copy = (body: object, who = DIRECTOR) =>
  h.call('POST', `/years/${h.id('next')}/class-copy`, who, body);

/** A fee type of the later year, created as the accountant. */
async function nextFeeType(name: string, category: string): Promise<void> {
  const created = await h.call('POST', '/fee-types', ACCOUNTANT, {
    schoolYearId: h.id('next'),
    name,
    category,
  });
  expect(created.status).toBe(201);
}

beforeAll(async () => {
  await h.start();
  await h.open('CPY', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['ACADEMICS']);
  await h.structure('CPY', ['CP A', 'CP B', 'CP C']);
  const levelId = (
    (await h.call('GET', `/classes?yearId=${h.id('year')}`, DIRECTOR)).body.items as {
      levelId: string;
    }[]
  )[0]?.levelId;
  h.ids.level = levelId ?? '';
  await h.call('PATCH', `/classes/${h.id('class:CP A')}`, DIRECTOR, { capacity: 35 });

  // A level switched off after its class was opened: its class cannot be copied.
  const levels = (
    await h.call('POST', '/levels', DIRECTOR, { sectionId: h.id('section'), name: 'CE1' })
  ).body.items as { levels: { levelId: string; name: string }[] }[];
  const ce1 = levels.flatMap((section) => section.levels).find((level) => level.name === 'CE1');
  const ce1Class = await h.call('POST', '/classes', DIRECTOR, {
    schoolYearId: h.id('year'),
    levelId: ce1?.levelId,
    name: 'CE1 A',
  });
  h.ids['class:CE1 A'] = ce1Class.body.classId as string;
  await h.call('PATCH', `/levels/${ce1?.levelId ?? ''}`, DIRECTOR, { isActive: false });

  // Fees of the first year: due dates, a reminder and a penalty.
  await h.feeType(ACCOUNTANT, 'Tranche 1', 'TUITION', { dueOn: '2026-11-05' });
  await h.feeType(ACCOUNTANT, 'Tranche 2', 'TUITION', {
    dueOn: '2027-01-05',
    reminderDays: 5,
    penaltyRate: '10',
  });
  await h.feeType(ACCOUNTANT, 'Tranche 3', 'TUITION', { dueOn: '2027-11-10', penaltyRate: '5' });
  await h.feeType(ACCOUNTANT, 'Assurance', 'INSURANCE');
  const grid = (className: string, items: [string, string][]) =>
    h.call('PUT', `/classes/${h.id(`class:${className}`)}/fees`, ACCOUNTANT, {
      items: items.map(([fee, amount]) => ({ feeTypeId: h.id(`fee:${fee}`), amount })),
    });
  await grid('CP A', [
    ['Tranche 1', '100000'],
    ['Tranche 2', '80000'],
    ['Tranche 3', '50000'],
    ['Assurance', '20000'],
  ]);
  await grid('CP B', [['Tranche 1', '100000']]);
  await grid('CP C', [['Tranche 2', '80000']]);

  // Subjects and coefficients of CP A.
  for (const name of ['Calcul', 'Lecture']) {
    const subject = await h.call('POST', '/subjects', DIRECTOR, { name });
    h.ids[`subject:${name}`] = subject.body.subjectId as string;
  }
  await h.call('PUT', '/class-subjects', DIRECTOR, {
    classIds: [h.id('class:CP A')],
    items: [
      { subjectId: h.id('subject:Calcul'), coefficient: '2' },
      { subjectId: h.id('subject:Lecture'), coefficient: '1' },
    ],
  });

  // The later year starts a month earlier and ends in March: the due dates move by 11 months,
  // and the one of Tranche 3 leaves the year.
  const next = await h.call('POST', '/years', DIRECTOR, {
    label: '2027-2028',
    startsOn: '2027-09-01',
    endsOn: '2028-03-31',
  });
  h.ids.next = next.body.schoolYearId as string;
  const present = await h.call('POST', '/classes', DIRECTOR, {
    schoolYearId: h.id('next'),
    levelId: h.id('level'),
    name: 'cp b',
  });
  expect(present.status).toBe(201);
  await nextFeeType('Tranche 1', 'TUITION');
  await nextFeeType('Assurance', 'TUITION');
});

afterAll(async () => {
  await h.stop();
});

describe('TP-59 copy of the classes of the previous year', () => {
  it('shows the classes of the previous year and what each takes along', async () => {
    const read = await preview(h.id('next'));
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({
      targetYear: { label: '2027-2028' },
      sourceYear: { schoolYearId: h.id('year'), label: '2026-2027' },
      includesSubjects: true,
      includesFees: true,
    });
    const lines = (
      read.body.classes as {
        name: string;
        state: string;
        capacity: number | null;
        subjectCount: number;
        feeCount: number;
      }[]
    ).map((line) => [line.name, line.state, line.capacity, line.subjectCount, line.feeCount]);
    expect(lines).toEqual([
      ['CP A', 'READY', 35, 2, 3],
      ['CP B', 'ALREADY_PRESENT', null, 0, 0],
      ['CP C', 'READY', null, 0, 1],
      ['CE1 A', 'LEVEL_INACTIVE', null, 0, 0],
    ]);
    expect(read.body.feeTypes).toEqual([
      {
        name: 'Tranche 1',
        category: 'TUITION',
        state: 'EXISTING',
        dueOn: '2027-10-05',
        isDueDateDropped: false,
      },
      {
        name: 'Tranche 2',
        category: 'TUITION',
        state: 'NEW',
        dueOn: '2027-12-05',
        isDueDateDropped: false,
      },
      {
        name: 'Tranche 3',
        category: 'TUITION',
        state: 'NEW',
        dueOn: null,
        isDueDateDropped: true,
      },
      {
        name: 'Assurance',
        category: 'INSURANCE',
        state: 'CONFLICT',
        dueOn: null,
        isDueDateDropped: false,
      },
    ]);
  });

  it('has nothing to copy into the first year of the school', async () => {
    const read = await preview(h.id('year'));
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ sourceYear: null, classes: [], feeTypes: [] });
    expect((await preview(randomUUID())).status).toBe(404);
  });

  it('is kept to whoever manages the settings', async () => {
    expect((await preview(h.id('next'), ACCOUNTANT)).status).toBe(403);
    const refused = await copy(
      { sourceYearId: h.id('year'), classIds: [h.id('class:CP A')] },
      TEACHER,
    );
    expect(refused.status).toBe(403);
  });

  it('refuses a source that is not the previous year and a class of another year', async () => {
    const stale = await copy({ sourceYearId: h.id('next'), classIds: [h.id('class:CP A')] });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('CLASS_COPY_STALE');
    const unknown = await copy({ sourceYearId: h.id('year'), classIds: [randomUUID()] });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('CLASS_UNKNOWN');
    const count = await h.db('CPY', (db) =>
      db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM classes WHERE school_year_id = $1',
        [h.id('next')],
      ),
    );
    expect(count.rows[0]?.count).toBe(1);
  });

  it('copies the classes kept with their subjects and fees, and skips the others', async () => {
    const done = await copy({
      sourceYearId: h.id('year'),
      classIds: [h.id('class:CP A'), h.id('class:CP B')],
    });
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ created: 1, skipped: 1, feeTypesCreated: 2 });

    const facts = await h.db('CPY', async (db) => {
      const classes = await db.query<{ class_id: string; name: string; capacity: number | null }>(
        'SELECT class_id, name, capacity FROM classes WHERE school_year_id = $1 ORDER BY name',
        [h.id('next')],
      );
      const copied = classes.rows.find((row) => row.name === 'CP A')?.class_id ?? '';
      const subjects = await db.query<{ subject_id: string; coefficient: string }>(
        `SELECT subject_id, coefficient::text AS coefficient FROM class_subjects
          WHERE class_id = $1 AND school_year_id = $2 AND is_active ORDER BY coefficient DESC`,
        [copied, h.id('next')],
      );
      const fees = await db.query<{ name: string; amount: string; currency_code: string }>(
        `SELECT ft.name, cf.amount::text AS amount, cf.currency_code FROM class_fees cf
           JOIN fee_types ft ON ft.fee_type_id = cf.fee_type_id AND ft.school_year_id = $2
          WHERE cf.class_id = $1 AND cf.is_active ORDER BY ft.name`,
        [copied, h.id('next')],
      );
      const types = await db.query<{
        name: string;
        due_on: string | null;
        reminder_days: number | null;
        penalty_rate: string | null;
      }>(
        `SELECT name, to_char(due_on, 'YYYY-MM-DD') AS due_on, reminder_days,
                penalty_rate::text AS penalty_rate
           FROM fee_types WHERE school_year_id = $1 ORDER BY name`,
        [h.id('next')],
      );
      const audit = await db.query<{ entity: string; count: number }>(
        `SELECT entity, count(*)::int AS count FROM audit_logs
          WHERE description LIKE '%copied from a previous school year' GROUP BY entity
          ORDER BY entity`,
      );
      return { classes: classes.rows, subjects, fees, types, audit };
    });
    expect(facts.classes.map((row) => [row.name, row.capacity])).toEqual([
      ['CP A', 35],
      ['cp b', null],
    ]);
    expect(facts.subjects.rows).toEqual([
      { subject_id: h.id('subject:Calcul'), coefficient: '2.00' },
      { subject_id: h.id('subject:Lecture'), coefficient: '1.00' },
    ]);
    // The line of Assurance is left out: the name is taken by a fee type of another category.
    expect(facts.fees.rows).toEqual([
      { name: 'Tranche 1', amount: '100000.00', currency_code: 'GNF' },
      { name: 'Tranche 2', amount: '80000.00', currency_code: 'GNF' },
      { name: 'Tranche 3', amount: '50000.00', currency_code: 'GNF' },
    ]);
    expect(facts.types.rows).toEqual([
      { name: 'Assurance', due_on: null, reminder_days: null, penalty_rate: null },
      { name: 'Tranche 1', due_on: null, reminder_days: null, penalty_rate: null },
      { name: 'Tranche 2', due_on: '2027-12-05', reminder_days: 5, penalty_rate: '10.00' },
      { name: 'Tranche 3', due_on: null, reminder_days: null, penalty_rate: null },
    ]);
    expect(facts.audit.rows).toEqual([
      { entity: 'class_fees', count: 1 },
      { entity: 'class_subjects', count: 1 },
      { entity: 'classes', count: 1 },
      { entity: 'fee_types', count: 2 },
    ]);
  });

  it('never copies a class twice', async () => {
    const again = await copy({ sourceYearId: h.id('year'), classIds: [h.id('class:CP A')] });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ created: 0, skipped: 1, feeTypesCreated: 0 });
    const read = await preview(h.id('next'));
    const states = (read.body.classes as { name: string; state: string }[]).map((line) => [
      line.name,
      line.state,
    ]);
    expect(states).toContainEqual(['CP A', 'ALREADY_PRESENT']);
  });
});

describe('TP-61 duplicate of a class within its year', () => {
  const duplicate = (className: string, body: object, who = DIRECTOR) =>
    h.call('POST', `/classes/${h.id(`class:${className}`)}/duplicate`, who, body);

  it('copies the level, the capacity, the subjects and the fees, never the students', async () => {
    await h.student(DIRECTOR, 'Aminata', 'CP A', '+224620000101');
    const done = await duplicate('CP A', { name: '  CP D ' });
    expect(done.status).toBe(201);
    expect(done.body).toMatchObject({ name: 'CP D', subjectCount: 2, feeCount: 4 });
    const classId = done.body.classId as string;

    const facts = await h.db('CPY', async (db) => {
      const created = await db.query<{
        school_year_id: string;
        level_id: string;
        capacity: number | null;
      }>('SELECT school_year_id, level_id, capacity FROM classes WHERE class_id = $1', [classId]);
      const subjects = await db.query<{ subject_id: string; coefficient: string }>(
        `SELECT subject_id, coefficient::text AS coefficient FROM class_subjects
          WHERE class_id = $1 AND is_active ORDER BY coefficient DESC`,
        [classId],
      );
      const fees = await db.query<{ name: string; amount: string }>(
        `SELECT ft.name, cf.amount::text AS amount FROM class_fees cf
           JOIN fee_types ft ON ft.fee_type_id = cf.fee_type_id
          WHERE cf.class_id = $1 AND cf.is_active ORDER BY ft.name`,
        [classId],
      );
      const enrollments = await db.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM enrollments WHERE class_id = $1',
        [classId],
      );
      const audit = await db.query<{ entity: string; entity_id: string }>(
        `SELECT entity, entity_id FROM audit_logs
          WHERE description LIKE '%from a class of the same year' ORDER BY entity`,
      );
      return { created: created.rows[0], subjects, fees, enrollments, audit };
    });
    expect(facts.created).toEqual({
      school_year_id: h.id('year'),
      level_id: h.id('level'),
      capacity: 35,
    });
    expect(facts.subjects.rows).toEqual([
      { subject_id: h.id('subject:Calcul'), coefficient: '2.00' },
      { subject_id: h.id('subject:Lecture'), coefficient: '1.00' },
    ]);
    expect(facts.fees.rows).toEqual([
      { name: 'Assurance', amount: '20000.00' },
      { name: 'Tranche 1', amount: '100000.00' },
      { name: 'Tranche 2', amount: '80000.00' },
      { name: 'Tranche 3', amount: '50000.00' },
    ]);
    expect(facts.enrollments.rows[0]?.count).toBe(0);
    expect(facts.audit.rows).toEqual([
      { entity: 'class_fees', entity_id: classId },
      { entity: 'class_subjects', entity_id: classId },
      { entity: 'classes', entity_id: classId },
    ]);
  });

  it('takes the capacity given, even none', async () => {
    const done = await duplicate('CP A', { name: 'CP E', capacity: null });
    expect(done.status).toBe(201);
    const capacity = await h.db('CPY', (db) =>
      db.query<{ capacity: number | null }>('SELECT capacity FROM classes WHERE class_id = $1', [
        done.body.classId as string,
      ]),
    );
    expect(capacity.rows[0]?.capacity).toBeNull();
  });

  it('refuses a name taken, a level switched off and an unknown class', async () => {
    const taken = await duplicate('CP A', { name: 'cp b' });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('CLASS_EXISTS');
    const inactive = await duplicate('CE1 A', { name: 'CE1 B' });
    expect(inactive.status).toBe(409);
    expect(inactive.body.code).toBe('LEVEL_INACTIVE');
    const unknown = await h.call('POST', `/classes/${randomUUID()}/duplicate`, DIRECTOR, {
      name: 'CP Z',
    });
    expect(unknown.status).toBe(404);
    expect((await duplicate('CP A', { name: '' })).status).toBe(400);
  });

  it('is kept to whoever manages the settings', async () => {
    expect((await duplicate('CP A', { name: 'CP F' }, ACCOUNTANT)).status).toBe(403);
    expect((await duplicate('CP A', { name: 'CP F' }, TEACHER)).status).toBe(403);
    const count = await h.db('CPY', (db) =>
      db.query<{ count: number }>("SELECT count(*)::int AS count FROM classes WHERE name = 'CP F'"),
    );
    expect(count.rows[0]?.count).toBe(0);
  });
});
