import { Router } from 'express';
import { z } from 'zod';

import {
  requirePermission,
  requirePlatformUser,
  requireSchoolUser,
} from '../../common/auth/authenticate.js';
import { AppError } from '../../common/errors/app-error.js';
import { FILE_CLASSES } from '../../common/storage/keys.js';
import { LocalDriver, readLocalDownloadToken } from '../../common/storage/local.driver.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { tenantSchemaFor } from '../../db/schema-names.js';
import { withPublic } from '../../db/tenant.js';
import { listSchools } from '../schools/school.repository.js';
import {
  assertNotReserved,
  downloadLink,
  removeFile,
  storageUsage,
  uploadFile,
} from './file.service.js';
import { readMultipart } from './multipart.js';
import { checkStorage } from './storage-check.js';

const uploadFields = z.object({
  dataClass: z.enum(FILE_CLASSES),
  entity: z.string().regex(/^[a-z][a-z_]{1,59}$/),
  entityId: z.uuid(),
});

/** Files of the school (US-47, US-48), under /api/v1. */
export const filesRouter = Router();

// Emulation localStorageDriver: the API serves the file itself from its signed link. With the
// bucket (staging, production) the route does not exist: the browser goes to the signed URL.
if (emulationFor(env().APP_STAGE, env()).localStorageDriver) {
  filesRouter.get('/files/local-download', async (req, res) => {
    const download = readLocalDownloadToken(z.string().min(10).parse(req.query.token));
    const content = await new LocalDriver().get(download.key);
    res.setHeader('Content-Type', download.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(download.filename)}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    // The web app is served from a sibling host of the API: it shows the pictures in <img>.
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.send(content);
  });
}

filesRouter.post('/files', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const upload = await readMultipart(req);
  const fields = uploadFields.parse(upload.fields);
  if (!upload.file) throw new AppError('VALIDATION_FAILED', 400, 'A file is required');
  await assertNotReserved(req.school, { entity: fields.entity });
  const attachment = await uploadFile(
    req.school,
    req.actor,
    { ...fields, originalName: upload.file.name, content: upload.file.content },
    req.correlationId,
  );
  res.status(201).json(attachment);
});

filesRouter.get(
  '/files/usage',
  requireSchoolUser,
  requirePermission('SCHOOL_SETTINGS_MANAGE'),
  async (req, res) => {
    if (!req.school) throw new AppError('UNAUTHENTICATED', 401);
    res.json(await storageUsage(req.school));
  },
);

filesRouter.get('/files/:attachmentId/download-url', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const attachmentId = z.uuid().parse(req.params.attachmentId);
  res.json(await downloadLink(req.school, req.actor, attachmentId, req.correlationId));
});

filesRouter.delete('/files/:attachmentId', requireSchoolUser, async (req, res) => {
  if (!req.school || !req.actor) throw new AppError('UNAUTHENTICATED', 401);
  const attachmentId = z.uuid().parse(req.params.attachmentId);
  await assertNotReserved(req.school, { attachmentId });
  await removeFile(req.school, req.actor, attachmentId, req.correlationId);
  res.status(204).end();
});

/** Atlas: state of the storage in four steps and consumption of each school (US-48). */
filesRouter.get('/atlas/storage', requirePlatformUser, async (_req, res) => {
  const check = await checkStorage('_platform');
  const schools = await withPublic((db) => listSchools(db));
  const usage = [];
  for (const school of schools.filter((item) => item.status !== 'PROVISIONING'))
    usage.push({
      schoolId: school.school_id,
      code: school.code,
      name: school.name,
      ...(await storageUsage({ schema: tenantSchemaFor(school.code) })),
    });
  res.json({ check, schools: usage });
});
