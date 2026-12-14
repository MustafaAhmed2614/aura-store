import { Link } from 'react-router-dom';
import { ArrowRight, Banknote, Headset, RotateCcw, Truck } from 'lucide-react';
import { organizationLd, websiteLd } from '../utils/seo';
import { usePageMeta } from '../hooks/usePageMeta';
import Hero from '../components/Hero';
import SaleBanner from '../components/SaleBanner';
import CategoryCard from '../components/CategoryCard';
import ProductGrid from '../components/ProductGrid';
import Reveal from '../components/ui/Reveal';
import { ProductGridSkeleton } from '../components/ui/Skeletons';
import { useProducts } from '../hooks/useStore';
import { BENEFITS } from '../utils/siteInfo';

const ICONS = { cod: Banknote, truck: Truck, returns: RotateCcw, support: Headset };

function SectionHead({ eyebrow, title, to, cta = 'View all' }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 sm:mb-8">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="mt-2 font-serif text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
      </div>
      {to && (
        <Link to={to} className="hidden shrink-0 items-center gap-1.5 text-sm font-bold underline-offset-4 hover:underline sm:inline-flex">
          {cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

export default function Home() {
  usePageMeta(
    null,
    'Bazaar Retail is a Pakistan online store for electronics, beauty and personal care, fashion accessories and home & living products. Cash on Delivery and delivery across Pakistan.',
    { path: '/', jsonLd: [organizationLd(), websiteLd()] }
  );
  const { products, categories, loading } = useProducts();

  const featured = products.slice(0, 8);
  const featuredIds = new Set(featured.map((p) => String(p.id)));
  // Curated picks: one product from each of the larger categories (no sales data implied).
  const curated = [...categories]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((c) => products.find((p) => p.category === c.name && !featuredIds.has(String(p.id))))
    .filter(Boolean);
  const topCategories = [...categories].sort((a, b) => b.count - a.count).slice(0, 6);

  return (
    <>
      <Hero />
      <SaleBanner />

      <section aria-label="Shopping benefits" className="border-b border-forest/10 bg-white">
        <ul className="page-container grid grid-cols-2 gap-x-4 gap-y-5 py-6 lg:grid-cols-4">
          {BENEFITS.map((b) => {
            const Icon = ICONS[b.icon];
            return (
              <li key={b.title} className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-cream-deep text-forest"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="text-[13px] font-bold leading-tight sm:text-sm">{b.title}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="categories" className="page-container scroll-mt-32 pt-14 sm:pt-20">
        <Reveal>
          <SectionHead eyebrow="Browse" title="Shop by category" to="/shop" cta="All products" />
          {loading && categories.length === 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3" role="status" aria-label="Loading categories">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-[4/3] rounded-2xl" />)}
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {topCategories.map((c) => <li key={c.slug}><CategoryCard category={c} /></li>)}
            </ul>
          )}
        </Reveal>
      </section>

      <section className="page-container pt-14 sm:pt-20">
        <Reveal>
          <SectionHead eyebrow="From the collection" title="Featured products" to="/shop" />
          {loading && featured.length === 0 ? <ProductGridSkeleton count={8} /> : <ProductGrid products={featured} />}
        </Reveal>
      </section>

      <section className="page-container pt-14 sm:pt-20" aria-label="Promotions">
        <Reveal className="grid gap-4 md:grid-cols-2 md:gap-6">
          <div className="on-dark relative flex min-h-[280px] overflow-hidden rounded-3xl bg-forest text-cream">
            <div className="relative z-10 flex max-w-[62%] flex-col justify-center p-6 sm:p-9">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-gold-light">Pay on delivery</p>
              <h3 className="mt-2 font-serif text-2xl font-semibold leading-tight sm:text-3xl">Pay when it arrives.</h3>
              <p className="mt-3 text-sm leading-6 text-cream/80">Cash on Delivery on every order. Inspect your parcel, then pay the courier.</p>
              <Link to="/shipping" className="mt-5 inline-flex w-fit items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-bold text-forest-deep transition hover:bg-gold-light">How delivery works <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
            <img src="/banners/hero-collection.jpg" alt="" loading="lazy" decoding="async" width="857" height="770" className="hero-fade-x absolute inset-y-0 right-0 h-full w-[48%] object-cover object-left" aria-hidden="true" />
          </div>

          <div className="relative flex min-h-[280px] overflow-hidden rounded-3xl border border-forest/10 bg-[#F6EDE0]">
            <div className="relative z-10 flex max-w-[62%] flex-col justify-center p-6 sm:p-9">
              <p className="eyebrow">Easy returns</p>
              <h3 className="mt-2 font-serif text-2xl font-semibold leading-tight sm:text-3xl">7 days to request a return.</h3>
              <p className="mt-3 text-sm leading-6 text-forest/80">If an item arrives damaged or incorrect, we will make it right.</p>
              <Link to="/returns" className="mt-5 inline-flex w-fit items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-bold text-cream transition hover:bg-forest-soft">Returns policy <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </div>
            <img src="/banners/hero-trendy.jpg" alt="" loading="lazy" decoding="async" width="869" height="887" className="hero-fade-x absolute inset-y-0 right-0 h-full w-[48%] object-cover object-left" aria-hidden="true" />
          </div>
        </Reveal>
      </section>

      {curated.length > 0 && (
        <section className="page-container pt-14 sm:pt-20">
          <Reveal>
            <SectionHead eyebrow="Curated picks" title="One standout from each collection" to="/shop" />
            <ProductGrid products={curated} />
          </Reveal>
        </section>
      )}

      <section className="page-container pt-16 sm:pt-24" aria-labelledby="how-it-works">
        <Reveal>
          <div className="text-center">
            <p className="eyebrow">Simple &amp; safe</p>
            <h2 id="how-it-works" className="mt-2 font-serif text-2xl font-semibold tracking-tight sm:text-3xl">How it works</h2>
          </div>
          <ol className="mx-auto mt-8 grid max-w-4xl gap-6 md:grid-cols-3">
            {[
              ['Choose & order', 'Select your favourite items and add them to your cart.'],
              ['Address confirmation', 'Enter your details. We confirm your parcel via call or message.'],
              ['Receive & pay', 'Receive your parcel at your doorstep and pay Cash on Delivery.'],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-2xl border border-forest/10 bg-white p-6 text-center shadow-card">
                <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-forest font-bold text-gold">{i + 1}</span>
                <h3 className="mt-4 font-bold">{t}</h3>
                <p className="mt-1.5 text-sm leading-6 text-forest/75">{d}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </section>
    </>
  );
}
