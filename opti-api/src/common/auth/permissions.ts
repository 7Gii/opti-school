import { type DataClass } from '../audit/audit.js';

export type Scope = 'SCHOOL' | 'SECTION' | 'CLASS' | 'SELF';

interface PermissionDefinition {
  /** Module of public.module_catalog the permission belongs to. */
  module: string;
  dataClass: DataClass;
  scopes: readonly Scope[];
  /** A refusal writes ACCESS_DENIED to the audit log (salary, export, audit log). */
  sensitive?: true;
}

const define = <T extends Record<string, PermissionDefinition>>(registry: T): T => registry;

/**
 * Single registry of the permissions (rules.md section 12). A route names one of these
 * constants; nothing else decides an access. Each lot adds the permissions of its screens.
 */
export const PERMISSIONS = define({
  DASHBOARD_READ: { module: 'DASHBOARD', dataClass: 'D4_AGGREGATED', scopes: ['SCHOOL'] },
  SCHOOL_SETTINGS_MANAGE: { module: 'DASHBOARD', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  // Sections and classes of the school: read by the accounts whose work is done class by class.
  CLASS_READ: { module: 'DASHBOARD', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  USER_READ: { module: 'DASHBOARD', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  USER_MANAGE: { module: 'DASHBOARD', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  // Changing its own roles without changing its rights (decision of 05/12/2026): the director by
  // default, never lent by a mandate.
  USER_SELF_ROLES: { module: 'DASHBOARD', dataClass: 'D2_PERSONAL', scopes: ['SELF'] },
  MANDATE_READ: { module: 'DASHBOARD', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  MANDATE_MANAGE: { module: 'DASHBOARD', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  // Gallery of the school (US-06): its photos may show children.
  GALLERY_READ: { module: 'DASHBOARD', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  GALLERY_MANAGE: { module: 'DASHBOARD', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  AUDIT_LOG_READ: {
    module: 'DASHBOARD',
    dataClass: 'D2_PERSONAL',
    scopes: ['SCHOOL'],
    sensitive: true,
  },
  STUDENT_READ: {
    module: 'STUDENTS',
    dataClass: 'D2_PERSONAL',
    scopes: ['SCHOOL', 'SECTION', 'CLASS'],
  },
  STUDENT_MANAGE: { module: 'STUDENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  FEE_READ: { module: 'FEES', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  FEE_MANAGE: { module: 'FEES', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  WAIVER_GRANT: { module: 'FEES', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  PAYMENT_READ: { module: 'PAYMENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  PAYMENT_RECORD: { module: 'PAYMENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  PAYMENT_VALIDATE: { module: 'PAYMENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  PAYMENT_BACKDATE: { module: 'PAYMENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  PAYMENT_REVERSE: { module: 'PAYMENTS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  RECOVERY_READ: { module: 'RECOVERY', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  RECOVERY_REMIND: { module: 'RECOVERY', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  EXPENSE_READ: { module: 'EXPENSES', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  EXPENSE_MANAGE: { module: 'EXPENSES', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  EXPENSE_VALIDATE: { module: 'EXPENSES', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  STAFF_READ: { module: 'STAFF', dataClass: 'D3_HR_PAYROLL', scopes: ['SCHOOL', 'SELF'] },
  STAFF_MANAGE: { module: 'STAFF', dataClass: 'D3_HR_PAYROLL', scopes: ['SCHOOL'] },
  HR_RULES_READ: { module: 'STAFF', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  HR_RULES_MANAGE: { module: 'STAFF', dataClass: 'D1_OPERATIONAL', scopes: ['SCHOOL'] },
  CLOCK_SELF: { module: 'STAFF', dataClass: 'D3_HR_PAYROLL', scopes: ['SELF'] },
  // History of the clocking of the whole staff, and the entries or corrections of the office.
  CLOCK_READ: { module: 'STAFF', dataClass: 'D3_HR_PAYROLL', scopes: ['SCHOOL'] },
  CLOCK_MANAGE: { module: 'STAFF', dataClass: 'D3_HR_PAYROLL', scopes: ['SCHOOL'] },
  PAYROLL_READ: {
    module: 'PAYROLL',
    dataClass: 'D3_HR_PAYROLL',
    scopes: ['SCHOOL', 'SELF'],
    sensitive: true,
  },
  PAYROLL_MANAGE: {
    module: 'PAYROLL',
    dataClass: 'D3_HR_PAYROLL',
    scopes: ['SCHOOL'],
    sensitive: true,
  },
  ACADEMICS_READ: {
    module: 'ACADEMICS',
    dataClass: 'D2_PERSONAL',
    scopes: ['SCHOOL', 'SECTION', 'CLASS'],
  },
  ACADEMICS_OVERSEE: { module: 'ACADEMICS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  ACADEMICS_MANAGE: { module: 'ACADEMICS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  ATTENDANCE_EXCUSE: { module: 'ACADEMICS', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  GRADE_ENTER: { module: 'ACADEMICS', dataClass: 'D2_PERSONAL', scopes: ['CLASS'] },
  ATTENDANCE_ENTER: { module: 'ACADEMICS', dataClass: 'D2_PERSONAL', scopes: ['CLASS'] },
  CANTEEN_READ: { module: 'CANTEEN', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  CANTEEN_MANAGE: { module: 'CANTEEN', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  // A driver reads its own routes only; the subscribers of the whole school are read by the office.
  TRANSPORT_READ: { module: 'TRANSPORT', dataClass: 'D2_PERSONAL', scopes: ['SELF'] },
  TRANSPORT_OVERSEE: { module: 'TRANSPORT', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  TRANSPORT_MANAGE: { module: 'TRANSPORT', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
  MESSAGE_SEND: { module: 'MESSAGING', dataClass: 'D2_PERSONAL', scopes: ['SCHOOL'] },
});

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLES = ['DIRECTOR', 'ACCOUNTANT', 'TEACHER', 'NON_TEACHING_STAFF', 'DRIVER'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Matrix of the base roles (USR section 2). The director holds everything. The accountant runs
 * the students, the money and the services, and reaches HR only through a mandate.
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  DIRECTOR: ALL_PERMISSIONS,
  ACCOUNTANT: [
    'DASHBOARD_READ',
    'CLASS_READ',
    'STUDENT_READ',
    'STUDENT_MANAGE',
    'FEE_READ',
    'FEE_MANAGE',
    'PAYMENT_READ',
    'PAYMENT_RECORD',
    'PAYMENT_VALIDATE',
    'RECOVERY_READ',
    'RECOVERY_REMIND',
    'EXPENSE_READ',
    'EXPENSE_MANAGE',
    'PAYROLL_READ',
    'PAYROLL_MANAGE',
    'ACADEMICS_READ',
    'ACADEMICS_OVERSEE',
    'ATTENDANCE_EXCUSE',
    'CANTEEN_READ',
    'CANTEEN_MANAGE',
    'TRANSPORT_READ',
    'TRANSPORT_OVERSEE',
    'TRANSPORT_MANAGE',
    'MESSAGE_SEND',
    'CLOCK_SELF',
    // US-36: the accountant enters or corrects a clocking and reads its history.
    'CLOCK_READ',
    'CLOCK_MANAGE',
    'GALLERY_READ',
  ],
  TEACHER: [
    'CLASS_READ',
    'STUDENT_READ',
    'ACADEMICS_READ',
    'GRADE_ENTER',
    'ATTENDANCE_ENTER',
    'CLOCK_SELF',
    'GALLERY_READ',
  ],
  NON_TEACHING_STAFF: ['CLOCK_SELF'],
  DRIVER: ['TRANSPORT_READ', 'CLOCK_SELF'],
};

export type MandateLevel = 'READ' | 'MANAGE';

/**
 * What a mandate lends, by module and level (US-37: "mandat RH : consultation", or
 * "consultation et paramétrage"). A module absent from this table cannot be mandated.
 */
export const MANDATE_PERMISSIONS: Record<string, Record<MandateLevel, readonly Permission[]>> = {
  STAFF: {
    READ: ['STAFF_READ', 'HR_RULES_READ', 'CLOCK_READ'],
    MANAGE: ['STAFF_READ', 'HR_RULES_READ', 'CLOCK_READ', 'STAFF_MANAGE', 'HR_RULES_MANAGE'],
  },
  EXPENSES: {
    READ: ['EXPENSE_READ'],
    MANAGE: ['EXPENSE_READ', 'EXPENSE_MANAGE'],
  },
  ACADEMICS: {
    // The screens of the grades and the roll call are read class by class.
    READ: ['CLASS_READ', 'ACADEMICS_READ', 'ACADEMICS_OVERSEE'],
    MANAGE: ['CLASS_READ', 'ACADEMICS_READ', 'ACADEMICS_OVERSEE', 'ACADEMICS_MANAGE'],
  },
};

export interface ActiveMandate {
  moduleCode: string;
  level: MandateLevel;
}

/** Permissions of an account: those of its roles plus those of its mandates in force. */
export function effectivePermissions(
  roles: readonly Role[],
  mandates: readonly ActiveMandate[],
): Set<Permission> {
  const granted = new Set<Permission>();
  for (const role of roles)
    for (const permission of ROLE_PERMISSIONS[role]) granted.add(permission);
  for (const mandate of mandates)
    for (const permission of MANDATE_PERMISSIONS[mandate.moduleCode]?.[mandate.level] ?? [])
      granted.add(permission);
  return granted;
}
