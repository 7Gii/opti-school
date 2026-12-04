import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { createApp } from '../../src/app.js';
import { SYSTEM_ACTOR_ID } from '../../src/common/audit/audit.js';
import { loadSchool, type SchoolContext } from '../../src/common/auth/school-context.js';
import { signAccessToken } from '../../src/common/auth/tokens.js';
import { closeRedis, redis } from '../../src/common/redis.js';
import { migrateAll } from '../../src/db/migrate.js';
import { closePool } from '../../src/db/pool.js';
import { type Db, withTenant } from '../../src/db/tenant.js';
import { provisionSchool } from '../../src/modules/schools/provisioning.service.js';
import { createUser } from '../../src/modules/users/user.service.js';

const system = { actorId: SYSTEM_ACTOR_ID, actorKind: 'SYSTEM' as const };
export type Role = 'DIRECTOR' | 'ACCOUNTANT' | 'TEACHER' | 'NON_TEACHING_STAFF' | 'DRIVER';
export type Reply = { status: number; body: Record<string, unknown> };

/**
 * A running API with schools opened for the money tests of Lot 2: accounts by role, a call
 * helper, and the structure (year, classes) every scenario starts from.
 */
export class Harness {
  private server: Server | null = null;
  private base = '';
  readonly schools: Record<string, SchoolContext> = {};
  readonly tokens: Record<string, string> = {};
  readonly userIds: Record<string, string> = {};
  readonly ids: Record<string, string> = {};

  async start(): Promise<void> {
    await migrateAll();
    await redis().flushdb();
    this.server = createApp().listen(0);
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.all([closePool(), closeRedis()]);
  }

  async open(code: string, roles: Role[], enabledModules: string[] = []): Promise<void> {
    const created = await provisionSchool(
      { code, name: `School ${code}`, countryCode: 'GN', registeredVia: 'ATLAS', enabledModules },
      system,
    );
    const school = await loadSchool(created.schoolId);
    if (!school) throw new Error('School not loaded');
    this.schools[code] = school;
    for (const role of roles) await this.account(code, role, role);
  }

  /** One more account of a school, kept under `<code>:<name>`. */
  async account(code: string, role: Role, name: string): Promise<void> {
    const school = this.schools[code];
    if (!school) throw new Error('School missing');
    const user = await createUser(
      school,
      {
        firstName: name,
        lastName: code,
        email: `${name.toLowerCase()}@${code.toLowerCase()}.example.org`,
        roles: [role],
      },
      { ...system, status: 'ACTIVE' },
    );
    this.userIds[`${code}:${name}`] = user.userId;
    this.tokens[`${code}:${name}`] = await signAccessToken({
      kind: 'SCHOOL_USER',
      userId: user.userId,
      schoolId: school.schoolId,
    });
  }

  async call(method: string, path: string, who: string, body?: unknown): Promise<Reply> {
    const response = await fetch(`${this.base}/api/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.tokens[who] ?? ''}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  }

  /** Sends a file and its text fields as multipart/form-data. */
  async upload(
    path: string,
    who: string,
    fields: Record<string, string>,
    content: Buffer,
    name = 'photo.jpg',
  ): Promise<Reply> {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('file', new Blob([new Uint8Array(content)]), name);
    const response = await fetch(`${this.base}/api/v1${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.tokens[who] ?? ''}` },
      body: form,
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  }

  /** Identifier kept under a name by the scenario; throws when the name was never set. */
  id(name: string): string {
    const value = this.ids[name];
    if (!value) throw new Error(`Identifier ${name} missing`);
    return value;
  }

  db<T>(code: string, run: (db: Db) => Promise<T>): Promise<T> {
    const school = this.schools[code];
    if (!school) throw new Error('School missing');
    return withTenant(school, run);
  }

  /** An open year 2026-2027 with a primary level and the classes named, as the director. */
  async structure(code: string, classNames: string[]): Promise<void> {
    const director = `${code}:DIRECTOR`;
    const sections = (await this.call('GET', '/sections', director)).body.items as {
      sectionId: string;
      code: string;
    }[];
    const sectionId = sections.find((section) => section.code === 'PRIMARY')?.sectionId ?? '';
    this.ids.section = sectionId;
    const levels = (await this.call('POST', '/levels', director, { sectionId, name: 'CP' })).body
      .items as { levels: { levelId: string; name: string }[] }[];
    const levelId =
      levels.flatMap((section) => section.levels).find((level) => level.name === 'CP')?.levelId ??
      '';
    const year = await this.call('POST', '/years', director, {
      label: '2026-2027',
      startsOn: '2026-10-01',
      endsOn: '2027-07-15',
    });
    this.ids.year = year.body.schoolYearId as string;
    await this.call('POST', `/years/${this.ids.year}/open`, director);
    for (const name of classNames) {
      const created = await this.call('POST', '/classes', director, {
        schoolYearId: this.ids.year,
        levelId,
        name,
      });
      this.ids[`class:${name}`] = created.body.classId as string;
    }
  }

  /** A fee type of the year, kept under its name. */
  async feeType(who: string, name: string, category: string, more: object = {}): Promise<string> {
    const created = await this.call('POST', '/fee-types', who, {
      schoolYearId: this.id('year'),
      name,
      category,
      ...more,
    });
    if (created.status !== 201) throw new Error(`Fee type refused: ${String(created.body.code)}`);
    this.ids[`fee:${name}`] = created.body.feeTypeId as string;
    return this.ids[`fee:${name}`] ?? '';
  }

  /** Enrolls an invented student in a class; keeps the student and the enrollment by name. */
  async student(who: string, firstName: string, className: string, phone: string): Promise<string> {
    const created = await this.call('POST', '/students', who, {
      firstName,
      lastName: 'Testeur',
      gender: 'FEMALE',
      bornOn: '2015-03-12',
      birthPlace: 'Ville Test',
      fatherFirstName: 'Pere',
      motherFullName: 'Mere Testeur',
      guardian: { fullName: 'Tuteur Testeur', phone, relationship: 'GUARDIAN' },
      classId: this.id(`class:${className}`),
    });
    if (created.status !== 201) throw new Error(`Student refused: ${String(created.body.code)}`);
    const enrollment = (created.body.enrollments as { enrollmentId: string }[])[0];
    this.ids[`student:${firstName}`] = created.body.studentId as string;
    this.ids[firstName] = enrollment?.enrollmentId ?? '';
    return this.ids[firstName] ?? '';
  }
}
