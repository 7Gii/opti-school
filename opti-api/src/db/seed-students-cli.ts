import { randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { loadActor } from '../common/auth/authenticate.js';
import { loadSchool } from '../common/auth/school-context.js';
import { closeRedis } from '../common/redis.js';
import { detectFileType } from '../common/storage/file-type.js';
import { emulationFor } from '../config/emulation.js';
import { env } from '../config/env.js';
import { findSchoolByCode } from '../modules/schools/school.repository.js';
import { importStudents } from '../modules/students/import.service.js';
import { setStudentPhoto } from '../modules/students/student.service.js';
import { findUserByEmail } from '../modules/users/user.repository.js';
import { closePool } from './pool.js';
import {
  between,
  BIRTH_PLACES,
  FEMALE_FIRST_NAMES,
  LAST_NAMES,
  MALE_FIRST_NAMES,
  NEIGHBORHOODS,
  OCCUPATIONS,
  pick,
  portraitSvg,
  type Random,
  seededRandom,
} from './seed-students-data.js';
import { withPublic, withTenant } from './tenant.js';

// Fills the classes of the DEMO school with fictitious students and their drawn portraits:
//   npm run seed:students -- --dry-run        checks everything, writes nothing
//   npm run seed:students                     about 50 students in each class of the open year
//   npm run seed:students -- --per-class=30
// The students go through the import of the application (one transaction, its checks and its
// audit) and the photos through the photo service. A class already full is left alone, and a
// run stopped during the photos is finished by the next one.

const SCHOOL_CODE = 'demo';
const ACTOR_EMAIL = 'director@opti.test';
/** Around the asked size, so the classes do not all hold the same number. */
const SPREAD = 4;
/**
 * Numbers of the former national operator (60x), no longer in service: a demonstration guardian
 * never holds the number of a real person. This prefix also marks the students of the seed.
 */
const PHONE_PREFIX = '+224600';
/** Typed numbers (school in FREE mode): apart from the generated ones, which are all digits. */
const NUMBER_PREFIX = 'DEMO-';
const AGE_BEFORE_SECTION: Record<string, number> = {
  KINDERGARTEN: 2,
  PRIMARY: 5,
  MIDDLE_SCHOOL: 11,
  HIGH_SCHOOL: 15,
};

interface ClassRow {
  class_id: string;
  name: string;
  section_code: string;
  level_order: number;
  enrolled: number;
}

interface Household {
  lastName: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string;
  phone: string;
  guardianName: string;
  relationship: 'FATHER' | 'MOTHER' | 'GUARDIAN';
  occupation: string;
  levels: Set<string>;
  firstNames: Set<string>;
}

interface PlannedRow {
  registrationNumber: string | null;
  firstName: string;
  lastName: string;
  gender: 'MALE' | 'FEMALE';
  bornOn: string;
  birthPlace: string;
  fatherFirstName: string;
  motherFullName: string;
  neighborhood: string;
  guardianName: string;
  guardianPhone: string;
  guardianOccupation: string;
  relationship: 'FATHER' | 'MOTHER' | 'GUARDIAN';
  className: string;
  isBoarding: boolean;
}

function perClassOption(): number {
  const option = process.argv.find((value) => value.startsWith('--per-class='));
  const size = option ? Number(option.slice('--per-class='.length)) : 50;
  if (!Number.isInteger(size) || size < 1 || size > 200)
    throw new Error('--per-class takes a whole number from 1 to 200');
  return size;
}

const pad = (value: number, length: number): string => String(value).padStart(length, '0');

function newHousehold(random: Random, phone: string): Household {
  const lastName = pick(random, LAST_NAMES);
  const fatherFirstName = pick(random, MALE_FIRST_NAMES);
  const motherFullName = `${pick(random, FEMALE_FIRST_NAMES)} ${pick(random, LAST_NAMES)}`;
  const draw = random();
  const relationship = draw < 0.6 ? 'FATHER' : draw < 0.9 ? 'MOTHER' : 'GUARDIAN';
  const guardianName =
    relationship === 'FATHER'
      ? `${fatherFirstName} ${lastName}`
      : relationship === 'MOTHER'
        ? motherFullName
        : `${pick(random, MALE_FIRST_NAMES)} ${lastName}`;
  return {
    lastName,
    fatherFirstName,
    motherFullName,
    neighborhood: pick(random, NEIGHBORHOODS),
    phone,
    guardianName,
    relationship,
    occupation: pick(random, OCCUPATIONS),
    levels: new Set(),
    firstNames: new Set(),
  };
}

/** Birth date of a student of this level: the usual age, sometimes a year or two late. */
function bornOn(random: Random, schoolClass: ClassRow, startYear: number): string {
  const late = random();
  const age =
    (AGE_BEFORE_SECTION[schoolClass.section_code] ?? 5) +
    schoolClass.level_order +
    (late < 0.8 ? 0 : late < 0.95 ? 1 : 2);
  return `${startYear - age}-${pad(between(random, 1, 12), 2)}-${pad(between(random, 1, 28), 2)}`;
}

function plan(
  classes: ClassRow[],
  size: number,
  startYear: number,
  isFree: boolean,
  taken: { phones: Set<string>; numbers: Set<string> },
): PlannedRow[] {
  const households: Household[] = [];
  const identities = new Set<string>();
  const rows: PlannedRow[] = [];
  let phoneRank = 0;
  let numberRank = 0;
  const nextPhone = (): string => {
    let phone: string;
    do {
      phoneRank += 1;
      phone = `${PHONE_PREFIX}${pad(phoneRank, 6)}`;
    } while (taken.phones.has(phone));
    return phone;
  };
  const nextNumber = (): string => {
    let number: string;
    do {
      numberRank += 1;
      number = `${NUMBER_PREFIX}${pad(startYear % 100, 2)}-${pad(numberRank, 4)}`;
    } while (taken.numbers.has(number));
    return number;
  };

  for (const schoolClass of classes) {
    // The draw depends on what the class already holds: a second run brings other students.
    const random = seededRandom(`opti-demo|${schoolClass.name}|${schoolClass.enrolled}`);
    const target = size + between(seededRandom(`size|${schoolClass.name}`), -SPREAD, SPREAD);
    const level = `${schoolClass.section_code}|${schoolClass.level_order}`;
    for (let missing = target - schoolClass.enrolled; missing > 0; missing -= 1) {
      const gender = random() < 0.5 ? 'MALE' : 'FEMALE';
      // Brothers and sisters share a guardian, one per level at most.
      const siblings = households.filter((item) => item.levels.size < 3 && !item.levels.has(level));
      let household =
        random() < 0.3 && siblings.length > 0
          ? siblings[Math.floor(random() * siblings.length)]
          : undefined;
      if (!household) {
        household = newHousehold(random, nextPhone());
        households.push(household);
      }
      const born = bornOn(random, schoolClass, startYear);
      let firstName: string;
      let identity: string;
      let attempts = 0;
      do {
        firstName = pick(random, gender === 'MALE' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
        identity = `${household.lastName}|${firstName}|${born}`.toLowerCase();
        attempts += 1;
        if (attempts > 200) throw new Error('No free first name left for a household');
      } while (household.firstNames.has(firstName) || identities.has(identity));
      household.firstNames.add(firstName);
      household.levels.add(level);
      identities.add(identity);
      rows.push({
        registrationNumber: isFree ? nextNumber() : null,
        firstName,
        lastName: household.lastName,
        gender,
        bornOn: born,
        birthPlace: pick(random, BIRTH_PLACES),
        fatherFirstName: household.fatherFirstName,
        motherFullName: household.motherFullName,
        neighborhood: household.neighborhood,
        guardianName: household.guardianName,
        guardianPhone: household.phone,
        guardianOccupation: household.occupation,
        relationship: household.relationship,
        className: schoolClass.name,
        isBoarding: random() < 0.05,
      });
    }
  }
  return rows;
}

const portrait = (seed: string, gender: 'MALE' | 'FEMALE'): Promise<Buffer> =>
  sharp(Buffer.from(portraitSvg(seededRandom(seed), gender)))
    .png()
    .toBuffer();

try {
  const config = env();
  if (!emulationFor(config.APP_STAGE, config).testAccounts)
    throw new Error('Demonstration students are never created in production');
  const dryRun = process.argv.includes('--dry-run');
  const size = perClassOption();

  const found = await withPublic((db) => findSchoolByCode(db, SCHOOL_CODE));
  const school = found ? await loadSchool(found.school_id) : null;
  if (!school) throw new Error(`School ${SCHOOL_CODE} not found: run "npm run seed" first`);
  const account = await withTenant(school, (db) => findUserByEmail(db, ACTOR_EMAIL));
  const actor = account ? await loadActor(school, account.userId) : null;
  if (!actor) throw new Error(`Account ${ACTOR_EMAIL} not found or not active`);

  // The real state of the school, read before anything is drawn.
  const state = await withTenant(school, async (db) => {
    const year = await db.query<{ school_year_id: string; starts_on: string; label: string }>(
      `SELECT school_year_id, starts_on::text, label FROM school_years WHERE status = 'OPEN'`,
    );
    const open = year.rows[0];
    if (year.rowCount !== 1 || !open) throw new Error('The school needs exactly one open year');
    const classes = await db.query<ClassRow>(
      `SELECT c.class_id, c.name, s.section_code, l.sort_order AS level_order,
              (SELECT count(*)::int FROM enrollments e WHERE e.class_id = c.class_id) AS enrolled
         FROM classes c
         JOIN levels l ON l.level_id = c.level_id
         JOIN sections s ON s.section_id = l.section_id
        WHERE c.school_year_id = $1 AND c.is_active
        ORDER BY s.sort_order, l.sort_order, c.name`,
      [open.school_year_id],
    );
    const profile = await db.query<{ registration_number_mode: string }>(
      'SELECT registration_number_mode FROM school_profile',
    );
    const phones = await db.query<{ phone_e164: string }>(
      'SELECT phone_e164 FROM guardians WHERE phone_e164 LIKE $1',
      [`${PHONE_PREFIX}%`],
    );
    const numbers = await db.query<{ registration_number: string }>(
      'SELECT registration_number FROM students WHERE registration_number LIKE $1',
      [`${NUMBER_PREFIX}%`],
    );
    return {
      year: open,
      classes: classes.rows,
      isFree: profile.rows[0]?.registration_number_mode === 'FREE',
      phones: new Set(phones.rows.map((row) => row.phone_e164)),
      numbers: new Set(numbers.rows.map((row) => row.registration_number)),
    };
  });
  const names = new Set(state.classes.map((item) => item.name.toLowerCase()));
  if (names.size !== state.classes.length)
    throw new Error('Two classes of the year share a name: the import cannot tell them apart');

  const rows = plan(state.classes, size, Number(state.year.starts_on.slice(0, 4)), state.isFree, {
    phones: state.phones,
    numbers: state.numbers,
  });
  console.log(
    `${SCHOOL_CODE}, year ${state.year.label}: ${state.classes.length} classes, ` +
      `${state.classes.reduce((sum, item) => sum + item.enrolled, 0)} students enrolled, ` +
      `${rows.length} to add in ${new Set(rows.map((row) => row.className)).size} classes, ` +
      `${new Set(rows.map((row) => row.guardianPhone)).size} guardians ` +
      `(numbers ${state.isFree ? 'typed' : 'generated'})`,
  );

  const correlationId = `seed-students-${randomUUID()}`;
  const input = {
    schoolYearId: state.year.school_year_id,
    rows: rows.map((data, index) => ({ line: index + 1, data })),
  };
  // Every row is checked by the import itself before the first write.
  const check =
    rows.length > 0
      ? await importStudents(school, actor, { ...input, dryRun: true }, correlationId)
      : null;
  if (check && check.invalid > 0) {
    const codes = new Map<string, number>();
    for (const line of check.lines)
      for (const error of line.errors)
        codes.set(
          `${error.field ?? 'row'}:${error.code}`,
          (codes.get(`${error.field ?? 'row'}:${error.code}`) ?? 0) + 1,
        );
    throw new Error(
      `${check.invalid} rows refused by the import, nothing written: ${[...codes]
        .map(([code, count]) => `${code} x${count}`)
        .join(', ')}`,
    );
  }
  for (const gender of ['MALE', 'FEMALE'] as const) {
    const type = detectFileType(await portrait(`check|${gender}`, gender));
    if (type?.contentType !== 'image/png') throw new Error('The portrait is not a PNG picture');
  }
  console.log(`Check: ${check?.valid ?? 0} rows valid, 0 refused, portraits drawn`);

  if (dryRun) {
    console.log('Dry run: nothing written');
  } else {
    if (rows.length > 0) {
      const report = await importStudents(
        school,
        actor,
        { ...input, dryRun: false },
        correlationId,
      );
      if (report.created !== rows.length)
        throw new Error(`Import created ${report.created} students instead of ${rows.length}`);
      console.log(`Students created: ${report.created} (one transaction)`);
    }
    // Every student of the seed without a photo: those of this run and of a run stopped before.
    const waiting = await withTenant(school, async (db) => {
      const result = await db.query<{ student_id: string; gender: 'MALE' | 'FEMALE' }>(
        `SELECT st.student_id, st.gender
           FROM students st
          WHERE st.photo_attachment_id IS NULL AND st.is_active
            AND EXISTS (SELECT 1 FROM student_guardians sg
                          JOIN guardians g ON g.guardian_id = sg.guardian_id
                         WHERE sg.student_id = st.student_id AND g.phone_e164 LIKE $1)
          ORDER BY st.registration_number`,
        [`${PHONE_PREFIX}%`],
      );
      return result.rows;
    });
    let stored = 0;
    for (const student of waiting) {
      await setStudentPhoto(
        school,
        actor,
        student.student_id,
        { name: 'portrait.png', content: await portrait(student.student_id, student.gender) },
        correlationId,
      );
      stored += 1;
      if (stored % 250 === 0) console.log(`Photos stored: ${stored} of ${waiting.length}`);
    }
    console.log(`Photos stored: ${stored}`);
  }

  // Read back from the base: counts, orphans, and what the run left in the audit log.
  const after = await withTenant(school, async (db) => {
    const totals = await db.query<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM students) AS students,
              (SELECT count(*)::int FROM enrollments WHERE school_year_id = $1) AS enrollments,
              (SELECT count(*)::int FROM guardians) AS guardians,
              (SELECT count(*)::int FROM students WHERE photo_attachment_id IS NULL) AS without_photo,
              (SELECT count(*)::int FROM students st WHERE NOT EXISTS (
                 SELECT 1 FROM student_guardians sg
                  WHERE sg.student_id = st.student_id AND sg.is_primary)) AS without_guardian,
              (SELECT count(*)::int FROM students st WHERE NOT EXISTS (
                 SELECT 1 FROM enrollments e WHERE e.student_id = st.student_id)) AS without_enrollment,
              (SELECT count(*)::int FROM students st WHERE st.photo_attachment_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM attachments a
                                   WHERE a.attachment_id = st.photo_attachment_id AND a.is_active)) AS broken_photo,
              (SELECT count(*)::int FROM audit_logs WHERE correlation_id = $2) AS audit_entries`,
      [state.year.school_year_id, correlationId],
    );
    const sizes = await db.query<{ smallest: number; largest: number }>(
      `SELECT min(n)::int AS smallest, max(n)::int AS largest FROM (
         SELECT count(e.enrollment_id) AS n FROM classes c
           LEFT JOIN enrollments e ON e.class_id = c.class_id
          WHERE c.school_year_id = $1 AND c.is_active GROUP BY c.class_id) per_class`,
      [state.year.school_year_id],
    );
    return { ...totals.rows[0], ...sizes.rows[0] };
  });
  console.log(`In the base now: ${JSON.stringify(after)}`);
} catch (error) {
  console.error('Seed of the students failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([closePool(), closeRedis()]);
}
