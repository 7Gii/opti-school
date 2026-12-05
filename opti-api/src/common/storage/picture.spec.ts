import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { detectPictureFormat, reducePicture } from './picture.js';

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#ffffff' } });
const OUTPUT = { size: 256, format: 'png' as const, maxPixels: 40_000_000 };

describe('pictures sent by a person (05/12/2026)', () => {
  it('reads the format from the signature, never from the name', async () => {
    expect(detectPictureFormat(await blank(4, 4).png().toBuffer())).toBe('png');
    expect(detectPictureFormat(await blank(4, 4).jpeg().toBuffer())).toBe('jpeg');
    expect(detectPictureFormat(await blank(4, 4).webp().toBuffer())).toBe('webp');
    expect(detectPictureFormat(await blank(4, 4).gif().toBuffer())).toBe('gif');
    expect(
      detectPictureFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBeNull();
    expect(detectPictureFormat(Buffer.from('%PDF-1.7'))).toBeNull();
  });

  it('turns a WEBP into a PNG of 256 px at most', async () => {
    const reduced = await reducePicture(await blank(1200, 600).webp().toBuffer(), OUTPUT);
    const meta = await sharp(reduced).metadata();
    expect(meta).toMatchObject({ format: 'png', width: 256, height: 128 });
  });

  it('says whether the format is refused or the picture unreadable', async () => {
    await expect(reducePicture(Buffer.from('<svg/>'), OUTPUT)).rejects.toMatchObject({
      code: 'PICTURE_TYPE_REFUSED',
    });
    const broken = Buffer.concat([await blank(4, 4).png().toBuffer()]).subarray(0, 40);
    await expect(reducePicture(broken, OUTPUT)).rejects.toMatchObject({
      code: 'PICTURE_UNREADABLE',
    });
  });
});
