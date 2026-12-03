import { Router } from 'express';
import { z } from 'zod';

import {
  requireModule,
  requirePermission,
  requireSchoolUser,
} from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { getCredit, setAlertThreshold } from './credit.service.js';
import {
  listMessages,
  listTemplates,
  MAX_RECIPIENTS,
  queueMessages,
  recordDeliveryStatus,
  saveTemplate,
} from './message.service.js';
import { BODY_MAX_LENGTH } from './template-kinds.js';
import { CHANNELS } from './units.js';

const MODULE = 'MESSAGING';
const amount = z.number().positive().max(999_999_999).multipleOf(0.01);
const templateBody = z.object({ body: z.string().max(BODY_MAX_LENGTH).nullable() });
const thresholdBody = z.object({ threshold: amount.nullable() });
const messagesBody = z.object({
  channel: z.enum(CHANNELS),
  templateCode: z.string().regex(/^[A-Z][A-Z_]{1,39}$/),
  recipients: z
    .array(
      z.object({
        phone: z.string().min(1).max(30),
        variables: z.record(z.string().regex(/^[a-z][a-z_]{0,39}$/), z.string().max(200)),
      }),
    )
    .min(1)
    .max(MAX_RECIPIENTS),
  dryRun: z.boolean().optional(),
});
const journalQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.iso.datetime().optional(),
});
const webhookQuery = z.object({
  s: z.uuid(),
  m: z.uuid(),
  k: z.string().min(20).max(100),
});
const webhookBody = z.looseObject({
  msg_status: z.string().max(40).optional(),
  event: z.string().max(40).optional(),
  status: z.string().max(40).optional(),
});

/** Messaging of the school (US-26 base): credit, templates, sends and their log. */
export const messagingRouter = Router();

// Called by Brevo, not by a session: the signed address is the proof.
messagingRouter.post('/messaging/webhooks/brevo', async (req, res) => {
  const query = webhookQuery.parse(req.query);
  const body = webhookBody.parse(req.body ?? {});
  await recordDeliveryStatus({
    schoolId: query.s,
    messageLogId: query.m,
    signature: query.k,
    status: body.msg_status ?? body.event ?? body.status ?? '',
  });
  res.status(204).end();
});

const settings = [
  requireSchoolUser,
  requireModule(MODULE),
  requirePermission('SCHOOL_SETTINGS_MANAGE'),
];
const sending = [requireSchoolUser, requireModule(MODULE), requirePermission('MESSAGE_SEND')];

messagingRouter.get('/school/messaging/credit', ...settings, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json(await getCredit(req.school));
});

messagingRouter.put('/school/messaging/credit/alert', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { threshold } = thresholdBody.parse(req.body);
  res.json(await setAlertThreshold(req.school, req.actor, threshold, req.correlationId));
});

messagingRouter.get('/messaging/templates', ...sending, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listTemplates(req.school) });
});

messagingRouter.put('/messaging/templates/:code', ...settings, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const code = z.string().max(40).parse(req.params.code);
  const { body } = templateBody.parse(req.body);
  res.json({ items: await saveTemplate(req.school, req.actor, code, body, req.correlationId) });
});

messagingRouter.post('/messages', ...sending, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const result = await queueMessages(
    req.school,
    req.actor,
    messagesBody.parse(req.body),
    req.correlationId,
  );
  res.status(result.dryRun ? 200 : 202).json(result);
});

messagingRouter.get('/messages', ...sending, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listMessages(req.school, journalQuery.parse(req.query)) });
});
