import { render, screen } from '@testing-library/react';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';

import { modulesPath, QrCode } from './QrCode';

/** Reads a drawn path back into its grid of dark modules. */
function grid(path: string, size: number): boolean[][] {
  const rows = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    const row = rows[Number(y)];
    for (let column = Number(x); column < Number(x) + Number(width); column += 1)
      if (row) row[column] = true;
  }
  return rows;
}

describe('QR code of the entrance', () => {
  it('draws each run of dark modules, a run ending on the last column included', () => {
    const rows = [
      [true, true, false, true],
      [false, false, false, false],
      [false, true, true, true],
    ];
    expect(modulesPath(rows)).toBe('M0 0h2v1h-2zM3 0h1v1h-1zM1 2h3v1h-3z');
  });

  it('draws exactly the modules of the code, black on white with its quiet zone', () => {
    const value = 'https://opti.example/clock/scan?t=29400000.signature';
    const code = encode(value, { ecc: 'M', border: 4 });
    render(<QrCode value={value} label="Code" />);
    const svg = screen.getByRole('img', { name: 'Code' });
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${code.size} ${code.size}`);
    expect(grid(svg.querySelector('path')?.getAttribute('d') ?? '', code.size)).toEqual(code.data);
    // The four modules of the quiet zone stay light all around.
    expect(code.data[3]?.every((isDark) => !isDark)).toBe(true);
  });
});
