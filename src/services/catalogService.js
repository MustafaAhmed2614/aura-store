import { apiBase, formatHhcProducts } from './productService';

/** Server-side category filtering + paging (backend /api/catalog). Throws on any failure so callers can fall back. */
export async function fetchCatalogPage({ category = '', sort = 'featured', page = 1, q = '', signal }) {
  const base = apiBase();
  if (!base) throw new Error('Backend API URL is not configured.');
  const qs = new URLSearchParams({ page: String(page), sort });
  if (category) qs.set('category', category);
  if (q) qs.set('q', q);
  const res = await fetch(`${base}/api/catalog?${qs}`, { signal });
  if (!res.ok) throw Object.assign(new Error(`Catalog API Error: ${res.status}`), { status: res.status });
  const d = await res.json();
  return {
    products: formatHhcProducts(Array.isArray(d.data) ? d.data : []),
    total: Number(d.total) || 0,
    hasMore: Boolean(d.has_more),
  };
}

export async function fetchCatalogCategories() {
  const base = apiBase();
  if (!base) throw new Error('Backend API URL is not configured.');
  const res = await fetch(`${base}/api/catalog/categories`);
  if (!res.ok) throw new Error(`Catalog API Error: ${res.status}`);
  const d = await res.json();
  return Array.isArray(d.categories) ? d.categories : [];
}
