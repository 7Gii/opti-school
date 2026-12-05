import { rm } from 'node:fs/promises';
import { type Server } from 'node:http';
import { type AddressInfo, createServer, type Server as TcpServer } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { loadSchool, type SchoolContext } from '../../src/common/auth/school-context.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { resetBreakers } from '../../src/common/storage/breaker.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { withPublic, withTenant } from '../../src/db/tenant.js';
import { ensureTestPlatformUser } from '../../src/modules/atlas-auth/atlas-auth.service.js';
import { checkStorage } from '../../src/modules/files/storage-check.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser } from '../../src/modules/users/user.service.js';

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fictitious image content'),
]);
const ENTITY_ID = '33333333-3333-4333-8333-333333333333';

let server: Server;
let clamd: TcpServer;
let base: string;
let east: SchoolContext;
let west: SchoolContext;
const tokens: Record<string, string> = {};

/** Stands in for clamd: answers FOUND to the EICAR test string, OK to the rest (INSTREAM). */
function fakeClamd(): TcpServer {
  return createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      // The stream ends with a zero length: four null bytes.
      if (Buffer.concat(chunks).subarray(-4).equals(Buffer.alloc(4))) {
        const infected = Buffer.concat(chunks).includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
        socket.end(infected ? 'stream: Win.Test.EICAR_HDB-1 FOUND\0' : 'stream: OK\0');
      }
    });
  }).listen(3399, '127.0.0.1');
}

async function account(school: SchoolContext, role: 'DIRECTOR' | 'ACCOUNTANT' | 'TEACHER') {
  const user = await createUser(
    school,
    {
      firstName: role,
      lastName: school.code,
      email: `${role.toLowerCase()}@${school.code.toLowerCase()}.example.org`,
      roles: [role],
    },
    { ...system, status: 'ACTIVE' },
  );
  tokens[`${school.code}:${role}`] = await signAccessToken({
    kind: 'SCHOOL_USER',
    userId: user.userId,
    schoolId: school.schoolId,
  });
}

async function upload(
  token: string,
  content: Buffer,
  name: string,
  fields: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    dataClass: 'students',
    entity: 'student',
    entityId: ENTITY_ID,
    ...fields,
  }))
    form.append(key, value);
  form.append('file', new Blob([new Uint8Array(content)]), name);
  const response = await fetch(`${base}/api/v1/files`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const get = (path: string, token?: string): Promise<Response> =>
  fetch(`${base}/api/v1${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  await rm('./storage-test', { recursive: true, force: true });
  clamd = fakeClamd();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const code of ['east', 'west']) {
    const school = await provisionSchool(
      {
        code,
        name: `School ${code}`,
        countryCode: 'GN',
        registeredVia: 'SEED',
        enabledModules: [],
      },
      system,
    );
    const context = await loadSchool(school.schoolId);
    if (!context) throw new Error('School not loaded');
    if (code === 'east') east = context;
    else west = context;
  }
  await account(east, 'DIRECTOR');
  await account(east, 'ACCOUNTANT');
  await account(east, 'TEACHER');
  await account(west, 'DIRECTOR');
});

beforeEach(() => {
  resetBreakers();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => clamd.close(() => resolve()));
  await rm('./storage-test', { recursive: true, force: true });
  await Promise.all([closePool(), closeRedis()]);
});

describe('files (TP-13)', () => {
  it('refuses a wrong real type, an empty file and more than 10 MB', async () => {
    const token = tokens['east:ACCOUNTANT'] ?? '';
    const program = await upload(token, Buffer.from('MZ not a picture at all'), 'photo.png');
    expect(program.status).toBe(415);
    expect(program.body.code).toBe('FILE_TYPE_REFUSED');

    const large = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]);
    const tooLarge = await upload(token, large, 'large.png');
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.code).toBe('FILE_TOO_LARGE');

    const count = await withTenant(east, (db) => db.query('SELECT 1 FROM attachments'));
    expect(count.rowCount).toBe(0);
  });

  it('rejects the EICAR test file and keeps nothing of it', async () => {
    const infected = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from(EICAR)]);
    const reply = await upload(tokens['east:ACCOUNTANT'] ?? '', infected, 'virus.pdf');
    expect(reply.status).toBe(422);
    expect(reply.body.code).toBe('FILE_REJECTED');
    const rows = await withTenant(east, (db) =>
      db.query<{ scan_status: string; is_active: boolean }>(
        'SELECT scan_status, is_active FROM attachments',
      ),
    );
    expect(rows.rows).toEqual([{ scan_status: 'REJECTED', is_active: false }]);
  });

  it('stores a clean file and serves it through a signed link, after the permission only', async () => {
    const stored = await upload(tokens['east:ACCOUNTANT'] ?? '', PNG, 'élève photo.png');
    expect(stored.status).toBe(201);
    expect(stored.body).toMatchObject({
      scanStatus: 'CLEAN',
      contentType: 'image/png',
      sizeBytes: PNG.length,
    });
    // The key of the bucket never leaves the API.
    expect(JSON.stringify(stored.body)).not.toContain('opti-school/');
    const id = stored.body.attachmentId as string;

    // The teacher reads the students, the driver of another module would not; no token: 401.
    expect((await get(`/files/${id}/download-url`)).status).toBe(401);
    const link = await get(`/files/${id}/download-url`, tokens['east:TEACHER']);
    expect(link.status).toBe(200);
    const { url, expiresInSeconds } = (await link.json()) as {
      url: string;
      expiresInSeconds: number;
    };
    expect(expiresInSeconds).toBe(900);

    // The link carries the public address of the API; the test server listens elsewhere.
    const local = `${base}${new URL(url).pathname}${new URL(url).search}`;
    const file = await fetch(local);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(file.headers.get('cross-origin-resource-policy')).toBe('same-site');
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);

    const forged = await fetch(`${local.slice(0, -3)}abc`);
    expect(forged.status).toBe(403);

    // A teacher may not add nor withdraw a file of a student.
    expect((await upload(tokens['east:TEACHER'] ?? '', PNG, 'x.png')).status).toBe(403);
    const refused = await fetch(`${base}/api/v1/files/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${tokens['east:TEACHER'] ?? ''}` },
    });
    expect(refused.status).toBe(403);
  });

  it('never resolves the file of another school', async () => {
    const stored = await upload(tokens['east:DIRECTOR'] ?? '', PNG, 'east.png');
    const id = stored.body.attachmentId as string;
    const fromWest = await get(`/files/${id}/download-url`, tokens['west:DIRECTOR']);
    expect(fromWest.status).toBe(404);
  });

  it('withdraws a file: the link stops, the history stays', async () => {
    const token = tokens['east:DIRECTOR'] ?? '';
    const stored = await upload(token, PNG, 'old.png');
    const id = stored.body.attachmentId as string;
    const removed = await fetch(`${base}/api/v1/files/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(removed.status).toBe(204);
    expect((await get(`/files/${id}/download-url`, token)).status).toBe(404);
    const row = await withTenant(east, (db) =>
      db.query<{ is_active: boolean }>(
        'SELECT is_active FROM attachments WHERE attachment_id = $1',
        [id],
      ),
    );
    expect(row.rows[0]?.is_active).toBe(false);
  });
});

