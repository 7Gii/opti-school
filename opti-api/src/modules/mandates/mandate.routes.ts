import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { grantMandate, listMandates, mandatableModules, revokeMandate } from './mandate.service.js';

const isoDate = z.iso.date();
const grantBody = z.object({
  userId: z.uuid(),
  moduleCode: z.string().regex(/^[A-Z][A-Z_]{1,39}$/),
  level: z.enum(['READ', 'MANAGE']),
  startsOn: isoDate,
  endsOn: isoDate.nullish(),
  reason: z.string().trim().max(500).nullish(),
});
const revokeBody = z.object({ reason: z.string().trim().min(3).max(500) });

/** Mandates (US-37): the director lends the permissions of a module for a period. */
export const mandatesRouter = Router();

mandatesRouter.get(
  '/mandates',
  requireSchoolUser,
  requirePermission('MANDATE_READ'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    res.json({
      items: await listMandates(req.school),
      modules: mandatableModules(req.actor.enabledModules),
    });
  },
);

mandatesRouter.post(
  '/mandates',
  requireSchoolUser,
  requirePermission('MANDATE_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const mandate = await grantMandate(
      req.school,
      req.actor,
      grantBody.parse(req.body),
      req.correlationId,
    );
    res.status(201).json(mandate);
  },
);

mandatesRouter.post(
  '/mandates/:mandateId/revoke',
  requireSchoolUser,
  requirePermission('MANDATE_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const mandateId = z.uuid().parse(req.params.mandateId);
    const { reason } = revokeBody.parse(req.body);
    res.json(await revokeMandate(req.school, req.actor, mandateId, reason, req.correlationId));
  },
);
