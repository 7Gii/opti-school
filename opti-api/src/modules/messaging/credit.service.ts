import { record, recordPlatform, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { ROLE_PERMISSIONS, ROLES } from '../../common/auth/permissions.js';
import { loadSchool, type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { renderMail } from '../../common/mail/layout.js';
import { sendMail } from '../../common/mail/mailer.js';
import { env } from '../../config/env.js';
import { type Db, withPublic, withTenant } from '../../db/tenant.js';
import { knownCountries } from '../../common/countries.js';
import { type Channel, CHANNELS } from './units.js';

/**
 * Serialises the debits and credits of one school inside the current transaction: the balance
 * read after this lock cannot be spent twice by two sends at the same moment.
 */
export async function lockCredit(db: Db, schoolId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `opti:message-credit:${schoolId}`,
  ]);
}

/** Balance of a school: the sum of its ledger, never a stored figure (rules.md section 16). */
export async function balanceOf(db: Db, schoolId: string): Promise<string> {
  const result = await db.query<{ balance: string }>(
    'SELECT COALESCE(sum(amount), 0) AS balance FROM public.message_credit_ledger WHERE school_id = $1',
    [schoolId],
  );
  return result.rows[0]?.balance ?? '0';
}

export interface Rate {
  unitPrice: string;
  currencyCode: string;
}

/** Price of one unit for the country of the school, in the currency of the school. */
export async function findRate(db: Db, schoolId: string, channel: Channel): Promise<Rate | null> {
  const result = await db.query<{ unit_price: string; currency_code: string }>(
    `SELECT r.unit_price, r.currency_code
       FROM public.schools s
       JOIN public.message_rates r
         ON r.country_code = s.country_code AND r.currency_code = s.currency_code
      WHERE s.school_id = $1 AND r.channel = $2 AND r.is_active`,
    [schoolId, channel],
  );
  const row = result.rows[0];
  return row ? { unitPrice: row.unit_price, currencyCode: row.currency_code } : null;
}

export interface CreditView {
  balance: number;
  currencyCode: string;
  /** Sends of the current month, net of refunds. */
  monthSpent: number;
  alertThreshold: number | null;
  rates: Record<Channel, number | null>;
  purchases: { amount: number; reference: string | null; createdAt: string }[];
}

/** Balance, consumption of the month and purchases of the school (US-26). */
export async function getCredit(school: SchoolContext): Promise<CreditView> {
  return withTenant(school, async (db) => {
    const totals = await db.query<{ balance: string; month_spent: string; currency_code: string }>(
      `SELECT COALESCE(sum(l.amount), 0) AS balance,
              COALESCE(-sum(l.amount) FILTER (
                WHERE l.entry_type IN ('SEND', 'REFUND')
                  AND l.created_at >= date_trunc('month', now() AT TIME ZONE s.timezone)
                                      AT TIME ZONE s.timezone), 0) AS month_spent,
              s.currency_code
         FROM public.schools s
         LEFT JOIN public.message_credit_ledger l ON l.school_id = s.school_id
        WHERE s.school_id = $1
        GROUP BY s.school_id`,
      [school.schoolId],
    );
    const purchases = await db.query<{
      amount: string;
      reference: string | null;
      created_at: Date;
    }>(
      `SELECT amount, reference, created_at FROM public.message_credit_ledger
        WHERE school_id = $1 AND entry_type = 'PURCHASE' ORDER BY created_at DESC LIMIT 20`,
      [school.schoolId],
    );
    const profile = await db.query<{ message_credit_alert_threshold: string | null }>(
      'SELECT message_credit_alert_threshold FROM school_profile',
    );
    const rates: CreditView['rates'] = { SMS: null, WHATSAPP: null };
    for (const channel of CHANNELS) {
      const rate = await findRate(db, school.schoolId, channel);
      rates[channel] = rate ? Number(rate.unitPrice) : null;
    }
    const threshold = profile.rows[0]?.message_credit_alert_threshold ?? null;
    return {
      balance: Number(totals.rows[0]?.balance ?? 0),
      currencyCode: totals.rows[0]?.currency_code ?? '',
      monthSpent: Number(totals.rows[0]?.month_spent ?? 0),
      alertThreshold: threshold === null ? null : Number(threshold),
      rates,
      purchases: purchases.rows.map((row) => ({
        amount: Number(row.amount),
        reference: row.reference,
        createdAt: row.created_at.toISOString(),
      })),
    };
  });
}

