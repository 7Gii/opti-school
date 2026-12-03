import { useEffect } from 'react';

// Layers open at this moment: a dialog may open over another one (a confirmation over a sheet,
// a form over the photo viewer), and the page is given back only when the last one closes.
let locks = 0;
let release: (() => void) | null = null;

/**
 * Freezes the page behind a layer laid over it (dialog, viewer, drawer of the menu): the wheel
 * and the finger scroll the layer, never what lies under. The room of the scrollbar is kept, so
 * the page does not jump sideways when the layer opens.
 */
export function useScrollLock(isLocked = true): void {
  useEffect(() => {
    if (!isLocked) return undefined;
    if (locks === 0) {
      const root = document.documentElement;
      const { body } = document;
      const before = { overflow: root.style.overflow, paddingRight: body.style.paddingRight };
      const scrollbar = window.innerWidth - root.clientWidth;
      root.style.overflow = 'hidden';
      if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
      release = () => {
        root.style.overflow = before.overflow;
        body.style.paddingRight = before.paddingRight;
      };
    }
    locks += 1;
    return () => {
      locks -= 1;
      if (locks === 0) {
        release?.();
        release = null;
      }
    };
  }, [isLocked]);
}
