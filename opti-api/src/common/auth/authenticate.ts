import { type RequestHandler } from 'express';

import { withPublic, withTenant } from '../../db/tenant.js';
import { findPlatformUserById } from '../../modules/atlas-auth/platform-user.repository.js';
import {
  findActiveMandates,
  findRoles,
  findUserById,
} from '../../modules/users/user.repository.js';
import { record } from '../audit/audit.js';
import { AppError } from '../errors/app-error.js';
import { type Actor, decide } from './authorize.js';
import { effectivePermissions, type Permission, PERMISSIONS } from './permissions.js';
import { loadSchool, type SchoolContext } from './school-context.js';
import { type AccessClaims, verifyAccessToken } from './tokens.js';

async function claimsOf(header: string | undefined): Promise<AccessClaims> {
  if (!header?.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 401);
  return verifyAccessToken(header.slice(7));
}

/**
 * Routes /atlas/*: a valid access token of an Atlas account that may still sign in. The token of
 * a school account is refused, whatever its role (rules.md section 12); the token of an operator
 * disabled since it was issued is refused at once, without waiting for its 15 minutes.
 */
export const requirePlatformUser: RequestHandler = async (req, _res, next) => {
  const claims = await claimsOf(req.get('authorization'));
  if (claims.kind !== 'PLATFORM_USER') throw new AppError('FORBIDDEN', 403);
  const user = await withPublic((db) => findPlatformUserById(db, claims.userId));
  if (!user || !user.isActive || user.status !== 'ACTIVE')
    throw new AppError('UNAUTHENTICATED', 401);
  req.auth = claims;
  next();
};

/** Roles, mandates in force and modules of the school: everything authorize() decides on. */
export async function loadActor(school: SchoolContext, userId: string): Promise<Actor | null> {
  return withTenant(school, async (db) => {
    const user = await findUserById(db, userId);
    if (!user || !user.isActive || user.status !== 'ACTIVE') return null;
    const roles = await findRoles(db, userId);
    const mandates = await findActiveMandates(db, userId, school.timezone);
    return {
      userId,
      schoolId: school.schoolId,
      roles,
      permissions: effectivePermissions(roles, mandates),
      enabledModules: new Set(school.enabledModules),
    };
  });
}

/**
 * School routes: the token of a school account, its school resolved from the token alone
 * (never from a value of the client), open, and the account still active. An Atlas token is
 * refused; a suspended school answers SCHOOL_SUSPENDED.
 */
export const requireSchoolUser: RequestHandler = async (req, _res, next) => {
  const claims = await claimsOf(req.get('authorization'));
  if (claims.kind !== 'SCHOOL_USER' || !claims.schoolId) throw new AppError('FORBIDDEN', 403);
  const school = await loadSchool(claims.schoolId);
  if (!school) throw new AppError('UNAUTHENTICATED', 401);
  if (school.status !== 'ACTIVE') throw new AppError('SCHOOL_SUSPENDED', 403);
  const actor = await loadActor(school, claims.userId);
  if (!actor) throw new AppError('UNAUTHENTICATED', 401);
  req.auth = claims;
  req.school = school;
  req.tenant = school;
  req.actor = actor;
  next();
};

/** Refuses unless the actor holds the permission and its module is on (after requireSchoolUser). */
export function requirePermission(permission: Permission): RequestHandler {
  return async (req, _res, next) => {
    const { actor, school } = req;
    if (!actor || !school) throw new AppError('UNAUTHENTICATED', 401);
    const decision = decide(actor, permission);
    if (!decision.allowed) {
      if (decision.sensitive)
        await withTenant(school, (db) =>
          record(db, {
            action: 'ACCESS_DENIED',
            outcome: 'DENIED',
            entity: 'permission',
            entityId: permission,
            actorId: actor.userId,
            actorKind: 'SCHOOL_USER',
            dataClass: PERMISSIONS[permission].dataClass,
            description: `Access refused: ${permission} (${decision.code})`,
            correlationId: req.correlationId,
          }),
        );
      throw new AppError(decision.code, 403);
    }
    next();
  };
}

/** Refuses a route of a module the school has not switched on. */
export function requireModule(moduleCode: string): RequestHandler {
  return (req, _res, next) => {
    if (!req.actor) throw new AppError('UNAUTHENTICATED', 401);
    if (!req.actor.enabledModules.has(moduleCode)) throw new AppError('MODULE_DISABLED', 403);
    next();
  };
}
