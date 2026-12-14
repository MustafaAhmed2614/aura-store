import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, Search, Tag } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import { fetchSalePage } from '../services/saleService';
import { useProducts } from '../hooks/useStore';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import EmptyState from '../components/ui/EmptyState';
import ProductGrid from '../components/ProductGrid';
import LoadMore from '../components/LoadMore';
import Countdown from '../components/Countdown';

const SORTS = { discount: 'Biggest discount', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', 'name-asc': 'Name: A to Z' };
const chip = (on) => `shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${on ? 'bg-forest text-cream' : 'bg-white text-forest ring-1 ring-forest/15 hover:bg-cream-deep'}`;

/** Server-paged sale listing. Private/transient content: noindex, never in the sitemap. */
export default function Sale() {
  usePageMeta('Sale', 'Current Bazaar Retail sale prices.', { path: '/sale', noindex: true });
  const [params, setParams] = useSearchParams();
  const category = params.get('category') || '';
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'discount';
  const urlQ = params.get('q') || '';
  const [text, setText] = useState(urlQ);
  const { addProducts } = useProducts();
  const [state, setState] = useState({ key: '', items: [], total: 0, hasMore: false, summary: null, page: 0, loadingMore: false, failed: false });
  const key = `${category}|${sort}|${urlQ}`;
  const run = useRef({ key: '', page: 0, busy: false });

  const set = useCallback((patch) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);

  // Debounced search box -> URL.
  useEffect(() => {
    if (text === urlQ) return undefined;
    const id = setTimeout(() => set({ q: text.trim() }), 400);
    return () => clearTimeout(id);
  }, [text, urlQ, set]);

  const load = useCallback(async (k, page, append, signal) => {
    run.current.busy = true;
    try {
      const res = await fetchSalePage({ category, sort, page, q: urlQ, signal });
      if (run.current.key !== k) return;
      run.current.page = page;
      addProducts(res.products);
      setState((s) => {
        const base = append && s.key === k ? s.items : [];
        const seen = new Set(base.map((p) => String(p.id)));
        return { key: k, items: [...base, ...res.products.filter((p) => !seen.has(String(p.id)))], total: res.total, hasMore: res.hasMore, summary: res.summary, loadingMore: false, failed: false };
      });
    } catch {
      if (signal?.aborted || run.current.key !== k) return;
      setState((s) => (append && s.key === k ? { ...s, loadingMore: false } : { ...s, key: k, items: [], total: 0, hasMore: false, loadingMore: false, failed: true }));
    } finally {
      if (run.current.key === k) run.current.busy = false;
    }
  }, [category, sort, urlQ, addProducts]);

  useEffect(() => {
    const controller = new AbortController();
    run.current = { key, page: 0, busy: false };
    // The first page only sets state after the request resolves (not synchronously).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(key, 1, false, controller.signal);
    return () => controller.abort();
  }, [key, load]);

  const current = state.key === key;
  const loading = !current;
  const summary = state.summary;
  const onMore = () => {
    if (run.current.busy) return;
    setState((s) => ({ ...s, loadingMore: true }));
    load(key, run.current.page + 1, true);
  };

  return (
    <div className="page-container py-8 sm:py-12">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Sale' }]} />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Limited-time prices</p>
          <h1 className="mt-2 flex items-center gap-3 font-serif text-3xl font-semibold tracking-tight sm:text-4xl"><Tag className="h-7 w-7 text-red-800" aria-hidden="true" />Sale</h1>
          {summary?.active && (
            <p className="mt-2 text-sm text-forest/75">
              Up to <strong className="text-red-800">{summary.max_percent}% off</strong>
              {summary.ends_at && <> · <Countdown endsAt={summary.ends_at} label="soonest sale ends in" /></>}
            </p>
          )}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-64"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-forest/40" aria-hidden="true" />
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search sale items" aria-label="Search sale items" className="h-10 w-full rounded-full border border-forest/20 bg-white pl-9 pr-3 text-sm focus:border-forest focus:outline-none" /></div>
          <select value={sort} onChange={(e) => set({ sort: e.target.value === 'discount' ? '' : e.target.value })} aria-label="Sort" className="h-10 rounded-full border border-forest/20 bg-white px-3 text-sm font-semibold focus:border-forest focus:outline-none">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>

      {(summary?.categories?.length > 0 || category) && (
        <div className="no-scrollbar mt-5 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Sale categories">
          <button type="button" className={chip(!category)} onClick={() => set({ category: '' })}>All sale items</button>
          {(summary?.categories || []).map((c) => <button key={c.slug} type="button" className={chip(category === c.slug)} aria-pressed={category === c.slug} onClick={() => set({ category: c.slug })}>{c.name} ({c.count})</button>)}
        </div>
      )}

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-forest/70"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />Loading sale items…</div>
        ) : state.failed ? (
          <EmptyState title="Sale items could not be loaded" text="Please check your connection and try again in a moment." />
        ) : state.items.length === 0 ? (
          <EmptyState title="No items on sale right now" text="Sales come and go. Browse the full collection in the meantime.">
            <Link to="/shop" className="mt-4 inline-flex rounded-full bg-forest px-6 py-2.5 text-sm font-bold text-cream">Shop all products</Link>
          </EmptyState>
        ) : (
          <>
            <p className="mb-4 text-sm text-forest/70">{state.total} {state.total === 1 ? 'item' : 'items'} on sale</p>
            <ProductGrid products={state.items} />
            {state.hasMore && <LoadMore shown={state.items.length} loading={state.loadingMore} onClick={onMore} />}
          </>
        )}
      </div>
    </div>
  );
}
