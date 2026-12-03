import { type Actor } from '../common/auth/authorize.js';
import { type SchoolContext } from '../common/auth/school-context.js';
import { type AccessClaims } from '../common/auth/tokens.js';
import { type TenantContext } from '../db/tenant.js';

declare global {
  namespace Express {
    interface Request {
      correlationId: string;
      tenant?: TenantContext;
      /** Set by the authentication middleware. */
      auth?: AccessClaims;
      /** School of the session and who acts in it, set by requireSchoolUser. */
      school?: SchoolContext;
      actor?: Actor;
    }
  }
}

export {};
