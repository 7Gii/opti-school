import { describe, expect, it } from 'vitest';

import {
  isValidSchoolCode,
  normalizeSchoolCode,
  quoteTenantSchema,
  tenantSchemaFor,
} from './schema-names.js';

describe('school codes and tenant schemas', () => {
  it('maps a code to its schema', () => {
    expect(tenantSchemaFor('ibrasy')).toBe('tenant_ibrasy');
    expect(tenantSchemaFor('gs_2026')).toBe('tenant_gs_2026');
  });

  it('stores a code in lower case (decision of 05/12/2026)', () => {
    expect(normalizeSchoolCode(' IBRASY ')).toBe('ibrasy');
  });

  it.each(['ib', 'IBRASY', '1brasy', 'ib-rasy', 'a'.repeat(21), 'demo;drop'])(
    'refuses the code %s',
    (code) => {
      expect(isValidSchoolCode(code)).toBe(false);
      expect(() => tenantSchemaFor(code)).toThrow();
    },
  );

  it('quotes a valid schema and refuses anything else', () => {
    expect(quoteTenantSchema('tenant_demo')).toBe('"tenant_demo"');
    expect(() => quoteTenantSchema('public')).toThrow();
    expect(() => quoteTenantSchema('tenant_demo"; drop schema public; --')).toThrow();
  });
});
