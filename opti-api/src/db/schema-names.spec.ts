import { describe, expect, it } from 'vitest';

import { isValidSchoolCode, quoteTenantSchema, tenantSchemaFor } from './schema-names.js';

describe('school codes and tenant schemas', () => {
  it('maps a code to its schema', () => {
    expect(tenantSchemaFor('IBRASY')).toBe('tenant_ibrasy');
    expect(tenantSchemaFor('GS_2026')).toBe('tenant_gs_2026');
  });

  it.each(['ib', 'ibrasy', '1BRASY', 'IB-RASY', 'A'.repeat(21), 'DEMO;DROP'])(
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
