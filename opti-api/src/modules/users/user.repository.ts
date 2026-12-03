import { type ActiveMandate, type MandateLevel, type Role } from '../../common/auth/permissions.js';
import { type Db } from '../../db/tenant.js';

export type DisplayMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface SchoolUser {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  passwordHash: string | null;
  status: 'INVITED' | 'ACTIVE' | 'DISABLED';
  themeCode: string | null;
  displayMode: DisplayMode;
  /** Menu as the account arranged it (US-03): order of the paths, and the hidden ones. */
  menu: { order: string[]; hidden: string[] };
  isActive: boolean;
}

interface Row {
  user_id: string;
  first_name: string;
  last_name: string;
  phone_e164: string | null;
  email: string | null;
  password_hash: string | null;
  status: SchoolUser['status'];
  theme_code: string | null;
  display_mode: DisplayMode;
  menu_order: string[];
  menu_hidden: string[];
  is_active: boolean;
}

const COLUMNS = `user_id, first_name, last_name, phone_e164, email, password_hash, status,
  theme_code, display_mode, menu_order, menu_hidden, is_active`;

const toUser = (row: Row): SchoolUser => ({
  userId: row.user_id,
  firstName: row.first_name,
  lastName: row.last_name,
  phone: row.phone_e164,
  email: row.email,
  passwordHash: row.password_hash,
  status: row.status,
  themeCode: row.theme_code,
  displayMode: row.display_mode,
  menu: { order: row.menu_order, hidden: row.menu_hidden },
  isActive: row.is_active,
});

export async function findUserById(db: Db, userId: string): Promise<SchoolUser | null> {
  const result = await db.query<Row>(`SELECT ${COLUMNS} FROM users WHERE user_id = $1`, [userId]);
  return result.rows[0] ? toUser(result.rows[0]) : null;
}

