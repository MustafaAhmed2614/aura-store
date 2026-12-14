import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCatalogPage } from '../services/catalogService';
import { useProducts, useToast } from './useStore';

const WARMUP_RETRIES = 12; // about a minute of waiting for a cold backend before falling back

/**
 * Server-paged listing: 20 matching products per request, accurate total and has_more.
 * One in-flight request at a time; a query change aborts the old request and discards its result,
 * so quickly switching categories can never show stale products.
 * `failed` tells the caller to fall back to the legacy client-side listing.
 */
export function useServerCatalog(enabled, category, sort, q = '') {
  const { addProducts } = useProducts();
  const { toast } = useToast();
  const queryKey = `${category}|${sort}|${q}`;
  const [state, setState] = useState({ key: null, items: [], total: 0, hasMore: false, loadingMore: false, failed: false });
  // Latest callbacks via a ref so their identity can never restart a query.
  const cb = useRef({ addProducts, toast });
  useEffect(() => { cb.current = { addProducts, toast }; });
  const run = useRef({ key: null, page: 0, busy: false, controller: null });

  const fetchPage = useCallback(async (key, page, append) => {
    const r = run.current;
    r.busy = true;
    r.controller = new AbortController();
    const controller = r.controller;
    if (append) setState((s) => (s.key === key ? { ...s, loadingMore: true } : s));
    try {
      let res;
      // The backend answers 503 while its catalog warms up: keep waiting (skeleton, never "no results").
      for (let attempt = 0; ; attempt++) {
        try {
          res = await fetchCatalogPage({ category, sort, page, q, signal: controller.signal });
          break;
        } catch (error) {
          if (error.status !== 503 || attempt >= WARMUP_RETRIES) throw error;
          await new Promise((resolve) => { setTimeout(resolve, Math.min(2000 + attempt * 1000, 5000)); });
          if (controller.signal.aborted) return;
        }
      }
      if (r.key !== key) return; // switched away while loading
      r.page = page;
      cb.current.addProducts(res.products);
      setState((s) => {
        const base = append && s.key === key ? s.items : [];
        const seen = new Set(base.map((p) => String(p.id)));
        return { key, items: [...base, ...res.products.filter((p) => !seen.has(String(p.id)))], total: res.total, hasMore: res.hasMore, loadingMore: false, failed: false };
      });
    } catch (error) {
      if (controller.signal.aborted || r.key !== key) return;
      console.error('Catalog request failed:', error);
      if (append) cb.current.toast('More products could not be loaded. Please try again.', { type: 'error' });
      setState((s) => (append && s.key === key ? { ...s, loadingMore: false } : { key, items: [], total: 0, hasMore: false, loadingMore: false, failed: true }));
    } finally {
      if (r.key === key) r.busy = false;
    }
  }, [category, sort, q]);

  useEffect(() => {
    if (!enabled) return undefined;
    const r = run.current;
    r.controller?.abort();
    r.key = queryKey;
    r.page = 0;
    r.busy = false;
    // The first page only sets state after the request resolves (not synchronously).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchPage(queryKey, 1, false);
    return () => { r.controller?.abort(); };
  }, [enabled, queryKey, fetchPage]);

  const loadMore = useCallback(() => {
    const r = run.current;
    if (r.busy || r.key !== queryKey) return;
    fetchPage(queryKey, r.page + 1, true);
  }, [queryKey, fetchPage]);

  const current = state.key === queryKey;
  return {
    items: current ? state.items : [],
    total: current ? state.total : 0,
    hasMore: current && state.hasMore,
    loading: enabled && !state.failed && !current, // finding the first 20
    loadingMore: current && state.loadingMore,
    failed: current && state.failed,
    loadMore,
  };
}
