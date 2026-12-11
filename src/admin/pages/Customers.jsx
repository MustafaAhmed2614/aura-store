import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Search } from 'lucide-react';
import { useAdminData, useDebounced } from '../useAdminData';
import { Badge, Kpi, LoadState, Pager, Panel, Table, Td, Th } from '../ui';
import { groupTone, input, money, dateTime, label } from '../fmt';

export function Customers() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(q);
  const { data, error, loading, reload } = useAdminData('/customers', { q: search, page });
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Customers</h1>
      <Panel>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-forest/40" aria-hidden="true" />
          <input className={`${input} pl-9`} placeholder="Search name, email, phone or city" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} aria-label="Search customers" /></div>
        <p className="mt-2 text-xs text-forest/60">Built from live orders; guests are grouped by phone number. Accounts without orders are not listed.</p>
      </Panel>
      <Panel>
        <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.customers.length ? 'No customers found.' : null}>
          {data && (
            <>
              <Table>
                <thead><tr><Th>Customer</Th><Th>Contact</Th><Th>City</Th><Th>Orders</Th><Th>Delivered value</Th><Th>Last order</Th></tr></thead>
                <tbody>
                  {data.customers.map((c) => (
                    <tr key={c.key}>
                      <Td><Link to={`/admin/customers/${c.key}`} className="font-bold underline">{c.name || 'Unnamed'}</Link>{c.guest && <Badge>guest</Badge>}</Td>
                      <Td>{c.email || '—'}<span className="block text-xs text-forest/60">{c.phone}</span></Td>
                      <Td>{c.city || '—'}</Td><Td>{c.order_count}</Td><Td>{money(c.delivered_value)}</Td><Td className="text-xs">{dateTime(c.last_order_at)}</Td>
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

export function CustomerDetail() {
  const { key } = useParams();
  const { data, error, loading, reload } = useAdminData(`/customers/${key}`);
  const c = data?.customer;
  return (
    <div className="space-y-4">
      <Link to="/admin/customers" className="inline-flex items-center gap-1 text-sm font-bold text-forest/70"><ArrowLeft className="h-4 w-4" />Customers</Link>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        {c && (
          <>
            <h1 className="font-serif text-2xl font-semibold">{c.name || 'Customer'} {c.guest && <Badge>guest</Badge>}</h1>
            <p className="text-sm text-forest/70">{c.email || 'No email'} · {c.phone} · {c.city}</p>
            <div className="grid grid-cols-2 gap-3 sm:max-w-md"><Kpi label="Orders" value={c.order_count} /><Kpi label="Delivered value" value={money(c.delivered_value)} /></div>
            <Panel title="Order history">
              <Table>
                <thead><tr><Th>Order</Th><Th>Total</Th><Th>Status</Th><Th>Created</Th></tr></thead>
                <tbody>{data.orders.map((o) => (
                  <tr key={o.id}><Td><Link className="font-bold underline" to={`/admin/orders/${o.id}`}>HHC #{o.hhc_order_id}</Link></Td><Td>{money(o.total_amount)}</Td>
                    <Td><Badge tone={groupTone[o.group]}>{label(o.fulfillment_status || 'pending')}</Badge></Td><Td className="text-xs">{dateTime(o.created_at)}</Td></tr>
                ))}</tbody>
              </Table>
            </Panel>
          </>
        )}
      </LoadState>
    </div>
  );
}
