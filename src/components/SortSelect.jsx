import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { SORTS } from '../utils/sorts';

/** Accessible custom listbox for choosing the sort order. */
export default function SortSelect({ value, onChange }) {
  const keys = Object.keys(SORTS);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const openList = () => { setActive(keys.indexOf(value)); setOpen(true); };
  const pick = (key) => { onChange(key); setOpen(false); };

  const onKeyDown = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(keys.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(keys.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(keys[active]); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-label={`Sort by: ${SORTS[value].label}`}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className="flex h-10 items-center gap-2 rounded-full border border-forest/20 bg-white pl-4 pr-3 text-sm transition hover:border-gold focus-visible:border-gold"
      >
        <span className="text-forest/65">Sort:</span>
        <span className="font-semibold">{SORTS[value].label}</span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Sort by" className="modal-enter absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-2xl border border-forest/10 bg-white p-1.5 shadow-lift">
          {keys.map((key, i) => (
            <li
              key={key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={key === value}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(key)}
              className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-sm ${i === active ? 'bg-cream-deep' : ''} ${key === value ? 'font-bold' : 'font-medium'}`}
            >
              {SORTS[key].label}
              {key === value && <Check className="h-4 w-4 text-gold-ink" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
