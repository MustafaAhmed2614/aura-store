import { useEffect } from 'react';
import { SITE_URL } from '../utils/siteInfo';

const SITE = 'Bazaar Retail';
const DEFAULT_DESCRIPTION =
  'Bazaar Retail is an online store in Pakistan. Shop everyday essentials and smart finds with Cash on Delivery and nationwide delivery.';
export const DEFAULT_OG_IMAGE = `${SITE_URL}/banners/hero-collection.jpg`;

function setMeta(name, content, attr = 'name') {
  let el = document.head.querySelector(`meta[${attr}="${name}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

// Absolute URL on the production domain (never the current host, so previews cannot become canonical).
export const absoluteUrl = (path = '/') => `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;

/**
 * Per-page head management.
 * opts: { path, image, type, noindex, jsonLd }  (path defaults to the current pathname)
 * Private/transactional pages pass { noindex: true }. Only public data is ever written here.
 */
export function usePageMeta(title, description, opts = {}) {
  const { path, image, type = 'website', noindex = false, jsonLd } = opts;
  const jsonKey = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    const fullTitle = title ? `${title} | ${SITE}` : `${SITE} | Online Shopping in Pakistan`;
    const desc = description || DEFAULT_DESCRIPTION;
    const url = absoluteUrl(path ?? window.location.pathname);
    const img = image || DEFAULT_OG_IMAGE;

    document.title = fullTitle;
    setMeta('description', desc);
    setMeta('robots', noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large');
    setCanonical(url);
    setMeta('og:site_name', SITE, 'property');
    setMeta('og:locale', 'en_PK', 'property');
    setMeta('og:type', type, 'property');
    setMeta('og:title', fullTitle, 'property');
    setMeta('og:description', desc, 'property');
    setMeta('og:url', url, 'property');
    setMeta('og:image', img, 'property');
    setMeta('twitter:card', 'summary_large_image');
    setMeta('twitter:title', fullTitle);
    setMeta('twitter:description', desc);
    setMeta('twitter:image', img);

    let script;
    if (jsonKey) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.pageJsonld = '1';
      script.textContent = jsonKey;
      document.head.querySelectorAll('script[data-seo-static]').forEach((s) => s.remove());
      document.head.appendChild(script);
    }
    return () => { if (script) script.remove(); };
  }, [title, description, path, image, type, noindex, jsonKey]);
}
