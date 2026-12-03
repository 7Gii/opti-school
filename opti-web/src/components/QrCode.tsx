import { useMemo } from 'react';
import { encode } from 'uqr';

/** One SVG path for the dark modules, a run of a row at a time: light to draw, crisp at any size. */
export function modulesPath(rows: boolean[][]): string {
  const parts: string[] = [];
  rows.forEach((row, y) => {
    let start = -1;
    row.forEach((isDark, x) => {
      if (isDark && start < 0) start = x;
      if (start >= 0 && (!isDark || x === row.length - 1)) {
        const end = isDark ? x + 1 : x;
        parts.push(`M${start} ${y}h${end - start}v1h${start - end}z`);
        start = -1;
      }
    });
  });
  return parts.join('');
}

/**
 * A QR code drawn by the application, nothing sent to a third party. It stays black on white in
 * every theme and mode, as the school logo keeps its neutral tile: phone cameras read that
 * contrast best. The quiet zone of four modules is part of the drawing.
 */
export function QrCode({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const { size, path } = useMemo(() => {
    const code = encode(value, { ecc: 'M', border: 4 });
    return { size: code.size, path: modulesPath(code.data) };
  }, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
