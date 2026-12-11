import { useState } from 'react';
import { Download } from 'lucide-react';
import { useToast } from '../../hooks/useStore';
import { adminDownload } from '../api';
import { useAdminData } from '../useAdminData';
import { BarChart, Field, Kpi, LoadState, Panel, Table, Td, Th } from '../ui';
import { btnGhost, input, money } from '../fmt';

const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86400000));
const PRESETS = [['Last 7 days', 6, 'day'], ['Last 30 days', 29, 'day'], ['Last 12 weeks', 83, 'week'], ['Last 12 months', 364, 'month']];

export default function Reports() {
  const { toast } = useToast();
  const [r, setR] = useState({ date_from: daysAgo(29), date_to: iso(new Date()), group: 'day' });
  const { data, error, loading, reload } = useAdminData('/reports', r);
  const s = data?.summary;
  const exportCsv = () => adminDownload(`/reports/export?date_from=${r.date_from}&date_to=${r.date_to}&group=${r.group}`, 'report.csv').catch((e) => toast(e.message, { type: 'error' }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Reports</h1>
        <button type="button" className={btnGhost} onClick={exportCsv}><Download className="h-4 w-4" />Export CSV</button>
      </div>
      <Panel>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="From"><input type="date" className={input} value={r.date_from} max={r.date_to} onChange={(e) => setR({ ...r, date_from: e.target.value })} /></Field>
          <Field label="To"><input type="date" className={input} value={r.date_to} min={r.date_from} onChange={(e) => setR({ ...r, date_to: e.target.value })} /></Field>
          <Field label="Group by"><select className={input} value={r.group} onChange={(e) => setR({ ...r, group: e.target.value })}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">{PRESETS.map(([name, back, group]) => <button key={name} type="button" className={btnGhost} onClick={() => setR({ date_from: daysAgo(back), date_to: iso(new Date()), group })}>{name}</button>)}</div>
      </Panel>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label="Orders" value={s.orders} /><Kpi label="Submitted value" value={money(s.submitted_value)} />
              <Kpi label="Delivered value" value={money(s.delivered_value)} /><Kpi label="Active (in progress) value" value={money(s.active_value)} />
              <Kpi label="Cancelled" value={s.counts.cancelled} hint={money(s.cancelled_value)} /><Kpi label="Returned" value={s.counts.returned} hint={money(s.returned_value)} />
              <Kpi label="Estimated gross profit" value={money(s.estimated_profit)} hint={`${s.estimated_profit_orders} orders with cost data · ${s.profit_unknown_orders} unknown`} />
              <Kpi label="Settled COD / settled profit" value={money(s.settled_cod)} hint={`Settled profit ${money(s.settled_profit)} (${s.settled_profit_orders} orders)`} />
            </div>
            <p className="text-xs leading-5 text-forest/65">Estimated profit = order total minus the supplier charge snapshotted when the order was placed. Orders placed before snapshots existed are unknown, not zero. Cancelled and returned orders are never counted as revenue. Settled figures only include COD amounts an admin recorded.</p>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel><BarChart title="Orders" data={data.rows} valueKey="orders" /></Panel>
              <Panel><BarChart title="Submitted value" data={data.rows} valueKey="submitted_value" format={money} /></Panel>
            </div>
            <Panel>
              <LoadState empty={data.rows.length ? null : 'No orders in this range.'}>
                <Table>
                  <thead><tr><Th>Period</Th><Th>Orders</Th><Th>Submitted</Th><Th>Delivered</Th><Th>Cancelled</Th><Th>Returned</Th><Th>Est. profit</Th><Th>Unknown cost</Th></tr></thead>
                  <tbody>{data.rows.map((x) => (
                    <tr key={x.period}><Td>{x.period}</Td><Td>{x.orders}</Td><Td>{money(x.submitted_value)}</Td><Td>{money(x.delivered_value)}</Td>
                      <Td>{x.counts.cancelled}</Td><Td>{x.counts.returned}</Td><Td>{money(x.estimated_profit)}</Td><Td>{x.profit_unknown_orders}</Td></tr>
                  ))}</tbody>
                </Table>
              </LoadState>
            </Panel>
          </>
        )}
      </LoadState>
    </div>
  );
}
