// Public, indexable static routes: one source for prerendered pages and the sitemap.
import { POLICY_LIST, POLICIES_APPROVED, POLICY_UPDATED, POLICY_VERSION } from '../content/policies.js';
import { breadcrumbLd, organizationLd, websiteLd } from '../utils/seo.js';
import { esc } from './render.js';

const HOME_DESC = 'Bazaar Retail is a Pakistan online store for electronics, beauty and personal care, fashion accessories and home & living products. Cash on Delivery and delivery across Pakistan.';
const link = (to, label) => `<a href="${to}">${esc(label)}</a>`;
const NAV = ['/shop', '/about', '/faq', '/contact', '/shipping', '/returns', '/privacy', '/terms']
  .map((p) => link(p, p.slice(1).replace(/^./, (c) => c.toUpperCase()))).join(' · ');

const page = (path, title, description, h1, extra = '', priority = 0.6, noindex = false, home = false) => ({
  path, title, description, priority, noindex,
  jsonLd: home ? [organizationLd(), websiteLd()] : [breadcrumbLd([{ label: 'Home', to: '/' }, { label: h1 }], path)],
  body: `<h1>${esc(h1)}</h1><p>${esc(description)}</p>${extra}<nav aria-label="Site">${NAV}</nav>`,
});

export const STATIC_ROUTES = [
  { ...page('/', null, HOME_DESC, 'Online shopping in Pakistan with Cash on Delivery', '', 1, false, true), changefreq: 'daily' },
  { ...page('/shop', 'Shop all products', 'Shop affordable electronics, beauty and personal care, fashion accessories and home products online in Pakistan. Cash on Delivery and nationwide delivery from Bazaar Retail.', 'All products', '', 0.9), changefreq: 'daily' },
  page('/about', 'About us', 'Bazaar Retail is a Pakistan-based online store built around simple, honest and safe shopping with Cash on Delivery.', 'About us'),
  page('/contact', 'Contact us', 'Get help with delivery, Cash on Delivery, returns and your Bazaar Retail orders.', 'Contact us', '', 0.5),
  page('/faq', 'FAQ', 'Answers about Cash on Delivery, delivery times, charges, order confirmation and returns at Bazaar Retail.', 'Frequently asked questions', '', 0.5),
  ...POLICY_LIST.map((p) => {
    const body = p.sections.map((s) => `<h2>${esc(s.h)}</h2>${(s.p || []).map((t) => `<p>${esc(t)}</p>`).join('')}${s.ul ? `<ul>${s.ul.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${s.ol ? `<ol>${s.ol.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}`).join('');
    return page(p.path, p.title, p.description, p.title, `<p>Version ${POLICY_VERSION} · Last updated ${POLICY_UPDATED}</p>${body}`, 0.3, !POLICIES_APPROVED);
  }),
];

// Unapproved policies are prerendered with noindex and kept out of the sitemap.
export const SITEMAP_STATIC = STATIC_ROUTES.filter((r) => !r.noindex);
