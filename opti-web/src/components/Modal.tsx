import { type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { CloseIcon } from '../icons';
import { useScrollLock } from '../lib/use-scroll-lock';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** A wide sheet holds a form laid out in rows, such as a list of periods with their dates. */
  isWide?: boolean;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A sheet laid over the page: titled dialog, closed by Escape, the cross or the backdrop. The
 * focus enters it, stays in it, and goes back where it was. The page behind does not scroll: a
 * sheet taller than the screen scrolls inside its own layer.
 */
export function Modal({ title, onClose, children, isWide = false }: ModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useScrollLock();

  useEffect(() => {
    const previous = document.activeElement;
    const panel = panelRef.current;
    const fields = panel?.querySelectorAll<HTMLElement>('input, select, textarea');
    (fields?.[0] ?? panel)?.focus();
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain p-4">
      <div className="fixed inset-0 bg-fg/40" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`card relative flex w-full flex-col gap-4 p-5 shadow-[4px_4px_0_var(--fg)] ${isWide ? 'max-w-2xl' : 'max-w-lg'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-xl font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
            className="rounded-full p-1.5 text-fg-muted hover:bg-surface-2"
          >
            <CloseIcon className="size-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
