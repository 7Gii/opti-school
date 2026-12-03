import { hasPermission, type Me } from '../auth/session';

/** Whether the account may open the settings of the school (tab "School"). */
export const canManageSchool = (me: Me | null): boolean =>
  hasPermission(me, 'SCHOOL_SETTINGS_MANAGE');

/** The messaging tab needs the settings permission and the module of the school. */
export const canManageMessaging = (me: Me | null): boolean =>
  canManageSchool(me) && (me?.school.enabledModules.includes('MESSAGING') ?? false);
