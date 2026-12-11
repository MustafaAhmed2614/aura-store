import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useToast } from '../../hooks/useStore';
import { copyText, useAdminAction } from '../actions';
import { useAdminData } from '../useAdminData';
import { Badge, Confirm, Field, LoadState, Panel } from '../ui';
import { btnGhost, btnPrimary, groupTone, input, money, dateTime, label, submissionTone } from '../fmt';

export default function OrderDetail() {
  const { id } = useParams();
  const { toast } = useToast();
  const { data, error, loading, reload } = useAdminData(`/orders/${id}`);
  const { busy, run } = useAdminAction(reload);
  const [dialog, setDialog] = useState(null);
  const [amount, setAmount] = useState('');
  const o = data?.order;

  const refresh = () => run(`/orders/${id}/refresh`, {}, (r) => (r.refreshed ? 'Supplier status refreshed.' : `Not refreshed (${label(r.reason)}).`));
  const close = () => setDialog(null);

  return (
    <div className="space-y-4">
      <Link to="/admin/orders" className="inline-flex items-center gap-1 text-sm font-bold text-forest/70"><ArrowLeft className="h-4 w-4" />Orders</Link>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        {o && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-serif text-2xl font-semibold">{o.hhc_order_id ? `HHC order #${o.hhc_order_id}` : 'Not submitted to supplier'}</h1>
                <p className="text-xs text-forest/60">Bazaar ID {o.id} · request {o.request_id}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {o.hhc_order_id && <button type="button" className={btnGhost} onClick={() => copyText(o.hhc_order_id, toast)}><Copy className="h-4 w-4" />Copy HHC ID</button>}
                {o.hhc_order_id && <button type="button" className={btnPrimary} disabled={busy} onClick={refresh}><RefreshCw className="h-4 w-4" />Refresh supplier status</button>}
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Customer & delivery">
                <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm">
                  <dt className="text-forest/60">Name</dt><dd>{o.customer_name}{o.guest && <Badge>guest</Badge>}</dd>
                  <dt className="text-forest/60">Phone</dt><dd>{o.customer_phone}</dd>
                  <dt className="text-forest/60">Email</dt><dd>{o.email || '—'}</dd>
                  <dt className="text-forest/60">Address</dt><dd>{o.address}, {o.city}</dd>
                </dl>
              </Panel>
              <Panel title="Status">
                <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 text-sm">
                  <dt className="text-forest/60">Submission</dt><dd><Badge tone={submissionTone(o.submission_status)}>{label(o.submission_status)}</Badge></dd>
                  <dt className="text-forest/60">Supplier</dt><dd><Badge tone={groupTone[o.group]}>{label(o.fulfillment_status || 'pending')}</Badge> {o.supplier_status_text}</dd>
                  <dt className="text-forest/60">Courier</dt><dd>{o.courier_name || '—'}</dd>
                  <dt className="text-forest/60">Tracking</dt><dd>{o.tracking_number || '—'}</dd>
                  <dt className="text-forest/60">Last synced</dt><dd>{o.last_synced_at ? dateTime(o.last_synced_at) : 'Never'}</dd>
                  <dt className="text-forest/60">Created</dt><dd>{dateTime(o.created_at)}</dd>
                  <dt className="text-forest/60">Test order</dt><dd>{o.is_test ? 'Yes (excluded from metrics)' : 'No'}</dd>
                </dl>
                {o.cancellation_status && <p className="mt-3 rounded-xl bg-gold/15 p-3 text-sm">Cancellation: <strong>{o.cancellation_status}</strong>. <Link className="underline" to="/admin/cancellations">Manage</Link></p>}
              </Panel>
            </div>
            <Panel title="Items & amounts">
              <ul className="divide-y divide-forest/10 text-sm">
                {o.items.map((it) => (
                  <li key={it.product_id} className="flex justify-between gap-3 py-2"><span>{it.name || `Product #${it.product_id}`} × {it.quantity}</span><span>{it.unit_price != null ? money(it.unit_price * it.quantity) : ''}</span></li>
                ))}
              </ul>
              <dl className="mt-3 grid grid-cols-[12rem_1fr] gap-y-1.5 border-t border-forest/10 pt-3 text-sm">
                <dt className="text-forest/60">Order total ({o.payment_method})</dt><dd className="font-bold">{money(o.total_amount)}</dd>
                <dt className="text-forest/60">Supplier charge (snapshot)</dt><dd>{o.supplier_charge_total != null ? money(o.supplier_charge_total) : 'Unknown (no order-time cost snapshot)'}</dd>
                <dt className="text-forest/60">Estimated profit</dt><dd>{o.estimated_profit != null ? money(o.estimated_profit) : 'Unknown'}</dd>
                <dt className="text-forest/60">Settled COD</dt><dd>{o.cod_settled_amount != null ? `${money(o.cod_settled_amount)} on ${dateTime(o.cod_settled_at)}` : 'Not recorded'}</dd>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={btnGhost} onClick={() => setDialog('test')}>{o.is_test ? 'Unmark as test order' : 'Mark as test order'}</button>
                {o.group === 'delivered' && <button type="button" className={btnGhost} onClick={() => setDialog('cod')}>Record COD settlement</button>}
              </div>
            </Panel>
            <Panel title="History">
              <LoadState empty={data.history.length ? null : 'No status changes recorded yet.'}>
                <ul className="space-y-2 text-sm">
                  {data.history.map((h) => <li key={h.id}><strong className="capitalize">{label(h.to_status)}</strong> <span className="text-forest/60">· {h.source.replace('_', ' ')} · {dateTime(h.created_at)}</span>{h.note && <span className="block text-forest/70">{h.note}</span>}</li>)}
                </ul>
              </LoadState>
            </Panel>
            {data.hhc_dashboard_url && <a className={`${btnGhost} w-fit`} href={data.hhc_dashboard_url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />Open HHC dashboard</a>}
          </>
        )}
      </LoadState>
      {dialog === 'test' && (
        <Confirm title={o.is_test ? 'Unmark test order?' : 'Mark as test order?'} message={o.is_test ? 'The order will count in business metrics again.' : 'The order will be excluded from every business metric and report.'}
          busy={busy} onClose={close} onConfirm={async () => { if (await run(`/orders/${id}/test-flag`, { is_test: !o.is_test }, 'Updated.')) close(); }} />
      )}
      {dialog === 'cod' && (
        <Confirm title="Record COD settlement" message="Enter the amount actually received from the courier/supplier. This is a manual record used for settled-profit figures." confirmLabel="Save"
          busy={busy} disabled={!(Number(amount) > 0)} onClose={close} onConfirm={async () => { if (await run(`/orders/${id}/cod-settlement`, { amount: Number(amount), confirm: true }, 'Settlement recorded.')) close(); }}>
          <div className="mt-3"><Field label="Amount received (PKR)"><input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field></div>
        </Confirm>
      )}
    </div>
  );
}