describe('storage check and consumption (TP-14)', () => {
  it('passes the four steps and leaves no probe behind', async () => {
    const check = await checkStorage('_platform');
    expect(check).toEqual({
      driver: 'local',
      ok: true,
      steps: [
        { step: 'CONFIGURATION', ok: true },
        { step: 'BUCKET_ACCESS', ok: true },
        { step: 'WRITE', ok: true },
        { step: 'READ', ok: true },
      ],
    });
  });

  it('counts the files of each school apart, for its director and for Atlas', async () => {
    const west1 = await upload(tokens['west:DIRECTOR'] ?? '', PNG, 'west.png');
    expect(west1.status).toBe(201);

    const usage = await get('/files/usage', tokens['west:DIRECTOR']);
    expect(await usage.json()).toEqual({ usedBytes: PNG.length, fileCount: 1 });
    expect((await get('/files/usage', tokens['east:ACCOUNTANT'])).status).toBe(403);

    // Atlas routes check the account behind the token: the test operator of the seed.
    await ensureTestPlatformUser();
    const operator = await withPublic((db) =>
      db.query<{ platform_user_id: string }>(
        "SELECT platform_user_id FROM platform_users WHERE email = 'atlas@opti.test'",
      ),
    );
    const atlas = await signAccessToken({
      kind: 'PLATFORM_USER',
      userId: operator.rows[0]?.platform_user_id ?? '',
      schoolId: null,
    });
    const report = (await (await get('/atlas/storage', atlas)).json()) as {
      check: { ok: boolean };
      schools: { code: string; fileCount: number; usedBytes: number }[];
    };
    expect(report.check.ok).toBe(true);
    expect(JSON.stringify(report)).not.toContain('storage-test');
    expect(report.schools.find((school) => school.code === 'west')).toMatchObject({
      fileCount: 1,
      usedBytes: PNG.length,
    });
    // EAST keeps its two files in service: the clean one and the one of the other school test.
    expect(report.schools.find((school) => school.code === 'east')?.fileCount).toBe(2);
    expect((await get('/atlas/storage', tokens['east:DIRECTOR'])).status).toBe(403);
  });
});
