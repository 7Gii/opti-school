import { connect } from 'node:net';

import { AppError } from '../errors/app-error.js';
import { emulationFor } from '../../config/emulation.js';
import { env } from '../../config/env.js';
import { guarded } from './breaker.js';

export type ScanResult = 'CLEAN' | 'REJECTED' | 'SKIPPED';

const TIMEOUT_MS = 20_000;
const CHUNK = 64 * 1024;

/** One INSTREAM exchange with clamd: length-prefixed chunks, then a zero length. */
function instream(host: string, port: number, content: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const answer: Buffer[] = [];
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('clamd timed out')));
    socket.on('error', reject);
    socket.on('data', (chunk: Buffer) => answer.push(chunk));
    socket.on('end', () => resolve(Buffer.concat(answer).toString('utf8')));
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      for (let offset = 0; offset < content.length; offset += CHUNK) {
        const part = content.subarray(offset, offset + CHUNK);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(part.length);
        socket.write(size);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4));
    });
  });
}

/**
 * Scans a file with ClamAV before it can be served. Without CLAMAV_HOST outside production
 * (emulation antivirusOptional) the file is marked SKIPPED; production always has a host.
 */
export async function scanFile(content: Buffer): Promise<ScanResult> {
  const config = env();
  if (!config.CLAMAV_HOST) {
    if (emulationFor(config.APP_STAGE, config).antivirusOptional) return 'SKIPPED';
    throw new Error('CLAMAV_HOST is required');
  }
  const host = config.CLAMAV_HOST;
  const answer = await guarded('antivirus', TIMEOUT_MS, () =>
    instream(host, config.CLAMAV_PORT, content),
  );
  if (/\bOK\b/.test(answer) && !answer.includes('FOUND')) return 'CLEAN';
  if (answer.includes('FOUND')) return 'REJECTED';
  // Neither OK nor FOUND: clamd reported an error, the file is not served.
  throw new AppError('SERVICE_UNAVAILABLE', 503, 'Unexpected answer of clamd');
}
