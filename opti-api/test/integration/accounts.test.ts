import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type Actor } from '../../src/common/auth/authorize.js';
import { type Mail } from '../../src/common/mail/mailer.js';
import { changeUserStatus } from '../../src/modules/users/user.service.js';
import { Harness } from './harness.js';

const outbox = vi.hoisted(() => [] as Mail[]);
vi.mock('../../src/common/mail/mailer.js', () => ({
  sendMail: (mail: Mail) => {
    outbox.push(mail);
    return Promise.resolve();
  },
}));

const h = new Harness();
const DIRECTOR = 'ACC:DIRECTOR';
const ACCOUNTANT = 'ACC:ACCOUNTANT';
const TEACHER = 'ACC:TEACHER';

type Account = {
  userId: string;
  email: string | null;
  status: string;
  roles: string[];
  staffMemberId: string | null;
};

/** Who reads the list of the accounts: the director in office. */
let reader = DIRECTOR;
const accounts = async (): Promise<Account[]> =>
  (await h.call('GET', '/users', reader)).body.items as Account[];
const account = async (userId: string): Promise<Account | undefined> =>
  (await accounts()).find((item) => item.userId === userId);
const invitations = (): Mail[] => outbox.filter((mail) => mail.template === 'SCHOOL_INVITATION');
/** What the staff sheet of a teacher needs beyond the account. */
const teacherSheet = (phone?: string) => ({
  gender: 'FEMALE',
  jobTitle: 'Enseignante',
  sectionId: h.id('primary'),
  ...(phone ? { phone } : {}),
});
const count = async (table: 'users' | 'staff_members'): Promise<number> =>
  (await h.db('ACC', (db) => db.query(`SELECT 1 FROM ${table}`))).rowCount ?? 0;
type Sheet = { staffMemberId: string; staffNumber: string; kind: string; userId: string | null };

beforeAll(async () => {
  await h.start();
  await h.open('ACC', ['DIRECTOR', 'ACCOUNTANT', 'TEACHER'], ['STAFF']);
  await h.open('OTH', ['DIRECTOR']);
  const section = await h.db('ACC', (db) =>
    db.query<{ section_id: string }>(
      `SELECT section_id FROM sections WHERE section_code = 'PRIMARY'`,
    ),
  );
  h.ids.primary = section.rows[0]?.section_id ?? '';
});

afterAll(async () => {
  await h.stop();
});

