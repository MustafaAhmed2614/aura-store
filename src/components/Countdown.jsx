import { useEffect, useState } from 'react';
import { serverNow } from '../utils/sale';

const pad = (n) => String(n).padStart(2, '0');

function formatRemaining(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

/** Ticks against the server's clock. Renders nothing for open-ended sales; calls onEnd once at zero. */
export default function Countdown({ endsAt, label = 'Ends in', className = '', onEnd }) {
  const end = endsAt ? Date.parse(endsAt) : NaN;
  const [left, setLeft] = useState(() => end - serverNow());
  useEffect(() => {
    if (!Number.isFinite(end)) return undefined;
    let fired = false;
    const tick = () => {
      const ms = end - serverNow();
      setLeft(ms);
      if (ms <= 0 && !fired) { fired = true; onEnd?.(); }
    };
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => { clearInterval(id); clearTimeout(first); };
  }, [end, onEnd]);
  if (!Number.isFinite(end) || left <= 0) return null;
  return (
    <span className={`tabular-nums ${className}`} role="timer" aria-label={`${label} ${formatRemaining(left)}`}>
      {label} <strong>{formatRemaining(left)}</strong>
    </span>
  );
}
