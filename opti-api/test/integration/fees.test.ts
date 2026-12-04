import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { loadSchool, type SchoolContext } from '../../src/common/auth/school-context.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withTenant } from '../../src/db/tenant.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser } from '../../src/modules/users/user.service.js';

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };
type Role = 'DIRECTOR' | 'ACCOUNTANT' | 'TEACHER';
type Reply = { status: number; body: Record<string, unknown> };

let server: Server;
let base: string;
const schools: Record<string, SchoolContext> = {};
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function open(code: string, roles: Role[]): Promise<void> {
  const created = await provisionSchool(
    { code, name: `School ${code}`, countryCode: 'GN', registeredVia: 'ATLAS', enabledModules: [] },
    system,
  );
  const school = await loadSchool(created.schoolId);
  if (!school) throw new Error('School not loaded');
  schools[code] = school;
  for (const role of roles) {
    const user = await createUser(
      school,
      {
        firstName: role,
        lastName: code,
        email: `${role.toLowerCase()}@${code.toLowerCase()}.example.org`,
        roles: [role],
      },
      { ...system, status: 'ACTIVE' },
    );
    tokens[`${code}:${role}`] = await signAccessToken({
      kind: 'SCHOOL_USER',
      userId: user.userId,
      schoolId: school.schoolId,
    });
  }
}

async function call(method: string, path: string, who: string, body?: unknown): Promise<Reply> {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens[who] ?? ''}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const DIRECTOR = 'FEEA:DIRECTOR';
const ACCOUNTANT = 'FEEA:ACCOUNTANT';
const TEACHER = 'FEEA:TEACHER';
type Grid = { classes: { classId: string; amounts: Record<string, string> }[] };

async function feeType(body: Record<string, unknown>, who = ACCOUNTANT): Promise<Reply> {
  return call('POST', '/fee-types', who, { schoolYearId: ids.year, ...body });
}

