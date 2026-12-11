import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { adminFetch, adminPost } from './api';
import { dateTime } from './fmt';

const POLL_MS = 60000;
const LINKS = { new_order: '/admin/orders', cancellation_request: '/admin/cancellations', uncertain_submission: '/admin/uncertain', supplier_status: '/admin/orders' };

// Lightweight polling (paused while the tab is hidden). Read state is stored server-side per admin.
export default function NotificationBell() {
  const [state, setState] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  const load = useCallback(() => {
    if (document.hidden) return;
    adminFetch('/notifications').then((d) => setState({ items: d.notifications, unread: d.unread })).catch(() => {});
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, POLL_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const markAll = () => adminPost('/notifications/read', { all: true }).then(load).catch(() => {});
  const markOne = (id) => adminPost('/notifications/read', { ids: [id] }).then(load).catch(() => {});

  return (
    <div className="relative" ref={box}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label={`Notifications, ${state.unread} unread`} aria-expanded={open}
        className="relative rounded-full border border-forest/20 p-2 text-forest hover:bg-cream-deep">
        <Bell className="h-5 w-5" aria-hidden="true" />
        {state.unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-700 px-1 text-center text-[11px] font-bold leading-5 text-white">{state.unread > 99 ? '99+' : state.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(22rem,88vw)] rounded-2xl border border-forest/10 bg-white shadow-lift">
          <div className="flex items-center justify-between border-b border-forest/10 px-4 py-3">
            <strong className="text-sm">Notifications</strong>
            <button type="button" onClick={markAll} disabled={!state.unread} className="text-xs font-bold text-gold-ink disabled:opacity-40">Mark all read</button>
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {state.items.length === 0 && <li className="p-6 text-center text-sm text-forest/60">Nothing new.</li>}
            {state.items.map((n) => (
              <li key={n.id} className={`border-b border-forest/5 ${n.read ? '' : 'bg-gold/10'}`}>
                <Link to={LINKS[n.kind] || '/admin'} onClick={() => { setOpen(false); if (!n.read) markOne(n.id); }} className="block px-4 py-3 text-sm hover:bg-cream-deep">
                  <span className="font-bold">{n.title}</span>
                  <span className="block text-xs text-forest/70">{n.body}</span>
                  <span className="text-[11px] text-forest/50">{dateTime(n.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
