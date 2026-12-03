import { type Bucket, Storage } from '@google-cloud/storage';

import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';
import { type DownloadOptions, type StorageDriver } from './storage.js';

const PRECONDITION_FAILED = 412;

/** MANAGED_GCS_KEY_JSON holds the key as JSON or as base64 of that JSON. */
function credentials(raw: string): Record<string, unknown> {
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  return JSON.parse(text) as Record<string, unknown>;
}

/**
 * The private bucket of SST (USR section 9). Without MANAGED_GCS_KEY_JSON the service account
 * attached to the host is used. The name of the bucket never leaves this file.
 */
export class GcsDriver implements StorageDriver {
  private bucket: Bucket | undefined;

  private target(): Bucket {
    if (this.bucket) return this.bucket;
    this.ensureConfigured();
    const key = env().MANAGED_GCS_KEY_JSON;
    const client = new Storage(key ? { credentials: credentials(key) } : {});
    this.bucket = client.bucket(env().MANAGED_GCS_BUCKET ?? '');
    return this.bucket;
  }

  async put(objectKey: string, content: Buffer, contentType: string): Promise<void> {
    try {
      // ifGenerationMatch 0: the write succeeds only when the object does not exist yet.
      await this.target()
        .file(objectKey)
        .save(content, {
          contentType,
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
        });
    } catch (error) {
      if ((error as { code?: number }).code === PRECONDITION_FAILED)
        throw new AppError('FILE_EXISTS', 409, 'Object key already used');
      throw error;
    }
  }

  async get(objectKey: string): Promise<Buffer> {
    const [content] = await this.target().file(objectKey).download();
    return content;
  }

  async exists(objectKey: string): Promise<boolean> {
    const [found] = await this.target().file(objectKey).exists();
    return found;
  }

  async remove(objectKey: string): Promise<void> {
    await this.target().file(objectKey).delete({ ignoreNotFound: true });
  }

  async signedDownloadUrl(objectKey: string, options: DownloadOptions): Promise<string> {
    const [url] = await this.target()
      .file(objectKey)
      .getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + options.ttlSeconds * 1000,
        responseType: options.contentType,
        responseDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(options.filename)}`,
      });
    return url;
  }

  ensureConfigured(): void {
    if (!env().MANAGED_GCS_BUCKET) throw new Error('MANAGED_GCS_BUCKET is missing');
  }

  async checkAccess(): Promise<void> {
    await this.target().getFiles({ prefix: env().STORAGE_KEY_PREFIX, maxResults: 1 });
  }
}
