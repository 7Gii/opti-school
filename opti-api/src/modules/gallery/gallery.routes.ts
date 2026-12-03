import { Router } from 'express';
import { z } from 'zod';

import { requirePermission, requireSchoolUser } from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { readMultipart } from '../files/multipart.js';
import { listPhotos, publishPhoto, withdrawPhoto } from './gallery.service.js';

const listQuery = z.object({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  scope: z.enum(['ALL', 'SCHOOL']).default('ALL'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
});
const publishFields = z.object({
  yearId: z.uuid(),
  classId: z.uuid().optional(),
  caption: z.string().trim().max(200).optional(),
  takenOn: z.iso.date().optional(),
});

/** Gallery of the school (US-06), under /api/v1. */
export const galleryRouter = Router();

galleryRouter.get(
  '/gallery/photos',
  requireSchoolUser,
  requirePermission('GALLERY_READ'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const query = listQuery.parse(req.query);
    res.json(
      await listPhotos(
        req.school,
        req.actor,
        {
          schoolYearId: query.yearId,
          classId: query.classId,
          onlySchool: query.scope === 'SCHOOL',
          page: query.page,
          pageSize: query.pageSize,
        },
        req.correlationId,
      ),
    );
  },
);

galleryRouter.post(
  '/gallery/photos',
  requireSchoolUser,
  requirePermission('GALLERY_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const upload = await readMultipart(req);
    if (!upload.file) throw new AppError('VALIDATION_FAILED', 400, 'A file is required');
    const fields = publishFields.parse(upload.fields);
    res.status(201).json(
      await publishPhoto(
        req.school,
        req.actor,
        {
          schoolYearId: fields.yearId,
          classId: fields.classId ?? null,
          caption: fields.caption ?? null,
          takenOn: fields.takenOn ?? null,
        },
        upload.file,
        req.correlationId,
      ),
    );
  },
);

galleryRouter.post(
  '/gallery/photos/:galleryPhotoId/withdraw',
  requireSchoolUser,
  requirePermission('GALLERY_MANAGE'),
  async (req, res) => {
    if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(req.body);
    await withdrawPhoto(
      req.school,
      req.actor,
      z.uuid().parse(req.params.galleryPhotoId),
      reason,
      req.correlationId,
    );
    res.status(204).end();
  },
);
