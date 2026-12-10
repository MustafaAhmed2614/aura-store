// What the SEO layer may publish. Only public fields are kept: never the wholesale cost.
// Extra safety net on top of the storefront's own exclusions: obvious demo/test products stay out
// of metadata, sitemaps and feeds.
const DEMO_NAME = /\b(test|demo|dummy|sample)\b/i;
export const SEO_EXCLUDED_IDS = new Set([]); // add product ids here to hide them from SEO output

export const isPublishable = (p) =>
  p && p.name && Number(p.price) > 0 && !SEO_EXCLUDED_IDS.has(Number(p.id)) && !DEMO_NAME.test(p.name);

export const toSeoProduct = (p) => ({
  id: p.id,
  name: p.name,
  price: p.price,
  image: p.image || '',
  category: p.category || '',
  description: String(p.description || '').slice(0, 400),
  stockQuantity: p.stockQuantity,
});
