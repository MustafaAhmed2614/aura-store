import { useEffect, useState } from 'react';
import { fetchSaleSummary } from '../services/saleService';

// One shared summary for banner + nav, refreshed at most once a minute (and when the tab becomes visible).
const TTL = 60_000;
const store = { data: null, at: 0, inflight: null, subs: new Set() };

function refresh(force = false) {
  if (store.inflight || (!force && Date.now() - store.at < TTL)) return;
  store.inflight = fetchSaleSummary()
    .then((d) => { store.data = d; })
    .catch(() => { /* keep the last good summary; a failed fetch must never invent a sale */ })
    .finally(() => { store.at = Date.now(); store.inflight = null; store.subs.forEach((f) => f(store.data)); });
}

/** Live sale summary { active, max_percent, ends_at, count, categories } or null while unknown/inactive. */
export function useSaleInfo() {
  const [data, setData] = useState(store.data);
  useEffect(() => {
    store.subs.add(setData);
    refresh();
    const timer = setInterval(() => refresh(true), TTL);
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { store.subs.delete(setData); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, []);
  return data?.active ? data : null;
}
