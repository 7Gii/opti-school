import { createHash, randomUUID } from 'node:crypto';

import { record } from '../../common/audit/audit.js';
import { type Actor, authorize } from '../../common/auth/authorize.js';
import { type Permission } from '../../common/auth/permissions.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError } from '../../common/errors/app-error.js';
import { logger } from '../../common/logger.js';
import { scanFile } from '../../common/storage/antivirus.js';
import { detectFileType } from '../../common/storage/file-type.js';
import { type FileClass, objectKey } from '../../common/storage/keys.js';
import { storage } from '../../common/storage/storage.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { type Db, withTenant } from '../../db/tenant.js';

export type ScanStatus = 'SCANNING' | 'CLEAN' | 'REJECTED' | 'SKIPPED';

export interface Attachment {
  attachmentId: string;
  dataClass: FileClass;
  entity: string;
  entityId: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: ScanStatus;
  createdBy: string;
}

interface Row {
  attachment_id: string;
  data_class: FileClass;
  entity: string;
  entity_id: string;
  object_key: string;
  original_name: string;
  content_type: string;
  size_bytes: string;
  scan_status: ScanStatus;
  created_by: string;
}

const COLUMNS = `attachment_id, data_class, entity, entity_id, object_key, original_name,
  content_type, size_bytes, scan_status, created_by`;

const toAttachment = (row: Row): Attachment => ({
  attachmentId: row.attachment_id,
  dataClass: row.data_class,
  entity: row.entity,
  entityId: row.entity_id,
  originalName: row.original_name,
  contentType: row.content_type,
  sizeBytes: Number(row.size_bytes),
  scanStatus: row.scan_status,
  createdBy: row.created_by,
});

/**
 * Who may read and write the files of each class. The class stands for the parent object until
 * the lot of that object adds its own check (a teacher and the students of its classes, Lot 1).
 * An export belongs to the account that asked for it.
 */
const CLASS_PERMISSIONS: Record<FileClass, { read: Permission | null; write: Permission | null }> =
  {
    students: { read: 'STUDENT_READ', write: 'STUDENT_MANAGE' },
    staff: { read: 'STAFF_READ', write: 'STAFF_MANAGE' },
    finance: { read: 'EXPENSE_READ', write: 'EXPENSE_MANAGE' },
    content: { read: 'ACADEMICS_READ', write: 'ACADEMICS_MANAGE' },
    // The logo of the school is shown to every signed-in account.
    branding: { read: null, write: 'SCHOOL_SETTINGS_MANAGE' },
    exports: { read: null, write: null },
  };

// A kind of file of a class that its own permissions guard: the gallery is content, like the
// report cards, but it is not academics.
const ENTITY_PERMISSIONS: Record<
  string,
  { dataClass: FileClass; read: Permission; write: Permission }
> = {
  gallery_photo: { dataClass: 'content', read: 'GALLERY_READ', write: 'GALLERY_MANAGE' },
};

/** Entities only their own module stores and withdraws, never the generic file routes. */
export const RESERVED_ENTITIES: ReadonlySet<string> = new Set(['gallery_photo', 'report_card']);

function authorizeFile(
  actor: Actor,
  action: 'read' | 'write',
  file: { dataClass: FileClass; entity?: string; createdBy?: string },
): void {
  const rule = file.entity ? ENTITY_PERMISSIONS[file.entity] : undefined;
  // The rule of an entity holds only in its own class: it never opens another class.
  if (rule && rule.dataClass !== file.dataClass) throw new AppError('FORBIDDEN', 403);
  const permission = rule ? rule[action] : CLASS_PERMISSIONS[file.dataClass][action];
  if (permission) authorize(actor, permission);
  else if (file.dataClass === 'exports' && file.createdBy && file.createdBy !== actor.userId)
    throw new AppError('FORBIDDEN', 403);
}

async function findAttachment(db: Db, attachmentId: string): Promise<Row | null> {
  const result = await db.query<Row>(
    `SELECT ${COLUMNS} FROM attachments WHERE attachment_id = $1 AND is_active`,
    [attachmentId],
  );
  return result.rows[0] ?? null;
}

export interface Upload {
  dataClass: FileClass;
  entity: string;
  entityId: string;
  originalName: string;
  content: Buffer;
}

/**
 * Stores a file (US-47): permission on its class, size, real type read from the signature,
 * one write under a key never used before, then the antivirus. Only a CLEAN file is served;
 * a REJECTED one is removed from the bucket at once.
 */
