import { supabase } from './supabase';
import { formatHhcProducts } from './hhcFormat';

export const PRODUCT_CACHE_KEY = 'bazaar_products_cache_v1';

export const apiBase = () => (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export { formatHhcProducts };

function computeHasMore(data, rawProducts, page) {
  const currentPage = Number(data.current_page || page);
  const perPage = Number(data.per_page || 100);
  const total = Number(data.total);

  const more = Number.isFinite(total) && total > 0
    ? currentPage * perPage < total
    : rawProducts.length >= perPage;

  return rawProducts.length === 0 ? false : more;
}

export async function fetchProductsPage(page) {
  const baseUrl = apiBase();
  if (!baseUrl) throw new Error('Backend API URL is not configured.');

  const response = await fetch(`${baseUrl}/api/products?page=${page}`);
  if (!response.ok) throw new Error(`Products API Error: ${response.status}`);

  const data = await response.json();
  const raw = Array.isArray(data.data) ? data.data : [];

  return {
    products: formatHhcProducts(raw),
    hasMore: computeHasMore(data, raw, page)
  };
}

export async function fetchCities() {
  const baseUrl = apiBase();
  const response = await fetch(`${baseUrl}/api/cities`);
  if (!response.ok) throw new Error(`Cities API Error: ${response.status}`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

export function readProductCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(PRODUCT_CACHE_KEY) || 'null');
    if (cached && Array.isArray(cached.products)) return cached;
  } catch (error) {
    console.warn('Product cache unavailable:', error);
  }
  return null;
}

export function writeProductCache(products, hasMore) {
  try {
    localStorage.setItem(PRODUCT_CACHE_KEY, JSON.stringify({
      products,
      hasMore,
      savedAt: Date.now()
    }));
  } catch (error) {
    console.warn('Could not cache products:', error);
  }
}

// Original behaviour: Supabase `products` table is a fallback if the API fails.
export async function fetchFallbackProducts() {
  if (!supabase) return [];
  const { data } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });
  return data || [];
}
