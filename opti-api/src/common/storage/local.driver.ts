import { createHmac, timingSafeEqual } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';
import { type DownloadOptions, type StorageDriver } from './storage.js';

// The links of the local driver are signed with a key of the process derived from JWT_SECRET;
// without one (development) the links end with the process.
let signingKey: string | undefined;
function key(): string {
  signingKey ??= env().JWT_SECRET ?? crypto.randomUUID();
  return signingKey;
}

const sign = (payload: string): string =>
  createHmac('sha256', key()).update(`local-download:${payload}`).digest('base64url');

export interface LocalDownload {
  key: string;
  filename: string;
  contentType: string;
}

/** Checks the token of a local download link: its signature, then its expiry. */
export function readLocalDownloadToken(token: string): LocalDownload {
  const [payload, signature] = token.split('.');
  const expected = Buffer.from(sign(payload ?? ''));
  const actual = Buffer.from(signature ?? '');
  if (!payload || expected.length !== actual.length || !timingSafeEqual(expected, actual))
    throw new AppError('LINK_INVALID', 403);
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LocalDownload & {
    exp: number;
  };
  if (data.exp < Date.now()) throw new AppError('LINK_INVALID', 403);
  return { key: data.key, filename: data.filename, contentType: data.contentType };
}

/**
 * Development driver: the files live under STORAGE_LOCAL_DIR and the API serves them itself
 * from a signed link. An emulation (localStorageDriver), refused in production.
 */
export class LocalDriver implements StorageDriver {
  private readonly root = resolve(env().STORAGE_LOCAL_DIR);

  private pathOf(objectKey: string): string {
    const path = resolve(this.root, objectKey);
    if (!path.startsWith(this.root + sep)) throw new Error('Object key outside the storage folder');
    return path;
  }

  async put(objectKey: string, content: Buffer): Promise<void> {
    const path = this.pathOf(objectKey);
    await mkdir(dirname(path), { recursive: true });
    try {
      // wx: fails when the file exists, so a key is never written twice.
      await writeFile(path, content, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST')
        throw new AppError('FILE_EXISTS', 409, 'Object key already used');
      throw error;
    }
  }

  get(objectKey: string): Promise<Buffer> {
    return readFile(this.pathOf(objectKey));
  }

  async exists(objectKey: string): Promise<boolean> {
    try {
      await access(this.pathOf(objectKey));
      return true;
    } catch {
      return false;
    }
  }

  async remove(objectKey: string): Promise<void> {
    await rm(this.pathOf(objectKey), { force: true });
  }

  signedDownloadUrl(objectKey: string, options: DownloadOptions): Promise<string> {
    const payload = Buffer.from(
      JSON.stringify({
        key: objectKey,
        filename: options.filename,
        contentType: options.contentType,
        exp: Date.now() + options.ttlSeconds * 1000,
      }),
    ).toString('base64url');
    return Promise.resolve(
      `${env().API_PUBLIC_URL}/api/v1/files/local-download?token=${payload}.${sign(payload)}`,
    );
  }

  ensureConfigured(): void {
    if (!env().STORAGE_LOCAL_DIR) throw new Error('STORAGE_LOCAL_DIR is missing');
  }

  async checkAccess(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }
}
