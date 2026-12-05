import { describe, expect, it } from 'vitest';

import { type Actor, decide } from './authorize.js';
import {
  ALL_PERMISSIONS,
  effectivePermissions,
  PERMISSIONS,
  ROLE_PERMISSIONS,
} from './permissions.js';

const actor = (overrides: Partial<Actor>): Actor => ({
  userId: 'u',
  schoolId: 's',
  roles: [],
  permissions: new Set(),
  enabledModules: new Set(['DASHBOARD', 'STUDENTS', 'FEES', 'PAYMENTS', 'RECOVERY']),
  ...overrides,
});

describe('authorize', () => {
  it('refuses by default', () => {
    for (const permission of ALL_PERMISSIONS)
      expect(decide(actor({}), permission).allowed).toBe(false);
  });

  it('gives a role its permissions, and nothing more', () => {
    const teacher = actor({ permissions: effectivePermissions(['TEACHER'], []) });
    expect(decide(teacher, 'STUDENT_READ')).toEqual({ allowed: true });
    expect(decide(teacher, 'PAYMENT_RECORD')).toMatchObject({ allowed: false, code: 'FORBIDDEN' });
  });

  it('refuses a permission whose module is off for the school, even to the director', () => {
    const director = actor({ permissions: effectivePermissions(['DIRECTOR'], []) });
    expect(decide(director, 'PAYROLL_MANAGE')).toEqual({
      allowed: false,
      code: 'MODULE_DISABLED',
      sensitive: true,
    });
  });

  it('lends the permissions of a mandate at its level only', () => {
    const read = effectivePermissions(['ACCOUNTANT'], [{ moduleCode: 'STAFF', level: 'READ' }]);
    expect(read.has('STAFF_READ')).toBe(true);
    expect(read.has('HR_RULES_MANAGE')).toBe(false);
    const manage = effectivePermissions(['ACCOUNTANT'], [{ moduleCode: 'STAFF', level: 'MANAGE' }]);
    expect(manage.has('HR_RULES_MANAGE')).toBe(true);
    expect(effectivePermissions(['ACCOUNTANT'], []).has('STAFF_READ')).toBe(false);
  });

  it('keeps the change of its own roles with the director, never lent by a mandate', () => {
    expect(ROLE_PERMISSIONS.DIRECTOR).toContain('USER_SELF_ROLES');
    for (const role of ['ACCOUNTANT', 'TEACHER', 'NON_TEACHING_STAFF', 'DRIVER'] as const)
      expect(ROLE_PERMISSIONS[role]).not.toContain('USER_SELF_ROLES');
    for (const moduleCode of ['STAFF', 'EXPENSES', 'ACADEMICS', 'PAYROLL', 'DASHBOARD'])
      for (const level of ['READ', 'MANAGE'] as const)
        expect(effectivePermissions([], [{ moduleCode, level }]).has('USER_SELF_ROLES')).toBe(
          false,
        );
  });

  it('keeps the reversal of a payment and the mandates with the director', () => {
    expect(ROLE_PERMISSIONS.ACCOUNTANT).not.toContain('PAYMENT_REVERSE');
    expect(ROLE_PERMISSIONS.ACCOUNTANT).not.toContain('MANDATE_MANAGE');
    expect(ROLE_PERMISSIONS.DIRECTOR).toContain('PAYMENT_REVERSE');
  });

  it('declares a module and a scope for every permission', () => {
    for (const permission of ALL_PERMISSIONS) {
      expect(PERMISSIONS[permission].module).toMatch(/^[A-Z_]+$/);
      expect(PERMISSIONS[permission].scopes.length).toBeGreaterThan(0);
    }
  });
});
