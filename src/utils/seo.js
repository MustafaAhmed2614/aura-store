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
      price: String(product.price),
      availability: Number(product.stockQuantity) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
}
