import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin } from '../context';
import { useAdminData } from '../useAdminData';
import { BarChart, Badge, Kpi, LoadState, Panel, Table, Td, Th } from '../ui';
import { groupTone, money, dateTime, btnGhost } from '../fmt';

const RANGES = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']];

export default function Dashboard() {
  const admin = useAdmin();
  const [range, setRange] = useState(admin?.preferences?.default_range || 'daily');
  const { data, error, loading, reload } = useAdminData('/dashboard', { range });
  const s = data?.summary;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Overview</h1>
        <div className="flex gap-1 rounded-full border border-forest/15 bg-white p-1" role="group" aria-label="Chart range">
          {RANGES.map(([id, name]) => (
            <button key={id} type="button" onClick={() => setRange(id)} aria-pressed={range === id}
              className={`rounded-full px-3 py-1 text-sm font-bold ${range === id ? 'bg-forest text-cream' : 'text-forest/70'}`}>{name}</button>
          ))}
        </div>
      </div>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Total orders" value={s.orders} hint="Live supplier orders, test excluded" />
              <Kpi label="Today's orders" value={data.today_orders} />
              <Kpi label="Submitted order value" value={money(s.submitted_value)} hint="All orders incl. cancelled" />
              <Kpi label="Delivered order value" value={money(s.delivered_value)} hint="Delivered only" />
              <Kpi label="Settled COD" value={money(s.settled_cod)} hint="Recorded manually by admin" />
              <Kpi label="Estimated profit" value={money(s.estimated_profit)} hint={`${s.estimated_profit_orders} orders with cost data · ${s.profit_unknown_orders} unknown`} />
              <Kpi label="Pending cancellations" value={data.pending_cancellations} tone={data.pending_cancellations ? 'warn' : undefined} />
              <Kpi label="Uncertain submissions" value={data.uncertain_submissions} tone={data.uncertain_submissions ? 'warn' : undefined} />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(s.counts).map(([name, n]) => <Kpi key={name} label={name} value={n} />)}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel><BarChart title={`Orders (${range})`} data={data.chart} valueKey="orders" /></Panel>
              <Panel><BarChart title={`Submitted value (${range})`} data={data.chart} valueKey="submitted_value" format={money} /></Panel>
            </div>
            <Panel title="Recent orders" action={<Link to="/admin/orders" className={btnGhost}>All orders</Link>}>
              <LoadState empty={data.recent_orders.length ? null : 'No live orders yet.'}>
                <Table>
                  <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Total</Th><Th>Status</Th><Th>Created</Th></tr></thead>
                  <tbody>
                    {data.recent_orders.map((o) => (
                      <tr key={o.id}>
                        <Td><Link className="font-bold underline" to={`/admin/orders/${o.id}`}>#{o.hhc_order_id || o.request_id}</Link></Td>
                        <Td>{o.customer_name}</Td><Td>{money(o.total_amount)}</Td>
                        <Td><Badge tone={groupTone[o.group]}>{o.group}</Badge></Td><Td>{dateTime(o.created_at)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </LoadState>
            </Panel>
            {data.truncated && <p className="text-xs text-red-700">Very large dataset: figures cover the most recent 20,000 orders only.</p>}
          </>
        )}
      </LoadState>
    </div>
  );
}
