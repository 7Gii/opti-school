import { rm } from 'node:fs/promises';
import { type Server } from 'node:http';
import { type AddressInfo, createServer, type Server as TcpServer } from 'node:net';

import sharp from 'sharp';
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
import { formatRegistrationNumber } from '../../src/modules/students/registration-number.js';
import { createUser } from '../../src/modules/users/user.service.js';

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };
type Role = 'DIRECTOR' | 'ACCOUNTANT' | 'TEACHER' | 'DRIVER';
type Reply = { status: number; body: Record<string, unknown> };

/** Stands for clamd: every stream is answered as clean. */
function fakeClamd(): TcpServer {
  return createServer((socket) => {
    socket.on('data', (chunk) => {
      if (chunk.subarray(-4).equals(Buffer.alloc(4))) socket.end('stream: OK\0');
    });
    socket.on('error', () => undefined);
  }).listen(3399, '127.0.0.1');
}

let clamd: TcpServer;
let server: Server;
let base: string;
const schools: Record<string, SchoolContext> = {};
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function open(code: string, roles: Role[]): Promise<void> {
  const created = await provisionSchool(
    { code, name: `School ${code}`, countryCode: 'GN', registeredVia: 'SEED', enabledModules: [] },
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

const DIRECTOR = 'STUA:DIRECTOR';
const ACCOUNTANT = 'STUA:ACCOUNTANT';
const TEACHER = 'STUA:TEACHER';
const DRIVER = 'STUA:DRIVER';

/** A student of the tests: invented identity, new guardian under the given phone. */
const student = (firstName: string, phone: string, more: Record<string, unknown> = {}) => ({
  firstName,
  lastName: 'Testeur',
  gender: 'FEMALE',
  bornOn: '2015-03-12',
  birthPlace: 'Ville Test',
  fatherFirstName: 'Pere',
  motherFullName: 'Mere Testeur',
  guardian: { fullName: 'Tuteur Testeur', phone, relationship: 'GUARDIAN' },
  classId: ids.classA,
  ...more,
});

async function sendPhoto(who: string, studentId: string, content: Buffer): Promise<Reply> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(content)]), 'photo.jpg');
  const response = await fetch(`${base}/api/v1/students/${studentId}/photo`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[who] ?? ''}` },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function count(table: 'students' | 'guardians' | 'enrollments'): Promise<number> {
  const school = schools.STUA;
  if (!school) throw new Error('School missing');
  const result = await withTenant(school, (db) =>
    db.query<{ total: number }>(`SELECT count(*)::int AS total FROM ${table}`),
  );
  return result.rows[0]?.total ?? 0;
}

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  await rm('./storage-test', { recursive: true, force: true });
  clamd = fakeClamd();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await open('STUA', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'DRIVER']);
  await open('STUB', ['DIRECTOR']);

  const sections = (await call('GET', '/sections', DIRECTOR)).body.items as {
    sectionId: string;
    code: string;
  }[];
  const primary = sections.find((section) => section.code === 'PRIMARY')?.sectionId;
  const levels = (await call('POST', '/levels', DIRECTOR, { sectionId: primary, name: 'CP' })).body
    .items as { levels: { levelId: string; name: string }[] }[];
  const levelId = levels.flatMap((section) => section.levels).find((l) => l.name === 'CP')?.levelId;
  const year = async (label: string, startsOn: string, endsOn: string): Promise<string> =>
    (await call('POST', '/years', DIRECTOR, { label, startsOn, endsOn })).body
      .schoolYearId as string;
  const schoolClass = async (schoolYearId: string, name: string): Promise<string> =>
    (await call('POST', '/classes', DIRECTOR, { schoolYearId, levelId, name })).body
      .classId as string;

  ids.past = await year('2025-2026', '2025-10-01', '2026-07-15');
  ids.pastClass = await schoolClass(ids.past, 'CP A');
  await call('POST', `/years/${ids.past}/open`, DIRECTOR);
  await call('POST', `/years/${ids.past}/close`, DIRECTOR, { reason: 'End of the year' });
  ids.year = await year('2026-2027', '2026-10-01', '2027-07-15');
  await call('POST', `/years/${ids.year}/open`, DIRECTOR);
  ids.classA = await schoolClass(ids.year, 'CP A');
  ids.classOff = await schoolClass(ids.year, 'CP B');
  await call('PATCH', `/classes/${ids.classOff}`, DIRECTOR, { isActive: false });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => clamd.close(() => resolve()));
  await rm('./storage-test', { recursive: true, force: true });
  await Promise.all([closePool(), closeRedis()]);
});

describe('students and registration numbers (TP-23)', () => {
  it('enrolls a student with a generated number, a guardian and the enrollment of the year', async () => {
    const reply = await call('POST', '/students', ACCOUNTANT, student('Awa', '+224 620 00 00 01'));
    expect(reply.status).toBe(201);
    expect(reply.body.registrationNumber).toBe(formatRegistrationNumber('26', 1));
    expect(reply.body.guardians).toEqual([
      expect.objectContaining({
        phone: '+224620000001',
        relationship: 'GUARDIAN',
        isPrimary: true,
      }),
    ]);
    expect(reply.body.enrollments).toEqual([
      expect.objectContaining({
        schoolYearId: ids.year,
        classId: ids.classA,
        kind: 'NEW',
        status: 'ACTIVE',
        isBoarding: false,
      }),
    ]);
    ids.first = reply.body.studentId as string;
    ids.guardian = (reply.body.guardians as { guardianId: string }[])[0]?.guardianId ?? '';
  });

  it('refuses a typed number while the school generates its numbers', async () => {
    const reply = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Binta', '+224620000002', { registrationNumber: 'AB-12' }),
    );
    expect(reply.body.code).toBe('REGISTRATION_NUMBER_NOT_FREE');
  });

  it('keeps the enrollment to STUDENT_MANAGE and the file to STUDENT_READ', async () => {
    expect(
      (await call('POST', '/students', TEACHER, student('Binta', '+224620000002'))).status,
    ).toBe(403);
    expect((await call('GET', `/students/${ids.first}`, TEACHER)).status).toBe(200);
    expect((await call('GET', `/students/${ids.first}`, DRIVER)).status).toBe(403);
    expect(
      (await call('POST', '/guardians/lookup', TEACHER, { phone: '+224620000001' })).status,
    ).toBe(403);
    expect((await call('GET', `/students/${ids.first}`, 'STUB:DIRECTOR')).status).toBe(404);
  });

  it('shares a guardian between brothers and sisters instead of copying it', async () => {
    const again = await call('POST', '/students', ACCOUNTANT, student('Binta', '620 00 00 01'));
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('GUARDIAN_EXISTS');
    expect(again.body.details).toEqual({ guardianId: ids.guardian });
    // Nothing of the refused enrollment stays, not even its number.
    expect(await count('students')).toBe(1);

    const lookup = await call('POST', '/guardians/lookup', ACCOUNTANT, { phone: '620000001' });
    expect(lookup.body.guardian).toEqual(expect.objectContaining({ guardianId: ids.guardian }));
    expect(
      (await call('POST', '/guardians/lookup', ACCOUNTANT, { phone: '+224620000099' })).body
        .guardian,
    ).toBeNull();

    const sibling = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Binta', '', {
        guardian: { guardianId: ids.guardian, relationship: 'MOTHER' },
        isBoarding: true,
      }),
    );
    expect(sibling.status).toBe(201);
    expect(sibling.body.registrationNumber).toBe(formatRegistrationNumber('26', 2));
    expect(sibling.body.enrollments).toEqual([expect.objectContaining({ isBoarding: true })]);
    expect(await count('guardians')).toBe(1);
  });

  it('refuses what cannot be an enrollment', async () => {
    const cases: [Record<string, unknown>, number, string][] = [
      [student('Cire', '12'), 400, 'VALIDATION_FAILED'],
      [student('Cire', '+224 00'), 400, 'GUARDIAN_PHONE_INVALID'],
      [student('Cire', 'not a phone'), 400, 'GUARDIAN_PHONE_INVALID'],
      [student('Cire', '+224620000003', { bornOn: '2999-01-01' }), 400, 'VALIDATION_FAILED'],
      [student('', '+224620000003'), 400, 'VALIDATION_FAILED'],
      [
        student('Cire', '+224620000003', { classId: '7b0f7f6e-3c57-4d0a-9d55-0f1f5a8d2c11' }),
        400,
        'CLASS_UNKNOWN',
      ],
      [student('Cire', '+224620000003', { classId: ids.classOff }), 409, 'CLASS_INACTIVE'],
      [student('Cire', '+224620000003', { classId: ids.pastClass }), 409, 'SCHOOL_YEAR_CLOSED'],
      [
        student('Cire', '', {
          guardian: { guardianId: '7b0f7f6e-3c57-4d0a-9d55-0f1f5a8d2c11', relationship: 'OTHER' },
        }),
        400,
        'GUARDIAN_UNKNOWN',
      ],
    ];
    for (const [body, status, code] of cases) {
      const reply = await call('POST', '/students', ACCOUNTANT, body);
      expect([reply.status, reply.body.code]).toEqual([status, code]);
    }
    expect(await count('students')).toBe(2);
    expect(await count('guardians')).toBe(1);
    expect(await count('enrollments')).toBe(2);
  });

  it('takes typed numbers once the school chose free numbers', async () => {
    expect(
      (await call('PATCH', '/school', ACCOUNTANT, { registrationNumberMode: 'FREE' })).status,
    ).toBe(403);
    const changed = await call('PATCH', '/school', DIRECTOR, { registrationNumberMode: 'FREE' });
    expect(changed.body.registrationNumberMode).toBe('FREE');
    const me = await call('GET', '/me', ACCOUNTANT);
    expect((me.body.school as Record<string, unknown>).registrationNumberMode).toBe('FREE');

    const missing = await call('POST', '/students', ACCOUNTANT, student('Dio', '+224620000004'));
    expect(missing.body.code).toBe('REGISTRATION_NUMBER_REQUIRED');
    const invalid = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Dio', '+224620000004', { registrationNumber: 'A_B1' }),
    );
    expect(invalid.body.code).toBe('REGISTRATION_NUMBER_INVALID');

    const typed = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Dio', '+224620000004', { registrationNumber: ' ab-77 ' }),
    );
    expect(typed.status).toBe(201);
    expect(typed.body.registrationNumber).toBe('AB-77');
    const taken = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Elo', '+224620000005', { registrationNumber: 'Ab-77' }),
    );
    expect([taken.status, taken.body.code]).toEqual([409, 'REGISTRATION_NUMBER_EXISTS']);

    // A typed number that looks like the next generated one.
    const lookalike = await call(
      'POST',
      '/students',
      ACCOUNTANT,
      student('Elo', '+224620000005', { registrationNumber: formatRegistrationNumber('26', 3) }),
    );
    expect(lookalike.status).toBe(201);
  });

  it('skips a generated number that was typed before', async () => {
    await call('PATCH', '/school', DIRECTOR, { registrationNumberMode: 'GENERATED' });
    const reply = await call('POST', '/students', ACCOUNTANT, student('Fanta', '+224620000006'));
    expect(reply.status).toBe(201);
    expect(reply.body.registrationNumber).toBe(formatRegistrationNumber('26', 4));
  });

  it('gives each of two enrollments made at once its own number', async () => {
    const replies = await Promise.all(
      [7, 8, 9].map((rank) =>
        call('POST', '/students', ACCOUNTANT, student(`Gui${rank}`, `+22462000000${rank}`)),
      ),
    );
    expect(replies.map((reply) => reply.status)).toEqual([201, 201, 201]);
    expect(new Set(replies.map((reply) => reply.body.registrationNumber)).size).toBe(3);
  });

  it('audits each enrollment without the identity of the student', async () => {
    const school = schools.STUA;
    if (!school) throw new Error('School missing');
    const audit = await withTenant(school, (db) =>
      db.query<{ entry: string; data_class: string }>(
        `SELECT (to_jsonb(a) - 'entity_id')::text AS entry, data_class FROM audit_logs a
          WHERE entity = 'students' AND action = 'CREATE'`,
      ),
    );
    expect(audit.rows).toHaveLength(8);
    for (const row of audit.rows) {
      expect(row.data_class).toBe('D2_PERSONAL');
      expect(row.entry).not.toMatch(/Testeur|Awa|Binta|6200000/);
    }
  });
});

describe('photo of a student (TP-24)', () => {
  it('reduces the photo to 512 px, shows it to who reads the students and removes it', async () => {
    const picture = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: { r: 200, g: 120, b: 40 } },
    })
      .png()
      .toBuffer();
    expect((await sendPhoto(TEACHER, ids.first ?? '', picture)).status).toBe(403);
    const refused = await sendPhoto(ACCOUNTANT, ids.first ?? '', Buffer.from('%PDF-1.7 no'));
    expect([refused.status, refused.body.code]).toEqual([415, 'PICTURE_TYPE_REFUSED']);
    expect((await call('GET', `/students/${ids.first}/photo-url`, TEACHER)).body).toEqual({
      photo: null,
    });

    const saved = await sendPhoto(ACCOUNTANT, ids.first ?? '', picture);
    expect(saved.status).toBe(201);
    expect(saved.body.hasPhoto).toBe(true);
    expect((await call('GET', `/students/${ids.first}/photo-url`, DRIVER)).status).toBe(403);
    expect((await call('GET', `/students/${ids.first}/photo-url`, 'STUB:DIRECTOR')).status).toBe(
      404,
    );
    const link = await call('GET', `/students/${ids.first}/photo-url`, TEACHER);
    const { url } = link.body.photo as { url: string };
    const file = await fetch(`${base}${new URL(url).pathname}${new URL(url).search}`);
    const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 512, 384]);

    // The cards of a list ask the photos of a page at once: an unknown identifier is left out.
    const page = await call('POST', '/students/photo-urls', TEACHER, {
      studentIds: [ids.first, ids.guardian],
    });
    expect(page.status).toBe(200);
    const items = page.body.items as { studentId: string; url: string }[];
    expect(items.map((item) => item.studentId)).toEqual([ids.first]);
    const card = await fetch(
      `${base}${new URL(items[0]?.url ?? '').pathname}${new URL(items[0]?.url ?? '').search}`,
    );
    expect(card.status).toBe(200);
    const body = { studentIds: [ids.first] };
    expect((await call('POST', '/students/photo-urls', DRIVER, body)).status).toBe(403);
    // Another school never gets a link to this photo.
    expect((await call('POST', '/students/photo-urls', 'STUB:DIRECTOR', body)).body).toEqual({
      items: [],
    });
    expect((await call('POST', '/students/photo-urls', TEACHER, { studentIds: [] })).status).toBe(
      400,
    );

    // A new photo replaces the first: one active file stays for the student.
    expect((await sendPhoto(ACCOUNTANT, ids.first ?? '', picture)).status).toBe(201);
    const school = schools.STUA;
    if (!school) throw new Error('School missing');
    const files = await withTenant(school, (db) =>
      db.query("SELECT 1 FROM attachments WHERE entity = 'students' AND is_active"),
    );
    expect(files.rowCount).toBe(1);

    expect((await call('DELETE', `/students/${ids.first}/photo`, TEACHER)).status).toBe(403);
    const removed = await call('DELETE', `/students/${ids.first}/photo`, ACCOUNTANT);
    expect(removed.body.hasPhoto).toBe(false);
    expect((await call('GET', `/students/${ids.first}/photo-url`, TEACHER)).body).toEqual({
      photo: null,
    });
  });
});

describe('import of students (TP-25)', () => {
  const row = (line: number, firstName: string, more: Record<string, unknown> = {}) => ({
    line,
    data: {
      firstName,
      lastName: 'Importe',
      gender: 'MALE',
      bornOn: '2014-06-01',
      birthPlace: 'Ville Test',
      fatherFirstName: 'Pere',
      motherFullName: 'Mere Importe',
      guardianName: 'Tuteur Importe',
      guardianPhone: '+224621000001',
      className: 'cp a',
      ...more,
    },
  });
  const rows = () => [
    row(2, 'Hawa'),
    // Same guardian phone as the line above: one guardian for both.
    row(3, 'Ibou'),
    row(4, 'Jean', { className: 'CE9', guardianPhone: 'abc' }),
    row(5, '', { gender: 'X' }),
    row(6, 'Hawa'),
    row(7, 'Awa', { lastName: 'Testeur', bornOn: '2015-03-12' }),
    row(8, 'Kadi', { registrationNumber: 'ZZ-1', guardianPhone: '+224620000001' }),
    row(9, 'Lama', { className: 'CP B' }),
  ];
  const errorsOf = (reply: Reply): Record<number, string[]> =>
    Object.fromEntries(
      (reply.body.lines as { line: number; errors: { field: string; code: string }[] }[]).map(
        (line) => [line.line, line.errors.map((error) => `${error.field}:${error.code}`)],
      ),
    );

  it('checks every row without writing anything in a dry run', async () => {
    const before = await count('students');
    expect(
      (
        await call('POST', '/students/import', TEACHER, {
          yearId: ids.year,
          dryRun: true,
          rows: [],
        })
      ).status,
    ).toBe(403);
    const reply = await call('POST', '/students/import', ACCOUNTANT, {
      yearId: ids.year,
      dryRun: true,
      rows: rows(),
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ dryRun: true, total: 8, valid: 2, invalid: 6, created: 0 });
    expect(errorsOf(reply)).toEqual({
      2: [],
      3: [],
      4: ['className:CLASS_UNKNOWN', 'guardianPhone:GUARDIAN_PHONE_INVALID'],
      5: ['firstName:FIELD_INVALID', 'gender:FIELD_INVALID'],
      6: ['null:STUDENT_REPEATED'],
      7: ['null:STUDENT_EXISTS'],
      8: ['registrationNumber:REGISTRATION_NUMBER_NOT_FREE'],
      9: ['className:CLASS_INACTIVE'],
    });
    expect(await count('students')).toBe(before);
  });

  it('creates the valid rows together and reports the others', async () => {
    const before = { students: await count('students'), guardians: await count('guardians') };
    const reply = await call('POST', '/students/import', ACCOUNTANT, {
      yearId: ids.year,
      dryRun: false,
      rows: rows(),
    });
    expect(reply.body).toMatchObject({ dryRun: false, valid: 2, invalid: 6, created: 2 });
    const lines = reply.body.lines as { line: number; registrationNumber: string | null }[];
    expect(lines[0]?.registrationNumber).toMatch(/^26\d{4}[A-Z]$/);
    expect(lines[2]?.registrationNumber).toBeNull();
    expect(await count('students')).toBe(before.students + 2);
    expect(await count('guardians')).toBe(before.guardians + 1);

    // The same file sent again creates nobody.
    const again = await call('POST', '/students/import', ACCOUNTANT, {
      yearId: ids.year,
      dryRun: false,
      rows: rows(),
    });
    expect(again.body).toMatchObject({ valid: 0, created: 0 });
    expect(await count('students')).toBe(before.students + 2);

    const school = schools.STUA;
    if (!school) throw new Error('School missing');
    const audit = await withTenant(school, (db) =>
      db.query<{ after_state: Record<string, unknown> }>(
        "SELECT after_state FROM audit_logs WHERE description = 'Students imported from a file'",
      ),
    );
    expect(audit.rows.map((entry) => entry.after_state)).toEqual([
      expect.objectContaining({ total: 8, created: 2, invalid: 6 }),
    ]);
  });

  it('takes the typed numbers of a school with free numbers, and refuses a closed year', async () => {
    await call('PATCH', '/school', DIRECTOR, { registrationNumberMode: 'FREE' });
    const reply = await call('POST', '/students/import', ACCOUNTANT, {
      yearId: ids.year,
      dryRun: false,
      rows: [
        row(2, 'Moussa', { registrationNumber: 'im-01' }),
        row(3, 'Nene', { registrationNumber: 'IM-01' }),
        row(4, 'Oumar', { registrationNumber: 'AB-77' }),
        row(5, 'Pape'),
      ],
    });
    expect(reply.body).toMatchObject({ created: 1 });
    expect(errorsOf(reply)).toEqual({
      2: [],
      3: ['registrationNumber:REGISTRATION_NUMBER_REPEATED'],
      4: ['registrationNumber:REGISTRATION_NUMBER_EXISTS'],
      5: ['registrationNumber:REGISTRATION_NUMBER_REQUIRED'],
    });
    expect((reply.body.lines as { registrationNumber: string }[])[0]?.registrationNumber).toBe(
      'IM-01',
    );
    await call('PATCH', '/school', DIRECTOR, { registrationNumberMode: 'GENERATED' });

    const closed = await call('POST', '/students/import', ACCOUNTANT, {
      yearId: ids.past,
      dryRun: true,
      rows: [row(2, 'Quentin')],
    });
    expect([closed.status, closed.body.code]).toEqual([409, 'SCHOOL_YEAR_CLOSED']);
  });
});

describe('list and file of the students (TP-26)', () => {
  type Item = Record<string, unknown>;
  const list = (who: string, query: Record<string, unknown> = {}): Promise<Reply> =>
    call('POST', '/students/query', who, { yearId: ids.year, ...query });

  it('lists the students of a year with filters, search, sort and counters', async () => {
    expect((await list(DRIVER)).status).toBe(403);
    expect((await call('POST', '/students/query', TEACHER, {})).status).toBe(400);
    const all = await list(TEACHER, { pageSize: 10 });
    expect(all.status).toBe(200);
    const total = await count('enrollments');
    expect(all.body.total).toBe(total);
    expect((all.body.items as Item[]).length).toBe(10);
    expect(all.body.counts).toEqual({ total, active: total, inactive: 0, boarding: 1 });
    const names = (all.body.items as Item[]).map(
      (item) => `${String(item.lastName)} ${String(item.firstName)}`,
    );
    expect(names).toEqual(
      [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())),
    );

    const boarding = await list(TEACHER, { boarding: true });
    expect((boarding.body.items as Item[]).map((item) => item.firstName)).toEqual(['Binta']);
    expect((await list(TEACHER, { gender: 'MALE' })).body.total).toBe(3);
    expect((await list(TEACHER, { kind: 'RETURNING' })).body.total).toBe(0);
    expect((await list(TEACHER, { classId: ids.classOff })).body.total).toBe(0);
    expect((await list(TEACHER, { classId: ids.classA })).body.total).toBe(total);
    expect((await list(TEACHER, { incomplete: false })).body.total).toBe(0);

    const byNumber = await list(TEACHER, { search: 'ab-77' });
    expect((byNumber.body.items as Item[]).map((item) => item.firstName)).toEqual(['Dio']);
    const byName = await list(TEACHER, { search: 'testeur awa' });
    expect(byName.body.total).toBe(1);
    expect((byName.body.items as Item[])[0]).toMatchObject({
      className: 'CP A',
      sectionCode: 'PRIMARY',
      guardianPhone: '+224620000001',
      kind: 'NEW',
    });
    expect((await list(TEACHER, { search: '+224621000001' })).body.total).toBe(3);
    expect((await list(TEACHER, { search: '100%' })).body.total).toBe(0);
    const sorted = await list(TEACHER, {
      sort: 'registrationNumber',
      direction: 'desc',
      pageSize: 10,
    });
    expect((sorted.body.items as Item[])[0]?.registrationNumber).toBe('IM-01');
    expect((await list('STUB:DIRECTOR')).body.total).toBe(0);
  });

  it('exports every filtered row and audits the perimeter', async () => {
    const reply = await list(ACCOUNTANT, { export: 'CSV', pageSize: 10, gender: 'MALE' });
    expect((reply.body.items as Item[]).length).toBe(3);
    const school = schools.STUA;
    if (!school) throw new Error('School missing');
    const audit = await withTenant(school, (db) =>
      db.query<{ after_state: Record<string, unknown> }>(
        "SELECT after_state FROM audit_logs WHERE action = 'EXPORT' AND entity = 'students'",
      ),
    );
    expect(audit.rows.map((row) => row.after_state)).toEqual([
      expect.objectContaining({ format: 'CSV', rowCount: 3, gender: 'MALE', hasSearch: false }),
    ]);
  });

  it('changes the file, the guardian and the enrollment, and audits the fields only', async () => {
    const path = `/students/${ids.first}`;
    expect((await call('PATCH', path, TEACHER, { neighborhood: 'Centre' })).status).toBe(403);
    expect((await call('PATCH', path, ACCOUNTANT, {})).status).toBe(400);
    expect((await call('PATCH', path, ACCOUNTANT, { firstName: '' })).status).toBe(400);
    expect((await call('PATCH', path, 'STUB:DIRECTOR', { neighborhood: 'X' })).status).toBe(404);

    const changed = await call('PATCH', path, ACCOUNTANT, {
      neighborhood: ' Centre ',
      healthNotes: 'Asthme',
      guardian: { fullName: 'Tutrice Testeur', occupation: 'Commerce', relationship: 'MOTHER' },
      enrollment: { yearId: ids.year, status: 'INACTIVE', isBoarding: true },
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ neighborhood: 'Centre', healthNotes: 'Asthme' });
    expect((changed.body.guardians as Item[])[0]).toMatchObject({
      fullName: 'Tutrice Testeur',
      occupation: 'Commerce',
      relationship: 'MOTHER',
      phone: '+224620000001',
    });
    expect((changed.body.enrollments as Item[])[0]).toMatchObject({
      status: 'INACTIVE',
      isBoarding: true,
    });
    expect((await list(TEACHER, { status: 'INACTIVE' })).body.total).toBe(1);

    const cases: [Record<string, unknown>, number, string][] = [
      [{ guardian: { phone: '+224621000001' } }, 409, 'GUARDIAN_EXISTS'],
      [{ guardian: { phone: 'no phone' } }, 400, 'GUARDIAN_PHONE_INVALID'],
      [{ enrollment: { yearId: ids.past, status: 'ACTIVE' } }, 409, 'SCHOOL_YEAR_CLOSED'],
      [{ enrollment: { yearId: ids.year, classId: ids.classOff } }, 409, 'CLASS_INACTIVE'],
      [{ enrollment: { yearId: ids.year, classId: ids.pastClass } }, 400, 'CLASS_UNKNOWN'],
    ];
    for (const [body, status, code] of cases) {
      const reply = await call('PATCH', path, ACCOUNTANT, body);
      expect([reply.status, reply.body.code]).toEqual([status, code]);
    }
    const phone = await call('PATCH', path, ACCOUNTANT, { guardian: { phone: '620 00 00 55' } });
    expect((phone.body.guardians as Item[])[0]?.phone).toBe('+224620000055');

    const school = schools.STUA;
    if (!school) throw new Error('School missing');
    const audit = await withTenant(school, (db) =>
      db.query<{ entry: string; after_state: { changedFields: string[] } }>(
        `SELECT to_jsonb(a)::text AS entry, after_state FROM audit_logs a
          WHERE description = 'File of the student changed' ORDER BY created_at`,
      ),
    );
    expect(audit.rows.map((row) => row.after_state.changedFields)).toEqual([
      [
        'neighborhood',
        'healthNotes',
        'guardian.fullName',
        'guardian.occupation',
        'guardian.relationship',
        'enrollment.status',
        'enrollment.isBoarding',
      ],
      ['guardian.phone'],
    ]);
    for (const row of audit.rows) expect(row.entry).not.toMatch(/Asthme|Tutrice|Centre|62000/);
  });
});
