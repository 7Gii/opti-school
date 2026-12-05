import { type Request, Router } from 'express';
import { z } from 'zod';

import { requirePlatformUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import {
  changeOperatorStatus,
  inviteOperator,
  listOperators,
  type Operator,
  resendOperatorInvitation,
} from './operators.service.js';

const name = z.string().trim().min(1).max(100);
const inviteBody = z.object({ email: z.email().max(254), firstName: name, lastName: name });
const params = z.object({ platformUserId: z.uuid() });

function operatorOf(req: Request): Operator {
  if (!req.auth) throw new AppError('UNAUTHENTICATED', 401);
  return { platformUserId: req.auth.userId, correlationId: req.correlationId };
}

/**
 * Operators of the Atlas console (US-56, decision of 05/12/2026), under /api/v1/atlas. Every
 * operator invites, follows, disables and gives back the others; nobody changes its own access.
 */
export const operatorsRouter = Router();
operatorsRouter.use('/operators', requirePlatformUser);

operatorsRouter.get('/operators', async (_req, res) => {
  res.json(await listOperators());
});

operatorsRouter.post('/operators', async (req, res) => {
  res.status(201).json(await inviteOperator(operatorOf(req), inviteBody.parse(req.body)));
});

operatorsRouter.post('/operators/:platformUserId/invitation', async (req, res) => {
  await resendOperatorInvitation(operatorOf(req), params.parse(req.params).platformUserId);
  res.status(204).end();
});

operatorsRouter.post('/operators/:platformUserId/disable', async (req, res) => {
  const { platformUserId } = params.parse(req.params);
  res.json(await changeOperatorStatus(operatorOf(req), platformUserId, 'DISABLED'));
});

operatorsRouter.post('/operators/:platformUserId/enable', async (req, res) => {
  const { platformUserId } = params.parse(req.params);
  res.json(await changeOperatorStatus(operatorOf(req), platformUserId, 'ENABLED'));
});
