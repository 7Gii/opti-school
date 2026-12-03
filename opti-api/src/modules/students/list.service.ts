import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { withTenant } from '../../db/tenant.js';
import { EXPORT_ROW_LIMIT } from '../structure/class.service.js';

export interface StudentListItem {
  studentId: string;
  /** Enrollment of the year listed: what the fees and the payments hang on. */
  enrollmentId: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  gender: 'MALE' | 'FEMALE';
  bornOn: string;
  hasPhoto: boolean;
  classId: string;
  className: string;
  sectionCode: string;
  kind: 'NEW' | 'RETURNING';
  status: 'ACTIVE' | 'INACTIVE';
  isBoarding: boolean;
  enrolledOn: string;
  guardianName: string | null;
  guardianPhone: string | null;
}

interface ItemRow {
  student_id: string;
  enrollment_id: string;
  registration_number: string;
  first_name: string;
  last_name: string;
  gender: 'MALE' | 'FEMALE';
  born_on: string;
  has_photo: boolean;
  class_id: string;
  class_name: string;
  section_code: string;
  kind: 'NEW' | 'RETURNING';
  status: 'ACTIVE' | 'INACTIVE';
  is_boarding: boolean;
  enrolled_on: string;
  guardian_name: string | null;
  guardian_phone: string | null;
}

// A student appears once per school year, through the enrollment of that year.
const FROM = `FROM enrollments e
  JOIN students st ON st.student_id = e.student_id
  JOIN classes c ON c.class_id = e.class_id
  JOIN levels l ON l.level_id = c.level_id
  JOIN sections s ON s.section_id = l.section_id
  LEFT JOIN student_guardians sg
    ON sg.student_id = st.student_id AND sg.is_primary AND sg.is_active
  LEFT JOIN guardians g ON g.guardian_id = sg.guardian_id`;

const NATURAL = 'lower(st.last_name), lower(st.first_name), st.registration_number';
const SORTS = {
  name: 'lower(st.last_name), lower(st.first_name)',
  registrationNumber: 'st.registration_number',
  class: 's.sort_order, l.sort_order, lower(c.name)',
  enrolledOn: 'e.enrolled_on',
  bornOn: 'st.born_on',
} as const;
export type StudentSort = keyof typeof SORTS;

export interface StudentQuery {
  schoolYearId: string;
  classId?: string;
  sectionId?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  kind?: 'NEW' | 'RETURNING';
  gender?: 'MALE' | 'FEMALE';
  isBoarding?: boolean;
  /** Files with something left to fill: no photo or no neighbourhood. */
  isIncomplete?: boolean;
  search?: string;
  sort?: StudentSort;
  direction?: 'asc' | 'desc';
  page: number;
  pageSize: number;
  exportFormat?: 'COPY' | 'CSV' | 'XLSX' | 'PDF' | 'PRINT';
}

export interface StudentCounts {
  total: number;
  active: number;
  inactive: number;
  boarding: number;
}

/**
 * Students of a school year (US-12): filters, search, sort and pagination on the server, with
 * the counters of the filtered list. An export answers every filtered row and is audited with
 * its perimeter.
 */
export async function listStudents(
  school: SchoolContext,
  actor: Actor,
  query: StudentQuery,
  correlationId: string,
): Promise<{ items: StudentListItem[]; total: number; counts: StudentCounts }> {
  return withTenant(school, async (db) => {
    const filters = ['e.school_year_id = $1'];
    const values: unknown[] = [query.schoolYearId];
    const equal = (column: string, value: unknown): void => {
      if (value === undefined) return;
      values.push(value);
      filters.push(`${column} = $${values.length}`);
    };
    equal('e.class_id', query.classId);
    equal('s.section_id', query.sectionId);
    equal('e.status', query.status);
    equal('e.kind', query.kind);
    equal('st.gender', query.gender);
    equal('e.is_boarding', query.isBoarding);
    if (query.isIncomplete !== undefined) {
      const incomplete = '(st.photo_attachment_id IS NULL OR st.neighborhood IS NULL)';
      filters.push(query.isIncomplete ? incomplete : `NOT ${incomplete}`);
    }
    if (query.search?.trim()) {
      // The wildcards of LIKE typed by the user are searched as plain characters.
      values.push(`%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`);
      const at = `$${values.length}`;
      filters.push(
        `(st.first_name || ' ' || st.last_name ILIKE ${at}
          OR st.last_name || ' ' || st.first_name ILIKE ${at}
          OR st.registration_number ILIKE ${at} OR g.phone_e164 ILIKE ${at})`,
      );
    }
    const where = `WHERE ${filters.join(' AND ')}`;
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const order = query.sort
      ? `${SORTS[query.sort]
          .split(', ')
          .map((column) => `${column} ${direction}`)
          .join(', ')}, ${NATURAL}`
      : NATURAL;
    const counted = await db.query<StudentCounts>(
      `SELECT count(*)::int AS total,
              (count(*) FILTER (WHERE e.status = 'ACTIVE'))::int AS active,
              (count(*) FILTER (WHERE e.status = 'INACTIVE'))::int AS inactive,
              (count(*) FILTER (WHERE e.is_boarding))::int AS boarding
         ${FROM} ${where}`,
      values,
    );
    const counts = counted.rows[0] ?? { total: 0, active: 0, inactive: 0, boarding: 0 };
    const limit = query.exportFormat ? EXPORT_ROW_LIMIT : query.pageSize;
    const offset = query.exportFormat ? 0 : (query.page - 1) * query.pageSize;
    const rows = await db.query<ItemRow>(
      `SELECT st.student_id, e.enrollment_id, st.registration_number, st.first_name, st.last_name, st.gender,
              st.born_on::text, st.photo_attachment_id IS NOT NULL AS has_photo, c.class_id,
              c.name AS class_name, s.section_code, e.kind, e.status, e.is_boarding,
              e.enrolled_on::text, g.full_name AS guardian_name, g.phone_e164 AS guardian_phone
         ${FROM} ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
      values,
    );
    if (query.exportFormat)
      await record(db, {
        action: 'EXPORT',
        entity: 'students',
        actorId: actor.userId,
        actorKind: 'SCHOOL_USER',
        dataClass: 'D2_PERSONAL',
        description: 'List of students exported',
        afterState: {
          format: query.exportFormat,
          rowCount: rows.rows.length,
          schoolYearId: query.schoolYearId,
          classId: query.classId ?? null,
          sectionId: query.sectionId ?? null,
          status: query.status ?? null,
          kind: query.kind ?? null,
          gender: query.gender ?? null,
          isBoarding: query.isBoarding ?? null,
          isIncomplete: query.isIncomplete ?? null,
          hasSearch: Boolean(query.search?.trim()),
        },
        correlationId,
      });
    return {
      items: rows.rows.map((row) => ({
        studentId: row.student_id,
        enrollmentId: row.enrollment_id,
        registrationNumber: row.registration_number,
        firstName: row.first_name,
        lastName: row.last_name,
        gender: row.gender,
        bornOn: row.born_on,
        hasPhoto: row.has_photo,
        classId: row.class_id,
        className: row.class_name,
        sectionCode: row.section_code,
        kind: row.kind,
        status: row.status,
        isBoarding: row.is_boarding,
        enrolledOn: row.enrolled_on,
        guardianName: row.guardian_name,
        guardianPhone: row.guardian_phone,
      })),
      total: counts.total,
      counts,
    };
  });
}
