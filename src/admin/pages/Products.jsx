import { useState } from 'react';
import { Eye, EyeOff, RefreshCw, Search } from 'lucide-react';
import { useAdminData, useDebounced } from '../useAdminData';
import { Badge, Confirm, Field, LoadState, Pager, Panel, Table, Td, Th } from '../ui';
import { btnGhost, input, money } from '../fmt';
import { useAdminAction } from '../actions';

const AVAIL = { in_stock: ['green', 'In stock'], low: ['gold', 'Low stock'], unavailable: ['red', 'Unavailable'] };

function EditDialog({ p, onClose, onDone }) {
  const { busy, run } = useAdminAction(onDone);
  const [price, setPrice] = useState(p.override?.custom_price ?? '');
  const [category, setCategory] = useState(p.override?.custom_category ?? '');
  const [hidden, setHidden] = useState(p.override?.hidden ?? '');
  const belowCost = p.supplier_cost && price !== '' && Number(price) <= p.supplier_cost;
  const save = async () => {
    const body = {
      custom_price: price === '' ? null : Number(price),
      custom_category: category.trim() === '' ? null : category.trim(),
      hidden: hidden === '' ? null : hidden === 'true',
    };
    if (await run(`/products/${p.id}/override`, body, 'Saved. Live on the storefront within about 30 seconds.')) onClose();
  };
  const reset = async () => { if (await run(`/products/${p.id}/reset`, {}, 'Overrides reset to defaults.')) onClose(); };
  return (
    <Confirm title={p.name} confirmLabel="Save" busy={busy} disabled={belowCost || (price !== '' && !(Number(price) > 0))} onClose={onClose} onConfirm={save}>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-forest/65">ID {p.id} · supplier cost {money(p.supplier_cost)} · default price {money(p.default_price)}</p>
        <Field label="Custom selling price (PKR)" hint="Leave empty to use the default."><input className={input} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        {belowCost && <p className="text-xs font-bold text-red-700">Price must be above the supplier cost.</p>}
        <Field label="Custom category" hint={`Supplier category: ${p.supplier_category}`}><input className={input} maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
        <Field label="Visibility"><select className={input} value={String(hidden)} onChange={(e) => setHidden(e.target.value)}><option value="">Default</option><option value="false">Always visible</option><option value="true">Hidden</option></select></Field>
        <button type="button" className={btnGhost} disabled={busy || !p.override} onClick={reset}>Reset overrides to defaults</button>
      </div>
    </Confirm>
  );
}

export default function Products() {
  const [f, setF] = useState({ q: '', filter: 'all' });
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [edit, setEdit] = useState(null);
  const [bulk, setBulk] = useState(null);
  const q = useDebounced(f.q);
  const { data, error, loading, reload } = useAdminData('/products', { q, filter: f.filter, page, refresh });
  const { busy, run } = useAdminAction(() => { setSelected(new Set()); setRefresh(false); reload(); });
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const done = () => { setEdit(null); reload(); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold">Products</h1>
        <button type="button" className={btnGhost} onClick={() => { setRefresh(true); setPage(1); }}><RefreshCw className="h-4 w-4" />Reload supplier catalog</button>
      </div>
      <p className="text-xs leading-5 text-forest/65">Price, category and visibility changes apply to the storefront, checkout and backend validation within ~30 seconds, no redeploy. The static sitemap, Merchant feed and product page meta tags come from a snapshot taken at deploy time: redeploy the frontend to refresh them.</p>
      <Panel>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-forest/40" aria-hidden="true" />
            <input className={`${input} pl-9`} placeholder="Search by product name or ID (loads full catalog)" value={f.q} onChange={(e) => { setPage(1); setF({ ...f, q: e.target.value }); }} aria-label="Search products" /></div>
          <select className={input} value={f.filter} onChange={(e) => { setPage(1); setF({ ...f, filter: e.target.value }); }} aria-label="Filter"><option value="all">All products</option><option value="hidden">Hidden</option><option value="overridden">With overrides</option></select>
        </div>
        {selected.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-cream-deep p-3 text-sm">
            <strong>{selected.size} selected</strong>
            <button type="button" className={btnGhost} onClick={() => setBulk(true)}><EyeOff className="h-4 w-4" />Hide…</button>
            <button type="button" className={btnGhost} onClick={() => setBulk(false)}><Eye className="h-4 w-4" />Unhide…</button>
            <button type="button" className="text-xs underline" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        )}
      </Panel>
      <Panel>
        <LoadState loading={loading && !data} error={error} onRetry={reload} empty={data && !data.products.length ? 'No products found.' : null}>
          {data && (
            <>
              <Table>
                <thead><tr><Th> </Th><Th>Product</Th><Th>Category</Th><Th>Availability</Th><Th>Supplier cost</Th><Th>Website price</Th><Th>Status</Th><Th> </Th></tr></thead>
                <tbody>
                  {data.products.map((p) => (
                    <tr key={p.id} className={p.hidden ? 'bg-forest/5' : ''}>
                      <Td><input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} /></Td>
                      <Td><div className="flex items-center gap-3">{p.image ? <img src={p.image} alt="" loading="lazy" className="h-10 w-10 rounded-lg object-cover" /> : <span className="h-10 w-10 rounded-lg bg-cream-deep" />}
                        <div className="min-w-0"><p className="max-w-[16rem] truncate font-semibold">{p.name}</p><p className="text-xs text-forest/55">#{p.id}</p></div></div></Td>
                      <Td>{p.category}{p.override?.custom_category && <Badge tone="gold">custom</Badge>}</Td>
                      <Td><Badge tone={AVAIL[p.availability][0]}>{AVAIL[p.availability][1]}</Badge><span className="block text-xs text-forest/55">{p.quantity} units</span></Td>
                      <Td>{money(p.supplier_cost)}</Td>
                      <Td>{money(p.selling_price)}{p.override?.custom_price != null && <Badge tone="gold">custom</Badge>}</Td>
                      <Td>{p.hidden ? <Badge tone="red">Hidden</Badge> : <Badge tone="green">Visible</Badge>}</Td>
                      <Td><button type="button" className="font-bold underline" onClick={() => setEdit(p)}>Edit</button></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pager page={page} pageSize={data.page_size} total={data.total} onPage={setPage} />
            </>
          )}
        </LoadState>
      </Panel>
      {edit && <EditDialog p={edit} onClose={() => setEdit(null)} onDone={done} />}
      {bulk !== null && (
        <Confirm title={bulk ? 'Hide selected products?' : 'Unhide selected products?'} confirmLabel={bulk ? 'Hide products' : 'Unhide products'} danger={bulk} busy={busy}
          message={`${selected.size} product(s) will be ${bulk ? 'removed from the storefront and rejected at checkout' : 'shown on the storefront and purchasable'}. You can reverse this at any time.`}
          onClose={() => setBulk(null)}
          onConfirm={async () => { if (await run('/products/bulk', { ids: [...selected], hidden: bulk, confirm: true }, 'Updated.')) setBulk(null); }} />
      )}
    </div>
  );
}
