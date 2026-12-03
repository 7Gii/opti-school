import { describe, expect, it } from 'vitest';

import { detectFileType } from './file-type.js';

const zip = (entry: string): Buffer =>
  Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from(`[Content_Types].xml ${entry}`),
  ]);

describe('detectFileType', () => {
  it('reads the signature of the accepted types', () => {
    expect(detectFileType(Buffer.from('%PDF-1.7 ...'))?.extension).toBe('pdf');
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.extension).toBe('jpg');
    expect(
      detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.extension,
    ).toBe('png');
    expect(detectFileType(zip('word/document.xml'))?.extension).toBe('docx');
    expect(detectFileType(zip('xl/workbook.xml'))?.extension).toBe('xlsx');
  });

  it('refuses everything else, whatever the name says', () => {
    expect(detectFileType(Buffer.from('MZ this is a program'))).toBeNull();
    expect(detectFileType(Buffer.from('<html><script>'))).toBeNull();
    expect(detectFileType(zip('anything/else.xml'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });
});
