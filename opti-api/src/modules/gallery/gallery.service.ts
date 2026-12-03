import { randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { record } from '../../common/audit/audit.js';
import { type Actor } from '../../common/auth/authorize.js';
import { type SchoolContext } from '../../common/auth/school-context.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { detectFileType } from '../../common/storage/file-type.js';
import { withTenant } from '../../db/tenant.js';
import { type DownloadLink, downloadLinks, removeFile, uploadFile } from '../files/file.service.js';
import { assertYearWritable } from '../structure/year.service.js';

/** Longest side of a photo of the gallery: enough for a screen, light for a phone. */
const PHOTO_SIZE = 1600;
const MAX_PIXELS = 50_000_000;
const ENTITY = 'gallery_photo';

// A photo may show children: identifiers and dates only in the audit log, never the caption.
const galleryAudit = (actor: Actor, correlationId: string) => ({
  actorId: actor.userId,
  actorKind: 'SCHOOL_USER' as const,
  dataClass: 'D2_PERSONAL' as const,
  correlationId,
});

export interface GalleryPhoto {
  galleryPhotoId: string;
  classId: string | null;
  className: string | null;
  caption: string | null;
  takenOn: string | null;
  publishedAt: string;
  publishedBy: string;
  /** Signed link of the picture; null while the antivirus has not cleared it. */
  photo: DownloadLink | null;
}

export interface PublishInput {
  schoolYearId: string;
  classId: string | null;
  caption: string | null;
  takenOn: string | null;
}

/**
 * Publishes a photo of the school (US-06), for the whole school or one class of the year. The
 * picture is turned upright, reduced to 1600 px and stored as JPEG without the metadata of
 * the camera (place, device).
 */
export async function publishPhoto(
  school: SchoolContext,
  actor: Actor,
  input: PublishInput,
  file: { name: string; content: Buffer },
  correlationId: string,
): Promise<{ galleryPhotoId: string }> {
  const type = detectFileType(file.content);
  if (!type || !type.contentType.startsWith('image/'))
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The photo must be a PNG or JPEG picture');
  await withTenant(school, async (db) => {
    await assertYearWritable(db, input.schoolYearId);
    if (input.classId) {
      const known = await db.query(
        'SELECT 1 FROM classes WHERE class_id = $1 AND school_year_id = $2',
        [input.classId, input.schoolYearId],
      );
      if (!known.rowCount) throw new AppError('CLASS_UNKNOWN', 400, 'Unknown class for this year');
    }
  });
  let reduced: Buffer;
  try {
    reduced = await sharp(file.content, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new AppError('FILE_TYPE_REFUSED', 415, 'The picture could not be read');
  }
  const galleryPhotoId = randomUUID();
  const attachment = await uploadFile(
    school,
    actor,
    {
      dataClass: 'content',
      entity: ENTITY,
      entityId: galleryPhotoId,
      originalName: 'photo.jpg',
      content: reduced,
    },
    correlationId,
  );
  try {
    await withTenant(school, async (db) => {
      await db.query(
        `INSERT INTO gallery_photos (gallery_photo_id, school_year_id, attachment_id, class_id,
                                     caption, taken_on, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
        [
          galleryPhotoId,
          input.schoolYearId,
          attachment.attachmentId,
          input.classId,
          input.caption?.trim() || null,
          input.takenOn,
          actor.userId,
        ],
      );
      await record(db, {
        ...galleryAudit(actor, correlationId),
        action: 'CREATE',
        entity: 'gallery_photos',
        entityId: galleryPhotoId,
        description: 'Photo published in the gallery',
        afterState: { classId: input.classId, schoolYearId: input.schoolYearId },
      });
    });
  } catch (error) {
    // The picture never stays in the bucket without its row.
    await removeFile(school, actor, attachment.attachmentId, correlationId);
    throw error;
  }
  return { galleryPhotoId };
}

/** Withdraws a photo with its reason: it leaves the gallery and the bucket; the row stays. */
export async function withdrawPhoto(
  school: SchoolContext,
  actor: Actor,
  galleryPhotoId: string,
  reason: string,
  correlationId: string,
): Promise<void> {
  const attachmentId = await withTenant(school, async (db) => {
    const updated = await db.query<{ attachment_id: string }>(
      `UPDATE gallery_photos SET is_active = FALSE, withdraw_reason = $2, updated_at = now(),
              updated_by = $3
        WHERE gallery_photo_id = $1 AND is_active RETURNING attachment_id`,
      [galleryPhotoId, reason.trim(), actor.userId],
    );
    const found = updated.rows[0]?.attachment_id;
    if (!found) throw notFound();
    await record(db, {
      ...galleryAudit(actor, correlationId),
      action: 'STATUS_CHANGE',
      entity: 'gallery_photos',
      entityId: galleryPhotoId,
      description: 'Photo withdrawn from the gallery',
      reason: reason.trim(),
      beforeState: { isActive: true },
      afterState: { isActive: false },
    });
    return found;
  });
  await removeFile(school, actor, attachmentId, correlationId);
}

export interface GalleryQuery {
  schoolYearId: string;
  /** A class, the photos of the whole school (SCHOOL), or all of them (none). */
  classId?: string;
  onlySchool?: boolean;
  page: number;
  pageSize: number;
}

/** Photos of the gallery of a year, the latest first, filtered by class (US-06). */
export async function listPhotos(
  school: SchoolContext,
  actor: Actor,
  query: GalleryQuery,
  correlationId: string,
): Promise<{ items: GalleryPhoto[]; total: number }> {
  const found = await withTenant(school, async (db) => {
    const filter = query.onlySchool
      ? 'AND p.class_id IS NULL'
      : query.classId
        ? 'AND p.class_id = $2'
        : '';
    const values: unknown[] = [
      query.schoolYearId,
      ...(query.classId && !query.onlySchool ? [query.classId] : []),
    ];
    const counted = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM gallery_photos p
        WHERE p.school_year_id = $1 AND p.is_active ${filter}`,
      values,
    );
    const rows = await db.query<{
      gallery_photo_id: string;
      attachment_id: string;
      class_id: string | null;
      class_name: string | null;
      caption: string | null;
      taken_on: string | null;
      created_at: Date;
      published_by: string;
    }>(
      `SELECT p.gallery_photo_id, p.attachment_id, p.class_id, c.name AS class_name, p.caption,
              to_char(p.taken_on, 'YYYY-MM-DD') AS taken_on, p.created_at,
              concat_ws(' ', u.first_name, u.last_name) AS published_by
         FROM gallery_photos p
         LEFT JOIN classes c ON c.class_id = p.class_id
         LEFT JOIN users u ON u.user_id = p.created_by
        WHERE p.school_year_id = $1 AND p.is_active ${filter}
        ORDER BY COALESCE(p.taken_on, p.created_at::date) DESC, p.created_at DESC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      values,
    );
    return { rows: rows.rows, total: counted.rows[0]?.total ?? 0 };
  });
  const links = await downloadLinks(
    school,
    actor,
    ENTITY,
    found.rows.map((row) => row.attachment_id),
    correlationId,
  );
  return {
    total: found.total,
    items: found.rows.map((row) => ({
      galleryPhotoId: row.gallery_photo_id,
      classId: row.class_id,
      className: row.class_name,
      caption: row.caption,
      takenOn: row.taken_on,
      publishedAt: row.created_at.toISOString(),
      publishedBy: row.published_by,
      photo: links.get(row.attachment_id) ?? null,
    })),
  };
}
