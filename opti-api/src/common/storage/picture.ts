import sharp from 'sharp';

import { AppError } from '../errors/app-error.js';
import { logger } from '../logger.js';

/** Formats a picture may arrive in; it is always stored as PNG or JPEG. */
export type PictureFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'avif';

const startsWith = (buffer: Buffer, bytes: number[], offset = 0): boolean =>
  bytes.every((byte, index) => buffer[offset + index] === byte);

/**
 * Format of a picture read from its signature, never from its name: a WEBP saved as ".png" by a
 * browser is still a WEBP. HEIC (not read by sharp), SVG and anything else are null.
 */
export function detectPictureFormat(buffer: Buffer): PictureFormat | null {
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpeg';
  // RIFF....WEBP
  if (
    startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  )
    return 'webp';
  // GIF87a or GIF89a: the first frame is kept.
  if (startsWith(buffer, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  // ISO box "ftyp" with the brand avif (still) or avis (sequence); HEIC has other brands.
  if (
    startsWith(buffer, [0x66, 0x74, 0x79, 0x70], 4) &&
    (startsWith(buffer, [0x61, 0x76, 0x69, 0x66], 8) ||
      startsWith(buffer, [0x61, 0x76, 0x69, 0x73], 8))
  )
    return 'avif';
  return null;
}

export interface PictureOutput {
  /** Longest side in pixels; a smaller picture is never enlarged. */
  size: number;
  format: 'png' | 'jpeg';
  /** JPEG quality, 1 to 100. */
  quality?: number;
  /** Largest picture read, in pixels, against a decompression bomb. */
  maxPixels: number;
}

/**
 * Reduces a picture sent by a person (logo, student photo, gallery) to the size and the format it
 * is stored in (decision of 05/12/2026: PNG, JPEG, WEBP, GIF or AVIF accepted, stored as PNG or JPEG
 * only, so the stored files stay within USR section 9). The metadata of the camera (place,
 * device) are not kept. A refusal says why: a format not accepted, or a picture that cannot be
 * read.
 */
export async function reducePicture(content: Buffer, output: PictureOutput): Promise<Buffer> {
  const format = detectPictureFormat(content);
  if (!format)
    throw new AppError('PICTURE_TYPE_REFUSED', 415, 'Only PNG, JPEG, WEBP, GIF and AVIF pictures');
  try {
    const picture = sharp(content, { limitInputPixels: output.maxPixels })
      .rotate()
      .resize(output.size, output.size, { fit: 'inside', withoutEnlargement: true });
    return output.format === 'png'
      ? await picture.png().toBuffer()
      : await picture
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: output.quality ?? 85 })
          .toBuffer();
  } catch (error) {
    // The reason of the decoder (damaged file, too many pixels) goes to the log only; the
    // content of the picture never does.
    logger.warn({ err: error, format, sizeBytes: content.length }, 'Picture not readable');
    throw new AppError('PICTURE_UNREADABLE', 415, 'The picture could not be read');
  }
}
