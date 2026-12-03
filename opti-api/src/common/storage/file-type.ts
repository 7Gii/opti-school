export interface FileType {
  contentType: string;
  extension: 'pdf' | 'jpg' | 'png' | 'docx' | 'xlsx';
}

const startsWith = (buffer: Buffer, bytes: number[]): boolean =>
  bytes.every((byte, index) => buffer[index] === byte);

/**
 * Real type of a file, read from its signature and never from its name or declared type
 * (USR section 9). Only PDF, JPEG, PNG, DOCX and XLSX are accepted; anything else is null.
 */
export function detectFileType(buffer: Buffer): FileType | null {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]))
    return { contentType: 'application/pdf', extension: 'pdf' };
  if (startsWith(buffer, [0xff, 0xd8, 0xff]))
    return { contentType: 'image/jpeg', extension: 'jpg' };
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { contentType: 'image/png', extension: 'png' };
  // Office documents are ZIP archives: the entry names tell a Word file from an Excel one.
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) && buffer.includes('[Content_Types].xml')) {
    if (buffer.includes('word/document.xml'))
      return {
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        extension: 'docx',
      };
    if (buffer.includes('xl/workbook.xml'))
      return {
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: 'xlsx',
      };
  }
  return null;
}
