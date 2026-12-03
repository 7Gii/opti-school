import { randomUUID } from 'node:crypto';

import { logger } from '../../common/logger.js';
import { storage } from '../../common/storage/storage.js';
import { env } from '../../config/env.js';

export const CHECK_STEPS = ['CONFIGURATION', 'BUCKET_ACCESS', 'WRITE', 'READ'] as const;
export type CheckStep = (typeof CHECK_STEPS)[number];

export interface StorageCheck {
  driver: 'local' | 'gcs';
  ok: boolean;
  steps: { step: CheckStep; ok: boolean }[];
}

/**
 * Diagnosis of the storage in four steps (US-48), on a probe object written, read back and
 * removed under storage-check/. Stops at the first failure. Never reports the name of the
 * bucket nor the cause: the detail goes to the logs.
 */
export async function checkStorage(scope: string): Promise<StorageCheck> {
  const key = `${env().STORAGE_KEY_PREFIX}org/${scope}/storage-check/${randomUUID()}.txt`;
  const probe = Buffer.from(`storage-check ${new Date().toISOString()}`);
  const actions: Record<CheckStep, () => Promise<void>> = {
    CONFIGURATION: () => Promise.resolve(storage().ensureConfigured()),
    BUCKET_ACCESS: () => storage().checkAccess(),
    WRITE: () => storage().put(key, probe, 'text/plain'),
    READ: async () => {
      const content = await storage().get(key);
      if (!content.equals(probe)) throw new Error('Probe read back differs');
    },
  };
  const steps: StorageCheck['steps'] = [];
  let failed = false;
  for (const step of CHECK_STEPS) {
    if (failed) {
      steps.push({ step, ok: false });
      continue;
    }
    try {
      await actions[step]();
      steps.push({ step, ok: true });
    } catch (error) {
      logger.error({ err: error, step }, 'Storage check failed');
      steps.push({ step, ok: false });
      failed = true;
    }
  }
  await storage()
    .remove(key)
    .catch(() => undefined);
  return { driver: env().STORAGE_DRIVER, ok: !failed, steps };
}
