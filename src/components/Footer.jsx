import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, ChevronDown, Headphones, Mail, Truck } from 'lucide-react';
import Logo from './Logo';
import { useProducts } from '../hooks/useStore';
import { BUSINESS, CONTACT, SOCIAL } from '../utils/siteInfo';

const link = 'inline-block text-cream/80 transition duration-200 hover:translate-x-0.5 hover:text-gold-light';
const heading = 'text-xs font-bold uppercase tracking-[0.18em] text-gold';

const QUICK = [['/', 'Home'], ['/shop', 'All products'], ['/wishlist', 'Wishlist'], ['/cart', 'Cart'], ['/account/orders', 'My orders'], ['/about', 'About us']];
const SUPPORT = [['/faq', 'FAQ'], ['/contact', 'Contact us'], ['/shipping', 'Shipping & delivery'], ['/returns', 'Returns & refunds'], ['/cancellation', 'Cancellation']];
const LEGAL = [['/terms', 'Terms & Conditions'], ['/privacy', 'Privacy Policy'], ['/payment', 'Payment Policy'], ['/cookies', 'Cookie Policy'], ['/disclaimer', 'Disclaimer']];

// Brand marks are not in the icon set, so they are small inline SVGs (no new dependency).
const InstagramIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.3" cy="6.7" r="0.9" fill="currentColor" stroke="none" />
  </svg>
);
const WhatsAppIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
    <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.9L2 22l5.25-1.37A9.9 9.9 0 1 0 12.04 2Zm0 1.8a8.1 8.1 0 1 1-4.16 15.06l-.3-.18-3.1.8.83-3.02-.2-.31A8.1 8.1 0 0 1 12.04 3.8Zm-3.1 4.1c-.17 0-.45.06-.69.32-.24.26-.9.88-.9 2.15s.92 2.5 1.05 2.67c.13.17 1.8 2.88 4.45 3.92 2.2.87 2.65.7 3.12.65.48-.04 1.54-.63 1.76-1.24.22-.6.22-1.13.15-1.24-.06-.1-.24-.17-.5-.3-.26-.13-1.54-.76-1.78-.85-.24-.09-.41-.13-.59.13-.17.26-.67.85-.82 1.02-.15.18-.3.2-.57.07-.26-.13-1.1-.4-2.1-1.3-.77-.7-1.3-1.55-1.45-1.81-.15-.26-.02-.4.11-.53.12-.12.26-.3.4-.46.13-.15.17-.26.26-.44.09-.17.04-.33-.02-.46-.07-.13-.59-1.42-.8-1.94-.21-.5-.43-.43-.59-.44h-.5Z" />
  </svg>
);

// "+923428171733" -> "+92 342 8171733"
const prettyPhone = (n) => n.replace(/^(\+92)(\d{3})(\d+)$/, '$1 $2 $3');

function Column({ title, items }) {
  const [open, setOpen] = useState(false);
  return (
    <nav aria-label={title} className="border-b border-gold/20 lg:border-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between py-3.5 text-left lg:pointer-events-none lg:cursor-default lg:py-0 lg:pb-4">
        <h2 className={heading}>{title}</h2>
        <ChevronDown className={`h-4 w-4 text-gold transition-transform lg:hidden ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <ul className={`space-y-2.5 pb-4 text-sm lg:block lg:pb-0 ${open ? 'block' : 'hidden'}`}>
        {items.map(([to, label]) => <li key={to}><Link className={link} to={to}>{label}</Link></li>)}
      </ul>
    </nav>
  );
}

const card = 'group flex min-w-0 items-center gap-3 rounded-2xl border border-gold/25 bg-white/5 px-3 py-2 transition duration-200 hover:-translate-y-0.5 hover:border-gold hover:bg-white/10';
const iconBox = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold-light transition group-hover:bg-gold group-hover:text-forest-deep';

export default function Footer() {
  const { categories } = useProducts();
  const cats = categories.slice(0, 6).map((c) => [`/category/${c.slug}`, c.name]);
  return (
    <footer className="on-dark mt-14 border-t-4 border-gold bg-forest text-cream">
      <div className="border-b border-gold/20 bg-forest-deep/60">
        <ul className="page-container grid grid-cols-1 gap-2 py-3 text-sm font-semibold sm:grid-cols-3">
          {[[Banknote, 'Cash on Delivery'], [Truck, 'Nationwide Delivery'], [Headphones, 'Customer Support']].map(([Icon, label]) => (
            <li key={label} className="flex items-center justify-center gap-2.5 text-cream/90"><Icon className="h-5 w-5 text-gold" aria-hidden="true" />{label}</li>
          ))}
        </ul>
      </div>

      <div className="page-container grid gap-x-8 gap-y-5 pb-4 pt-8 lg:grid-cols-[minmax(20rem,1.7fr)_repeat(4,minmax(0,1fr))]">
        <div className="space-y-4 lg:pr-4">
          <Logo dark />
          <p className="max-w-sm text-sm leading-7 text-cream/80">Everyday essentials and smart finds delivered across Pakistan with Cash on Delivery.</p>
          <div className="grid gap-2">
            {SOCIAL.instagram && (
              <a href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer" className={card} aria-label="Follow Bazaar Retail on Instagram, @bazaarretailpk">
                <span className={iconBox}><InstagramIcon className="h-5 w-5" /></span>
                <span className="min-w-0 leading-tight"><span className="block text-sm font-bold">@bazaarretailpk</span><span className="block text-xs text-cream/75">Follow us on Instagram</span></span>
              </a>
            )}
            {CONTACT.whatsappUrl && (
              <a href={CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className={card} aria-label={`WhatsApp customer support ${prettyPhone(CONTACT.whatsapp)}`}>
                <span className={iconBox}><WhatsAppIcon className="h-5 w-5" /></span>
                <span className="min-w-0 leading-tight"><span className="block text-xs text-cream/75">WhatsApp customer support</span><span className="block text-sm font-bold">{prettyPhone(CONTACT.whatsapp)}</span></span>
              </a>
            )}
            {CONTACT.email && (
              <a href={`mailto:${CONTACT.email}`} className={card} aria-label={`Email customer support ${CONTACT.email}`}>
                <span className={iconBox}><Mail className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 leading-tight"><span className="block text-xs text-cream/75">Email customer support</span><span className="block break-all text-sm font-bold lg:whitespace-nowrap lg:break-normal">{CONTACT.email}</span></span>
              </a>
            )}
            {CONTACT.phone && <a className={link} href={`tel:${CONTACT.phone}`}>{CONTACT.phone}</a>}
            {BUSINESS.address && <p className="text-sm text-cream/80">{BUSINESS.address}</p>}
          </div>
        </div>
        <Column title="Quick Links" items={QUICK} />
        {cats.length > 0 && <Column title="Shop Categories" items={cats} />}
        <Column title="Customer Support" items={SUPPORT} />
        <Column title="Legal & Information" items={LEGAL} />
      </div>

      <div className="border-t border-gold/25">
        {/* Bottom padding on mobile keeps the floating chat button from covering this text. */}
        <div className="page-container flex flex-col items-center justify-between gap-2 py-4 pb-24 text-center text-xs text-cream/75 sm:flex-row sm:pb-4 sm:text-left">
          <p>© {new Date().getFullYear()} {BUSINESS.legalName || 'Bazaar Retail'}. All rights reserved.</p>
          <p>Cash on Delivery · Delivery across Pakistan</p>
        </div>
      </div>
    </footer>
  );
}
