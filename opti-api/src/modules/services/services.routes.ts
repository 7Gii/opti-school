import { Router } from 'express';
import { z } from 'zod';

import { requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { FORMULAS, SERVICES } from './service-periods.js';
import {
  createSubscription,
  endSubscription,
  listSubscriptions,
  subscriptionFollowUp,
} from './subscription.service.js';

const date = z.iso.date();
const subscriptionBody = z.object({
  enrollmentId: z.uuid(),
  service: z.enum(SERVICES),
  formula: z.enum(FORMULAS),
  startsOn: date,
  busRouteId: z.uuid().optional(),
  busStopId: z.uuid().optional(),
});
const subscriptionQuery = z.object({
  yearId: z.uuid(),
  service: z.enum(SERVICES),
  classId: z.uuid().optional(),
  busRouteId: z.uuid().optional(),
  isOpen: z.boolean().optional(),
  search: z.string().max(100).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .refine((size) => [10, 25, 50, 100].includes(size))
    .default(25),
  export: z.enum(['COPY', 'CSV', 'XLSX', 'PDF', 'PRINT']).optional(),
});

/**
 * Subscriptions to the services (US-39, US-42), under /api/v1. The permission depends on the
 * service (canteen or transport): each service function decides it.
 */
export const servicesRouter = Router();

servicesRouter.post('/subscriptions/query', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, export: exportFormat, ...query } = subscriptionQuery.parse(req.body);
  res.json(
    await listSubscriptions(
      req.school,
      req.actor,
      { ...query, schoolYearId: yearId, exportFormat },
      req.correlationId,
    ),
  );
});

servicesRouter.post('/subscriptions', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res
    .status(201)
    .json(
      await createSubscription(
        req.school,
        req.actor,
        subscriptionBody.parse(req.body),
        req.correlationId,
      ),
    );
});

servicesRouter.post('/subscriptions/:subscriptionId/end', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z
    .object({ endsOn: date, reason: z.string().trim().min(3).max(500) })
    .parse(req.body);
  res.json(
    await endSubscription(
      req.school,
      req.actor,
      z.uuid().parse(req.params.subscriptionId),
      body,
      req.correlationId,
    ),
  );
});

servicesRouter.get(
  '/subscriptions/:subscriptionId/follow-up',
  requireSchoolUser,
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    res.json(
      await subscriptionFollowUp(req.school, req.actor, z.uuid().parse(req.params.subscriptionId)),
    );
  },
);
