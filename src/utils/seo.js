import { CONTACT, SITE_URL, SOCIAL } from './siteInfo.js';
import { slugify } from './format.js';

const abs = (path) => `${SITE_URL}${path}`;

// SEO-friendly product URL: /product/123-product-name. Plain /product/123 keeps working.
export const productPath = (product) => {
  const slug = slugify(product.name).slice(0, 70).replace(/-+$/, '');
  return slug && slug !== 'other' ? `/product/${product.id}-${slug}` : `/product/${product.id}`;
};
export const productIdFromParam = (param) => String(param).match(/^\d+/)?.[0] ?? String(param);

export const categoryPath = (name) => `/category/${slugify(name)}`;

export function organizationLd() {
  const sameAs = Object.values(SOCIAL).filter(Boolean);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Bazaar Retail',
    url: SITE_URL,
    logo: abs('/logo.png'),
    areaServed: 'PK',
    ...(CONTACT.email ? { email: CONTACT.email, contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: CONTACT.email, areaServed: 'PK' } } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function websiteLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Bazaar Retail',
    url: SITE_URL,
    inLanguage: 'en-PK',
    potentialAction: {
      '@type': 'SearchAction',
      target: `${SITE_URL}/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

// items: [{ label, to? }] where `to` is a site path; the last item may omit it.
export function breadcrumbLd(items, currentPath) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.label,
      item: abs(item.to || currentPath),
    })),
  };
}

// Offer price/validity. Live storefront products carry the current (sale) price; SEO snapshots carry the regular
// price plus salePrice/saleEndsAt, which only applies while it is still in the future.
function offerPricing(product) {
  const end = product.saleEndsAt ? Date.parse(product.saleEndsAt) : NaN;
  const valid = Number.isFinite(end) && end > Date.now();
  if (product.salePrice && valid) return { price: product.salePrice, priceValidUntil: product.saleEndsAt };
  if (product.originalPrice && product.originalPrice > product.price && (!product.saleEndsAt || valid)) {
    return { price: product.price, ...(valid ? { priceValidUntil: product.saleEndsAt } : {}) };
  }
  return { price: product.originalPrice || product.price };
}

// Only real catalog data: name, description, image, selling price (PKR) and stock-derived availability.
export function productLd(product, description) {
  const image = [product.image, ...(product.gallery || [])].filter(Boolean);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(description ? { description } : {}),
    ...(image.length ? { image: [...new Set(image)] } : {}),
    sku: String(product.id),
    url: abs(productPath(product)),
    offers: {
      '@type': 'Offer',
      url: abs(productPath(product)),
      priceCurrency: 'PKR',
      ...Object.fromEntries(Object.entries(offerPricing(product)).map(([k, v]) => [k, String(v)])),
      availability: Number(product.stockQuantity) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
}