export async function findUserByEmail(db: Db, email: string): Promise<SchoolUser | null> {
  const result = await db.query<Row>(
    `SELECT ${COLUMNS} FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  return result.rows[0] ? toUser(result.rows[0]) : null;
}

export async function insertUser(
  db: Db,
  input: {
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
    status: 'INVITED' | 'ACTIVE';
  },
  actorId: string,
): Promise<SchoolUser> {
  const result = await db.query<Row>(
    `INSERT INTO users (first_name, last_name, phone_e164, email, status, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING ${COLUMNS}`,
    [input.firstName, input.lastName, input.phone, input.email, input.status, actorId],
  );
  return toUser(result.rows[0] as Row);
}

export async function insertRoles(
  db: Db,
  userId: string,
  roles: readonly Role[],
  actorId: string,
): Promise<void> {
  for (const role of roles)
    await db.query(
      `INSERT INTO role_assignments (user_id, role_code, created_by, updated_by)
       VALUES ($1, $2, $3, $3)`,
      [userId, role, actorId],
    );
}

export async function findRoles(db: Db, userId: string): Promise<Role[]> {
  const result = await db.query<{ role_code: Role }>(
    'SELECT role_code FROM role_assignments WHERE user_id = $1 AND is_active ORDER BY role_code',
    [userId],
  );
  return result.rows.map((row) => row.role_code);
}

/** Mandates in force today, the day being the one of the school's time zone. */
export async function findActiveMandates(
  db: Db,
  userId: string,
  timezone: string,
): Promise<ActiveMandate[]> {
  const result = await db.query<{ module_code: string; mandate_level: MandateLevel }>(
    `SELECT module_code, mandate_level FROM mandates
      WHERE user_id = $1 AND status = 'ACTIVE'
        AND starts_on <= (now() AT TIME ZONE $2)::date
        AND (ends_on IS NULL OR ends_on >= (now() AT TIME ZONE $2)::date)`,
    [userId, timezone],
  );
  return result.rows.map((row) => ({ moduleCode: row.module_code, level: row.mandate_level }));
}

export async function setPassword(db: Db, userId: string, passwordHash: string): Promise<void> {
  await db.query(
    `UPDATE users SET password_hash = $2, status = 'ACTIVE', updated_at = now(), updated_by = $1
      WHERE user_id = $1 AND status <> 'DISABLED'`,
    [userId, passwordHash],
  );
}

export async function touchLastLogin(db: Db, userId: string): Promise<void> {
  await db.query('UPDATE users SET last_login_at = now() WHERE user_id = $1', [userId]);
}

export async function updateAppearance(
  db: Db,
  userId: string,
  appearance: { themeCode: string | null; displayMode: DisplayMode },
): Promise<void> {
  await db.query(
    `UPDATE users SET theme_code = $2, display_mode = $3, updated_at = now(), updated_by = $1
      WHERE user_id = $1`,
    [userId, appearance.themeCode, appearance.displayMode],
  );
}

export async function updateMenu(
  db: Db,
  userId: string,
  menu: { order: string[]; hidden: string[] },
): Promise<void> {
  await db.query(
    `UPDATE users SET menu_order = $2, menu_hidden = $3, updated_at = now(), updated_by = $1
      WHERE user_id = $1`,
    [userId, menu.order, menu.hidden],
  );
}

export interface UserListItem {
  userId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  status: SchoolUser['status'];
  roles: Role[];
  lastLoginAt: string | null;
  /** Staff sheet of the account; null as long as none is linked to it. */
  staffMemberId: string | null;
}

/** Accounts of the school with their roles; one account only when `userId` is given. */
export async function listUsers(db: Db, userId: string | null = null): Promise<UserListItem[]> {
  const result = await db.query<
    Row & { roles: Role[]; last_login_at: Date | null; staff_member_id: string | null }
  >(
    `SELECT u.user_id, u.first_name, u.last_name, u.phone_e164, u.email, u.status,
            u.last_login_at,
            (SELECT m.staff_member_id FROM staff_members m WHERE m.user_id = u.user_id)
              AS staff_member_id,
            COALESCE(array_agg(r.role_code ORDER BY r.role_code)
                     FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN role_assignments r ON r.user_id = u.user_id AND r.is_active
      WHERE u.is_active AND ($1::uuid IS NULL OR u.user_id = $1)
      GROUP BY u.user_id
      ORDER BY u.last_name, u.first_name`,
    [userId],
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone_e164,
    email: row.email,
    status: row.status,
    roles: row.roles,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    staffMemberId: row.staff_member_id,
  }));
}

/**
 * Locks the accounts of the school, in one order: a change of roles or of status reads who
 * else directs the school, and two changes at once must not both believe the other stays.
 */
export async function lockUsers(db: Db): Promise<void> {
  await db.query('SELECT 1 FROM users ORDER BY user_id FOR UPDATE');
}

/** Accounts that can sign in and direct the school, the given one aside. */
export async function countOtherDirectors(db: Db, userId: string): Promise<number> {
  const result = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM users u
       JOIN role_assignments r
         ON r.user_id = u.user_id AND r.is_active AND r.role_code = 'DIRECTOR'
      WHERE u.is_active AND u.status = 'ACTIVE' AND u.user_id <> $1`,
    [userId],
  );
  return result.rows[0]?.total ?? 0;
}

/** Makes the roles of an account exactly the given ones; a role taken away is kept inactive. */
export async function replaceRoles(
  db: Db,
  userId: string,
  roles: readonly Role[],
  actorId: string,
): Promise<void> {
  await db.query(
    `UPDATE role_assignments SET is_active = FALSE, updated_at = now(), updated_by = $3
      WHERE user_id = $1 AND is_active AND role_code <> ALL($2::text[])`,
    [userId, roles, actorId],
  );
  for (const role of roles)
    await db.query(
      `INSERT INTO role_assignments (user_id, role_code, created_by, updated_by)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT ON CONSTRAINT uq_role_assignments_user_role
       DO UPDATE SET is_active = TRUE, updated_at = now(), updated_by = $3
       WHERE NOT role_assignments.is_active`,
      [userId, role, actorId],
    );
}

export async function setUserStatus(
  db: Db,
  userId: string,
  status: SchoolUser['status'],
  actorId: string,
): Promise<void> {
  await db.query(
    'UPDATE users SET status = $2, updated_at = now(), updated_by = $3 WHERE user_id = $1',
    [userId, status, actorId],
  );
}

/** Registers the identifiers of an account in public.login_directory (same transaction). */
export async function insertDirectoryEntries(
  db: Db,
  entry: { schoolId: string; userId: string; hashes: string[] },
  actorId: string,
): Promise<void> {
  for (const hash of entry.hashes)
    await db.query(
      `INSERT INTO public.login_directory (identifier_hash, school_id, user_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $4)`,
      [hash, entry.schoolId, entry.userId, actorId],
    );
}