describe('TP-57 accounts of the school: roles, invitation, disabling', () => {
  it('lists the accounts with roles and status to the direction only', async () => {
    const items = await accounts();
    expect(items.map((item) => [item.email, item.status, item.roles])).toEqual([
      ['accountant@acc.example.org', 'ACTIVE', ['ACCOUNTANT']],
      ['director@acc.example.org', 'ACTIVE', ['DIRECTOR']],
      ['teacher@acc.example.org', 'ACTIVE', ['TEACHER']],
    ]);
    for (const who of [ACCOUNTANT, TEACHER]) {
      expect((await h.call('GET', '/users', who)).status).toBe(403);
      const refused = await h.call('PUT', `/users/${h.userIds[DIRECTOR] ?? ''}/roles`, who, {
        roles: ['TEACHER'],
      });
      expect(refused.status).toBe(403);
    }
  });

  it('invites by e-mail, sends the link again, and only to an account still invited', async () => {
    const invited = await h.call('POST', '/users', DIRECTOR, {
      firstName: 'Nene',
      lastName: 'Barry',
      email: 'nene@acc.example.org',
      phone: '+224620009901',
      roles: ['TEACHER'],
      sheet: teacherSheet(),
    });
    expect(invited.status).toBe(201);
    expect(invited.body.status).toBe('INVITED');
    const userId = invited.body.userId as string;
    expect(invitations()).toHaveLength(1);

    expect((await h.call('POST', `/users/${userId}/invitation`, DIRECTOR)).status).toBe(204);
    expect(invitations()).toHaveLength(2);
    expect(invitations().at(-1)?.to).toBe('nene@acc.example.org');

    const active = await h.call('POST', `/users/${h.userIds[TEACHER] ?? ''}/invitation`, DIRECTOR);
    expect(active.body.code).toBe('USER_NOT_INVITED');
    const twice = await h.call('POST', '/users', DIRECTOR, {
      firstName: 'Autre',
      lastName: 'Barry',
      email: 'NENE@acc.example.org',
      roles: ['TEACHER'],
    });
    expect(twice.body.code).toBe('IDENTIFIER_TAKEN');
    h.ids.invited = userId;
  });

  it('changes the roles of another account, never its own, and keeps what was taken away', async () => {
    const teacherId = h.userIds[TEACHER] ?? '';
    // The account had no staff sheet yet: its first change brings the details of one.
    const both = await h.call('PUT', `/users/${teacherId}/roles`, DIRECTOR, {
      roles: ['TEACHER', 'ACCOUNTANT', 'TEACHER'],
      sheet: teacherSheet('+224620009902'),
    });
    expect(both.status).toBe(200);
    expect(both.body.roles).toEqual(['ACCOUNTANT', 'TEACHER']);
    // The roles are read again at each request: the session of the account follows at once.
    expect((await h.call('GET', '/me', TEACHER)).body.roles).toEqual(['ACCOUNTANT', 'TEACHER']);

    await h.call('PUT', `/users/${teacherId}/roles`, DIRECTOR, { roles: ['ACCOUNTANT'] });
    const kept = await h.db('ACC', (db) =>
      db.query<{ role_code: string; is_active: boolean }>(
        'SELECT role_code, is_active FROM role_assignments WHERE user_id = $1 ORDER BY role_code',
        [teacherId],
      ),
    );
    expect(kept.rows).toEqual([
      { role_code: 'ACCOUNTANT', is_active: true },
      { role_code: 'TEACHER', is_active: false },
    ]);
    const back = await h.call('PUT', `/users/${teacherId}/roles`, DIRECTOR, { roles: ['TEACHER'] });
    expect(back.body.roles).toEqual(['TEACHER']);

    // A director adds roles to itself and keeps DIRECTOR (decision of 05/12/2026).
    const directorId = h.userIds[DIRECTOR] ?? '';
    // Its first role beside DIRECTOR opens its staff sheet, as for any account.
    const own = await h.call('PUT', `/users/${directorId}/roles`, DIRECTOR, {
      roles: ['DIRECTOR', 'ACCOUNTANT'],
      sheet: { gender: 'FEMALE', jobTitle: 'Directrice', phone: '+224620000077' },
    });
    expect(own.status).toBe(200);
    expect(own.body.roles).toEqual(['ACCOUNTANT', 'DIRECTOR']);
    const dropped = await h.call('PUT', `/users/${directorId}/roles`, DIRECTOR, {
      roles: ['ACCOUNTANT'],
    });
    expect([dropped.status, dropped.body.code]).toEqual([409, 'OWN_RIGHTS_KEPT']);
    expect(
      (await h.call('PUT', `/users/${directorId}/roles`, DIRECTOR, { roles: ['DIRECTOR'] })).body
        .roles,
    ).toEqual(['DIRECTOR']);
    // Anyone else never changes its own roles.
    const teacherOwn = await h.call('PUT', `/users/${teacherId}/roles`, TEACHER, {
      roles: ['TEACHER', 'DIRECTOR'],
    });
    expect(teacherOwn.status).toBe(403);
    expect((await h.call('PUT', `/users/${teacherId}/roles`, DIRECTOR, { roles: [] })).status).toBe(
      400,
    );
    // An account of another school does not exist here.
    const foreign = await h.call(
      'PUT',
      `/users/${h.userIds['OTH:DIRECTOR'] ?? ''}/roles`,
      DIRECTOR,
      {
        roles: ['TEACHER'],
      },
    );
    expect(foreign.status).toBe(404);

    const audit = await h.db('ACC', (db) =>
      db.query<{ text: string }>(
        `SELECT concat_ws(' ', description, before_state::text, after_state::text) AS text
           FROM audit_logs WHERE entity = 'users' AND action = 'PERMISSION_CHANGE'`,
      ),
    );
    expect(audit.rowCount).toBe(5);
    for (const row of audit.rows) expect(row.text).not.toMatch(/teacher@|ACC\b|Barry/i);
  });

  it('disables an account at once and gives it back, active or invited again', async () => {
    const accountantId = h.userIds[ACCOUNTANT] ?? '';
    // The accountant has signed in before: it has a password.
    await h.db('ACC', (db) =>
      db.query(`UPDATE users SET password_hash = 'hash' WHERE user_id = $1`, [accountantId]),
    );
    expect((await h.call('GET', '/me', ACCOUNTANT)).status).toBe(200);
    const disabled = await h.call('POST', `/users/${accountantId}/disable`, DIRECTOR);
    expect(disabled.body).toMatchObject({ status: 'DISABLED', roles: ['ACCOUNTANT'] });
    expect((await h.call('GET', '/me', ACCOUNTANT)).status).toBe(401);
    const again = await h.call('POST', `/users/${accountantId}/disable`, DIRECTOR);
    expect(again.body.code).toBe('TRANSITION_NOT_ALLOWED');

    const enabled = await h.call('POST', `/users/${accountantId}/enable`, DIRECTOR);
    expect(enabled.body.status).toBe('ACTIVE');
    expect((await h.call('GET', '/me', ACCOUNTANT)).status).toBe(200);
    expect((await h.call('POST', `/users/${accountantId}/enable`, DIRECTOR)).body.code).toBe(
      'TRANSITION_NOT_ALLOWED',
    );

    // An account that never set its password comes back invited, its link can leave again.
    const invitedId = h.id('invited');
    await h.call('POST', `/users/${invitedId}/disable`, DIRECTOR);
    expect((await h.call('POST', `/users/${invitedId}/invitation`, DIRECTOR)).body.code).toBe(
      'USER_NOT_INVITED',
    );
    expect((await h.call('POST', `/users/${invitedId}/enable`, DIRECTOR)).body.status).toBe(
      'INVITED',
    );
    expect((await account(invitedId))?.status).toBe('INVITED');

    const own = await h.call('POST', `/users/${h.userIds[DIRECTOR] ?? ''}/disable`, DIRECTOR);
    expect(own.body.code).toBe('USER_SELF_CHANGE');
    expect((await h.call('POST', `/users/${accountantId}/disable`, TEACHER)).status).toBe(403);
    const statuses = await h.db('ACC', (db) =>
      db.query(`SELECT 1 FROM audit_logs WHERE entity = 'users' AND action = 'STATUS_CHANGE'`),
    );
    expect(statuses.rowCount).toBe(4);
  });

  it('never leaves the school without a director who can sign in', async () => {
    const school = h.schools.ACC;
    if (!school) throw new Error('School missing');
    // Someone who manages the accounts without directing the school, as a mandate could allow.
    const manager: Actor = {
      userId: h.userIds[ACCOUNTANT] ?? '',
      schoolId: school.schoolId,
      roles: ['ACCOUNTANT'],
      permissions: new Set(['USER_MANAGE']),
      enabledModules: new Set(school.enabledModules),
    };
    const directorId = h.userIds[DIRECTOR] ?? '';
    await expect(
      changeUserStatus(school, manager, directorId, 'DISABLED', 'test'),
    ).rejects.toMatchObject({ code: 'LAST_DIRECTOR' });
    expect((await account(directorId))?.status).toBe('ACTIVE');

    // With a second director, the first may lose the role.
    await h.account('ACC', 'DIRECTOR', 'Second');
    const second = h.userIds['ACC:Second'] ?? '';
    const lost = await h.call('PUT', `/users/${directorId}/roles`, 'ACC:Second', {
      roles: ['TEACHER'],
      sheet: teacherSheet('+224620009903'),
    });
    expect(lost.body.roles).toEqual(['TEACHER']);
    // The second is now the only one: an account without the role cannot take it away.
    expect(
      (await h.call('PUT', `/users/${second}/roles`, DIRECTOR, { roles: ['TEACHER'] })).status,
    ).toBe(403);
  });
});

