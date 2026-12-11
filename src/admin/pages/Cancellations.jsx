import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useToast } from '../../hooks/useStore';
import { useAdminData } from '../useAdminData';
import { Badge, Confirm, Field, LoadState, Panel } from '../ui';
import { btnGhost, btnPrimary, groupTone, input, money, dateTime, label } from '../fmt';
import { copyText, useAdminAction } from '../actions';

function Card({ o, dashboard, onDone }) {
  const { toast } = useToast();
  const { busy, run } = useAdminAction(onDone);
  const [note, setNote] = useState(o.cancellation_admin_note || '');
  const [reject, setReject] = useState(false);
  const pending = o.cancellation_status === 'requested';
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link to={`/admin/orders/${o.id}`} className="font-bold underline">HHC #{o.hhc_order_id || '—'}</Link>
          <p className="text-sm">{o.customer_name} · {o.customer_phone} · {money(o.total_amount)}</p>
          <p className="text-xs text-forest/60">Requested {dateTime(o.cancellation_requested_at)}</p>
        </div>
        <div className="flex gap-2"><Badge tone={groupTone[o.group]}>{label(o.fulfillment_status || 'pending')}</Badge><Badge tone={pending ? 'gold' : o.cancellation_status === 'completed' ? 'green' : 'gray'}>{o.cancellation_status}</Badge></div>
      </div>
      <p className="mt-3 rounded-xl bg-cream-deep p-3 text-sm"><span className="text-xs font-bold uppercase text-forest/60">Customer reason</span><br />{o.cancellation_reason}</p>
      <ul className="mt-2 list-inside list-disc text-xs text-forest/70">{o.items.map((it) => <li key={it.product_id}>{it.name || `Product #${it.product_id}`} × {it.quantity}</li>)}</ul>
      {pending && (
        <>
          <p className="mt-3 text-xs leading-5 text-forest/70">Cancel this order manually in the HHC dashboard, then press <strong>Refresh supplier status</strong>. It is marked cancelled only when HHC itself reports it.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {o.hhc_order_id && <button type="button" className={btnGhost} onClick={() => copyText(o.hhc_order_id, toast)}><Copy className="h-4 w-4" />Copy HHC order ID</button>}
            {dashboard && <a className={btnGhost} href={dashboard} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />HHC dashboard</a>}
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => run(`/orders/${o.id}/refresh`, {}, (r) => (r.refreshed ? 'Supplier status refreshed.' : `Not refreshed (${label(r.reason)}).`))}><RefreshCw className="h-4 w-4" />Refresh supplier status</button>
          </div>
        </>
      )}
      {o.cancellation_status && (
        <div className="mt-4">
          <Field label="Admin note (internal)"><textarea className={input} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={busy || note.trim().length < 3} onClick={() => run(`/cancellations/${o.id}/note`, { note }, 'Note saved.')}>Save note</button>
            {pending && <button type="button" className={btnGhost} disabled={busy || note.trim().length < 3} onClick={() => setReject(true)}>Reject request…</button>}
          </div>
        </div>
      )}
      {reject && (
        <Confirm title="Reject cancellation request?" danger confirmLabel="Reject" busy={busy} onClose={() => setReject(false)}
          message="The customer's request is closed as rejected and your note is recorded. The supplier order is not changed."
          onConfirm={async () => { if (await run(`/cancellations/${o.id}/reject`, { note }, 'Request rejected.')) setReject(false); }} />
      )}
    </Panel>
  );
}

export default function Cancellations() {
  const [status, setStatus] = useState('requested');
  const { data, error, loading, reload } = useAdminData('/cancellations', { status });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Cancellation requests</h1>
        <select className={`${input} w-auto`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter"><option value="requested">Pending</option><option value="all">All requests</option></select>
      </div>
      {data && <p className="text-xs text-forest/60">{data.note}</p>}
      <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.orders.length ? 'No cancellation requests.' : null}>
        {data && data.orders.map((o) => <Card key={o.id} o={o} dashboard={data.hhc_dashboard_url} onDone={reload} />)}
      </LoadState>
    </div>
  );
}
