import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { guarded } from './breaker.js';
import { GcsDriver } from './gcs.driver.js';
import { LocalDriver } from './local.driver.js';

export interface DownloadOptions {
  filename: string;
  contentType: string;
  ttlSeconds: number;
}

/** Contract of a storage driver, the one of SST (USR section 9). */
export interface StorageDriver {
  /** Writes once: a key that exists is never replaced. */
  put(key: string, content: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Link the browser downloads with, valid ttlSeconds, never the bucket itself. */
  signedDownloadUrl(key: string, options: DownloadOptions): Promise<string>;
  /** Throws when the driver lacks what it needs to work. */
  ensureConfigured(): void;
  /** Reaches the bucket (or the folder) without writing. */
  checkAccess(): Promise<void>;
}

const TIMEOUT_MS = 10_000;
let driver: StorageDriver | undefined;

function create(): StorageDriver {
  const config = env();
  if (config.STORAGE_DRIVER === 'gcs') return new GcsDriver();
  if (!emulationFor(config.APP_STAGE, config).localStorageDriver)
    throw new Error('The local storage driver is refused in production');
  return new LocalDriver();
}

/** Driver of the process, every call behind the circuit breaker. */
export function storage(): StorageDriver {
  if (driver) return driver;
  const raw = create();
  const call = <T>(fn: () => Promise<T>): Promise<T> => guarded('storage', TIMEOUT_MS, fn);
  driver = {
    put: (key, content, contentType) => call(() => raw.put(key, content, contentType)),
    get: (key) => call(() => raw.get(key)),
    exists: (key) => call(() => raw.exists(key)),
    remove: (key) => call(() => raw.remove(key)),
    signedDownloadUrl: (key, options) => call(() => raw.signedDownloadUrl(key, options)),
    ensureConfigured: () => raw.ensureConfigured(),
    checkAccess: () => call(() => raw.checkAccess()),
  };
  return driver;
}
