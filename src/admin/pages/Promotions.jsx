import { useEffect, useMemo, useState } from 'react';
import { Pause, Pencil, Play, Plus, Search, Square, X } from 'lucide-react';
import { useAdminData, useDebounced } from '../useAdminData';
import { adminPost } from '../api';
import { Badge, Confirm, Field, LoadState, Panel, Table, Td, Th } from '../ui';
import { btnGhost, btnPrimary, dateTime, input, money } from '../fmt';
import { useAdminAction } from '../actions';
import Overlay from '../../components/ui/Overlay';

const TONE = { active: 'green', scheduled: 'blue', paused: 'gold', expired: 'gray' };
const TABS = ['all', 'active', 'scheduled', 'paused', 'expired'];
const KIND = { percent: 'Percentage off', fixed: 'Fixed amount off', price: 'Custom sale price' };

// Pakistan time (UTC+5, no DST) <-> <input type="datetime-local">
const toPkt = (iso) => (iso ? new Date(new Date(iso).getTime() + 5 * 3600e3).toISOString().slice(0, 16) : '');
const fromPkt = (local) => (local ? `${local}:00+05:00` : null);
const describe = (p) => (p.discount_type === 'percent' ? `${Number(p.discount_value)}% off` : p.discount_type === 'fixed' ? `${money(p.discount_value)} off` : `Sale price ${money(p.discount_value)}`);

