import { randomUUID } from 'node:crypto';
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
type Role = 'DIRECTOR' | 'TEACHER' | 'DRIVER' | 'NON_TEACHING_STAFF';
type Reply = { status: number; body: Record<string, unknown> };

let server: Server;
let base: string;
const schools: Record<string, SchoolContext> = {};
const tokens: Record<string, string> = {};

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

const DIRECTOR = 'TERMA:DIRECTOR';
const TEACHER = 'TERMA:TEACHER';
const ids: Record<string, string> = {};
type Section = { sectionId: string; code: string; levels: { levelId: string; name: string }[] };

async function addYear(label: string, startsOn: string, endsOn: string): Promise<string> {
  const reply = await call('POST', '/years', DIRECTOR, { label, startsOn, endsOn });
  expect(reply.status).toBe(201);
  return reply.body.schoolYearId as string;
}

async function addLevel(sectionCode: string, name: string): Promise<string> {
  const reply = await call('POST', '/levels', DIRECTOR, { sectionId: ids[sectionCode], name });
  expect(reply.status).toBe(201);
  const level = (reply.body.items as Section[])
    .flatMap((section) => section.levels)
    .find((item) => item.name === name);
  return level?.levelId ?? '';
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await open('TERMA', ['DIRECTOR', 'TEACHER', 'DRIVER', 'NON_TEACHING_STAFF']);
  await open('TERMB', ['DIRECTOR']);
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all([closePool(), closeRedis()]);
});

