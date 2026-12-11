import { useState } from 'react';
import { useAdminData } from '../useAdminData';
import { Badge, Field, LoadState, Panel } from '../ui';
import { btnPrimary, input, dateTime } from '../fmt';
import { useAdminAction } from '../actions';

const FLAG = (on) => <Badge tone={on ? 'green' : 'gray'}>{on ? 'On' : 'Off'}</Badge>;

function Form({ data, onDone }) {
  const { busy, run } = useAdminAction(onDone);
  const [threshold, setThreshold] = useState(String(data.business.low_stock_threshold));
  const [note, setNote] = useState(data.business.support_note || '');
  const [range, setRange] = useState(data.preferences.default_range);
  const [size, setSize] = useState(String(data.preferences.page_size));
  const bad = !/^\d{1,4}$/.test(threshold);
  return (
    <Panel title="Business settings & preferences">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Low-stock threshold (units)" hint="Products at or below this show as Low stock."><input className={input} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
        <Field label="Internal note"><input className={input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Preferred dashboard range"><select className={input} value={range} onChange={(e) => setRange(e.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></Field>
        <Field label="Preferred table size"><select className={input} value={size} onChange={(e) => setSize(e.target.value)}><option>10</option><option>25</option><option>50</option></select></Field>
      </div>
      <button type="button" className={`${btnPrimary} mt-4`} disabled={busy || bad}
        onClick={() => run('/settings', { business: { low_stock_threshold: Number(threshold), support_note: note }, preferences: { default_range: range, page_size: Number(size) } }, 'Settings saved.')}>Save</button>
    </Panel>
  );
}

export default function Settings() {
  const { data, error, loading, reload } = useAdminData('/settings');
  const sys = data?.system;
  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold">Settings</h1>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <>
            <Form data={data} onDone={reload} />
            <Panel title="System status (read-only)">
              <p className="mb-3 text-xs text-forest/65">These switches live in the server environment and cannot be changed from the website. Supplier credentials are never shown.</p>
              <ul className="grid gap-2 text-sm sm:grid-cols-2">
                <li>Live supplier orders {FLAG(sys.live_orders_enabled)}</li><li>Production approved {FLAG(sys.production_approved)}</li>
                <li>Supplier status sync {FLAG(sys.status_sync_enabled)}</li><li>Customer cancellation requests {FLAG(sys.cancel_requests_enabled)}</li>
                <li>HHC configured {FLAG(sys.hhc_configured)}</li><li>Supplier cost hidden from public API {FLAG(sys.strip_supplier_cost)}</li>
                <li>HHC dashboard link {sys.hhc_dashboard_url ? <a className="underline" href={sys.hhc_dashboard_url} target="_blank" rel="noopener noreferrer">Open</a> : <Badge>Not configured</Badge>}</li>
              </ul>
            </Panel>
            <Panel title="Recent admin activity">
              <LoadState empty={data.audit.length ? null : 'No activity yet.'}>
                <ul className="divide-y divide-forest/10 text-sm">{data.audit.map((a) => <li key={a.id} className="flex justify-between gap-3 py-2"><span><strong>{a.action}</strong> {a.target_type && <span className="text-forest/60">· {a.target_type} {a.target_id}</span>}</span><span className="text-xs text-forest/55">{dateTime(a.created_at)}</span></li>)}</ul>
              </LoadState>
            </Panel>
          </>
        )}
      </LoadState>
    </div>
  );
}
