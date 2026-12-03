import { type Db } from '../../db/tenant.js';

export interface DirectoryEntry {
  schoolId: string;
  userId: string;
}

/** Accounts an identifier may sign in to: one per school, in the schools that are open. */
export async function findDirectoryEntries(db: Db, hash: string): Promise<DirectoryEntry[]> {
  const result = await db.query<{ school_id: string; user_id: string }>(
    `SELECT d.school_id, d.user_id
       FROM login_directory d
       JOIN schools s ON s.school_id = d.school_id
      WHERE d.identifier_hash = $1 AND d.is_active AND s.is_active AND s.status = 'ACTIVE'
      ORDER BY s.name`,
    [hash],
  );
  return result.rows.map((row) => ({ schoolId: row.school_id, userId: row.user_id }));
}