describe('school years (TP-21)', () => {
  it('keeps the sections and the classes from a driver and a non-teaching employee', async () => {
    for (const who of ['TERMA:DRIVER', 'TERMA:NON_TEACHING_STAFF']) {
      expect((await call('GET', '/sections', who)).status).toBe(403);
      expect((await call('GET', '/classes?yearId=' + randomUUID(), who)).status).toBe(403);
      // The year of the top bar is still read by every account.
      expect((await call('GET', '/years', who)).status).toBe(200);
      const me = await call('GET', '/me', who);
      expect(me.body.permissions).not.toContain('CLASS_READ');
    }
    expect((await call('GET', '/me', TEACHER)).body.permissions).toContain('CLASS_READ');
  });

  it('gives every new school the four sections, and lets its accounts read them', async () => {
    const reply = await call('GET', '/sections', TEACHER);
    expect(reply.status).toBe(200);
    const sections = reply.body.items as Section[];
    expect(sections.map((section) => section.code)).toEqual([
      'KINDERGARTEN',
      'PRIMARY',
      'MIDDLE_SCHOOL',
      'HIGH_SCHOOL',
    ]);
    for (const section of sections) ids[section.code] = section.sectionId;
  });

  it('keeps the structure to whoever manages the settings', async () => {
    const year = { label: '2026-2027', startsOn: '2026-10-01', endsOn: '2027-07-15' };
    expect((await call('POST', '/years', TEACHER, year)).status).toBe(403);
    expect(
      (await call('POST', '/levels', TEACHER, { sectionId: ids.PRIMARY, name: 'CP' })).status,
    ).toBe(403);
    expect((await call('GET', '/years', TEACHER)).body).toEqual({ items: [] });
  });

  it('opens one year at a time and closes it with a reason only', async () => {
    const backwards = await call('POST', '/years', DIRECTOR, {
      label: '2030-2031',
      startsOn: '2031-07-01',
      endsOn: '2030-10-01',
    });
    expect(backwards.body.code).toBe('SCHOOL_YEAR_DATES_INVALID');
    ids.first = await addYear('2025-2026', '2025-10-01', '2026-07-15');
    ids.second = await addYear('2026-2027', '2026-10-01', '2027-07-15');
    const twice = await call('POST', '/years', DIRECTOR, {
      label: '2026-2027',
      startsOn: '2026-10-01',
      endsOn: '2027-07-15',
    });
    expect([twice.status, twice.body.code]).toEqual([409, 'SCHOOL_YEAR_EXISTS']);

    const opened = await call('POST', `/years/${ids.first}/open`, DIRECTOR);
    expect(opened.body.status).toBe('OPEN');
    const other = await call('POST', `/years/${ids.second}/open`, DIRECTOR);
    expect([other.status, other.body.code]).toEqual([409, 'SCHOOL_YEAR_ALREADY_OPEN']);
    // A planned year is not closed, and a closure states its reason.
    const early = await call('POST', `/years/${ids.second}/close`, DIRECTOR, { reason: 'Mistake' });
    expect(early.body.code).toBe('TRANSITION_NOT_ALLOWED');
    expect((await call('POST', `/years/${ids.first}/close`, DIRECTOR, {})).status).toBe(400);
  });

  it('creates classes by section, and refuses a double, an unknown level or a level switched off', async () => {
    ids.grade7 = await addLevel('MIDDLE_SCHOOL', 'Grade 7');
    ids.grade1 = await addLevel('PRIMARY', 'Grade 1');
    const double = await call('POST', '/levels', DIRECTOR, {
      sectionId: ids.PRIMARY,
      name: 'grade 1',
    });
    expect([double.status, double.body.code]).toEqual([409, 'LEVEL_EXISTS']);

    for (const [levelId, name, capacity] of [
      [ids.grade7, '7 B', 40],
      [ids.grade7, '7 A', 45],
      [ids.grade1, '1 A', null],
    ] as const) {
      const made = await call('POST', '/classes', DIRECTOR, {
        schoolYearId: ids.first,
        levelId,
        name,
        capacity,
      });
      expect(made.status).toBe(201);
      ids[name] = made.body.classId as string;
    }
    const again = await call('POST', '/classes', DIRECTOR, {
      schoolYearId: ids.first,
      levelId: ids.grade7,
      name: '7 a',
    });
    expect([again.status, again.body.code]).toEqual([409, 'CLASS_EXISTS']);
    // The same name is free in another year.
    const nextYear = await call('POST', '/classes', DIRECTOR, {
      schoolYearId: ids.second,
      levelId: ids.grade7,
      name: '7 A',
    });
    expect(nextYear.status).toBe(201);

    await call('PATCH', `/sections/${ids.HIGH_SCHOOL}`, DIRECTOR, { isActive: false });
    const hidden = await call('POST', '/levels', DIRECTOR, {
      sectionId: ids.HIGH_SCHOOL,
      name: 'Grade 11',
    });
    const grade11 = (hidden.body.items as Section[])
      .flatMap((section) => section.levels)
      .find((level) => level.name === 'Grade 11');
    const off = await call('POST', '/classes', DIRECTOR, {
      schoolYearId: ids.first,
      levelId: grade11?.levelId,
      name: '11 A',
    });
    expect([off.status, off.body.code]).toEqual([409, 'LEVEL_INACTIVE']);
    const nowhere = await call('POST', '/classes', DIRECTOR, {
      schoolYearId: ids.first,
      levelId: ids.first,
      name: 'X',
    });
    expect(nowhere.body.code).toBe('LEVEL_UNKNOWN');
    expect(
      (
        await call('POST', '/classes', TEACHER, {
          schoolYearId: ids.first,
          levelId: ids.grade7,
          name: 'T',
        })
      ).status,
    ).toBe(403);
  });

  it('never shows the years nor the classes of another school', async () => {
    expect((await call('GET', '/years', 'TERMB:DIRECTOR')).body).toEqual({ items: [] });
    const classes = await call('GET', `/classes?yearId=${ids.first}`, 'TERMB:DIRECTOR');
    expect(classes.body).toEqual({ items: [], total: 0 });
    const foreign = await call('PATCH', `/classes/${ids['7 A']}`, 'TERMB:DIRECTOR', { name: 'Z' });
    expect(foreign.status).toBe(404);
  });
});

