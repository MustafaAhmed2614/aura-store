import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { useToast } from '../../hooks/useStore';
import { adminDownload } from '../api';
import { useAdmin } from '../context';
import { useAdminData, useDebounced } from '../useAdminData';
import { Badge, LoadState, Pager, Panel, Table, Td, Th } from '../ui';
import { btnGhost, groupTone, input, money, dateTime, label, submissionTone } from '../fmt';

const FULFILLMENT = ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'];
const SUBMISSION = ['submitted', 'uncertain', 'pending', 'failed', 'cancelled'];

export default function Orders() {
  const { toast } = useToast();
  const pageSize = useAdmin()?.preferences?.page_size || 25;
  const [f, setF] = useState({ q: '', fulfillment: '', submission: '', date_from: '', date_to: '', include_test: false });
  const [page, setPage] = useState(1);
  const q = useDebounced(f.q);
  const params = { ...f, q, page, page_size: pageSize };
  const { data, error, loading, reload } = useAdminData('/orders', params);
  const set = (key) => (e) => { setPage(1); setF({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); };
  const exportCsv = () => {
    const query = new URLSearchParams(Object.entries({ ...f, q }).filter(([, v]) => v !== '' && v !== false)).toString();
    adminDownload(`/orders/export${query ? `?${query}` : ''}`, 'orders.csv').catch((e) => toast(e.message, { type: 'error' }));
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Orders</h1>
        <button type="button" onClick={exportCsv} className={btnGhost}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</button>
      </div>
      <Panel>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-forest/40" aria-hidden="true" />
            <input className={`${input} pl-9`} placeholder="Order ID, HHC ID, name, phone…" value={f.q} onChange={set('q')} aria-label="Search orders" />
          </div>
          <select className={input} value={f.submission} onChange={set('submission')} aria-label="Submission state"><option value="">All submissions</option>{SUBMISSION.map((s) => <option key={s} value={s}>{s}</option>)}</select>
          <select className={input} value={f.fulfillment} onChange={set('fulfillment')} aria-label="Supplier status"><option value="">All supplier status</option>{FULFILLMENT.map((s) => <option key={s} value={s}>{s}</option>)}</select>
          <input type="date" className={input} value={f.date_from} onChange={set('date_from')} aria-label="From date" />
          <input type="date" className={input} value={f.date_to} onChange={set('date_to')} aria-label="To date" />
        </div>
        <label className="mt-3 flex items-center gap-2 text-xs text-forest/70"><input type="checkbox" checked={f.include_test} onChange={set('include_test')} />Include test orders</label>
      </Panel>
      <Panel>
        <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.orders.length ? 'No orders match these filters.' : null}>
          {data && (
            <>
              <Table>
                <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Total</Th><Th>Submission</Th><Th>Supplier</Th><Th>Courier / tracking</Th><Th>Synced</Th><Th>Created</Th></tr></thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id} className={o.is_test ? 'opacity-60' : ''}>
                      <Td><Link className="font-bold underline" to={`/admin/orders/${o.id}`}>{o.hhc_order_id ? `HHC #${o.hhc_order_id}` : 'Not submitted'}</Link>
                        <span className="block text-xs text-forest/55">{o.request_id}</span>{o.is_test && <Badge>test</Badge>}</Td>
                      <Td>{o.customer_name}<span className="block text-xs text-forest/60">{o.customer_phone} · {o.city}</span></Td>
                      <Td>{money(o.total_amount)}<span className="block text-xs uppercase text-forest/55">{o.payment_method}</span></Td>
                      <Td><Badge tone={submissionTone(o.submission_status)}>{label(o.submission_status)}</Badge></Td>
                      <Td><Badge tone={groupTone[o.group]}>{label(o.fulfillment_status || 'pending')}</Badge></Td>
                      <Td>{o.courier_name || '—'}<span className="block text-xs text-forest/60">{o.tracking_number || ''}</span></Td>
                      <Td className="whitespace-nowrap text-xs">{o.last_synced_at ? dateTime(o.last_synced_at) : '—'}</Td>
                      <Td className="whitespace-nowrap text-xs">{dateTime(o.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pager page={page} pageSize={data.page_size} total={data.total} onPage={setPage} />
            </>
          )}
        </LoadState>
      </Panel>
    </div>
  );
}
