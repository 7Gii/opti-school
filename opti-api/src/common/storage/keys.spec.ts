import { describe, expect, it } from 'vitest';

import { objectKey } from './keys.js';

const parts = {
  schoolCode: 'DEMO',
  dataClass: 'students' as const,
  entity: 'student',
  entityId: '11111111-1111-4111-8111-111111111111',
  fileId: '22222222-2222-4222-8222-222222222222',
  extension: 'jpg',
};

describe('objectKey', () => {
  it('follows the key of SST under the opti-school prefix', () => {
    expect(objectKey(parts)).toBe(
      'opti-school/org/demo/students/student/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg',
    );
  });

  it('refuses any part that could leave the folder of the school', () => {
    expect(() => objectKey({ ...parts, entity: '../other' })).toThrow();
    expect(() => objectKey({ ...parts, entityId: '../../org/other' })).toThrow();
    expect(() => objectKey({ ...parts, schoolCode: 'demo/..' })).toThrow();
    expect(() => objectKey({ ...parts, extension: 'jpg/../x' })).toThrow();
  });
});
