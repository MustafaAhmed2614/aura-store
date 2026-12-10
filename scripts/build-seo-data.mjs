// Writes public/seo/catalog.json: a public-fields-only snapshot of the live catalog.
// The build derives sitemap.xml and the Merchant feed from it, and api/render.js uses it for
// product/category head tags. Run by `vercel-build`; the products API takes several seconds per
// page, so this runs at deploy time, never per visitor. Failure is non-fatal (static pages only).
import { mkdirSync, writeFileSync } from 'node:fs';
import { formatHhcProducts } from '../src/services/hhcFormat.js';
import { isPublishable, toSeoProduct } from '../src/seo/catalog.js';

const API = (process.env.SEO_API_URL || 'https://api.bazaarretail.com').replace(/\/$/, '');
const MAX_PAGES = 200;
const CONCURRENCY = 6;

async function page(n, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(`${API}/api/products?page=${n}`, { signal: AbortSignal.timeout(45000) });
      if (!res.ok) throw new Error(String(res.status));
      return await res.json();
    } catch (e) {
      if (i === tries) throw new Error(`page ${n}: ${e.message}`);
    }
  }
}

try {
  const first = await page(1);
  const perPage = Number(first.per_page) || 100;
  const pages = Math.min(Math.ceil((Number(first.total) || perPage) / perPage), MAX_PAGES);
  const raw = [...(first.data || [])];
  for (let start = 2; start <= pages; start += CONCURRENCY) {
    const batch = [];
    for (let n = start; n < start + CONCURRENCY && n <= pages; n++) batch.push(page(n));
    (await Promise.all(batch)).forEach((d) => raw.push(...(d.data || [])));
  }
  const seen = new Set();
  const products = formatHhcProducts(raw).filter((p) => isPublishable(p) && !seen.has(p.id) && seen.add(p.id)).map(toSeoProduct);
  mkdirSync('public/seo', { recursive: true });
  writeFileSync('public/seo/catalog.json', JSON.stringify(products));
  console.log(`[seo] catalog snapshot: ${products.length} public products from ${pages} pages`);
} catch (e) {
  console.warn(`[seo] catalog snapshot skipped (${e.message}); building static pages only`);
}
