import { useEffect, useState } from 'react';
import { ExternalLink, Lock, Play, Search, Settings2, Unlock } from 'lucide-react';
import { useAdminData, useDebounced } from '../useAdminData';
import { adminPost } from '../api';
import { Badge, Confirm, Field, LoadState, Pager, Panel, Table, Td, Th } from '../ui';
import { btnGhost, btnPrimary, dateTime, input, money } from '../fmt';
import { useAdminAction } from '../actions';
import Overlay from '../../components/ui/Overlay';

const CLASS = {
  overpriced: ['red', 'Overpriced'], underpriced: ['gold', 'Underpriced'], competitive: ['green', 'Competitive'],
  insufficient_data: ['gray', 'Insufficient data'], no_match: ['gray', 'No match'], cost_based: ['gold', 'Cost-based'],
};
const SOURCE = { market: ['green', 'Market-based'], manual: ['blue', 'Manual competitor'], cost: ['gold', 'Cost-based'] };
const METHOD = { fixed_profit: 'Fixed profit (PKR)', markup_percent: 'Markup on cost (%)', target_margin: 'Target net margin (%)' };
const SourceBadge = ({ source }) => (source && SOURCE[source] ? <Badge tone={SOURCE[source][0]}>{SOURCE[source][1]}</Badge> : null);
const JOB_TONE = { queued: 'blue', running: 'blue', done: 'green', failed: 'red', cancelled: 'gray', stopped_budget: 'gold' };
const FLAG_TEXT = {
  supplier_cost_missing: 'Supplier cost unknown', at_profit_floor: 'At profit floor', limited_by_max_change: 'Limited by max change',
  floor_exceeds_change_limit: 'Floor exceeds change limit (profit protection wins)',
  competitor_shipping_unknown: 'Competitor shipping unknown (our standard delivery fee assumed for comparison only)',
  cost_based_unverified: 'Cost-based: no competitor price was used', no_pricing_rule: 'No pricing rule applies', rule_margin_impossible: 'Rule margin is impossible with the configured fees',
};
const flagText = (f) => (f.startsWith('pricing_config_missing') ? `Set in settings: ${f.split(':')[1]}` : FLAG_TEXT[f] || f);
const pct = (v) => (v == null ? '—' : `${v}%`);
const FIELDS = [
  ['sp_strategy', 'Strategy', 'select', ['competitive', 'match', 'premium']],
  ['sp_offset_percent', 'Below (competitive) / above (premium) market, %', 'num'], ['sp_offset_amount', '…or fixed PKR amount', 'num'],
  ['sp_min_profit', 'Minimum net profit (PKR) *', 'num'], ['sp_min_margin_percent', 'Minimum margin (%) *', 'num'],
  ['sp_fee_percent', 'Fees (% of price) *', 'num'], ['sp_shipping_cost', 'Supplier shipping not covered by customer (PKR) *', 'num'],
  ['sp_max_change_percent', 'Maximum price change per update (%)', 'num'], ['sp_tolerance_percent', 'Competitive band (±%)', 'num'],
  ['sp_min_matches', 'Minimum reliable matches', 'num'], ['sp_min_confidence', 'Minimum match confidence (0.5–1)', 'num'],
  ['sp_cache_ttl_hours', 'Cache lifetime (hours)', 'num'], ['sp_manual_max_age_days', 'Manual competitor price valid for (days)', 'num'], ['sp_batch_size', 'Products per scan (max 100)', 'num'],
  ['sp_daily_request_limit', 'Daily request limit', 'num'], ['sp_daily_credit_limit', 'Daily provider credit limit', 'num'], ['sp_daily_spend_limit_usd', 'Daily spend limit (USD)', 'num'],
  ['sp_auto_min_confidence', 'Automatic repricing: minimum confidence', 'num'],
];