async function amountsOf(classId: string | undefined): Promise<Record<string, string>> {
  const grid = (await call('GET', `/class-fees?yearId=${ids.year ?? ''}`, ACCOUNTANT))
    .body as unknown as Grid;
  return grid.classes.find((line) => line.classId === classId)?.amounts ?? {};
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await open('FEEA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER']);
  await open('FEEB', ['DIRECTOR']);

  const sections = (await call('GET', '/sections', DIRECTOR)).body.items as {
    sectionId: string;
    code: string;
  }[];
  const level = async (code: string, name: string): Promise<string> => {
    const sectionId = sections.find((section) => section.code === code)?.sectionId;
    ids[code] = sectionId ?? '';
    const reply = await call('POST', '/levels', DIRECTOR, { sectionId, name });
    return (
      (reply.body.items as { levels: { levelId: string; name: string }[] }[])
        .flatMap((section) => section.levels)
        .find((item) => item.name === name)?.levelId ?? ''
    );
  };
  const year = async (label: string, startsOn: string, endsOn: string): Promise<string> =>
    (await call('POST', '/years', DIRECTOR, { label, startsOn, endsOn })).body
      .schoolYearId as string;
  const schoolClass = async (schoolYearId: string, levelId: string, name: string) =>
    (await call('POST', '/classes', DIRECTOR, { schoolYearId, levelId, name })).body
      .classId as string;

  const primary = await level('PRIMARY', 'CP');
  const middle = await level('MIDDLE_SCHOOL', '7e');
  ids.past = await year('2025-2026', '2025-10-01', '2026-07-15');
  ids.pastClass = await schoolClass(ids.past, primary, 'CP A');
  await call('POST', `/years/${ids.past}/open`, DIRECTOR);
  ids.year = await year('2026-2027', '2026-10-01', '2027-07-15');
  ids.classA = await schoolClass(ids.year, primary, 'CP A');
  ids.classB = await schoolClass(ids.year, primary, 'CP B');
  ids.classC = await schoolClass(ids.year, middle, '7e A');
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('fee types and fee grid (TP-27)', () => {
  it('creates the fee types of a year in their order, with an optional schedule', async () => {
    const registration = await feeType({ name: 'Inscription', category: 'REGISTRATION' });
    expect(registration.status).toBe(201);
    expect(registration.body).toMatchObject({ sortOrder: 1, dueOn: null, penaltyRate: null });
    ids.registration = registration.body.feeTypeId as string;
    const first = await feeType({
      name: 'Tranche 1',
      category: 'TUITION',
      dueOn: '2026-11-15',
      reminderDays: 7,
      penaltyRate: '10',
    });
    expect(first.body).toMatchObject({
      sortOrder: 2,
      dueOn: '2026-11-15',
      reminderDays: 7,
      penaltyRate: '10.00',
    });
    ids.first = first.body.feeTypeId as string;
    ids.second = (await feeType({ name: 'Tranche 2', category: 'TUITION' })).body
      .feeTypeId as string;
    const listed = (await call('GET', `/fee-types?yearId=${ids.year ?? ''}`, ACCOUNTANT)).body
      .items as { name: string }[];
    expect(listed.map((item) => item.name)).toEqual(['Inscription', 'Tranche 1', 'Tranche 2']);
  });

  it('refuses a repeated name, a schedule without a due date and a date far from the year', async () => {
    expect((await feeType({ name: 'tranche 1', category: 'TUITION' })).body.code).toBe(
      'FEE_TYPE_EXISTS',
    );
    expect(
      (await feeType({ name: 'Tranche 3', category: 'TUITION', reminderDays: 5 })).body.code,
    ).toBe('DUE_DATE_REQUIRED');
    expect(
      (await feeType({ name: 'Tranche 3', category: 'TUITION', dueOn: '2030-01-01' })).body.code,
    ).toBe('DUE_DATE_OUT_OF_YEAR');
    expect(
      (await feeType({ name: 'Tranche 3', category: 'TUITION', penaltyRate: '150' })).status,
    ).toBe(400);
    // Removing the due date of a fee type that keeps its penalty is refused too.
    expect(
      (await call('PATCH', `/fee-types/${ids.first ?? ''}`, ACCOUNTANT, { dueOn: null })).body.code,
    ).toBe('DUE_DATE_REQUIRED');
  });

  it('keeps the fees to FEE_READ and their change to FEE_MANAGE', async () => {
    expect((await call('GET', `/fee-types?yearId=${ids.year ?? ''}`, TEACHER)).status).toBe(403);
    expect((await call('GET', `/class-fees?yearId=${ids.year ?? ''}`, TEACHER)).status).toBe(403);
    expect((await feeType({ name: 'Autre', category: 'TUITION' }, TEACHER)).status).toBe(403);
    expect(
      (
        await call('PUT', `/classes/${ids.classA ?? ''}/fees`, TEACHER, {
          items: [{ feeTypeId: ids.first, amount: '1' }],
        })
      ).status,
    ).toBe(403);
  });

  it('sets the amounts of a class as exact decimals and switches a line off', async () => {
    const saved = await call('PUT', `/classes/${ids.classA ?? ''}/fees`, ACCOUNTANT, {
      items: [
        { feeTypeId: ids.registration, amount: '250000' },
        { feeTypeId: ids.first, amount: '1500000.50' },
        { feeTypeId: ids.second, amount: '900000' },
      ],
    });
    expect(saved.status).toBe(200);
    expect(await amountsOf(ids.classA)).toEqual({
      [ids.registration ?? '']: '250000.00',
      [ids.first ?? '']: '1500000.50',
      [ids.second ?? '']: '900000.00',
    });
    await call('PUT', `/classes/${ids.classA ?? ''}/fees`, ACCOUNTANT, {
      items: [{ feeTypeId: ids.second, amount: null }],
    });
    expect(Object.keys(await amountsOf(ids.classA))).not.toContain(ids.second);
    // An amount is a decimal string: a number or a negative value never enters.
    for (const amount of [1000, '-5', '12.345', 'abc'])
      expect(
        (
          await call('PUT', `/classes/${ids.classA ?? ''}/fees`, ACCOUNTANT, {
            items: [{ feeTypeId: ids.first, amount }],
          })
        ).status,
      ).toBe(400);
  });

  it('copies a grid onto other classes, which end with exactly its lines', async () => {
    await call('PUT', `/classes/${ids.classB ?? ''}/fees`, ACCOUNTANT, {
      items: [{ feeTypeId: ids.second, amount: '5' }],
    });
    const copied = await call('POST', `/classes/${ids.classA ?? ''}/fees/copy`, ACCOUNTANT, {
      targetClassIds: [ids.classB, ids.classC],
    });
    expect(copied.body).toEqual({ copied: 2 });
    expect(await amountsOf(ids.classB)).toEqual(await amountsOf(ids.classA));
    expect(await amountsOf(ids.classC)).toEqual(await amountsOf(ids.classA));
    expect(
      (
        await call('POST', `/classes/${ids.classA ?? ''}/fees/copy`, ACCOUNTANT, {
          targetClassIds: [ids.pastClass],
        })
      ).body.code,
    ).toBe('CLASS_UNKNOWN');
  });

  it('sets one fee type for every class of a section or of the year', async () => {
    const section = await call('POST', `/fee-types/${ids.second ?? ''}/apply`, ACCOUNTANT, {
      amount: '700000',
      sectionId: ids.PRIMARY,
    });
    expect(section.body).toEqual({ applied: 2 });
    expect((await amountsOf(ids.classA))[ids.second ?? '']).toBe('700000.00');
    expect(Object.keys(await amountsOf(ids.classC))).not.toContain(ids.second);
    const all = await call('POST', `/fee-types/${ids.second ?? ''}/apply`, ACCOUNTANT, {
      amount: '800000',
    });
    expect(all.body).toEqual({ applied: 3 });
    expect((await amountsOf(ids.classC))[ids.second ?? '']).toBe('800000.00');
  });

  it('refuses a fee type of another year, and hides a fee type switched off', async () => {
    const other = await call('POST', '/fee-types', ACCOUNTANT, {
      schoolYearId: ids.past,
      name: 'Tranche 1',
      category: 'TUITION',
    });
    expect(other.status).toBe(201);
    expect(
      (
        await call('PUT', `/classes/${ids.classA ?? ''}/fees`, ACCOUNTANT, {
          items: [{ feeTypeId: other.body.feeTypeId, amount: '1' }],
        })
      ).body.code,
    ).toBe('FEE_TYPE_UNKNOWN');
    await call('PATCH', `/fee-types/${ids.second ?? ''}`, ACCOUNTANT, { isActive: false });
    expect(Object.keys(await amountsOf(ids.classA))).not.toContain(ids.second);
    const listed = (await call('GET', `/fee-types?yearId=${ids.year ?? ''}`, ACCOUNTANT)).body
      .items as unknown[];
    expect(listed).toHaveLength(2);
    await call('PATCH', `/fee-types/${ids.second ?? ''}`, ACCOUNTANT, { isActive: true });
    expect((await amountsOf(ids.classA))[ids.second ?? '']).toBe('800000.00');
  });

  it('leaves a closed year read-only', async () => {
    await call('POST', `/years/${ids.past ?? ''}/close`, DIRECTOR, { reason: 'End of the year' });
    expect(
      (
        await call('POST', '/fee-types', ACCOUNTANT, {
          schoolYearId: ids.past,
          name: 'Tranche 2',
          category: 'TUITION',
        })
      ).body.code,
    ).toBe('SCHOOL_YEAR_CLOSED');
  });

  it('keeps the schools apart and audits every change', async () => {
    const foreign = await call('GET', `/class-fees?yearId=${ids.year ?? ''}`, 'FEEB:DIRECTOR');
    expect(foreign.body).toMatchObject({ feeTypes: [], classes: [] });
    expect(
      (await call('PATCH', `/fee-types/${ids.first ?? ''}`, 'FEEB:DIRECTOR', { name: 'Vol' }))
        .status,
    ).toBe(404);
    const school = schools.FEEA;
    if (!school) throw new Error('School missing');
    const audit = await withTenant(school, (db) =>
      db.query<{ entity: string; total: number }>(
        `SELECT entity, count(*)::int AS total FROM audit_logs
          WHERE entity IN ('fee_types', 'class_fees') GROUP BY entity ORDER BY entity`,
      ),
    );
    expect(audit.rows.map((row) => row.entity)).toEqual(['class_fees', 'fee_types']);
    expect(audit.rows.every((row) => row.total >= 5)).toBe(true);
  });
});
