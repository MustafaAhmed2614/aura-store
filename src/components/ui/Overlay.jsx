import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const SIDE = {
  right: { wrap: 'justify-end', panel: 'drawer-right h-full w-full max-w-md' },
  left: { wrap: 'justify-start', panel: 'drawer-left h-full w-[88%] max-w-sm' },
  center: { wrap: 'items-center justify-center p-3 sm:p-6', panel: 'modal-enter max-h-[92dvh] w-full' },
};

/** Accessible modal / drawer: portal, Esc to close, focus trap, scroll lock. */
export default function Overlay({ onClose, label, side = 'center', maxWidth = 'max-w-xl', children, panelClassName = '' }) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);

  useEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    const items = () => [...panel.querySelectorAll(FOCUSABLE)];
    (items()[0] || panel).focus();

    const onKey = (event) => {
      if (event.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const list = items();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous && previous.focus) previous.focus();
    };
  }, []);

  const cfg = SIDE[side];

  return createPortal(
    <div
      className={`backdrop-enter fixed inset-0 z-[60] flex bg-forest-deep/70 ${cfg.wrap}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`${cfg.panel} ${side === 'center' ? maxWidth : ''} bg-cream shadow-2xl outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