describe('common list (TP-22)', () => {
  const names = (reply: Reply): string[] =>
    (reply.body.items as { name: string }[]).map((item) => item.name);

  it('searches, filters by section, sorts and pages on the server', async () => {
    const natural = await call('GET', `/classes?yearId=${ids.first}`, TEACHER);
    // Section, level, then name: the primary class comes before the middle school ones.
    expect(names(natural)).toEqual(['1 A', '7 A', '7 B']);
    expect(natural.body.total).toBe(3);

    const page = await call('GET', `/classes?yearId=${ids.first}&pageSize=10&page=2`, TEACHER);
    expect([names(page), page.body.total]).toEqual([[], 3]);
    const sorted = await call(
      'GET',
      `/classes?yearId=${ids.first}&sort=capacity&direction=desc`,
      TEACHER,
    );
    expect(names(sorted)).toEqual(['7 A', '7 B', '1 A']);
    const searched = await call('GET', `/classes?yearId=${ids.first}&search=grade%207`, TEACHER);
    expect(names(searched)).toEqual(['7 A', '7 B']);
    const wildcard = await call('GET', `/classes?yearId=${ids.first}&search=%25`, TEACHER);
    expect(wildcard.body.total).toBe(0);
    const section = await call(
      'GET',
      `/classes?yearId=${ids.first}&sectionId=${ids.PRIMARY}`,
      TEACHER,
    );
    expect(names(section)).toEqual(['1 A']);
    expect((await call('GET', `/classes?yearId=${ids.first}&pageSize=7`, TEACHER)).status).toBe(
      400,
    );
    expect((await call('GET', '/classes', TEACHER)).status).toBe(400);
  });

  it('exports every filtered row, not the page, and audits the export', async () => {
    const exported = await call(
      'GET',
      `/classes?yearId=${ids.first}&search=7&pageSize=10&page=5&export=CSV`,
      TEACHER,
    );
    expect(names(exported)).toEqual(['7 A', '7 B']);
    const north = schools.TERMA;
    if (!north) throw new Error('School missing');
    const audit = await withTenant(north, (db) =>
      db.query<{ after_state: Record<string, unknown> }>(
        "SELECT after_state FROM audit_logs WHERE action = 'EXPORT' AND entity = 'classes'",
      ),
    );
    expect(audit.rows.map((row) => row.after_state)).toEqual([
      expect.objectContaining({ format: 'CSV', rowCount: 2, hasSearch: true }),
    ]);
  });

  it('changes a class, withdraws it from the list, and freezes a closed year', async () => {
    const renamed = await call('PATCH', `/classes/${ids['7 B']}`, DIRECTOR, {
      name: '7 C',
      capacity: null,
    });
    expect(renamed.body).toMatchObject({
      name: '7 C',
      capacity: null,
      sectionCode: 'MIDDLE_SCHOOL',
    });
    await call('PATCH', `/classes/${ids['1 A']}`, DIRECTOR, { isActive: false });
    expect(names(await call('GET', `/classes?yearId=${ids.first}`, TEACHER))).toEqual([
      '7 A',
      '7 C',
    ]);
    const all = await call('GET', `/classes?yearId=${ids.first}&includeInactive=true`, TEACHER);
    expect(all.body.total).toBe(3);

    const closed = await call('POST', `/years/${ids.first}/close`, DIRECTOR, {
      reason: 'End of the school year',
    });
    expect(closed.body).toMatchObject({ status: 'CLOSED', closeReason: 'End of the school year' });
    const frozen = await call('PATCH', `/classes/${ids['7 A']}`, DIRECTOR, { name: '7 Z' });
    expect([frozen.status, frozen.body.code]).toEqual([409, 'SCHOOL_YEAR_CLOSED']);
    const added = await call('POST', '/classes', DIRECTOR, {
      schoolYearId: ids.first,
      levelId: ids.grade7,
      name: '7 D',
    });
    expect(added.body.code).toBe('SCHOOL_YEAR_CLOSED');
    expect((await call('POST', `/years/${ids.first}/open`, DIRECTOR)).body.code).toBe(
      'TRANSITION_NOT_ALLOWED',
    );
    // The next year can open now; the list of years counts the classes of each.
    expect((await call('POST', `/years/${ids.second}/open`, DIRECTOR)).body.status).toBe('OPEN');
    const years = await call('GET', '/years', TEACHER);
    expect(
      (years.body.items as { label: string; status: string; classCount: number }[]).map((year) => [
        year.label,
        year.status,
        year.classCount,
      ]),
    ).toEqual([
      ['2026-2027', 'OPEN', 1],
      ['2025-2026', 'CLOSED', 2],
    ]);
  });
});

describe('menu of the account (US-03)', () => {
  it('keeps the order and the hidden entries on the account, and refuses anything but paths', async () => {
    const saved = await call('PATCH', '/me', TEACHER, {
      menu: { order: ['/classes', '/', '/classes'], hidden: ['/academics'] },
    });
    expect(saved.status).toBe(200);
    expect((saved.body.user as Record<string, unknown>).menu).toEqual({
      order: ['/classes', '/'],
      hidden: ['/academics'],
    });
    const me = await call('GET', '/me', DIRECTOR);
    expect((me.body.user as Record<string, unknown>).menu).toEqual({ order: [], hidden: [] });
    const refused = await call('PATCH', '/me', TEACHER, {
      menu: { order: ['javascript:alert(1)'], hidden: [] },
    });
    expect(refused.status).toBe(400);
  });
});
