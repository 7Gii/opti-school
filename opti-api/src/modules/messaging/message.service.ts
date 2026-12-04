import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { record, SYSTEM_ACTOR_ID } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { normalizeIdentifier } from '../../common/auth/identifier.js';
import { loadSchool, type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { channelBlocker, sendMessage } from '../../common/messaging/brevo.js';
import { env } from '../../config/env.js';
import { tenantSchemaFor } from '../../db/schema-names.js';
import { type Db, withPublic, withTenant } from '../../db/tenant.js';
import { listSchools } from '../schools/school.repository.js';
import { alertIfCreditLow, balanceOf, findRate, lockCredit } from './credit.service.js';
import {
  assertBody,
  isTemplateCode,
  render,
  type TemplateCode,
  TEMPLATE_CODES,
  TEMPLATE_KINDS,
  variablesOf,
} from './template-kinds.js';
import { type Channel, countUnits, fromCents, toCents } from './units.js';

export const MESSAGE_QUEUED = 'Message.Queued';
export const MAX_RECIPIENTS = 500;
const MAX_ATTEMPTS = 3;
const RETRY_SECONDS = 30;
const EVENTS_PER_SCHOOL = 50;

export interface TemplateView {
  code: TemplateCode;
  variables: readonly string[];
  defaultBody: string;
  body: string;
  isCustom: boolean;
}

async function customBodies(db: Db): Promise<Map<string, string>> {
  const rows = await db.query<{ template_code: string; body: string }>(
    'SELECT template_code, body FROM message_templates WHERE is_active',
  );
  return new Map(rows.rows.map((row) => [row.template_code, row.body]));
}

/** Every kind of message with the body in force: the school's own, or the default. */
export async function listTemplates(school: SchoolContext): Promise<TemplateView[]> {
  const custom = await withTenant(school, customBodies);
  return TEMPLATE_CODES.map((code) => ({
    code,
    variables: TEMPLATE_KINDS[code].variables,
    defaultBody: TEMPLATE_KINDS[code].defaultBody,
    body: custom.get(code) ?? TEMPLATE_KINDS[code].defaultBody,
    isCustom: custom.has(code),
  }));
}

/** Saves the body of a kind for the school, or goes back to the default body with null. */
export async function saveTemplate(
  school: SchoolContext,
  actor: Actor,
  code: string,
  body: string | null,
  correlationId: string,
): Promise<TemplateView[]> {
  if (!isTemplateCode(code)) throw new AppError('NOT_FOUND', 404);
  const text = body?.trim() ?? null;
  if (text !== null) assertBody(code, text);
  await withTenant(school, async (db) => {
    if (text === null)
      await db.query(
        `UPDATE message_templates SET is_active = FALSE, updated_at = now(), updated_by = $2
          WHERE template_code = $1`,
        [code, actor.userId],
      );
    else
      await db.query(
        `INSERT INTO message_templates (template_code, body, created_by, updated_by)
         VALUES ($1, $2, $3, $3)
         ON CONFLICT (template_code) DO UPDATE
           SET body = EXCLUDED.body, is_active = TRUE, updated_at = now(),
               updated_by = EXCLUDED.updated_by`,
        [code, text, actor.userId],
      );
    await record(db, {
      action: 'CONFIG_PUBLISH',
      entity: 'message_templates',
      entityId: code,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D1_OPERATIONAL',
      description: text === null ? `Template ${code} reset` : `Template ${code} rewritten`,
      afterState: { variables: text === null ? [] : variablesOf(text) },
      correlationId,
    });
  });
  return listTemplates(school);
}

export interface NewMessages {
  channel: Channel;
  templateCode: string;
  recipients: { phone: string; variables: Record<string, string> }[];
  /** Computes the cost and the exclusions without sending or debiting anything. */
  dryRun?: boolean;
}

export interface QueueResult {
  queued: number;
  /** Position in the request and why the recipient was left out. */
  excluded: { index: number; reason: 'PHONE_INVALID' | 'VARIABLE_MISSING' }[];
  cost: number;
  balance: number;
  currencyCode: string;
  dryRun: boolean;
}

interface Prepared {
  id: string;
  phone: string;
  body: string;
  units: number;
  cents: number;
}

/**
 * Queues messages to guardians (US-26): renders each one from the template of the school,
 * leaves out the invalid numbers, debits the credit and writes the log and the outbox in one
 * transaction. Refused as a whole with CREDIT_INSUFFICIENT when the balance does not cover it.
 */
export async function queueMessages(
  school: SchoolContext,
  actor: Actor,
  input: NewMessages,
  correlationId: string,
): Promise<QueueResult> {
  const { templateCode } = input;
  if (!isTemplateCode(templateCode))
    throw new AppError('TEMPLATE_UNKNOWN', 400, 'Unknown template');
  if (input.recipients.length > MAX_RECIPIENTS)
    throw new AppError('VALIDATION_FAILED', 400, 'Too many recipients');
  const blocker = channelBlocker(input.channel, templateCode);
  if (blocker) throw new AppError(blocker, 409, 'Channel not configured');

  const result = await withTenant(school, async (db) => {
    await lockCredit(db, school.schoolId);
    const rate = await findRate(db, school.schoolId, input.channel);
    if (!rate) throw new AppError('MESSAGE_RATE_NOT_SET', 409, 'No rate for this country');
    const body =
      (await customBodies(db)).get(templateCode) ?? TEMPLATE_KINDS[templateCode].defaultBody;

    const excluded: QueueResult['excluded'] = [];
    const prepared: Prepared[] = [];
    input.recipients.forEach((recipient, index) => {
      const phone = normalizeIdentifier(recipient.phone, school.callingCode);
      if (phone?.kind !== 'PHONE') return void excluded.push({ index, reason: 'PHONE_INVALID' });
      const text = render(body, { ...recipient.variables, school_name: school.name });
      if (text === null) return void excluded.push({ index, reason: 'VARIABLE_MISSING' });
      const units = countUnits(input.channel, text);
      prepared.push({
        id: randomUUID(),
        phone: phone.value,
        body: text,
        units,
        cents: toCents(rate.unitPrice) * units,
      });
    });

    const cost = prepared.reduce((sum, item) => sum + item.cents, 0);
    const balance = toCents(await balanceOf(db, school.schoolId));
    const summary = { excluded, currencyCode: rate.currencyCode, cost: fromCents(cost) };
    if (input.dryRun || prepared.length === 0)
      return { ...summary, queued: 0, balance: fromCents(balance), dryRun: Boolean(input.dryRun) };
    if (cost > balance)
      throw new AppError('CREDIT_INSUFFICIENT', 409, 'Message credit insufficient', {
        cost: fromCents(cost),
        balance: fromCents(balance),
        currencyCode: rate.currencyCode,
      });

    const ids = prepared.map((item) => item.id);
    const costs = prepared.map((item) => fromCents(item.cents).toFixed(2));
    await db.query(
      `INSERT INTO message_logs (message_log_id, channel, recipient_phone, template_code, body,
         unit_count, cost, currency_code, created_by, updated_by)
       SELECT m.id, $1, m.phone, $2, m.body, m.units, m.cost, $3, $4, $4
         FROM unnest($5::uuid[], $6::varchar[], $7::text[], $8::smallint[], $9::numeric[])
              AS m(id, phone, body, units, cost)`,
      [
        input.channel,
        templateCode,
        rate.currencyCode,
        actor.userId,
        ids,
        prepared.map((item) => item.phone),
        prepared.map((item) => item.body),
        prepared.map((item) => item.units),
        costs,
      ],
    );
    await db.query(
      `INSERT INTO public.message_credit_ledger
         (school_id, entry_type, amount, currency_code, channel, reference, created_by, updated_by)
       SELECT $1, 'SEND', -m.cost, $2, $3, m.id::text, $4, $4
         FROM unnest($5::uuid[], $6::numeric[]) AS m(id, cost)`,
      [school.schoolId, rate.currencyCode, input.channel, actor.userId, ids, costs],
    );
    await db.query(
      `INSERT INTO outbox_events (event_type, payload, created_by, updated_by)
       SELECT $1, jsonb_build_object('messageLogId', m.id), $2, $2 FROM unnest($3::uuid[]) AS m(id)`,
      [MESSAGE_QUEUED, actor.userId, ids],
    );
    await record(db, {
      action: 'CREATE',
      entity: 'message_logs',
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `${prepared.length} ${input.channel} messages queued (${templateCode})`,
      afterState: { count: prepared.length, cost: fromCents(cost), excluded: excluded.length },
      correlationId,
    });
    return {
      ...summary,
      queued: prepared.length,
      balance: fromCents(balance - cost),
      dryRun: false,
    };
  });
  if (result.queued > 0) await alertIfCreditLow(school);
  return result;
}

export interface MessageView {
  messageLogId: string;
  channel: Channel;
  recipientPhone: string;
  templateCode: string;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';
  failureCode: string | null;
  unitCount: number;
  cost: number;
  currencyCode: string;
  isRefunded: boolean;
  createdAt: string;
}

/** Log of the messages of the school, newest first (US-26). */
export async function listMessages(
  school: SchoolContext,
  page: { limit: number; before?: string },
): Promise<MessageView[]> {
  const rows = await withTenant(school, (db) =>
    db.query<{
      message_log_id: string;
      channel: Channel;
      recipient_phone: string;
      template_code: string;
      status: MessageView['status'];
      failure_code: string | null;
      unit_count: number;
      cost: string;
      currency_code: string;
      is_refunded: boolean;
      created_at: Date;
    }>(
      `SELECT message_log_id, channel, recipient_phone, template_code, status, failure_code,
              unit_count, cost, currency_code, is_refunded, created_at
         FROM message_logs
        WHERE ($2::timestamptz IS NULL OR created_at < $2)
        ORDER BY created_at DESC, message_log_id LIMIT $1`,
      [page.limit, page.before ?? null],
    ),
  );
  return rows.rows.map((row) => ({
    messageLogId: row.message_log_id,
    channel: row.channel,
    recipientPhone: row.recipient_phone,
    templateCode: row.template_code,
    status: row.status,
    failureCode: row.failure_code,
    unitCount: row.unit_count,
    cost: Number(row.cost),
    currencyCode: row.currency_code,
    isRefunded: row.is_refunded,
    createdAt: row.created_at.toISOString(),
  }));
}

const signature = (schoolId: string, messageLogId: string): string =>
  createHmac('sha256', env().JWT_SECRET ?? 'development-only-secret')
    .update(`message-status:${schoolId}:${messageLogId}`)
    .digest('base64url');

/** Address Brevo calls back with the delivery status of one message; signed, so not guessable. */
export function statusUrlOf(schoolId: string, messageLogId: string): string {
  const query = new URLSearchParams({
    s: schoolId,
    m: messageLogId,
    k: signature(schoolId, messageLogId),
  });
  return `${env().API_PUBLIC_URL}/api/v1/messaging/webhooks/brevo?${query.toString()}`;
}

/** Marks a message failed and gives its cost back, once whatever the number of callers. */
async function failAndRefund(
  db: Db,
  schoolId: string,
  message: { message_log_id: string; channel: Channel; cost: string; currency_code: string },
  failureCode: string,
): Promise<void> {
  const refund = await db.query(
    `INSERT INTO public.message_credit_ledger
       (school_id, entry_type, amount, currency_code, channel, reference, created_by, updated_by)
     VALUES ($1, 'REFUND', $2, $3, $4, $5, $6, $6)
     ON CONFLICT (school_id, reference) WHERE entry_type = 'REFUND' DO NOTHING`,
    [
      schoolId,
      message.cost,
      message.currency_code,
      message.channel,
      message.message_log_id,
      SYSTEM_ACTOR_ID,
    ],
  );
  await db.query(
    `UPDATE message_logs
        SET status = 'FAILED', failure_code = $2, failed_at = now(), is_refunded = TRUE,
            updated_at = now(), updated_by = $3
      WHERE message_log_id = $1`,
    [message.message_log_id, failureCode, SYSTEM_ACTOR_ID],
  );
  if (refund.rowCount === 1)
    await record(db, {
      action: 'REVERSAL',
      entity: 'message_logs',
      entityId: message.message_log_id,
      actorId: SYSTEM_ACTOR_ID,
      actorKind: 'SYSTEM',
      dataClass: 'D1_OPERATIONAL',
      description: `Message failed (${failureCode}), cost refunded`,
      afterState: { refund: Number(message.cost), currencyCode: message.currency_code },
    });
}

interface PendingRow {
  outbox_event_id: string;
  attempt_count: number;
  message_log_id: string | null;
  channel: Channel;
  recipient_phone: string;
  template_code: string;
  body: string;
  cost: string;
  currency_code: string;
  status: string;
}

/**
 * Takes one due event of the school under a row lock (a second worker skips it), sends its
 * message and records the outcome in the same transaction. False when nothing is due.
 */
async function processOne(school: { schoolId: string; schema: string }): Promise<boolean> {
  return withTenant(school, async (db) => {
    const due = await db.query<PendingRow>(
      `SELECT e.outbox_event_id, e.attempt_count, m.message_log_id, m.channel, m.recipient_phone,
              m.template_code, m.body, m.cost, m.currency_code, m.status
         FROM outbox_events e
         LEFT JOIN message_logs m ON m.message_log_id = (e.payload ->> 'messageLogId')::uuid
        WHERE e.status = 'PENDING' AND e.event_type = $1 AND e.next_attempt_at <= now()
        ORDER BY e.created_at LIMIT 1
        FOR UPDATE OF e SKIP LOCKED`,
      [MESSAGE_QUEUED],
    );
    const event = due.rows[0];
    if (!event) return false;
    const close = (status: 'DONE' | 'FAILED', errorCode: string | null): Promise<unknown> =>
      db.query(
        `UPDATE outbox_events
            SET status = $2, last_error_code = $3, attempt_count = attempt_count + 1,
                processed_at = now(), updated_at = now(), updated_by = $4
          WHERE outbox_event_id = $1`,
        [event.outbox_event_id, status, errorCode, SYSTEM_ACTOR_ID],
      );
    if (!event.message_log_id || event.status !== 'QUEUED') {
      await close('DONE', null);
      return true;
    }
    const message = { ...event, message_log_id: event.message_log_id };
    try {
      const receipt = await sendMessage({
        channel: event.channel,
        to: event.recipient_phone,
        template: event.template_code,
        text: event.body,
        statusUrl: statusUrlOf(school.schoolId, message.message_log_id),
      });
      await db.query(
        `UPDATE message_logs
            SET status = 'SENT', provider_message_id = $2, sent_at = now(), updated_at = now(),
                updated_by = $3
          WHERE message_log_id = $1`,
        [message.message_log_id, receipt.providerMessageId, SYSTEM_ACTOR_ID],
      );
      await close('DONE', null);
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
      const final = code !== 'SERVICE_UNAVAILABLE' || event.attempt_count + 1 >= MAX_ATTEMPTS;
      if (!(error instanceof AppError)) logger.error({ err: error }, 'Message send failed');
      if (final) {
        await failAndRefund(db, school.schoolId, message, code);
        await close('FAILED', code);
      } else {
        await db.query(
          `UPDATE outbox_events
              SET attempt_count = attempt_count + 1, last_error_code = $2,
                  next_attempt_at = now() + make_interval(secs => $3 * (attempt_count + 1)),
                  updated_at = now(), updated_by = $4
            WHERE outbox_event_id = $1`,
          [event.outbox_event_id, code, RETRY_SECONDS, SYSTEM_ACTOR_ID],
        );
      }
    }
    return true;
  });
}

/** Sends what is due in every open school; returns the number of events handled. */
export async function processOutbox(): Promise<number> {
  const schools = await withPublic((db) => listSchools(db));
  let handled = 0;
  for (const school of schools.filter((item) => item.status === 'ACTIVE')) {
    const tenant = { schoolId: school.school_id, schema: tenantSchemaFor(school.code) };
    for (let count = 0; count < EVENTS_PER_SCHOOL; count += 1) {
      if (!(await processOne(tenant))) break;
      handled += 1;
    }
  }
  return handled;
}

// Statuses Brevo reports for an SMS, without their separators: softBounce, soft_bounce...
const DELIVERED = new Set(['delivered']);
const FAILED = new Set(['hardbounce', 'rejected', 'blacklisted', 'skip', 'error', 'failed']);

/**
 * Delivery status sent back by Brevo for one message (webhook). The address carries the school,
 * the message and a signature; a failure refunds the message, a status unknown here is ignored.
 */
export async function recordDeliveryStatus(input: {
  schoolId: string;
  messageLogId: string;
  signature: string;
  status: string;
}): Promise<void> {
  const expected = Buffer.from(signature(input.schoolId, input.messageLogId));
  const given = Buffer.from(input.signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    throw new AppError('FORBIDDEN', 403);
  const school = await loadSchool(input.schoolId);
  if (!school) throw new AppError('NOT_FOUND', 404);
  const status = input.status.toLowerCase().replace(/[^a-z]/g, '');
  await withTenant(school, async (db) => {
    const found = await db.query<{
      message_log_id: string;
      channel: Channel;
      cost: string;
      currency_code: string;
      status: string;
    }>(
      `SELECT message_log_id, channel, cost, currency_code, status FROM message_logs
        WHERE message_log_id = $1 FOR UPDATE`,
      [input.messageLogId],
    );
    const message = found.rows[0];
    if (!message) throw new AppError('NOT_FOUND', 404);
    if (DELIVERED.has(status) && message.status !== 'FAILED')
      await db.query(
        `UPDATE message_logs
            SET status = 'DELIVERED', delivered_at = now(), updated_at = now(), updated_by = $2
          WHERE message_log_id = $1`,
        [message.message_log_id, SYSTEM_ACTOR_ID],
      );
    else if (FAILED.has(status) && message.status !== 'DELIVERED' && message.status !== 'FAILED')
      await failAndRefund(db, school.schoolId, message, 'DELIVERY_FAILED');
  });
}

let timer: NodeJS.Timeout | undefined;
let running = false;

/** Sending task of the process: every 5 s, never two runs at once. */
export function startOutboxWorker(intervalMs = 5000): void {
  timer ??= setInterval(() => {
    if (running) return;
    running = true;
    processOutbox()
      .catch((error: unknown) => logger.error({ err: error }, 'Outbox run failed'))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
}

export function stopOutboxWorker(): void {
  clearInterval(timer);
  timer = undefined;
}
