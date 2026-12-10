// Serves the SPA shell with real <head> tags, JSON-LD and crawlable body content for
// product and category pages, plus correct 404 status for unknown URLs.
import { esc, injectHead, plainText } from '../src/seo/render.js';
import { breadcrumbLd, categoryPath, productLd, productPath } from '../src/utils/seo.js';
import { formatPKR, slugify, unslug } from '../src/utils/format.js';

const FALLBACK_SHELL = '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Bazaar Retail</title></head><body><div id="root"></div></body></html>';
const FRESH = 'public, s-maxage=3600, stale-while-revalidate=86400';

async function shell(req) {
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const res = await fetch(`https://${host}/app-shell.html`);
    if (res.ok) return await res.text();
  } catch { /* use fallback */ }
  return FALLBACK_SHELL;
}

let snapshot = null;
// Public-fields catalog snapshot written at deploy time (scripts/build-seo-data.mjs).
async function loadCatalog(req) {
  if (snapshot && Date.now() - snapshot.at < 30 * 60 * 1000) return snapshot.products;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const res = await fetch(`https://${host}/seo/catalog.json`);
  if (!res.ok) throw new Error(`snapshot ${res.status}`);
  snapshot = { at: Date.now(), products: await res.json() };
  return snapshot.products;
}

const NOINDEX = { robots: 'noindex, nofollow' };

export default async function handler(req, res) {
  const { type, id, slug } = req.query;
  const html = await shell(req);
  const send = (status, body, cache) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', cache);
    res.status(status).send(body);
  };

  if (type === 'notfound') {
    return send(404, injectHead(html, { title: 'Page not found', description: 'This page could not be found.', path: '/', ...NOINDEX, body: '<h1>Page not found</h1><p><a href="/shop">Browse all products</a></p>' }), 'public, s-maxage=300');
  }

  let products;
  try {
    products = await loadCatalog(req);
  } catch {
    // Never break the storefront because the SEO layer cannot reach the catalog.
    return send(200, html, 'no-store');
  }

  if (type === 'product') {
    const pid = String(id || '').match(/^\d+/)?.[0];
    const product = products.find((p) => String(p.id) === pid);
    // Newer than the snapshot, or filtered out: let the SPA look it up instead of returning a false 404.
    if (!product) return send(200, html, 'public, s-maxage=300');
    const path = productPath(product);
    // Bare /product/123 permanently redirects to the SEO URL; slug variants just carry a canonical tag.
    if (/^\d+$/.test(String(id))) {
      res.setHeader('Cache-Control', FRESH);
      res.setHeader('Location', path);
      return res.status(301).end();
    }
    const desc = plainText(product.description, 500);
    const crumbs = [{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: product.category, to: categoryPath(product.category) }, { label: product.name }];
    return send(200, injectHead(html, {
      title: product.name,
      description: (desc || `${product.name} at Bazaar Retail. Cash on Delivery across Pakistan.`).slice(0, 155),
      path, type: 'product', image: product.image || undefined,
      jsonLd: [productLd(product, desc), breadcrumbLd(crumbs, path)],
      body: `<h1>${esc(product.name)}</h1><p>${esc(formatPKR(product.price))} · <a href="${categoryPath(product.category)}">${esc(product.category)}</a></p><p>${esc(desc)}</p>`,
    }), FRESH);
  }

  if (type === 'category') {
    const list = products.filter((p) => slugify(p.category) === slug);
    if (!list.length) {
      return send(404, injectHead(html, { title: 'Category not found', description: 'This category has no products.', path: '/shop', ...NOINDEX, body: '<h1>Category not found</h1><p><a href="/shop">Browse all products</a></p>' }), 'public, s-maxage=300');
    }
    const name = list[0].category || unslug(slug);
    const path = `/category/${slug}`;
    return send(200, injectHead(html, {
      title: name,
      description: `Shop ${name} online in Pakistan at Bazaar Retail. Affordable prices, Cash on Delivery and delivery across Pakistan.`,
      path, image: list.find((p) => p.image)?.image,
      jsonLd: [breadcrumbLd([{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: name }], path)],
      body: `<h1>${esc(name)}</h1><ul>${list.slice(0, 60).map((p) => `<li><a href="${productPath(p)}">${esc(p.name)}</a> — ${esc(formatPKR(p.price))}</li>`).join('')}</ul>`,
    }), FRESH);
  }

  return send(200, html, 'no-store');
}