function ProductPicker({ picked, setPicked }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data } = useAdminData('/promotions/catalog', { q: dq });
  return (
    <div>
      <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-forest/40" aria-hidden="true" />
        <input className={`${input} pl-9`} placeholder="Search products by name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" /></div>
      <ul className="mt-2 max-h-44 divide-y divide-forest/5 overflow-y-auto rounded-xl border border-forest/10">
        {(data?.products || []).map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
            <span className="min-w-0 truncate">{p.name} <span className="text-xs text-forest/55">· {money(p.price)}</span></span>
            <button type="button" className="shrink-0 text-xs font-bold underline disabled:no-underline disabled:opacity-40" disabled={picked.has(p.id)}
              onClick={() => setPicked((m) => new Map(m).set(p.id, p.name))}>{picked.has(p.id) ? 'Added' : 'Add'}</button>
          </li>
        ))}
        {data && !data.products.length && <li className="px-3 py-3 text-sm text-forest/60">No matches.</li>}
      </ul>
      {picked.size > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[...picked].map(([id, name]) => (
            <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-cream-deep px-2.5 py-1 text-xs font-semibold">
              <span className="max-w-[14rem] truncate">{name}</span>
              <button type="button" aria-label={`Remove ${name}`} onClick={() => setPicked((m) => { const n = new Map(m); n.delete(id); return n; })}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Editor({ promo, onClose, onDone }) {
  const editing = Boolean(promo);
  const [name, setName] = useState(promo?.name || '');
  const [scope, setScope] = useState(promo?.scope_type || 'products');
  const [picked, setPicked] = useState(() => new Map((promo?.product_ids || []).map((id) => [id, `Product #${id}`])));
  const [cats, setCats] = useState(() => new Set(promo?.categories || []));
  const [kind, setKind] = useState(promo?.discount_type || 'percent');
  const [value, setValue] = useState(promo ? String(Number(promo.discount_value)) : '');
  const [start, setStart] = useState(promo && new Date(promo.starts_at) > new Date() ? toPkt(promo.starts_at) : '');
  const [end, setEnd] = useState(toPkt(promo?.ends_at));
  const [ack, setAck] = useState(false);
  const [preview, setPreview] = useState({ key: '', data: null, error: null });
  const { data: catData } = useAdminData('/promotions/catalog', { page: 1 });
  const { busy, run } = useAdminAction();

  const body = useMemo(() => ({
    name: name.trim() || 'Untitled', scope_type: scope,
    product_ids: scope === 'products' ? [...picked.keys()] : [], categories: scope === 'category' ? [...cats] : [],
    discount_type: kind, discount_value: Number(value) || 0.01, starts_at: fromPkt(start), ends_at: fromPkt(end), exclude_blocked: ack,
  }), [name, scope, picked, cats, kind, value, start, end, ack]);
  const ready = (scope === 'products' ? picked.size > 0 : cats.size > 0) && Number(value) > 0;
  const key = JSON.stringify({ ...body, name: '', exclude_blocked: false });
  const debounced = useDebounced(key, 500);

  useEffect(() => {
    if (!ready || debounced !== key) return undefined;
    let live = true;
    adminPost('/promotions/preview', JSON.parse(debounced))
      .then((data) => live && setPreview({ key: debounced, data, error: null }))
      .catch((error) => live && setPreview({ key: debounced, data: null, error }));
    return () => { live = false; };
  }, [debounced, key, ready]);

  const current = preview.key === key ? preview : { data: null, error: null };
  const pv = current.data;
  const canSave = ready && name.trim() && pv && pv.eligible > 0 && (pv.blocked === 0 || ack);
  const save = async () => {
    const path = editing ? `/promotions/${promo.id}/update` : '/promotions';
    if (await run(path, body, editing ? 'Promotion updated.' : 'Promotion saved.')) onDone();
  };

  return (
    <Overlay onClose={onClose} label={editing ? 'Edit promotion' : 'New promotion'} maxWidth="max-w-4xl" panelClassName="rounded-2xl p-5">
      <h2 className="font-serif text-xl font-semibold text-forest">{editing ? 'Edit promotion' : 'New promotion'}</h2>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Name (internal)"><input className={input} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Winter clearance" /></Field>
          <Field label="Applies to">
            <select className={input} value={scope} onChange={(e) => setScope(e.target.value)}><option value="products">Selected products</option><option value="category">Entire categories</option></select>
          </Field>
          {scope === 'products' ? <ProductPicker picked={picked} setPicked={setPicked} /> : (
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-forest/10 p-2">
              {(catData?.categories || []).map((c) => (
                <label key={c.slug} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cats.has(c.name)} onChange={() => setCats((s) => { const n = new Set(s); if (n.has(c.name)) n.delete(c.name); else n.add(c.name); return n; })} />{c.name} <span className="text-xs text-forest/55">({c.count})</span></label>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount type"><select className={input} value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label={kind === 'percent' ? 'Percent (1–90)' : 'Amount (PKR)'}><input className={input} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          </div>
          <Field label="Starts (Pakistan time)" hint="Leave empty to start immediately."><input type="datetime-local" className={input} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Ends (Pakistan time)" hint="Leave empty for no end date. Ends are enforced by the server to the second."><input type="datetime-local" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
      </div>

      <div className="mt-4">
        <h3 className="text-xs font-bold uppercase tracking-wide text-forest/60">Profit preview (before activation)</h3>
        {!ready && <p className="mt-2 text-sm text-forest/60">Choose products or categories and a discount to see prices, cost and profit.</p>}
        {ready && !pv && !current.error && <p className="mt-2 text-sm text-forest/60">Calculating…</p>}
        {current.error && <p role="alert" className="mt-2 text-sm font-bold text-red-700">{current.error.message}</p>}
        {pv && (
          <>
            <p className="mt-2 text-sm">{pv.eligible} product(s) will be discounted{pv.blocked > 0 && <> · <strong className="text-red-700">{pv.blocked} blocked</strong> (would sell below the minimum profit of {money(pv.settings.min_profit)}{pv.settings.fee_percent ? ` + ${pv.settings.fee_percent}% fees` : ''})</>}.{pv.truncated && ' Showing the first 200 rows.'}</p>
            <div className="mt-2 max-h-60 overflow-y-auto rounded-xl border border-forest/10">
              <Table>
                <thead><tr><Th>Product</Th><Th>Original</Th><Th>Sale</Th><Th>Supplier cost</Th><Th>Est. profit</Th><Th>Margin</Th></tr></thead>
                <tbody>
                  {pv.rows.map((r) => (
                    <tr key={r.id} className={r.blocked ? 'bg-red-50' : ''}>
                      <Td><span className="block max-w-[14rem] truncate font-semibold">{r.name}</span>{r.reason && <span className="text-xs font-bold text-red-700">{r.reason}</span>}</Td>
                      <Td>{money(r.regular_price)}</Td><Td>{money(r.sale_price)} <span className="text-xs text-forest/55">-{r.discount_percent}%</span></Td>
                      <Td>{money(r.supplier_cost)}</Td><Td className={r.estimated_profit < 0 ? 'font-bold text-red-700' : ''}>{money(r.estimated_profit)}</Td><Td>{r.margin_percent == null ? '—' : `${r.margin_percent}%`}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
            <p className="mt-1 text-xs text-forest/55">{pv.note}</p>
            {pv.blocked > 0 && pv.eligible > 0 && (
              <label className="mt-2 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />Exclude the blocked products and discount only the rest.</label>
            )}
          </>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
        <button type="button" className={btnPrimary} disabled={!canSave || busy} onClick={save}>{editing ? 'Save changes' : start ? 'Schedule promotion' : 'Activate promotion'}</button>
      </div>
    </Overlay>
  );
}

function Guard() {
  const { data, reload } = useAdminData('/promotions', {});
  const s = data?.settings;
  const [profit, setProfit] = useState('');
  const [fee, setFee] = useState('');
  const { busy, run } = useAdminAction(reload);
  const shownProfit = profit === '' ? String(s?.min_profit ?? '') : profit;
  const shownFee = fee === '' ? String(s?.fee_percent ?? '') : fee;
  if (!s) return null;
  return (
    <Panel title="Profit protection">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Minimum profit per unit (PKR)"><input className={`${input} w-40`} inputMode="decimal" value={shownProfit} onChange={(e) => setProfit(e.target.value)} /></Field>
        <Field label="Fees (% of sale price)"><input className={`${input} w-32`} inputMode="decimal" value={shownFee} onChange={(e) => setFee(e.target.value)} /></Field>
        <button type="button" className={btnGhost} disabled={busy || (profit === '' && fee === '')}
          onClick={() => run('/settings', { business: { promo_min_profit: Number(shownProfit), promo_fee_percent: Number(shownFee) } }, 'Profit protection saved.')}>Save</button>
      </div>
      <p className="mt-2 text-xs text-forest/60">No sale can price a product below supplier cost + this minimum profit (after fees). Unsafe products are skipped automatically, even on live promotions.</p>
    </Panel>
  );
}

export default function Promotions() {
  const [tab, setTab] = useState('all');
  const [editor, setEditor] = useState(null); // null | 'new' | promo
  const [ending, setEnding] = useState(null);
  const { data, error, loading, reload } = useAdminData('/promotions', { state: tab });
  const { busy, run } = useAdminAction(reload);
  const counts = data?.counts || {};
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Sales &amp; Promotions</h1>
        <button type="button" className={btnPrimary} onClick={() => setEditor('new')}><Plus className="h-4 w-4" />New promotion</button>
      </div>
      <p className="text-xs leading-5 text-forest/65">Promotions change what customers pay on the storefront, search, cart and checkout within seconds. The best single discount applies to a product (discounts never stack), and your regular prices are never modified.</p>
      <Guard />
      <Panel>
        <div className="mb-3 flex flex-wrap gap-2" role="tablist">
          {TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize ${tab === t ? 'bg-forest text-cream' : 'bg-cream-deep text-forest hover:bg-forest/10'}`}>{t}{t !== 'all' && ` (${counts[t] ?? 0})`}</button>
          ))}
        </div>
        <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.promotions.length ? 'No promotions here yet.' : null}>
          {data && (
            <Table>
              <thead><tr><Th>Name</Th><Th>Applies to</Th><Th>Discount</Th><Th>Runs (Pakistan time)</Th><Th>State</Th><Th> </Th></tr></thead>
              <tbody>
                {data.promotions.map((p) => (
                  <tr key={p.id}>
                    <Td><span className="font-semibold">{p.name}</span></Td>
                    <Td>{p.scope_type === 'category' ? p.categories.join(', ') : `${p.product_ids.length} product(s)`}</Td>
                    <Td>{describe(p)}</Td>
                    <Td className="text-xs">{dateTime(p.starts_at)}<br />→ {p.ends_at ? dateTime(p.ends_at) : 'no end date'}</Td>
                    <Td><Badge tone={TONE[p.state]}>{p.state}</Badge></Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        {p.state !== 'expired' && <button type="button" className={btnGhost} onClick={() => setEditor(p)} aria-label={`Edit ${p.name}`}><Pencil className="h-3.5 w-3.5" />Edit</button>}
                        {(p.state === 'active' || p.state === 'scheduled') && <button type="button" className={btnGhost} disabled={busy} onClick={() => run(`/promotions/${p.id}/pause`, {}, 'Promotion paused.')}><Pause className="h-3.5 w-3.5" />Pause</button>}
                        {p.state === 'paused' && <button type="button" className={btnGhost} disabled={busy} onClick={() => run(`/promotions/${p.id}/activate`, {}, 'Promotion activated.')}><Play className="h-3.5 w-3.5" />Activate</button>}
                        {p.state !== 'expired' && <button type="button" className={btnGhost} onClick={() => setEnding(p)}><Square className="h-3.5 w-3.5" />End</button>}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </LoadState>
      </Panel>
      {editor && <Editor promo={editor === 'new' ? null : editor} onClose={() => setEditor(null)} onDone={() => { setEditor(null); reload(); }} />}
      {ending && (
        <Confirm title="End promotion now?" danger confirmLabel="End promotion" busy={busy} onClose={() => setEnding(null)}
          message={`"${ending.name}" stops immediately and regular prices return. This cannot be undone (you can create a new promotion).`}
          onConfirm={async () => { if (await run(`/promotions/${ending.id}/end`, {}, 'Promotion ended.')) setEnding(null); }} />
      )}
    </div>
  );
}
