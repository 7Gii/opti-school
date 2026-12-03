/**
 * A pencil drawn with the tokens of the theme around it: eraser, ferrule, pastel body, wood
 * and ink lead. Decoration only (aria-hidden); the theme name is always written next to it.
 */
export function Pencil({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`flex h-3.5 items-stretch ${className}`}>
      <span className="w-3 rounded-l-full bg-margin" />
      <span className="w-1.5 bg-input-border" />
      <span className="flex-1 bg-pastel" />
      {/* Wood then lead, one triangle: the gradient changes colour near the point. */}
      <span className="w-4 [background:linear-gradient(to_right,var(--border)_0_58%,var(--primary)_58%)] [clip-path:polygon(0_0,100%_50%,0_100%)]" />
    </span>
  );
}
