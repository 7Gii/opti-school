import { type ComponentType, type ReactNode } from 'react';
import { Link } from 'react-router';

interface RowActionProps {
  /** Icon of the registry (src/icons.ts); the same action wears the same icon in every list. */
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  /** What the action does and on what ("Withdraw CP A"): its name for a reader and its tooltip. */
  label: string;
  /** A click that acts in place; or `to` for a screen of the app, `href` for an outside link. */
  onClick?: () => void;
  to?: string;
  href?: string;
  /** Opens an outside link in a new tab. */
  newTab?: boolean;
  /** Danger for an action that withdraws, cancels or reverses. */
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** Tooltip in place of the label, to say why the action is not available for now. */
  hint?: string;
}

/**
 * One action of a row, as an icon button (Gii, 30/11/2026): every list puts its actions in a
 * last column named "Actions", icons only, each with its label as name and tooltip.
 */
export function RowAction({
  icon: Icon,
  label,
  onClick,
  to,
  href,
  newTab = false,
  tone = 'default',
  disabled = false,
  hint,
}: RowActionProps) {
  const className = `inline-grid size-8 place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${
    tone === 'danger'
      ? 'text-danger hover:bg-danger-soft'
      : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
  }`;
  const icon = <Icon className="size-4" aria-hidden />;
  if (to)
    return (
      <Link to={to} className={className} aria-label={label} title={label}>
        {icon}
      </Link>
    );
  if (href)
    return (
      <a
        href={href}
        className={className}
        aria-label={label}
        title={label}
        {...(newTab ? { target: '_blank', rel: 'noreferrer' } : {})}
      >
        {icon}
      </a>
    );
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={hint ?? label}
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
    </button>
  );
}

/** The actions of one row, side by side at the right of the "Actions" column. */
export function RowActions({ children }: { children: ReactNode }) {
  return <span className="flex items-center justify-end gap-0.5">{children}</span>;
}