describe('TP-58 a staff sheet and its account go together', () => {
  // The first director lost the role in the test above: the second one directs the school now.
  const HEAD = 'ACC:Second';
  beforeAll(() => {
    reader = HEAD;
  });

  it('opens the sheet of an invited account, and refuses the invitation while details miss', async () => {
    const before = { users: await count('users'), sheets: await count('staff_members') };
    const bare = await h.call('POST', '/users', HEAD, {
      firstName: 'Saran',
      lastName: 'Kaba',
      email: 'saran@acc.example.org',
      roles: ['ACCOUNTANT'],
    });
    expect([bare.status, bare.body.code]).toEqual([400, 'STAFF_SHEET_REQUIRED']);
    // Nothing is kept of a refused invitation: neither the account nor a sheet.
    expect([await count('users'), await count('staff_members')]).toEqual([
      before.users,
      before.sheets,
    ]);
    const noSection = await h.call('POST', '/users', HEAD, {
      firstName: 'Saran',
      lastName: 'Kaba',
      phone: '+224620009910',
      email: 'saran@acc.example.org',
      roles: ['TEACHER'],
      sheet: { gender: 'FEMALE', jobTitle: 'Enseignante' },
    });
    expect(noSection.body.code).toBe('STAFF_SHEET_REQUIRED');

    const invited = await h.call('POST', '/users', HEAD, {
      firstName: 'Saran',
      lastName: 'Kaba',
      phone: '+224620009910',
      email: 'saran@acc.example.org',
      roles: ['ACCOUNTANT'],
      sheet: { gender: 'FEMALE', jobTitle: 'Comptable' },
    });
    expect(invited.status).toBe(201);
    const listed = await account(invited.body.userId as string);
    expect(listed?.staffMemberId).toEqual(expect.any(String));
    const sheet = await h.call('GET', `/staff/${listed?.staffMemberId ?? ''}`, HEAD);
    expect(sheet.body).toMatchObject({
      kind: 'EMPLOYEE',
      firstName: 'Saran',
      jobTitle: 'Comptable',
      phone: '+224620009910',
      email: 'saran@acc.example.org',
      payrollGroup: 'MANAGEMENT',
      userId: invited.body.userId,
    });
    expect(sheet.body.staffNumber).toMatch(/^PRS-\d{4}$/);
  });

  it('gives an invited account to a new sheet, with the base role of its kind only', async () => {
    const mails = invitations().length;
    const hired = await h.call('POST', '/staff', HEAD, {
      kind: 'TEACHER',
      firstName: 'Fode',
      lastName: 'Camara',
      jobTitle: 'Enseignant',
      gender: 'MALE',
      phone: '+224620009920',
      email: 'fode@acc.example.org',
      sectionId: h.id('primary'),
    });
    expect(hired.status).toBe(201);
    const sheet = hired.body as Sheet;
    expect(sheet.userId).toEqual(expect.any(String));
    expect(await account(sheet.userId ?? '')).toMatchObject({
      email: 'fode@acc.example.org',
      status: 'INVITED',
      roles: ['TEACHER'],
      staffMemberId: sheet.staffMemberId,
    });
    // The person receives the link to set its own password.
    expect(invitations()).toHaveLength(mails + 1);
    expect(invitations().at(-1)?.to).toBe('fode@acc.example.org');

    const mory = {
      kind: 'EMPLOYEE',
      firstName: 'Mory',
      lastName: 'Sylla',
      jobTitle: 'Gardien',
      gender: 'MALE',
      phone: '+224620009921',
    };
    // Every sheet has its account, which signs in with an e-mail (decision of 04/12/2026).
    const noEmail = await h.call('POST', '/staff', HEAD, mory);
    expect([noEmail.status, noEmail.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const agent = await h.call('POST', '/staff', HEAD, { ...mory, email: 'mory@acc.example.org' });
    expect((await account((agent.body as Sheet).userId ?? ''))?.roles).toEqual([
      'NON_TEACHING_STAFF',
    ]);
    const audit = await h.db('ACC', (db) =>
      db.query(
        `SELECT 1 FROM audit_logs WHERE entity = 'staff_members' AND entity_id = $1
            AND description = 'Account created for the staff sheet'`,
        [(agent.body as Sheet).staffMemberId],
      ),
    );
    expect(audit.rowCount).toBe(1);
  });

  it('links the account already known under the phone or the e-mail instead of a second one', async () => {
    const users = await count('users');
    // The accountant of the school signs in by e-mail and has no sheet yet.
    const hired = await h.call('POST', '/staff', HEAD, {
      kind: 'EMPLOYEE',
      firstName: 'Accountant',
      lastName: 'ACC',
      jobTitle: 'Comptable',
      gender: 'FEMALE',
      phone: '+224620009930',
      email: 'ACCOUNTANT@acc.example.org',
    });
    expect((hired.body as Sheet).userId).toBe(h.userIds[ACCOUNTANT]);
    expect(await count('users')).toBe(users);
    // Its roles are untouched: a sheet never gives nor takes a role of an existing account.
    expect((await account(h.userIds[ACCOUNTANT] ?? ''))?.roles).toEqual(['ACCOUNTANT']);

    // Another sheet cannot claim the same account.
    const second = await h.call('POST', '/staff', HEAD, {
      kind: 'EMPLOYEE',
      firstName: 'Autre',
      lastName: 'Personne',
      jobTitle: 'Agent',
      gender: 'MALE',
      phone: '+224620009931',
      email: 'accountant@acc.example.org',
    });
    expect([second.status, second.body.code]).toEqual([409, 'IDENTIFIER_TAKEN']);
  });

  it('gives its account to an older sheet at its next change, unless the person is leaving', async () => {
    // Two sheets from before the rule: opened without any account.
    const legacy = await h.db('ACC', (db) =>
      db.query<{ staff_member_id: string }>(
        `INSERT INTO staff_members (staff_number, kind, first_name, last_name, job_title, gender,
                                    phone_e164, payroll_group, created_by, updated_by)
         SELECT 'PRS-' || lpad(nextval('staff_number_seq')::text, 4, '0'), 'EMPLOYEE', n, 'Ancien',
                'Agent', 'MALE', p, 'MANAGEMENT', $1, $1
           FROM (VALUES ('Lansana', '+224620009940'), ('Salif', '+224620009941')) AS v(n, p)
         RETURNING staff_member_id`,
        [h.userIds[DIRECTOR]],
      ),
    );
    const [first, leaving] = legacy.rows.map((row) => row.staff_member_id);
    // The account signs in with its e-mail: an older sheet without one is not changed.
    const noEmail = await h.call('PATCH', `/staff/${first ?? ''}`, HEAD, {
      jobTitle: 'Chef de service',
    });
    expect([noEmail.status, noEmail.body.code]).toEqual([400, 'EMAIL_REQUIRED']);
    const changed = await h.call('PATCH', `/staff/${first ?? ''}`, HEAD, {
      jobTitle: 'Chef de service',
      email: 'lansana@acc.example.org',
    });
    expect(changed.status).toBe(200);
    expect((await account((changed.body as Sheet).userId ?? ''))?.roles).toEqual([
      'NON_TEACHING_STAFF',
    ]);
    const gone = await h.call('PATCH', `/staff/${leaving ?? ''}`, HEAD, { isActive: false });
    expect((gone.body as Sheet).userId).toBeNull();

    // An invitation under the phone of a sheet without account links it: no second sheet.
    const sheets = await count('staff_members');
    await h.call('PATCH', `/staff/${leaving ?? ''}`, HEAD, { phone: '+224620009942' });
    const invited = await h.call('POST', '/users', HEAD, {
      firstName: 'Salif',
      lastName: 'Ancien',
      phone: '+224620009942',
      email: 'salif@acc.example.org',
      roles: ['DRIVER'],
    });
    expect(invited.status).toBe(201);
    expect((await account(invited.body.userId as string))?.staffMemberId).toBe(leaving);
    expect(await count('staff_members')).toBe(sheets);
  });
});
