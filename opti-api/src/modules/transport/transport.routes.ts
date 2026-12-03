import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { amount } from '../fees/fee.routes.js';
import { addFleetLog, cancelFleetLog, listFleetLogs } from './fleet-log.service.js';
import {
  copyTariffs,
  createBus,
  listBuses,
  listDrivers,
  listRoutes,
  listZones,
  myRoutes,
  saveRoute,
  saveZone,
  updateBus,
} from './transport.service.js';

const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const yearQuery = z.object({ yearId: z.uuid() });
const busFields = {
  name: z.string().trim().min(1).max(80),
  registrationPlate: z.string().trim().min(2).max(20),
  make: optionalText(60),
  model: optionalText(60),
  capacity: z.number().int().min(1).max(200),
  mileageKm: z.number().int().min(0).max(10_000_000).nullable().optional(),
  driverUserId: z.uuid().nullable().optional(),
  inServiceOn: date.nullable().optional(),
  notes: optionalText(1000),
};
const zoneFields = {
  name: z.string().trim().min(1).max(80),
  monthAmount: amount,
  quarterAmount: amount,
  yearAmount: amount,
};
const stop = z.object({
  busStopId: z.uuid().optional(),
  name: z.string().trim().min(1).max(80),
  morningAt: time.nullable().optional(),
  eveningAt: time.nullable().optional(),
  busZoneId: z.uuid().nullable().optional(),
});
const routeFields = {
  busId: z.uuid(),
  name: z.string().trim().min(1).max(80),
  monthlyAmount: amount,
  morningDepartsAt: time.nullable().optional(),
  eveningDepartsAt: time.nullable().optional(),
  stops: z.array(stop).max(60),
};
const reason = z.object({ reason: z.string().trim().min(3).max(500) });
const fuelBody = z.object({
  occurredOn: date,
  liters: z.string().regex(/^\d{1,5}(\.\d{1,2})?$/),
  amount,
  mileageKm: z.number().int().min(0).max(10_000_000).nullable().optional(),
  notes: optionalText(500),
});
const maintenanceBody = z.object({
  occurredOn: date,
  description: z.string().trim().min(3).max(500),
  amount,
  mileageKm: z.number().int().min(0).max(10_000_000).nullable().optional(),
  garage: optionalText(120),
});

/** Fleet, zones, routes, fuel and maintenance (US-41, US-42), under /api/v1. */
export const transportRouter = Router();
const read = [requireSchoolUser, requirePermission('TRANSPORT_READ')];
const oversee = [requireSchoolUser, requirePermission('TRANSPORT_OVERSEE')];
const manage = [requireSchoolUser, requirePermission('TRANSPORT_MANAGE')];

transportRouter.get('/buses', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listBuses(req.school) });
});

transportRouter.post('/buses', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res
    .status(201)
    .json(
      await createBus(
        req.school,
        req.actor,
        z.object(busFields).parse(req.body),
        req.correlationId,
      ),
    );
});

transportRouter.patch('/buses/:busId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const change = z
    .object({ ...busFields, isActive: z.boolean() })
    .partial()
    .parse(req.body);
  res.json(
    await updateBus(
      req.school,
      req.actor,
      z.uuid().parse(req.params.busId),
      change,
      req.correlationId,
    ),
  );
});

transportRouter.get('/transport/drivers', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listDrivers(req.school) });
});

transportRouter.get('/bus-zones', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listZones(req.school, yearQuery.parse(req.query).yearId) });
});

transportRouter.post('/bus-zones', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...input } = yearQuery.extend(zoneFields).parse(req.body);
  res.status(201).json({
    items: await saveZone(
      req.school,
      req.actor,
      { schoolYearId: yearId },
      input,
      req.correlationId,
    ),
  });
});

transportRouter.patch('/bus-zones/:busZoneId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const change = z
    .object({ ...zoneFields, isActive: z.boolean() })
    .partial()
    .parse(req.body);
  res.json({
    items: await saveZone(
      req.school,
      req.actor,
      { busZoneId: z.uuid().parse(req.params.busZoneId) },
      change,
      req.correlationId,
    ),
  });
});

// Every route with its fees and riders: the office only.
transportRouter.get('/bus-routes', ...oversee, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listRoutes(req.school, yearQuery.parse(req.query).yearId) });
});

transportRouter.post('/bus-routes', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { yearId, ...input } = yearQuery.extend(routeFields).parse(req.body);
  res.status(201).json({
    items: await saveRoute(
      req.school,
      req.actor,
      { schoolYearId: yearId },
      input,
      req.correlationId,
    ),
  });
});

transportRouter.patch('/bus-routes/:busRouteId', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const change = z
    .object({ ...routeFields, isActive: z.boolean() })
    .partial()
    .parse(req.body);
  res.json({
    items: await saveRoute(
      req.school,
      req.actor,
      { busRouteId: z.uuid().parse(req.params.busRouteId) },
      change,
      req.correlationId,
    ),
  });
});

transportRouter.post('/transport/copy-tariffs', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const body = z.object({ fromYearId: z.uuid(), toYearId: z.uuid() }).parse(req.body);
  res.json(await copyTariffs(req.school, req.actor, body, req.correlationId));
});

// A driver reads its own routes and the students to pick up; nothing else of the transport.
transportRouter.get('/transport/my-routes', ...read, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  res.json({
    items: await myRoutes(req.school, req.actor, yearQuery.parse(req.query).yearId),
  });
});

transportRouter.get('/buses/:busId/logs', ...manage, async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listFleetLogs(req.school, z.uuid().parse(req.params.busId)) });
});

transportRouter.post('/buses/:busId/fuel', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const busId = z.uuid().parse(req.params.busId);
  res.status(201).json({
    items: await addFleetLog(
      req.school,
      req.actor,
      busId,
      'FUEL',
      fuelBody.parse(req.body),
      req.correlationId,
    ),
  });
});

transportRouter.post('/buses/:busId/maintenance', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const busId = z.uuid().parse(req.params.busId);
  res.status(201).json({
    items: await addFleetLog(
      req.school,
      req.actor,
      busId,
      'MAINTENANCE',
      maintenanceBody.parse(req.body),
      req.correlationId,
    ),
  });
});

transportRouter.post('/fuel-logs/:fleetLogId/cancel', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { reason: why } = reason.parse(req.body);
  res.json(
    await cancelFleetLog(
      req.school,
      req.actor,
      'FUEL',
      z.uuid().parse(req.params.fleetLogId),
      why,
      req.correlationId,
    ),
  );
});

transportRouter.post('/maintenance-logs/:fleetLogId/cancel', ...manage, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const { reason: why } = reason.parse(req.body);
  res.json(
    await cancelFleetLog(
      req.school,
      req.actor,
      'MAINTENANCE',
      z.uuid().parse(req.params.fleetLogId),
      why,
      req.correlationId,
    ),
  );
});
