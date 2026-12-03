import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { ROLES } from '../../common/auth/permissions.js';
import { AppError } from '../../common/errors/app-error.js';
import { changeRolesWithSheet, inviteUserWithSheet } from '../staff/staff-account.service.js';
import { changeUserStatus, listSchoolUsers, resendInvitation } from './user.service.js';

// What the staff sheet of the account needs and the account does not hold: asked when the
// account has no sheet yet (every account of the school has one, and the other way round).
const sheetBody = z
  .object({
    gender: z.enum(['FEMALE', 'MALE']),
    jobTitle: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(6).max(20).nullish(),
    sectionId: z.uuid().nullish(),
  })
  .optional();

const inviteBody = z
  .object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    phone: z.string().trim().min(6).max(24).nullish(),
    email: z.email().max(254).nullish(),
    roles: z.array(z.enum(ROLES)).min(1),
    sheet: sheetBody,
  })
  .refine((body) => Boolean(body.phone) || Boolean(body.email), {
    message: 'A phone or an e-mail is required',
  });

const rolesBody = z.object({ roles: z.array(z.enum(ROLES)).min(1), sheet: sheetBody });
const userIdOf = (value: unknown): string => z.uuid().parse(value);

/**
 * Accounts of the school (US-01): list, invitation, roles, disabling and giving back, for
 * whoever manages the accounts. An invitation and a change of roles also open or link the staff
 * sheet of the account.
 */
export const usersRouter = Router();

usersRouter.get('/users', requireSchoolUser, requirePermission('USER_READ'), async (req, res) => {
  if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
  res.json({ items: await listSchoolUsers(req.school) });
});

usersRouter.post(
  '/users',
  requireSchoolUser,
  requirePermission('USER_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const user = await inviteUserWithSheet(
      req.school,
      req.actor,
      inviteBody.parse(req.body),
      req.correlationId,
    );
    res.status(201).json({ userId: user.userId, status: user.status });
  },
);

usersRouter.put(
  '/users/:userId/roles',
  requireSchoolUser,
  requirePermission('USER_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const body = rolesBody.parse(req.body);
    res.json(
      await changeRolesWithSheet(
        req.school,
        req.actor,
        userIdOf(req.params.userId),
        body.roles,
        body.sheet,
        req.correlationId,
      ),
    );
  },
);

for (const [path, to] of [
  ['disable', 'DISABLED'],
  ['enable', 'ENABLED'],
] as const)
  usersRouter.post(
    `/users/:userId/${path}`,
    requireSchoolUser,
    requirePermission('USER_MANAGE'),
    async (req, res) => {
      if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
      res.json(
        await changeUserStatus(
          req.school,
          req.actor,
          userIdOf(req.params.userId),
          to,
          req.correlationId,
        ),
      );
    },
  );

usersRouter.post(
  '/users/:userId/invitation',
  requireSchoolUser,
  requirePermission('USER_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    await resendInvitation(req.school, req.actor, userIdOf(req.params.userId), req.correlationId);
    res.status(204).end();
  },
);
