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
import { withPublic, withTenant } from '../../src/db/tenant.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser } from '../../src/modules/users/user.service.js';

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };

let server: Server;
let clamd: TcpServer;
let base: string;
let school: SchoolContext;
const tokens: Record<string, string> = {};

/** Stands in for clamd: every stream is clean. */
function fakeClamd(): TcpServer {
  return createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).subarray(-4).equals(Buffer.alloc(4))) socket.end('stream: OK\0');
    });
  }).listen(3399, '127.0.0.1');
}

async function account(role: 'DIRECTOR' | 'TEACHER'): Promise<void> {
  const user = await createUser(
    school,
    {
      firstName: role,
      lastName: 'Brand',
      email: `${role.toLowerCase()}@brand.example.org`,
      roles: [role],
    },
    { ...system, status: 'ACTIVE' },
  );
  tokens[role] = await signAccessToken({
    kind: 'SCHOOL_USER',
    userId: user.userId,
    schoolId: school.schoolId,
  });
}

async function call(
  method: string,
  path: string,
  role: 'DIRECTOR' | 'TEACHER',
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens[role] ?? ''}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function sendLogo(
  role: 'DIRECTOR' | 'TEACHER',
  content: Buffer,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(content)]), 'logo.png');
  const response = await fetch(`${base}/api/v1/school/logo`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[role] ?? ''}` },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const picture = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: { r: 20, g: 90, b: 160 } } })
    .jpeg()
    .toBuffer();

beforeAll(async () => {
  await migrateAll();
  await redis().flushdb();
  await rm('./storage-test', { recursive: true, force: true });
  clamd = fakeClamd();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const created = await provisionSchool(
    {
      code: 'BRAND',
      name: 'School Brand',
      countryCode: 'GN',
      registeredVia: 'SEED',
      enabledModules: [],
    },
    system,
  );
  const context = await loadSchool(created.schoolId);
  if (!context) throw new Error('School not loaded');
  school = context;
  await account('DIRECTOR');
  await account('TEACHER');
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => clamd.close(() => resolve()));
  await rm('./storage-test', { recursive: true, force: true });
  await Promise.all([closePool(), closeRedis()]);
});

describe('school identity (TP-20)', () => {
  it('keeps the settings of the school to the accounts that manage them', async () => {
    expect((await call('GET', '/school', 'TEACHER')).status).toBe(403);
    expect((await call('PATCH', '/school', 'TEACHER', { defaultTheme: 'gomme' })).status).toBe(403);
    expect((await call('PUT', '/school/brand', 'TEACHER', { color: '#1a5fb4' })).status).toBe(403);
    expect((await sendLogo('TEACHER', await picture(64, 64))).status).toBe(403);
    expect((await call('DELETE', '/school/logo', 'TEACHER')).status).toBe(403);
    const profile = await call('GET', '/school', 'DIRECTOR');
    expect(profile.status).toBe(200);
    expect(profile.body).toMatchObject({
      displayName: 'School Brand',
      allowedThemes: [],
      brandColor: null,
      hasLogo: false,
    });
  });

  it('previews a brand colour without saving it, then saves it as a theme', async () => {
    const preview = await call('PUT', '/school/brand', 'DIRECTOR', {
      color: '#1A5FB4',
      dryRun: true,
    });
    expect(preview.status).toBe(200);
    expect(preview.body.brandColor).toBe('#1a5fb4');
    const tokensOf = preview.body.brandTokens as { light: Record<string, string>; dark: object };
    expect(tokensOf.light.primary).toMatch(/^oklch\(/);
    expect(Object.keys(tokensOf.dark)).toEqual(Object.keys(tokensOf.light));
    expect((await call('GET', '/school', 'DIRECTOR')).body.brandColor).toBeNull();

    const saved = await call('PUT', '/school/brand', 'DIRECTOR', { color: '#1A5FB4' });
    expect(saved.status).toBe(200);
    // Every account of the school receives the theme with its session.
    const me = await call('GET', '/me', 'TEACHER');
    expect((me.body.school as Record<string, unknown>).brandTokens).toEqual(tokensOf);
    const audit = await withTenant(school, (db) =>
      db.query("SELECT 1 FROM audit_logs WHERE description = 'Brand colour set'"),
    );
    expect(audit.rowCount).toBe(1);
  });

  it('refuses a colour without hue with its reason, and removes the brand theme', async () => {
    const grey = await call('PUT', '/school/brand', 'DIRECTOR', { color: '#808080' });
    expect(grey.status).toBe(422);
    expect(grey.body.code).toBe('BRAND_COLOR_REFUSED');
    expect(grey.body.details).toEqual({ reason: 'COLOR_WITHOUT_HUE' });
    expect((await call('PUT', '/school/brand', 'DIRECTOR', { color: 'blue' })).status).toBe(400);
    expect((await call('GET', '/school', 'DIRECTOR')).body.brandColor).toBe('#1a5fb4');

    const removed = await call('PUT', '/school/brand', 'DIRECTOR', { color: null });
    expect(removed.body).toEqual({ brandColor: null, brandTokens: null });
    const me = await call('GET', '/me', 'DIRECTOR');
    expect((me.body.school as Record<string, unknown>).brandTokens).toBeNull();
  });

  it('sets the name, the default theme and the offered themes, and mirrors them to the platform', async () => {
    const unknown = await call('PATCH', '/school', 'DIRECTOR', { defaultTheme: 'nowhere' });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('THEME_UNKNOWN');
    const outside = await call('PATCH', '/school', 'DIRECTOR', {
      defaultTheme: 'gomme',
      allowedThemes: ['encre', 'craie'],
    });
    expect(outside.status).toBe(400);
    expect(outside.body.code).toBe('THEME_NOT_ALLOWED');
    expect((await call('PATCH', '/school', 'DIRECTOR', {})).status).toBe(400);

    const changed = await call('PATCH', '/school', 'DIRECTOR', {
      displayName: 'Brand Academy',
      defaultTheme: 'gomme',
      allowedThemes: ['gomme', 'craie', 'gomme'],
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      displayName: 'Brand Academy',
      defaultTheme: 'gomme',
      allowedThemes: ['gomme', 'craie'],
    });
    const platform = await withPublic((db) =>
      db.query<{ name: string; default_theme: string }>(
        'SELECT name, default_theme FROM schools WHERE school_id = $1',
        [school.schoolId],
      ),
    );
    expect(platform.rows[0]).toEqual({ name: 'Brand Academy', default_theme: 'gomme' });

    const me = await call('GET', '/me', 'TEACHER');
    expect(me.body.school).toMatchObject({
      name: 'Brand Academy',
      allowedThemes: ['gomme', 'craie'],
    });
    // An account picks among the offered themes only.
    const refused = await call('PATCH', '/me', 'TEACHER', { themeCode: 'encre' });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('THEME_NOT_ALLOWED');
    expect((await call('PATCH', '/me', 'TEACHER', { themeCode: 'craie' })).status).toBe(200);
  });

  it('reduces the logo to 256 px, shows it to every account and removes it', async () => {
    const refused = await sendLogo('DIRECTOR', Buffer.from('%PDF-1.7\nnot a picture'));
    expect(refused.status).toBe(415);
    expect(refused.body.code).toBe('PICTURE_TYPE_REFUSED');
    expect((await call('GET', '/school/logo-url', 'TEACHER')).body).toEqual({ logo: null });
    // A damaged picture is told apart from a format not accepted.
    const damaged = await sendLogo('DIRECTOR', (await picture(40, 40)).subarray(0, 60));
    expect([damaged.status, damaged.body.code]).toEqual([415, 'PICTURE_UNREADABLE']);
    // A WEBP, often saved as ".png" by a browser, is accepted and stored as PNG (05/12/2026).
    const webp = await sharp({
      create: { width: 300, height: 300, channels: 3, background: { r: 20, g: 90, b: 160 } },
    })
      .webp()
      .toBuffer();
    expect((await sendLogo('DIRECTOR', webp)).status).toBe(201);

    const first = await sendLogo('DIRECTOR', await picture(1200, 600));
    expect(first.status).toBe(201);
    expect(first.body.hasLogo).toBe(true);
    const link = await call('GET', '/school/logo-url', 'TEACHER');
    const { url } = link.body.logo as { url: string };
    const file = await fetch(`${base}${new URL(url).pathname}${new URL(url).search}`);
    expect(file.headers.get('content-type')).toBe('image/png');
    const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['png', 256, 128]);

    // A second logo replaces the first: one active file is left.
    expect((await sendLogo('DIRECTOR', await picture(100, 100))).status).toBe(201);
    const active = () =>
      withTenant(school, (db) =>
        db.query("SELECT 1 FROM attachments WHERE data_class = 'branding' AND is_active"),
      );
    expect((await active()).rowCount).toBe(1);

    const removed = await call('DELETE', '/school/logo', 'DIRECTOR');
    expect(removed.body.hasLogo).toBe(false);
    expect((await active()).rowCount).toBe(0);
    expect((await call('GET', '/school/logo-url', 'DIRECTOR')).body).toEqual({ logo: null });
  });
});

describe('indicators of the school before its first year (05/12/2026)', () => {
  it('counts the team and the sections without a school year, to those who read the dashboard', async () => {
    expect((await call('GET', '/dashboard/school', 'TEACHER')).status).toBe(403);
    const indicators = await call('GET', '/dashboard/school', 'DIRECTOR');
    expect(indicators.status).toBe(200);
    // Two accounts, no year, the four sections of a new school; no STAFF module: no staff count.
    expect(indicators.body).toEqual({
      accounts: { active: 2, invited: 0 },
      staffCount: null,
      sectionCount: 4,
      yearCount: 0,
    });
  });
});
