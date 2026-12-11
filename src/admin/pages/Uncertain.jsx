import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../hooks/useStore';
import { useAdminData } from '../useAdminData';
import { Badge, Confirm, Field, LoadState, Panel } from '../ui';
import { btnGhost, input, money, dateTime, label } from '../fmt';
import { useAdminAction } from '../actions';

function Reconcile({ order, onDone }) {
  const [hhcId, setHhcId] = useState('');
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);
  const { toast } = useToast();
  const { busy, run } = useAdminAction(onDone);
  const lookup = async () => setFound(await run(`/orders/${order.id}/reconcile-candidates`, {}, 'Lookup complete.'));
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link to={`/admin/orders/${order.id}`} className="font-bold underline">{order.request_id}</Link>
          <p className="text-sm">{order.customer_name} · {order.customer_phone} · {money(order.total_amount)}</p>
          <p className="text-xs text-forest/60">Created {dateTime(order.created_at)}</p>
        </div>
        <Badge tone="red">{label(order.submission_status)}</Badge>
      </div>
      <p className="mt-3 rounded-xl bg-gold/15 p-3 text-xs leading-5">This order is never resubmitted automatically. Check the HHC dashboard first. Only link a supplier order you have verified there. The server re-checks that the id exists at HHC, is unused, and matches the phone and total.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btnGhost} disabled={busy || order.submission_status !== 'submission_unknown'} onClick={lookup}>Find possible matches (read-only)</button>
      </div>
      {found && (
        <p className="mt-2 text-sm">{found.candidates.length ? `Possible leads (not proof): ${found.candidates.map((c) => `#${c.hhc_order_id}`).join(', ')}` : 'No matching supplier order found in the latest pages.'}</p>
      )}
      {order.submission_status === 'submission_unknown' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field label="Verified HHC order ID"><input className={input} inputMode="numeric" value={hhcId} onChange={(e) => setHhcId(e.target.value.replace(/\D/g, ''))} /></Field>
          <button type="button" className={`${btnGhost} self-end`} disabled={!hhcId} onClick={() => setOpen(true)}>Link supplier order…</button>
        </div>
      )}
      {open && (
        <Confirm title="Link verified supplier order" confirmLabel="Link order" danger busy={busy} disabled={typed !== order.request_id}
          message={`Link HHC order #${hhcId} to this Bazaar Retail order. No order is created or resubmitted. This is recorded in the audit log.`}
          onClose={() => setOpen(false)}
          onConfirm={async () => { const r = await run(`/orders/${order.id}/reconcile`, { hhc_order_id: hhcId, confirm: true, confirm_request_id: typed }, 'Supplier order linked.'); if (r) setOpen(false); else toast('Not linked.', { type: 'error' }); }}>
          <div className="mt-3"><Field label={`Type ${order.request_id} to confirm`}><input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} /></Field></div>
        </Confirm>
      )}
    </Panel>
  );
}

export default function Uncertain() {
  const { data, error, loading, reload } = useAdminData('/uncertain');
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Uncertain submissions</h1>
      <p className="text-sm text-forest/70">Orders where the supplier outcome could not be confirmed. They stay here until an admin verifies and links the real HHC order.</p>
      <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.orders.length ? 'No uncertain submissions.' : null}>
        {data && data.orders.map((o) => <Reconcile key={o.id} order={o} onDone={reload} />)}
      </LoadState>
    </div>
  );
}
