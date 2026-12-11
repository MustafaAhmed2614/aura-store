// Pure helpers (no DOM) used by the build-time prerenderer and the Vercel functions.
import { SITE_URL } from '../utils/siteInfo.js';

export const DEFAULT_IMAGE = `${SITE_URL}/banners/hero-collection.jpg`;
export const fullTitle = (t) => (t ? `${t} | Bazaar Retail` : 'Bazaar Retail | Online Shopping in Pakistan');

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Supplier descriptions contain HTML and entities; reduce to safe plain text.
export function plainText(html, max = 500) {
  return String(html || '')
    .replace(/<[^>]*>?/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

// Crawlable text stays in the served HTML but is visually hidden, so users never see an unstyled
// flash before React mounts (React replaces it with the same page content).
const HIDDEN = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';

/** Insert page-specific head tags and crawlable body HTML into the built index.html shell. */
export function injectHead(html, o) {
  const { title, description, path, robots = 'index, follow, max-image-preview:large', type = 'website', image = DEFAULT_IMAGE, jsonLd = [], body = '' } = o;
  const url = `${SITE_URL}${path}`;
  const t = fullTitle(title);
  const tags = [
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="${esc(robots)}" />`,
    `<meta property="og:site_name" content="Bazaar Retail" />`,
    `<meta property="og:locale" content="en_PK" />`,
    `<meta property="og:type" content="${esc(type)}" />`,
    `<meta property="og:title" content="${esc(t)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(t)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    ...jsonLd.map((d) => `<script type="application/ld+json" data-seo-static="1">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`),
  ].join('\n    ');
  return html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(t)}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/, '')
    .replace('</head>', `    ${tags}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><div data-seo-body style="${HIDDEN}">${body}</div></div>`);
}

export const sitemapXml = (urls) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(SITE_URL + u.path)}</loc><changefreq>${u.changefreq || 'weekly'}</changefreq><priority>${u.priority ?? 0.5}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
