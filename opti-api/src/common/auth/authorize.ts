import { AppError } from '../errors/app-error.js';
import { type Permission, PERMISSIONS, type Role } from './permissions.js';

/** Who acts in a school request: built once per request by loadActor (authenticate.ts). */
export interface Actor {
  userId: string;
  schoolId: string;
  roles: readonly Role[];
  permissions: ReadonlySet<Permission>;
  /** Modules switched on for the school; the core ones are always in. */
  enabledModules: ReadonlySet<string>;
}

export type Decision =
  { allowed: true } | { allowed: false; code: 'FORBIDDEN' | 'MODULE_DISABLED'; sensitive: boolean };

/**
 * The single access decision (rules.md section 12): refused unless the roles or the mandates
 * in force give the permission and its module is on for the school. The scope and the state of
 * the object are checked by the service that knows the resource.
 */
export function decide(actor: Actor, permission: Permission): Decision {
  const definition = PERMISSIONS[permission];
  const sensitive = 'sensitive' in definition && definition.sensitive === true;
  if (!actor.enabledModules.has(definition.module))
    return { allowed: false, code: 'MODULE_DISABLED', sensitive };
  if (!actor.permissions.has(permission)) return { allowed: false, code: 'FORBIDDEN', sensitive };
  return { allowed: true };
}

export function authorize(actor: Actor, permission: Permission): void {
  const decision = decide(actor, permission);
  if (!decision.allowed) throw new AppError(decision.code, 403);
}
