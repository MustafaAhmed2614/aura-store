import { apiBase, formatHhcProducts } from './productService';
import { setServerTime } from '../utils/sale';

async function get(path, params, signal) {
  const base = apiBase();
  if (!base) throw new Error('Backend API URL is not configured.');
  const res = await fetch(`${base}${path}?${new URLSearchParams(params)}`, { signal });
  if (!res.ok) throw Object.assign(new Error(`Sale API Error: ${res.status}`), { status: res.status });
  const d = await res.json();
  if (d.server_time) setServerTime(d.server_time);
  return d;
}

export async function fetchSaleSummary(signal) {
  return get('/api/sale/summary', {}, signal);
}

export async function fetchSalePage({ category = '', sort = 'discount', page = 1, q = '', signal }) {
  const params = { page: String(page), sort };
  if (category) params.category = category;
  if (q) params.q = q;
  const d = await get('/api/sale', params, signal);
  return {
    products: formatHhcProducts(Array.isArray(d.data) ? d.data : []),
    total: Number(d.total) || 0,
    hasMore: Boolean(d.has_more),
    summary: d.summary || null,
  };
}
