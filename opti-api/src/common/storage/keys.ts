import { env } from '../../config/env.js';

export const FILE_CLASSES = [
  'students',
  'staff',
  'finance',
  'content',
  'branding',
  'exports',
] as const;
export type FileClass = (typeof FILE_CLASSES)[number];

const CODE = /^[A-Z][A-Z0-9_]{2,19}$/;
const ENTITY = /^[a-z][a-z_]{1,59}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EXTENSION = /^[a-z0-9]{2,5}$/;

function checked(value: string, pattern: RegExp, what: string): string {
  if (!pattern.test(value)) throw new Error(`Invalid ${what} in an object key`);
  return value;
}

/** Root of the objects of a school: opti-school/org/<code>/ (the key of SST after the prefix). */
export function schoolPrefix(schoolCode: string): string {
  return `${env().STORAGE_KEY_PREFIX}org/${checked(schoolCode, CODE, 'school code').toLowerCase()}/`;
}

/**
 * Key of an object: opti-school/org/<code>/<class>/<entity>/<entity id>/<file id>.<ext>. Every
 * part is checked, so no value of a request can leave the folder of its school.
 */
export function objectKey(parts: {
  schoolCode: string;
  dataClass: FileClass;
  entity: string;
  entityId: string;
  fileId: string;
  extension: string;
}): string {
  if (!FILE_CLASSES.includes(parts.dataClass)) throw new Error('Invalid class in an object key');
  return [
    `${schoolPrefix(parts.schoolCode)}${parts.dataClass}`,
    checked(parts.entity, ENTITY, 'entity'),
    checked(parts.entityId, UUID, 'entity id'),
    `${checked(parts.fileId, UUID, 'file id')}.${checked(parts.extension, EXTENSION, 'extension')}`,
  ].join('/');
}
