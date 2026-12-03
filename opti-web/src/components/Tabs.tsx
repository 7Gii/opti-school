import { type KeyboardEvent, type ReactNode } from 'react';

interface TabsProps<T extends string> {
  /** Names the group of tabs for a screen reader. */
  label: string;
  /** Prefix of the ids that tie each tab to its panel. */
  id: string;
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/**
 * Tabs inside a screen or a dialog, when a form is too long to be read in one go: pills, the
 * arrows move from one to the next. The tabs of a module that change the address are those of
 * PageHeader.
 */
export function Tabs<T extends string>({ label, id, tabs, value, onChange }: TabsProps<T>) {
  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = tabs.findIndex((tab) => tab.value === value);
    const target =
      event.key === 'ArrowRight'
        ? tabs[(index + 1) % tabs.length]
        : event.key === 'ArrowLeft'
          ? tabs[(index - 1 + tabs.length) % tabs.length]
          : event.key === 'Home'
            ? tabs[0]
            : event.key === 'End'
              ? tabs.at(-1)
              : undefined;
    if (!target) return;
    event.preventDefault();
    onChange(target.value);
    document.getElementById(`${id}-tab-${target.value}`)?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={move} className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          id={`${id}-tab-${tab.value}`}
          aria-selected={tab.value === value}
          aria-controls={`${id}-panel-${tab.value}`}
          tabIndex={tab.value === value ? 0 : -1}
          onClick={() => onChange(tab.value)}
          className={`rounded-full border-[1.5px] px-3.5 py-1.5 text-sm ${tab.value === value ? 'border-pastel-fg bg-pastel font-semibold text-pastel-fg' : 'border-input-border bg-surface hover:bg-surface-2'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Panel of one tab. A panel that is not shown stays in the page, hidden: the fields of a form
 * keep what was typed in them, and are still checked when the form is sent.
 */
export function TabPanel({
  id,
  value,
  active,
  className,
  children,
}: {
  id: string;
  value: string;
  active: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${id}-panel-${value}`}
      aria-labelledby={`${id}-tab-${value}`}
      hidden={value !== active}
      className={value === active ? className : undefined}
    >
      {children}
    </div>
  );
}