/** Sets or removes the balance under which the directors are warned. */
export async function setAlertThreshold(
  school: SchoolContext,
  actor: Actor,
  threshold: number | null,
  correlationId: string,
): Promise<CreditView> {
  await withTenant(school, async (db) => {
    const before = await db.query<{ message_credit_alert_threshold: string | null }>(
      'SELECT message_credit_alert_threshold FROM school_profile FOR UPDATE',
    );
    await db.query(
      `UPDATE school_profile
          SET message_credit_alert_threshold = $1, message_credit_alerted_at = NULL,
              updated_at = now(), updated_by = $2`,
      [threshold, actor.userId],
    );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'school_profile',
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: 'Message credit alert threshold changed',
      beforeState: { threshold: before.rows[0]?.message_credit_alert_threshold ?? null },
      afterState: { threshold },
      correlationId,
    });
  });
  return getCredit(school);
}

/**
 * Warns the directors once when the balance falls under the threshold of the school; the next
 * purchase that brings it back above arms the alert again.
 */
export async function alertIfCreditLow(school: SchoolContext): Promise<void> {
  const due = await withTenant(school, async (db) => {
    const profile = await db.query<{ threshold: string | null; alerted: Date | null }>(
      `SELECT message_credit_alert_threshold AS threshold, message_credit_alerted_at AS alerted
         FROM school_profile FOR UPDATE`,
    );
    const threshold = profile.rows[0]?.threshold;
    if (!threshold) return null;
    const balance = Number(await balanceOf(db, school.schoolId));
    const low = balance < Number(threshold);
    if (low === (profile.rows[0]?.alerted != null)) return null;
    await db.query(
      `UPDATE school_profile
          SET message_credit_alerted_at = $1, updated_at = now(), updated_by = $2`,
      [low ? new Date() : null, SYSTEM_ACTOR_ID],
    );
    if (!low) return null;
    // Whoever manages the settings of the school, by permission and never by role name.
    const directors = await db.query<{ email: string }>(
      `SELECT DISTINCT u.email FROM users u
         JOIN role_assignments r ON r.user_id = u.user_id AND r.is_active
        WHERE r.role_code = ANY($1::varchar[]) AND u.is_active AND u.status = 'ACTIVE'
          AND u.email IS NOT NULL`,
      [ROLES.filter((role) => ROLE_PERMISSIONS[role].includes('SCHOOL_SETTINGS_MANAGE'))],
    );
    return directors.rows.map((row) => row.email);
  });
  for (const email of due ?? []) {
    try {
      await sendMail({
        to: email,
        template: 'MESSAGE_CREDIT_LOW',
        subject: `${school.name} : crédit de messages bientôt épuisé`,
        ...renderMail({
          preview: 'Le crédit SMS et WhatsApp est sous votre seuil.',
          schoolName: school.name,
          title: 'Crédit de messages bientôt épuisé',
          paragraphs: [
            `Le crédit SMS et WhatsApp de ${school.name} est passé sous le seuil que vous avez choisi.`,
            'Rechargez-le pour que les rappels et les alertes aux tuteurs continuent de partir.',
          ],
          action: {
            label: 'Voir le crédit de messages',
            url: `${env().WEB_APP_URL}/settings/messaging`,
          },
          footer: "Vous recevez cet e-mail parce que vous gérez les paramètres de l'école.",
        }),
      });
    } catch (error) {
      logger.warn({ err: error, schoolId: school.schoolId }, 'Low credit alert not sent');
    }
  }
}

