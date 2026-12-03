import { useState } from 'react';

/**
 * Flag of a country, from its ISO 3166-1 alpha-2 code. The drawings are static files
 * (public/flags): a flag keeps its own colours in every theme, like the logo of a school. It is
 * decorative, the name of the country is always written beside it; a country without a drawing
 * shows nothing.
 */
export function CountryFlag({ code, className = '' }: { code: string; className?: string }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (missing === code) return null;
  return (
    <img
      src={`/flags/${code.toLowerCase()}.svg`}
      alt=""
      width={30}
      height={20}
      onError={() => setMissing(code)}
      className={`h-4 w-6 shrink-0 rounded-[3px] border border-border object-cover ${className}`}
    />
  );
}
