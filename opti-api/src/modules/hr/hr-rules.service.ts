import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { type Db, withTenant } from '../../db/tenant.js';
import { assertYearWritable } from '../structure/year.service.js';
import {
  assertRulesCoherent,
  diffRules,
  type HrRules,
  normalizeRules,
  RECOMMENDED_RULES,
  RULE_COLUMNS,
  type RuleChange,
} from './hr-rules.js';

/** Where the rules in force for a year come from. */
export type RulesSource = 'YEAR' | 'PREVIOUS_YEAR' | 'RECOMMENDED';

export interface RulesInForce {
  rules: HrRules;
  source: RulesSource;
  /** Latest version of the year asked, 0 when the year has none yet. */
  version: number;
  hrRuleVersionId: string | null;
}

const TIME_COLUMNS = new Set(['work_starts_at', 'work_ends_at']);
const AMOUNT_COLUMNS = new Set([
  'missed_exit_fine',
  'missed_exit_surcharged_fine',
  'second_absence_fine',
  'further_absence_fine',
  'late_fine',
  'late_surcharged_fine',
]);

const selectList = RULE_COLUMNS.map(([, column]) => {
  if (TIME_COLUMNS.has(column)) return `to_char(v.${column}, 'HH24:MI') AS ${column}`;
  if (AMOUNT_COLUMNS.has(column)) return `v.${column}::text AS ${column}`;
  return `v.${column}`;
}).join(', ');

type VersionRow = Record<string, unknown> & {
  hr_rule_version_id: string;
  school_year_id: string;
  version_number: number;
};

const VERSION_SELECT = `SELECT v.hr_rule_version_id, v.school_year_id, v.version_number, v.is_reset,
       v.created_at, v.created_by, ${selectList} FROM hr_rule_versions v`;

const toRules = (row: Record<string, unknown>): HrRules =>
  Object.fromEntries(
    RULE_COLUMNS.map(([field, column]) => [field, row[column]]),
  ) as unknown as HrRules;

async function assertYearKnown(db: Db, schoolYearId: string): Promise<void> {
  const found = await db.query('SELECT 1 FROM school_years WHERE school_year_id = $1', [
    schoolYearId,
  ]);
  if (!found.rowCount) throw new AppError('SCHOOL_YEAR_UNKNOWN', 400, 'Unknown school year');
}

/** Rules of the latest year before this one: what a year without rules starts from. */
async function rulesBeforeYear(db: Db, schoolYearId: string): Promise<RulesInForce> {
  const previous = await db.query<VersionRow>(
    `${VERSION_SELECT} JOIN school_years y ON y.school_year_id = v.school_year_id
      WHERE y.starts_on < (SELECT starts_on FROM school_years WHERE school_year_id = $1)
      ORDER BY y.starts_on DESC, v.version_number DESC LIMIT 1`,
    [schoolYearId],
  );
  const row = previous.rows[0];
  return row
    ? {
        rules: toRules(row),
        source: 'PREVIOUS_YEAR',
        version: 0,
        hrRuleVersionId: row.hr_rule_version_id,
      }
    : { rules: RECOMMENDED_RULES, source: 'RECOMMENDED', version: 0, hrRuleVersionId: null };
}

/**
 * Rules in force for a school year: its latest version, else the rules of the year before,
 * else the recommended values. Every computation of lates, absences and fines starts here.
 */
export async function rulesInForce(db: Db, schoolYearId: string): Promise<RulesInForce> {
  await assertYearKnown(db, schoolYearId);
  const latest = await db.query<VersionRow>(
    `${VERSION_SELECT} WHERE v.school_year_id = $1 ORDER BY v.version_number DESC LIMIT 1`,
    [schoolYearId],
  );
  const row = latest.rows[0];
  if (!row) return rulesBeforeYear(db, schoolYearId);
  return {
    rules: toRules(row),
    source: 'YEAR',
    version: row.version_number,
    hrRuleVersionId: row.hr_rule_version_id,
  };
}

export interface HrRulesView extends RulesInForce {
  schoolYearId: string;
  currencyCode: string;
  recommended: HrRules;
}

export function getRules(school: SchoolContext, schoolYearId: string): Promise<HrRulesView> {
  return withTenant(school, async (db) => ({
    ...(await rulesInForce(db, schoolYearId)),
    schoolYearId,
    currencyCode: school.currencyCode,
    recommended: RECOMMENDED_RULES,
  }));
}

/**
 * Publishes a new version of the rules of a year (US-34), or the recommended values when
 * isReset. The version the screen started from must still be the latest: two people never
 * overwrite each other. A publication that changes nothing writes nothing.
 */
