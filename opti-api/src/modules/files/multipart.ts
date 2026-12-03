import busboy from 'busboy';
import { type Request } from 'express';

import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

export interface MultipartUpload {
  fields: Record<string, string>;
  file: { name: string; content: Buffer } | null;
}

/**
 * Reads one file and its text fields from a multipart request, in memory: the size is capped by
 * FILE_MAX_SIZE_MB while the bytes arrive, so a larger file is refused before it is whole.
 */
export function readMultipart(req: Request): Promise<MultipartUpload> {
  return new Promise((resolve, reject) => {
    if (!req.is('multipart/form-data')) {
      reject(new AppError('VALIDATION_FAILED', 400, 'multipart/form-data expected'));
      return;
    }
    const parser = busboy({
      headers: req.headers,
      limits: { files: 1, fileSize: env().FILE_MAX_SIZE_MB * 1024 * 1024, fields: 10 },
    });
    const upload: MultipartUpload = { fields: {}, file: null };
    let failure: AppError | null = null;

    parser.on('field', (name, value) => {
      upload.fields[name] = value;
    });
    parser.on('file', (_field, stream, info) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => {
        failure = new AppError('FILE_TOO_LARGE', 413);
      });
      stream.on('end', () => {
        upload.file = { name: info.filename ?? 'file', content: Buffer.concat(chunks) };
      });
    });
    parser.on('filesLimit', () => {
      failure = new AppError('VALIDATION_FAILED', 400, 'One file per request');
    });
    parser.on('error', () => reject(new AppError('VALIDATION_FAILED', 400, 'Unreadable upload')));
    parser.on('close', () => {
      if (failure) reject(failure);
      else resolve(upload);
    });
    req.pipe(parser);
  });
}
