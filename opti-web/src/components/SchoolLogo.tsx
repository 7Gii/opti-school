import { type ReactNode } from 'react';

interface SchoolLogoProps {
  /** Signed link to the logo; null shows the children instead. */
  url: string | null;
  /** Empty when the name of the school stands next to the logo. */
  alt?: string;
  /** Size of the tile, and the text style of what stands in for a missing logo. */
  className?: string;
  children?: ReactNode;
}

/**
 * The logo of the school, the same wherever it shows: a round tile that the logo fills, with a
 * plain outline. No padding and no hard shadow: around a logo on a white ground they drew a dark
 * ring or a pale crescent in the dark mode.
 */
export function SchoolLogo({ url, alt = '', className = '', children }: SchoolLogoProps) {
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full border-[1.5px] border-border bg-surface ${className}`}
    >
      {url ? <img src={url} alt={alt} className="size-full object-contain" /> : children}
    </span>
  );
}