/** Credits a school after its payment (US-56). A payment reference credits once. */
export async function topUp(
  schoolId: string,
  input: { amount: number; reference: string },
  operator: { userId: string; correlationId: string },
): Promise<{ balance: number; currencyCode: string }> {
  const result = await withPublic(async (db) => {
    const school = await db.query<{ currency_code: string; code: string; status: string }>(
      'SELECT currency_code, code, status FROM schools WHERE school_id = $1 AND is_active',
      [schoolId],
    );
    const row = school.rows[0];
    if (!row) throw new AppError('NOT_FOUND', 404);
    if (row.status === 'PROVISIONING' || row.status === 'ARCHIVED')
      throw new AppError('SCHOOL_STATE_CONFLICT', 409, 'The school cannot be credited');
    await lockCredit(db, schoolId);
    const inserted = await db.query<{ ledger_entry_id: string }>(
      `INSERT INTO message_credit_ledger
         (school_id, entry_type, amount, currency_code, reference, created_by, updated_by)
       VALUES ($1, 'PURCHASE', $2, $3, $4, $5, $5)
       ON CONFLICT (school_id, reference) WHERE entry_type = 'PURCHASE' DO NOTHING
       RETURNING ledger_entry_id`,
      [schoolId, input.amount.toFixed(2), row.currency_code, input.reference, operator.userId],
    );
    if (inserted.rowCount === 0)
      throw new AppError(
        'CREDIT_REFERENCE_USED',
        409,
        'This payment reference is already credited',
      );
    const balance = await balanceOf(db, schoolId);
    await recordPlatform(db, {
      action: 'CREATE',
      entity: 'message_credit_ledger',
      entityId: inserted.rows[0]?.ledger_entry_id,
      schoolId,
      actorId: operator.userId,
      actorKind: 'PLATFORM_USER',
      dataClass: 'D1_OPERATIONAL',
      description: `Message credit purchased for school ${row.code}`,
      afterState: { amount: input.amount, currencyCode: row.currency_code, balance },
      correlationId: operator.correlationId,
    });
    return { balance: Number(balance), currencyCode: row.currency_code };
  });
  const context = await loadSchool(schoolId);
  if (context) await alertIfCreditLow(context);
  return result;
}

export interface RateRow {
  countryCode: string;
  channel: Channel;
  currencyCode: string;
  unitPrice: number | null;
}

/** One line per country and channel, priced or not. */
export async function listRates(): Promise<RateRow[]> {
  const stored = await withPublic((db) =>
    db.query<{ country_code: string; channel: Channel; unit_price: string }>(
      'SELECT country_code, channel, unit_price FROM message_rates WHERE is_active',
    ),
  );
  const price = new Map(
    stored.rows.map((row) => [`${row.country_code}:${row.channel}`, Number(row.unit_price)]),
  );
  return knownCountries().flatMap((country) =>
    CHANNELS.map((channel) => ({
      countryCode: country.code,
      channel,
      currencyCode: country.currencyCode,
      unitPrice: price.get(`${country.code}:${channel}`) ?? null,
    })),
  );
}

/** Sets the price of one unit for a country and a channel, in the currency of the country. */
export async function setRate(
  input: { countryCode: string; channel: Channel; unitPrice: number },
  operator: { userId: string; correlationId: string },
): Promise<RateRow[]> {
  const country = knownCountries().find((item) => item.code === input.countryCode);
  if (!country) throw new AppError('COUNTRY_UNKNOWN', 400, 'Unknown country');
  await withPublic(async (db) => {
    const before = await db.query<{ unit_price: string }>(
      'SELECT unit_price FROM message_rates WHERE country_code = $1 AND channel = $2 FOR UPDATE',
      [country.code, input.channel],
    );
    const saved = await db.query<{ message_rate_id: string }>(
      `INSERT INTO message_rates
         (country_code, channel, unit_price, currency_code, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (country_code, channel) DO UPDATE
         SET unit_price = EXCLUDED.unit_price, currency_code = EXCLUDED.currency_code,
             is_active = TRUE, updated_at = now(), updated_by = EXCLUDED.updated_by
       RETURNING message_rate_id`,
      [
        country.code,
        input.channel,
        input.unitPrice.toFixed(2),
        country.currencyCode,
        operator.userId,
      ],
    );
    await recordPlatform(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'message_rates',
      entityId: saved.rows[0]?.message_rate_id,
      actorId: operator.userId,
      actorKind: 'PLATFORM_USER',
      dataClass: 'D1_OPERATIONAL',
      description: `Message rate set for ${country.code} ${input.channel}`,
      beforeState: { unitPrice: before.rows[0]?.unit_price ?? null },
      afterState: { unitPrice: input.unitPrice, currencyCode: country.currencyCode },
      correlationId: operator.correlationId,
    });
  });
  return listRates();
}