function SettingsDialog({ settings, onClose, onDone }) {
  const [v, setV] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, settings[k] == null ? '' : String(settings[k])])));
  const { busy, run } = useAdminAction(onDone);
  const save = async () => {
    const business = {};
    for (const [k, , kind] of FIELDS) {
      if (v[k] === '') continue; // unset stays unset (the engine then flags it instead of assuming zero)
      business[k] = kind === 'num' ? Number(v[k]) : v[k];
    }
    if (await run('/settings', { business }, 'Smart Pricing settings saved.')) onClose();
  };
  return (
    <Overlay onClose={onClose} label="Smart Pricing settings" maxWidth="max-w-3xl" panelClassName="rounded-2xl p-5">
      <h2 className="font-serif text-xl font-semibold text-forest">Smart Pricing settings</h2>
      <p className="mt-1 text-xs text-forest/65">Fields marked * are required before any price can be recommended: nothing is assumed to be zero.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label, kind, opts]) => (
          <Field key={k} label={label}>
            {kind === 'select'
              ? <select className={input} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>{opts.map((o) => <option key={o}>{o}</option>)}</select>
              : <input className={input} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
      </div>
      <div className="mt-5 flex justify-end gap-2"><button type="button" className={btnGhost} onClick={onClose}>Cancel</button><button type="button" className={btnPrimary} disabled={busy} onClick={save}>Save settings</button></div>
    </Overlay>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

function RulesDialog({ categories, preset, onClose, onDone }) {
  const { data, error, loading, reload } = useAdminData('/smart-pricing/rules', {});
  const [f, setF] = useState({ scope: preset?.scope || 'global', key: preset?.key || '', method: 'markup_percent', value: '', ending: 'none' });
  const { busy, run } = useAdminAction(() => { reload(); onDone(); });
  const save = () => run('/smart-pricing/rules', { scope: f.scope, key: String(f.key), method: f.method, value: Number(f.value), ending: f.ending }, 'Pricing rule saved.');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Overlay onClose={onClose} label="Pricing rules" maxWidth="max-w-3xl" panelClassName="rounded-2xl p-5">
      <h2 className="font-serif text-xl font-semibold text-forest">Cost-based pricing rules</h2>
      <p className="mt-1 text-xs text-forest/65">Used only when no reliable competitor price exists. A product rule overrides its category rule, which overrides the global default. Prices never go below the profit floor, even with a charm ending.</p>
      <LoadState loading={loading && !data} error={error} onRetry={reload}>
        <ul className="mt-3 divide-y divide-forest/10 text-sm">
          {(data?.rules || []).map((r) => (
            <li key={`${r.scope}:${r.scope_key}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><Badge tone={r.scope === 'product' ? 'blue' : r.scope === 'category' ? 'gold' : 'green'}>{r.scope}</Badge> <strong>{r.scope === 'global' ? 'All products (default)' : r.scope_key}</strong> · {METHOD[r.method]} {r.value}{r.ending !== 'none' ? ` · ends in ${r.ending}` : ''}</span>
              <button type="button" className={btnGhost} disabled={busy} onClick={() => run('/smart-pricing/rules/delete', { scope: r.scope, key: r.scope_key }, 'Rule removed.')}>Remove</button>
            </li>
          ))}
          {!data?.rules?.length && <li className="py-2 text-forest/60">No rules yet: nothing is recommended on cost alone until you add a global default.</li>}
        </ul>
      </LoadState>
      <div className="mt-4 grid gap-3 rounded-xl bg-cream-deep p-3 sm:grid-cols-3">
        <Field label="Applies to"><select className={input} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value, key: '' })}><option value="global">All products</option><option value="category">A category</option><option value="product">One product</option></select></Field>
        {f.scope === 'category' && <Field label="Category"><select className={input} value={f.key} onChange={set('key')}><option value="">Choose…</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        {f.scope === 'product' && <Field label="Product ID"><input className={input} inputMode="numeric" value={f.key} onChange={set('key')} /></Field>}
        <Field label="Method"><select className={input} value={f.method} onChange={set('method')}>{Object.entries(METHOD).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        <Field label="Value"><input className={input} inputMode="decimal" value={f.value} onChange={set('value')} /></Field>
        <Field label="Price ending"><select className={input} value={f.ending} onChange={set('ending')}><option value="none">None (round up)</option><option value="99">…99</option><option value="49">…49</option><option value="999">…999</option></select></Field>
        <div className="flex items-end"><button type="button" className={btnPrimary} disabled={busy || f.value === '' || (f.scope !== 'global' && !f.key)} onClick={save}>Save rule</button></div>
      </div>
      <div className="mt-4 flex justify-end"><button type="button" className={btnGhost} onClick={onClose}>Close</button></div>
    </Overlay>
  );
}

function ManualForm({ productId, onDone }) {
  const [f, setF] = useState({ retailer: '', url: '', price: '', shipping: '', variant: '', verified_on: today() });
  const { busy, run } = useAdminAction(onDone);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    const r = await run('/smart-pricing/manual', { product_id: productId, retailer: f.retailer, url: f.url, price: Number(f.price), shipping: f.shipping === '' ? null : Number(f.shipping), variant: f.variant || null, verified_on: f.verified_on }, 'Manual competitor price saved.');
    if (r) setF({ ...f, url: '', price: '', shipping: '', variant: '' });
  };
  return (
    <div className="grid gap-3 rounded-xl bg-cream-deep p-3 sm:grid-cols-3">
      <Field label="Retailer"><input className={input} value={f.retailer} onChange={set('retailer')} /></Field>
      <div className="sm:col-span-2"><Field label="Product page URL"><input className={input} type="url" value={f.url} onChange={set('url')} placeholder="https://" /></Field></div>
      <Field label="Item price (PKR)"><input className={input} inputMode="decimal" value={f.price} onChange={set('price')} /></Field>
      <Field label="Shipping (PKR)" hint="Leave empty if unknown"><input className={input} inputMode="decimal" value={f.shipping} onChange={set('shipping')} /></Field>
      <Field label="Variant / size"><input className={input} value={f.variant} onChange={set('variant')} /></Field>
      <Field label="Verified on"><input className={input} type="date" max={today()} value={f.verified_on} onChange={set('verified_on')} /></Field>
      <div className="flex items-end"><button type="button" className={btnPrimary} disabled={busy || !f.retailer || !f.url || !f.price} onClick={submit}>Add competitor price</button></div>
    </div>
  );
}

function CostPreview({ target, onClose, onDone }) {
  const [state, setState] = useState({ data: null, error: null });
  const [picked, setPicked] = useState(null);
  const [replace, setReplace] = useState(false);
  const { busy, run } = useAdminAction(onDone);
  useEffect(() => {
    let live = true;
    adminPost('/smart-pricing/cost/preview', target).then((data) => live && setState({ data, error: null })).catch((error) => live && setState({ data: null, error }));
    return () => { live = false; };
  }, [target]);
  const items = state.data?.items || [];
  const sel = picked || new Set(items.filter((i) => i.selectable).map((i) => i.id));
  const chosen = items.filter((i) => sel.has(i.id) && i.selectable);
  const needsReplace = chosen.some((i) => i.existing_custom_price != null);
  const toggle = (id) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  const approve = async () => {
    const r = await run('/smart-pricing/approve', { items: chosen.map((i) => ({ product_id: i.id, version: i.version, recommended_price: i.recommended_price, replace_existing: replace })) },
      (x) => `${x.applied} applied, ${x.rejected} skipped${x.rejected ? `: ${x.results.find((y) => !y.ok)?.error}` : ''}`);
    if (r) onClose();
  };
  return (
    <Overlay onClose={onClose} label="Cost-based preview" maxWidth="max-w-5xl" panelClassName="rounded-2xl p-5">
      <h2 className="font-serif text-xl font-semibold text-forest">Cost-based price preview</h2>
      <p className="mt-1 text-xs text-forest/65">Computed from supplier cost and your pricing rules. No competitor price is used and no API credits are consumed. Nothing changes until you approve.</p>
      {state.error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{state.error.message}</p>}
      {!state.data && !state.error && <p className="mt-3 text-sm text-forest/60">Calculating…</p>}
      {state.data && (
        <>
          {state.data.deferred > 0 && <p className="mt-2 text-xs font-bold text-amber-800">Showing the first {state.data.count}; {state.data.deferred} more were not included. Preview them separately.</p>}
          <div className="mt-3 max-h-[50vh] overflow-y-auto rounded-xl border border-forest/10">
            <Table>
              <thead><tr><Th> </Th><Th>Product</Th><Th>Cost</Th><Th>Current</Th><Th>Recommended</Th><Th>Net profit</Th><Th>Basis</Th><Th>Notes</Th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className={i.selectable ? '' : 'bg-forest/5 text-forest/60'}>
                    <Td><input type="checkbox" aria-label={`Select ${i.name}`} disabled={!i.selectable} checked={i.selectable && sel.has(i.id)} onChange={() => toggle(i.id)} /></Td>
                    <Td><span className="block max-w-[14rem] truncate font-semibold">{i.name}</span><span className="text-xs">{i.category}</span></Td>
                    <Td>{money(i.supplier_cost)}</Td><Td>{money(i.regular_price)}</Td>
                    <Td>{i.recommended_price ? <><strong>{money(i.recommended_price)}</strong><span className="block text-xs">{i.change_percent > 0 ? '+' : ''}{i.change_percent}%</span></> : '—'}</Td>
                    <Td>{i.est_net_profit == null ? '—' : <>{money(i.est_net_profit)}<span className="block text-xs">{pct(i.est_margin_percent)} margin</span></>}</Td>
                    <Td><SourceBadge source={i.rec_source} />{i.rule_scope && <span className="block text-xs">{i.rule_scope} rule</span>}</Td>
                    <Td className="text-xs">{i.note ? (i.note.startsWith('pricing_config') || i.note.includes('_') ? flagText(i.note) : i.note) : i.existing_custom_price != null ? `Replaces your manual price ${money(i.existing_custom_price)}` : ''}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {needsReplace && <label className="mt-3 flex items-start gap-2 rounded-lg bg-gold/15 p-2 text-sm font-bold"><input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Also replace existing manually set prices (otherwise those products are skipped)</label>}
        </>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>Close</button>
        <button type="button" className={btnPrimary} disabled={busy || !chosen.length} onClick={approve}>Approve {chosen.length} price(s)</button>
      </div>
    </Overlay>
  );
}

function ScanDialog({ target, onClose, onStarted }) {
  const [est, setEst] = useState({ key: '', data: null, error: null });
  const [force, setForce] = useState(false);
  const { busy, run } = useAdminAction(onStarted);
  const key = JSON.stringify({ ...target, force });
  useEffect(() => {
    let live = true;
    adminPost('/smart-pricing/estimate', { ...target, force })
      .then((data) => live && setEst({ key, data, error: null })).catch((error) => live && setEst({ key, data: null, error }));
    return () => { live = false; };
  }, [key, target, force]);
  const cur = est.key === key ? est : { data: null, error: null };
  const d = cur.data;
  return (
    <Confirm title="Scan market prices" confirmLabel="Start scan" busy={busy} disabled={!d?.allowed} onClose={onClose}
      onConfirm={async () => { if (await run('/smart-pricing/scan', { ...target, force, confirm: true }, 'Scan started.')) onClose(); }}>
      {cur.error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{cur.error.message}</p>}
      {!d && !cur.error && <p className="mt-3 text-sm text-forest/60">Estimating…</p>}
      {d && (
        <div className="mt-3 space-y-2 text-sm">
          {d.is_mock && <p className="rounded-lg bg-gold/20 p-2 text-xs font-bold">MOCK provider: results are synthetic development data, never real market prices.</p>}
          <p><strong>{d.to_scan}</strong> product(s) to scan · {d.estimated_requests} request(s) · ~{d.estimated_credits} credit(s) (up to {d.max_credits} reserved in the worst case) · est. cost <strong>${d.estimated_cost_usd}</strong> ({d.provider})</p>
          <p className="text-xs text-forest/65">{d.matching} selected · {d.cached_skipped} already cached · {d.deferred_over_batch_size} deferred by the batch-size limit · {d.requests_left_today} requests left today</p>
          {d.reason && <p className="text-xs font-bold text-red-700">{d.reason}</p>}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />Ignore cache and rescan (uses more API requests)</label>
        </div>
      )}
    </Confirm>
  );
}

function Detail({ id, onClose, onChanged, openScan, openRule }) {
  const [replace, setReplace] = useState(false);
  const { data, error, loading, reload } = useAdminData(`/smart-pricing/products/${id}`, {});
  const { busy, run } = useAdminAction(() => { reload(); onChanged(); });
  const p = data?.product;
  const approve = () => run('/smart-pricing/approve', { items: [{ product_id: p.id, version: p.version, recommended_price: p.recommended_price, replace_existing: replace }] },
    (r) => (r.applied ? 'Price applied.' : r.results[0].error));
  return (
    <Overlay onClose={onClose} label="Product pricing details" maxWidth="max-w-5xl" panelClassName="rounded-2xl p-5">
      <LoadState loading={loading} error={error} onRetry={reload}>
        {p && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-serif text-xl font-semibold text-forest">{p.name}</h2><p className="text-xs text-forest/60">#{p.id} · {p.category} · cost {money(p.supplier_cost)} · regular {money(p.regular_price)}{p.sale_price ? ` · sale ${money(p.sale_price)}` : ''}</p></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnGhost} disabled={busy} onClick={() => openScan({ product_ids: [p.id] })}><Play className="h-4 w-4" />Scan</button>
                <button type="button" className={btnGhost} disabled={busy} onClick={() => run('/smart-pricing/lock', { product_id: p.id, locked: !p.locked }, p.locked ? 'Unlocked.' : 'Price locked.')}>{p.locked ? <><Unlock className="h-4 w-4" />Unlock</> : <><Lock className="h-4 w-4" />Lock price</>}</button>
                <button type="button" className={btnGhost} disabled={busy} onClick={() => run('/smart-pricing/watch', { product_id: p.id, watch: !p.watch }, p.watch ? 'Removed from watch list.' : 'Watching for scheduled rescans.')}>{p.watch ? 'Unwatch' : 'Watch'}</button>
                <button type="button" className={btnGhost} onClick={() => openRule({ scope: 'product', key: String(p.id) })}>Product rule</button>
                <button type="button" className={btnPrimary} disabled={busy || !p.approvable || (data.custom_price != null && !data.custom_price_owned && !replace)} onClick={approve}>Approve {p.recommended_price ? money(p.recommended_price) : ''}</button>
              </div>
            </div>
            {p.recommended_price && <p className="text-sm">Recommended <strong>{money(p.recommended_price)}</strong> <SourceBadge source={p.rec_source} />{data.rule && p.rec_source === 'cost' ? <span className="text-xs text-forest/60"> · {data.rule.scope} rule: {METHOD[data.rule.method]} {data.rule.value}{data.rule.ending !== 'none' ? `, ending ${data.rule.ending}` : ''}</span> : null}</p>}
            {data.custom_price != null && !data.custom_price_owned && (
              <label className="flex items-start gap-2 rounded-lg bg-gold/15 p-2 text-sm font-bold"><input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />This product has a manually set price of {money(data.custom_price)}. Tick to allow replacing it.</label>
            )}
            {p.promo_state && <p className="rounded-lg bg-sky-50 p-2 text-xs font-bold">{p.promo_state === 'active' ? 'Active' : 'Scheduled'} promotion: this product is protected from repricing until the promotion is ended or no longer covers it.</p>}
            {p.is_mock && <p className="rounded-lg bg-gold/20 p-2 text-xs font-bold">MOCK data: not real market prices. It cannot be applied to live prices.</p>}
            {p.flags.length > 0 && <ul className="flex flex-wrap gap-1.5">{p.flags.map((f) => <li key={f}><Badge tone="gold">{flagText(f)}</Badge></li>)}</ul>}
            {p.scan_error && <p role="alert" className="text-sm font-bold text-red-700">Last scan failed: {p.scan_error}</p>}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-forest/60">Competitor listings (verified matches first)</h3>
              <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-forest/10">
                <Table>
                  <thead><tr><Th>Store</Th><Th>Listing</Th><Th>Item price</Th><Th>Shipping</Th><Th>Delivered</Th><Th>Stock</Th><Th>Match</Th><Th>Checked</Th></tr></thead>
                  <tbody>
                    {data.listings.map((l, i) => (
                      <tr key={i} className={l.accepted ? '' : 'bg-forest/5 text-forest/60'}>
                        <Td>{l.store || '—'}{l.is_mock && <Badge tone="gold">mock</Badge>}</Td>
                        <Td><span className="block max-w-[16rem] truncate">{l.title}</span>{l.url && !l.is_mock && <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-xs font-bold underline">Source <ExternalLink className="h-3 w-3" /></a>}{l.price_source && <span className="block text-xs text-forest/55">Price from: {l.price_source}</span>}{!l.accepted && <span className="block text-xs text-red-700">Rejected: {l.reject_reason}</span>}</Td>
                        <Td>{money(l.price)}</Td><Td>{l.price == null ? '—' : l.shipping == null ? <span className="text-amber-800">Unknown</span> : money(l.shipping)}</Td><Td>{l.delivered == null ? '—' : money(l.delivered)}</Td>
                        <Td>{l.in_stock == null ? 'Unknown' : l.in_stock ? 'In stock' : 'Out'}</Td><Td>{l.confidence != null ? `${Math.round(l.confidence * 100)}%` : '—'}</Td><Td className="text-xs">{dateTime(l.fetched_at)}</Td>
                      </tr>
                    ))}
                    {!data.listings.length && <tr><Td>No listings stored. Run a scan.</Td></tr>}
                  </tbody>
                </Table>
              </div>
              <p className="mt-1 text-xs text-forest/55">Unknown shipping is never treated as a verified delivered price. For comparison only, our standard delivery fee is assumed for those listings.</p>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-forest/60">Manual competitor prices <Badge tone="blue">entered by an admin, not auto-verified</Badge></h3>
              <ul className="mt-2 divide-y divide-forest/10 text-sm">
                {data.manual.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><strong>{m.retailer}</strong> · {money(m.price)} · shipping {m.shipping == null ? <span className="font-bold text-amber-800">unknown</span> : money(m.shipping)}{m.variant ? ` · ${m.variant}` : ''} · verified {m.verified_on}{m.stale && <Badge tone="gray">expired</Badge>}
                      {' '}<a href={m.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-xs font-bold underline">Link <ExternalLink className="h-3 w-3" /></a></span>
                    <button type="button" className={btnGhost} disabled={busy} onClick={() => run('/smart-pricing/manual/delete', { id: m.id }, 'Removed.')}>Remove</button>
                  </li>
                ))}
                {!data.manual.length && <li className="py-2 text-forest/60">None. Add a price you checked yourself on a competitor's product page.</li>}
              </ul>
              <div className="mt-2"><ManualForm productId={p.id} onDone={() => { reload(); onChanged(); }} /></div>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-forest/60">Price history</h3>
              <ul className="mt-2 divide-y divide-forest/10 text-sm">
                {data.history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{dateTime(h.created_at)} · <Badge tone={h.source === 'auto' ? 'blue' : h.source === 'rollback' ? 'gray' : 'green'}>{h.source}</Badge> {h.old_price == null ? 'default' : money(h.old_price)} → {h.new_price == null ? 'default' : money(h.new_price)}{h.rolled_back_at && <em className="text-xs text-forest/55"> (rolled back)</em>}</span>
                    {h.can_rollback && <button type="button" className={btnGhost} disabled={busy} onClick={() => run(`/smart-pricing/history/${h.id}/rollback`, {}, 'Rolled back.')}>Roll back</button>}
                  </li>
                ))}
                {!data.history.length && <li className="py-2 text-forest/60">No automatic or approved price changes yet.</li>}
              </ul>
            </div>
          </div>
        )}
      </LoadState>
    </Overlay>
  );
}

export default function SmartPricing() {
  const [f, setF] = useState({ q: '', category: '', classification: '' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(new Set());
  const [scan, setScan] = useState(null);
  const [detail, setDetail] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [rules, setRules] = useState(null);
  const [costTarget, setCostTarget] = useState(null);
  const [replaceAll, setReplaceAll] = useState(false);
  const q = useDebounced(f.q);
  const ov = useAdminData('/smart-pricing/overview', {});
  const list = useAdminData('/smart-pricing/products', { q, category: f.category, classification: f.classification, page });
  const jobRunning = ['queued', 'running'].includes(ov.data?.job?.status);
  const { reload: reloadOv } = ov;
  const { reload: reloadList } = list;
  useEffect(() => {
    if (!jobRunning) return undefined;
    const id = setInterval(() => { reloadOv(); reloadList(); }, 2500);
    return () => clearInterval(id);
  }, [jobRunning, reloadOv, reloadList]);
  const refresh = () => { ov.reload(); list.reload(); };
  const { busy, run } = useAdminAction(refresh);
  const o = ov.data;
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = list.data?.products || [];
  const approvable = rows.filter((p) => selected.has(p.id) && p.approvable);
  const job = o?.job;
  const setFlag = (key, value, msg) => run('/settings', { business: { [key]: value } }, msg);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Smart Pricing</h1>
        <div className="flex flex-wrap gap-2"><button type="button" className={btnGhost} onClick={() => setRules({})} disabled={!o}>Pricing rules</button>
          <button type="button" className={btnGhost} onClick={() => setSettingsOpen(true)} disabled={!o}><Settings2 className="h-4 w-4" />Settings</button></div>
      </div>
      <LoadState loading={ov.loading && !o} error={ov.error} onRetry={ov.reload}>
        {o && (
          <Panel>
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><p className="text-xs font-bold uppercase text-forest/60">Market data provider</p>
                <p className="font-semibold">{o.provider.configured ? o.provider.name : 'Not configured'} {o.provider.is_mock && <Badge tone="gold">MOCK</Badge>}</p>
                {!o.provider.configured && <p className="text-xs text-red-700">Set SMART_PRICING_PROVIDER on the server to scan.</p>}</div>
              <div><p className="text-xs font-bold uppercase text-forest/60">Usage today</p><p className="font-semibold">{o.usage.credits_today} / {o.usage.credit_limit} credits</p><p className="text-xs text-forest/60">{o.usage.requests_today} requests · ${o.usage.spend_today_usd} of ${o.usage.spend_limit_usd} · {o.usage.credits_left} credits and {o.usage.requests_left} requests left · {o.provider.mode ? `${o.provider.mode} mode, ` : ''}~{o.provider.credits_per_request} credit/request (actual credits are read from each response)</p></div>
              <div><p className="text-xs font-bold uppercase text-forest/60">Automation</p>
                <label className="flex items-center gap-2"><input type="checkbox" disabled={busy} checked={Boolean(o.settings.sp_auto_enabled)} onChange={(e) => setFlag('sp_auto_enabled', e.target.checked, e.target.checked ? 'Automatic repricing enabled for high-confidence matches.' : 'Automatic repricing disabled.')} />Auto-reprice high-confidence matches</label>
                <label className="flex items-center gap-2 font-bold text-red-800"><input type="checkbox" disabled={busy} checked={Boolean(o.settings.sp_kill_switch)} onChange={(e) => setFlag('sp_kill_switch', e.target.checked, e.target.checked ? 'Kill switch ON: all automation stopped.' : 'Kill switch off.')} />Kill switch (stop all automation)</label></div>
              <div><p className="text-xs font-bold uppercase text-forest/60">Last scan</p>
                {job ? <><p><Badge tone={JOB_TONE[job.status]}>{job.status.replace('_', ' ')}</Badge> {job.done}/{job.total} done{job.failed ? ` · ${job.failed} failed` : ''}</p>
                  {jobRunning && <div className="mt-1 h-2 overflow-hidden rounded-full bg-forest/10" role="progressbar" aria-valuenow={job.done} aria-valuemax={job.total}><div className="h-full bg-forest transition-all" style={{ width: `${job.total ? (job.done / job.total) * 100 : 0}%` }} /></div>}
                  {jobRunning && <button type="button" className="mt-1 text-xs font-bold underline" onClick={() => run(`/smart-pricing/jobs/${job.id}/cancel`, {}, 'Scan cancelled.')}>Cancel scan</button>}
                  {job.message && !jobRunning && <p className={`text-xs ${['failed', 'stopped_budget'].includes(job.status) ? 'font-bold text-red-700' : 'text-forest/60'}`}>{job.message}</p>}</> : <p className="text-forest/60">No scans yet.</p>}</div>
            </div>
            {o.provider.is_mock && <p className="mt-3 rounded-lg bg-gold/20 p-2 text-xs font-bold">Development mock provider: all competitor data below is synthetic and can never be applied to live prices.</p>}
            {o.missing_config.length > 0 && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs font-bold text-red-800">Recommendations are disabled until you set: {o.missing_config.join(', ')} (Settings). Smart Pricing never assumes zero fees or costs.</p>}
          </Panel>
        )}
      </LoadState>
      <Panel>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-forest/40" aria-hidden="true" /><input className={`${input} pl-9`} placeholder="Search products" aria-label="Search products" value={f.q} onChange={(e) => { setPage(1); setF({ ...f, q: e.target.value }); }} /></div>
          <select className={input} aria-label="Category" value={f.category} onChange={(e) => { setPage(1); setF({ ...f, category: e.target.value }); }}><option value="">All categories</option>{(o?.categories || []).map((c) => <option key={c}>{c}</option>)}</select>
          <select className={input} aria-label="Status" value={f.classification} onChange={(e) => { setPage(1); setF({ ...f, classification: e.target.value }); }}><option value="">All statuses</option>{Object.entries(CLASS).map(([k, [, t]]) => <option key={k} value={k}>{t}</option>)}<option value="unscanned">Not scanned</option></select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-cream-deep p-3 text-sm">
          <strong>{selected.size} selected</strong>
          <button type="button" className={btnGhost} disabled={!selected.size} onClick={() => setScan({ product_ids: [...selected] })}><Play className="h-4 w-4" />Scan selected</button>
          <button type="button" className={btnGhost} disabled={!f.category} onClick={() => setScan({ category: f.category })} title={f.category ? '' : 'Choose a category first'}>Scan category</button>
          <button type="button" className={btnGhost} disabled={!selected.size} onClick={() => setCostTarget({ product_ids: [...selected].slice(0, 100) })} title="No API credits used">Cost-based preview</button>
          <button type="button" className={btnGhost} disabled={!f.category} onClick={() => setCostTarget({ category: f.category })} title={f.category ? 'No API credits used' : 'Choose a category first'}>Preview category</button>
          <button type="button" className={btnPrimary} disabled={!approvable.length} onClick={() => setBulk(true)}>Approve selected ({approvable.length})</button>
          {selected.size > 0 && <button type="button" className="text-xs underline" onClick={() => setSelected(new Set())}>Clear</button>}
        </div>
      </Panel>
      <Panel>
        <LoadState loading={list.loading && !list.data} error={list.error} onRetry={list.reload} empty={list.data && !rows.length ? 'No products match.' : null}>
          {list.data && (
            <>
              <Table>
                <thead><tr><Th> </Th><Th>Product</Th><Th>Cost</Th><Th>Regular</Th><Th>Sale</Th><Th>Market (delivered)</Th><Th>Recommended</Th><Th>Net profit</Th><Th>Status</Th><Th> </Th></tr></thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id}>
                      <Td><input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} /></Td>
                      <Td><p className="max-w-[15rem] truncate font-semibold">{p.name}</p><p className="text-xs text-forest/55">{p.category} {p.has_custom_price && <Badge tone="gray">custom price</Badge>} {p.promo_state && <Badge tone="blue">{p.promo_state === 'scheduled' ? 'promo soon' : 'promo'}</Badge>} {p.locked && <Badge tone="red">locked</Badge>} {p.is_mock && <Badge tone="gold">mock</Badge>}</p></Td>
                      <Td>{money(p.supplier_cost)}</Td><Td>{money(p.regular_price)}</Td><Td>{p.sale_price ? money(p.sale_price) : '—'}</Td>
                      <Td>{p.market.median ? <>{money(p.market.median)}<span className="block text-xs text-forest/55">{p.matches} matches · {p.stores} stores</span></> : '—'}</Td>
                      <Td>{p.recommended_price ? <><strong>{money(p.recommended_price)}</strong><span className="block text-xs text-forest/55">{p.change_percent > 0 ? '+' : ''}{pct(p.change_percent)}</span><SourceBadge source={p.rec_source} /></> : '—'}</Td>
                      <Td>{p.est_net_profit == null ? (p.current_net_profit == null ? <span className="text-xs text-red-700">needs settings</span> : `${money(p.current_net_profit)} now`) : <>{money(p.est_net_profit)}<span className="block text-xs text-forest/55">{pct(p.est_margin_percent)} margin</span></>}</Td>
                      <Td>{p.classification ? <Badge tone={CLASS[p.classification][0]}>{CLASS[p.classification][1]}</Badge> : <span className="text-xs text-forest/55">Not scanned</span>}{p.stale && <span className="block text-xs text-amber-800">stale</span>}{p.last_scan_at && <span className="block text-xs text-forest/55">{dateTime(p.last_scan_at)}</span>}</Td>
                      <Td><button type="button" className="font-bold underline" onClick={() => setDetail(p.id)}>Details</button></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pager page={page} pageSize={list.data.page_size} total={list.data.total} onPage={setPage} />
            </>
          )}
        </LoadState>
      </Panel>
      {scan && <ScanDialog target={scan} onClose={() => setScan(null)} onStarted={() => { setSelected(new Set()); refresh(); }} />}
      {detail && <Detail id={detail} onClose={() => setDetail(null)} onChanged={refresh} openScan={(t) => { setDetail(null); setScan(t); }} openRule={(preset) => setRules(preset)} />}
      {rules && o && <RulesDialog categories={o.categories} preset={rules} onClose={() => setRules(null)} onDone={refresh} />}
      {costTarget && <CostPreview target={costTarget} onClose={() => setCostTarget(null)} onDone={() => { setSelected(new Set()); refresh(); }} />}
      {settingsOpen && o && <SettingsDialog settings={o.settings} onClose={() => setSettingsOpen(false)} onDone={refresh} />}
      {bulk && (
        <Confirm title={`Approve ${approvable.length} recommended price(s)?`} confirmLabel="Approve and apply" busy={busy} onClose={() => setBulk(false)}
          message="Each price is re-verified against the current supplier cost, price, lock state, promotions and profit floor. Anything that no longer passes is skipped and reported."
          onConfirm={async () => {
            const r = await run('/smart-pricing/approve', { items: approvable.map((p) => ({ product_id: p.id, version: p.version, recommended_price: p.recommended_price, replace_existing: replaceAll })) },
              (x) => `${x.applied} applied, ${x.rejected} skipped${x.rejected ? `: ${x.results.find((y) => !y.ok)?.error}` : ''}`);
            if (r) { setBulk(false); setSelected(new Set()); }
          }}>
          {approvable.some((p) => p.has_custom_price) && <label className="mt-3 flex items-start gap-2 rounded-lg bg-gold/15 p-2 text-sm font-bold"><input type="checkbox" className="mt-1" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />Some selected products have a manually set price. Tick to allow replacing those (otherwise they are skipped).</label>}
        </Confirm>
      )}
    </div>
  );
}