export async function uploadFile(
  school: SchoolContext,
  actor: Actor,
  upload: Upload,
  correlationId: string,
): Promise<Attachment> {
  authorizeFile(actor, 'write', upload);
  if (upload.content.length === 0) throw new AppError('FILE_EMPTY', 400);
  if (upload.content.length > env().FILE_MAX_SIZE_MB * 1024 * 1024)
    throw new AppError('FILE_TOO_LARGE', 413);
  const type = detectFileType(upload.content);
  if (!type) throw new AppError('FILE_TYPE_REFUSED', 415, 'Only PDF, JPEG, PNG, DOCX and XLSX');

  const attachmentId = randomUUID();
  const key = objectKey({
    schoolCode: school.code,
    dataClass: upload.dataClass,
    entity: upload.entity,
    entityId: upload.entityId,
    fileId: attachmentId,
    extension: type.extension,
  });

  // The row first, in SCANNING: an object never exists in the bucket without its metadata.
  await withTenant(school, (db) =>
    db.query(
      `INSERT INTO attachments (attachment_id, data_class, entity, entity_id, object_key,
         original_name, content_type, extension, size_bytes, sha256, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
      [
        attachmentId,
        upload.dataClass,
        upload.entity,
        upload.entityId,
        key,
        upload.originalName.slice(0, 255),
        type.contentType,
        type.extension,
        upload.content.length,
        createHash('sha256').update(upload.content).digest('hex'),
        actor.userId,
      ],
    ),
  );
  await storage().put(key, upload.content, type.contentType);
  const scanStatus = await scanFile(upload.content);
  if (scanStatus === 'REJECTED') await storage().remove(key);

  // Committed before the refusal is answered: a rejected file leaves its trace and its audit.
  const attachment = await withTenant(school, async (db) => {
    const updated = await db.query<Row>(
      `UPDATE attachments SET scan_status = $2, is_active = $3, updated_at = now(), updated_by = $4
        WHERE attachment_id = $1 RETURNING ${COLUMNS}`,
      [attachmentId, scanStatus, scanStatus !== 'REJECTED', actor.userId],
    );
    await record(db, {
      action: 'CREATE',
      outcome: scanStatus === 'REJECTED' ? 'DENIED' : 'SUCCESS',
      entity: 'attachments',
      entityId: attachmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `File stored for ${upload.entity} (${upload.dataClass}): ${scanStatus}`,
      afterState: { contentType: type.contentType, sizeBytes: upload.content.length, scanStatus },
      correlationId,
    });
    return toAttachment(updated.rows[0] as Row);
  });
  if (scanStatus === 'REJECTED')
    throw new AppError('FILE_REJECTED', 422, 'The antivirus refused this file');
  return attachment;
}

export interface DownloadLink {
  url: string;
  expiresInSeconds: number;
  /** NOT_SCANNED when the antivirus is emulated: never in production. */
  warning?: 'NOT_SCANNED';
}

/**
 * Signed download link, valid STORAGE_URL_TTL_SECONDS, given only after the permission on the
 * class was checked. The key comes from the table of the school of the session, so the file of
 * another school cannot be reached, whatever identifier is sent.
 */
export async function downloadLink(
  school: SchoolContext,
  actor: Actor,
  attachmentId: string,
  correlationId: string,
): Promise<DownloadLink> {
  const row = await withTenant(school, async (db) => {
    const found = await findAttachment(db, attachmentId);
    // A report card is read by whoever oversees the school, or teaches in the class it is for.
    if (found?.entity === 'report_card' && !actor.permissions.has('ACADEMICS_OVERSEE')) {
      const taught = await db.query(
        `SELECT 1 FROM teaching_assignments t
          WHERE t.user_id = $1 AND t.is_active
            AND (t.class_id = $2
                 OR t.class_id = (SELECT class_id FROM enrollments WHERE enrollment_id = $2))
          LIMIT 1`,
        [actor.userId, found.entity_id],
      );
      if (!taught.rowCount) throw new AppError('FORBIDDEN', 403);
    }
    return found;
  });
  if (!row) throw new AppError('NOT_FOUND', 404);
  authorizeFile(actor, 'read', {
    dataClass: row.data_class,
    entity: row.entity,
    createdBy: row.created_by,
  });
  const notScanned = row.scan_status === 'SKIPPED';
  if (
    row.scan_status !== 'CLEAN' &&
    !(notScanned && emulationFor(env().APP_STAGE, env()).antivirusOptional)
  )
    throw new AppError('FILE_NOT_AVAILABLE', 409, 'The file is not cleared by the antivirus');

  const ttlSeconds = env().STORAGE_URL_TTL_SECONDS;
  const url = await storage().signedDownloadUrl(row.object_key, {
    filename: row.original_name,
    contentType: row.content_type,
    ttlSeconds,
  });
  await withTenant(school, (db) =>
    record(db, {
      action: 'READ',
      entity: 'attachments',
      entityId: attachmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `Download link issued (${row.data_class})`,
      correlationId,
    }),
  );
  return { url, expiresInSeconds: ttlSeconds, ...(notScanned ? { warning: 'NOT_SCANNED' } : {}) };
}

/**
 * Signed links of several files of one entity kind, such as a page of the gallery: the same
 * checks as downloadLink, one audit entry for the page. A file not cleared by the antivirus is
 * left out (null) rather than failing the page.
 */
export async function downloadLinks(
  school: SchoolContext,
  actor: Actor,
  entity: string,
  attachmentIds: readonly string[],
  correlationId: string,
): Promise<Map<string, DownloadLink | null>> {
  const links = new Map<string, DownloadLink | null>();
  if (attachmentIds.length === 0) return links;
  const rows = await withTenant(school, async (db) => {
    const found = await db.query<Row>(
      `SELECT ${COLUMNS} FROM attachments
        WHERE attachment_id = ANY($1::uuid[]) AND entity = $2 AND is_active`,
      [attachmentIds, entity],
    );
    return found.rows;
  });
  const isEmulated = emulationFor(env().APP_STAGE, env()).antivirusOptional;
  const ttlSeconds = env().STORAGE_URL_TTL_SECONDS;
  for (const row of rows) {
    authorizeFile(actor, 'read', {
      dataClass: row.data_class,
      entity: row.entity,
      createdBy: row.created_by,
    });
    const notScanned = row.scan_status === 'SKIPPED';
    if (row.scan_status !== 'CLEAN' && !(notScanned && isEmulated)) {
      links.set(row.attachment_id, null);
      continue;
    }
    const url = await storage().signedDownloadUrl(row.object_key, {
      filename: row.original_name,
      contentType: row.content_type,
      ttlSeconds,
    });
    links.set(row.attachment_id, {
      url,
      expiresInSeconds: ttlSeconds,
      ...(notScanned ? { warning: 'NOT_SCANNED' as const } : {}),
    });
  }
  await withTenant(school, (db) =>
    record(db, {
      action: 'READ',
      entity: 'attachments',
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `Download links issued for ${entity}`,
      afterState: { count: rows.length },
      correlationId,
    }),
  );
  return links;
}

/** Refuses the generic routes on a file a module owns (a photo of the gallery, a report card). */
export async function assertNotReserved(
  school: SchoolContext,
  target: { entity: string } | { attachmentId: string },
): Promise<void> {
  const entity =
    'entity' in target
      ? target.entity
      : await withTenant(
          school,
          async (db) => (await findAttachment(db, target.attachmentId))?.entity,
        );
  if (entity && RESERVED_ENTITIES.has(entity))
    throw new AppError('FILE_ENTITY_RESERVED', 400, 'This file is managed by its own screen');
}

/** Withdraws a file: the row stays as history, the object leaves the bucket. */
export async function removeFile(
  school: SchoolContext,
  actor: Actor,
  attachmentId: string,
  correlationId: string,
): Promise<void> {
  const row = await withTenant(school, async (db) => {
    const found = await findAttachment(db, attachmentId);
    if (!found) throw new AppError('NOT_FOUND', 404);
    authorizeFile(actor, 'write', {
      dataClass: found.data_class,
      entity: found.entity,
      createdBy: found.created_by,
    });
    await db.query(
      `UPDATE attachments SET is_active = FALSE, updated_at = now(), updated_by = $2
        WHERE attachment_id = $1`,
      [attachmentId, actor.userId],
    );
    await record(db, {
      action: 'DELETE',
      entity: 'attachments',
      entityId: attachmentId,
      actorId: actor.userId,
      actorKind: 'SCHOOL_USER',
      dataClass: 'D2_PERSONAL',
      description: `File withdrawn (${found.data_class})`,
      correlationId,
    });
    return found;
  });
  // Outside the transaction: a bucket failure leaves an orphan object, never a lost record.
  await storage()
    .remove(row.object_key)
    .catch((error: unknown) => logger.error({ err: error, attachmentId }, 'Object not removed'));
}

export interface StorageUsage {
  usedBytes: number;
  fileCount: number;
}

/** Volume and number of files of the school, from its own table (US-48). */
export function storageUsage(school: Pick<SchoolContext, 'schema'>): Promise<StorageUsage> {
  return withTenant(school, async (db) => {
    const result = await db.query<{ used_bytes: string; file_count: string }>(
      `SELECT COALESCE(sum(size_bytes), 0) AS used_bytes, count(*) AS file_count
         FROM attachments WHERE is_active`,
    );
    return {
      usedBytes: Number(result.rows[0]?.used_bytes ?? 0),
      fileCount: Number(result.rows[0]?.file_count ?? 0),
    };
  });
}