async function publish(
  school: SchoolContext,
  actor: Actor,
  input: { schoolYearId: string; version: number; rules: HrRules; isReset: boolean },
  correlationId: string,
): Promise<HrRulesView> {
  const next = normalizeRules(input.rules);
  assertRulesCoherent(next);
  return withTenant(school, async (db) => {
    await assertYearWritable(db, input.schoolYearId);
    // Serializes the publications of one year: the version numbers stay without gaps.
    await db.query('SELECT 1 FROM school_years WHERE school_year_id = $1 FOR UPDATE', [
      input.schoolYearId,
    ]);
    const current = await rulesInForce(db, input.schoolYearId);
    if (current.version !== input.version)
      throw new AppError('HR_RULES_STALE', 409, 'The rules changed since they were read');
    const changes = diffRules(normalizeRules(current.rules), next);
    if (changes.length === 0)
      return {
        ...current,
        schoolYearId: input.schoolYearId,
        currencyCode: school.currencyCode,
        recommended: RECOMMENDED_RULES,
      };
    const columns = RULE_COLUMNS.map(([, column]) => column);
    const values = RULE_COLUMNS.map(([field]) => next[field]);
    const offset = 5;
    const created = await db.query<{ hr_rule_version_id: string }>(
      `INSERT INTO hr_rule_versions (school_year_id, version_number, is_reset, currency_code,
                                     created_by, updated_by, ${columns.join(', ')})
       VALUES ($1, $2, $3, $4, $5, $5, ${columns.map((_, index) => `$${index + offset + 1}`).join(', ')})
       RETURNING hr_rule_version_id`,
      [
        input.schoolYearId,
        current.version + 1,
        input.isReset,
        school.currencyCode,
        actor.userId,
        ...values,
      ],
    );
    const versionId = created.rows[0]?.hr_rule_version_id;
    if (!versionId) throw new Error('HR rules not published');
    // The before and after values are the history asked by US-34; none of them is personal.
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'hr_rule_versions',
      entityId: versionId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: input.isReset
        ? `HR rules reset to the recommended values (version ${String(current.version + 1)})`
        : `HR rules published (version ${String(current.version + 1)})`,
      beforeState: Object.fromEntries(changes.map((change) => [change.field, change.before])),
      afterState: Object.fromEntries(changes.map((change) => [change.field, change.after])),
      correlationId,
    });
    return {
      rules: next,
      source: 'YEAR',
      version: current.version + 1,
      hrRuleVersionId: versionId,
      schoolYearId: input.schoolYearId,
      currencyCode: school.currencyCode,
      recommended: RECOMMENDED_RULES,
    };
  });
}

export const saveRules = (
  school: SchoolContext,
  actor: Actor,
  input: { schoolYearId: string; version: number; rules: HrRules },
  correlationId: string,
): Promise<HrRulesView> => publish(school, actor, { ...input, isReset: false }, correlationId);

export const resetRules = (
  school: SchoolContext,
  actor: Actor,
  input: { schoolYearId: string; version: number },
  correlationId: string,
): Promise<HrRulesView> =>
  publish(school, actor, { ...input, rules: RECOMMENDED_RULES, isReset: true }, correlationId);

export interface RulesChangeEntry {
  version: number;
  isReset: boolean;
  changedAt: string;
  changedBy: { userId: string; name: string | null };
  changes: RuleChange[];
}

/** History of the rules of a year, the latest first: date, author, before and after (US-34). */
export function listRuleChanges(
  school: SchoolContext,
  schoolYearId: string,
): Promise<RulesChangeEntry[]> {
  return withTenant(school, async (db) => {
    await assertYearKnown(db, schoolYearId);
    const versions = await db.query<
      VersionRow & {
        is_reset: boolean;
        created_at: Date;
        created_by: string;
        author: string | null;
      }
    >(
      `SELECT w.*, nullif(concat_ws(' ', u.first_name, u.last_name), '') AS author
         FROM (${VERSION_SELECT} WHERE v.school_year_id = $1) w
         LEFT JOIN users u ON u.user_id = w.created_by
        ORDER BY w.version_number`,
      [schoolYearId],
    );
    let before = normalizeRules((await rulesBeforeYear(db, schoolYearId)).rules);
    const entries: RulesChangeEntry[] = [];
    for (const row of versions.rows) {
      const after = normalizeRules(toRules(row));
      entries.push({
        version: row.version_number,
        isReset: row.is_reset,
        changedAt: row.created_at.toISOString(),
        changedBy: { userId: row.created_by, name: row.author },
        changes: diffRules(before, after),
      });
      before = after;
    }
    return entries.toReversed();
  });
}
