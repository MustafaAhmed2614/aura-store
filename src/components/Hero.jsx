import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

const SLIDES = [
  {
    id: 'collection',
    theme: 'dark',
    eyebrow: 'Online shopping in Pakistan',
    title: 'Discover your next favourite find.',
    text: 'Everyday essentials and smart finds, delivered across Pakistan with Cash on Delivery.',
    primary: { label: 'Shop the collection', to: '/shop' },
    secondary: { label: 'Shop by category', hash: 'categories' },
    image: '/banners/hero-collection.jpg',
    alt: 'Headphones, smartwatch, lantern, water bottle and a Bazaar Retail parcel on a marble stand',
    width: 857,
    height: 770,
  },
  {
    id: 'trendy',
    theme: 'light',
    eyebrow: 'Premium shopping in Pakistan',
    title: 'A trendy collection for everyday living.',
    text: 'Fast delivery, Cash on Delivery and easy returns on every order.',
    primary: { label: 'Shop now', to: '/shop' },
    secondary: { label: 'How returns work', to: '/returns' },
    image: '/banners/hero-trendy.jpg',
    alt: 'Green handbag, perfume, watch and headphones displayed on stone platforms',
    width: 869,
    height: 887,
  },
];

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Hero() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(reducedMotion);
  const [hovering, setHovering] = useState(false);

  const go = useCallback((i) => setIndex((i + SLIDES.length) % SLIDES.length), []);

  useEffect(() => {
    if (paused || hovering) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % SLIDES.length), 6500);
    return () => clearInterval(timer);
  }, [paused, hovering]);

  const scrollToCategories = () =>
    document.getElementById('categories')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured promotions"
      className="relative overflow-hidden"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setHovering(true)}
      onBlur={() => setHovering(false)}
    >
      {/* All slides share one grid cell so the banner height never jumps. */}
      <div className="grid">
        {SLIDES.map((s, i) => {
          const dark = s.theme === 'dark';
          const Title = i === 0 ? 'h1' : 'h2'; // exactly one H1 on the home page
          return (
            <div
              key={s.id}
              data-active={i === index}
              inert={i !== index}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${SLIDES.length}`}
              style={{ gridArea: '1 / 1' }}
              className={`hero-slide relative flex flex-col md:min-h-[540px] lg:min-h-[580px] ${dark ? 'on-dark text-cream' : 'text-forest'}`}
            >
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background: dark
                    ? 'linear-gradient(90deg,#173D2E 0%,#0b3022 55%,#00291A 100%)'
                    : 'linear-gradient(90deg,#F5F1E6 0%,#F6EDE0 55%,#F7ECDD 100%)',
                }}
              />

              <div className="hero-fade-x relative h-56 w-full shrink-0 sm:h-72 md:absolute md:inset-y-0 md:right-0 md:h-auto md:w-[48%]">
                <img
                  src={s.image}
                  alt={s.alt}
                  width={s.width}
                  height={s.height}
                  loading={i === 0 ? 'eager' : 'lazy'}
                  fetchPriority={i === 0 ? 'high' : 'auto'}
                  decoding="async"
                  className="hero-img h-full w-full object-cover object-[50%_80%] md:object-left"
                />
              </div>

              <div className="page-container relative flex flex-1 items-center pb-20 pt-8 sm:pb-20 sm:pt-10 md:py-14">
                <div className="hero-rise max-w-xl md:max-w-[52%] lg:max-w-[48%]">
                  <p className={`text-xs font-bold uppercase tracking-[0.2em] ${dark ? 'text-gold-light' : 'text-gold-ink'}`}>{s.eyebrow}</p>
                  <Title className="mt-3 font-serif text-[2rem] font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.4rem]">{s.title}</Title>
                  <p className={`mt-4 max-w-md text-[15px] leading-7 sm:text-base ${dark ? 'text-cream/80' : 'text-forest/80'}`}>{s.text}</p>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link
                      to={s.primary.to}
                      className={`inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold shadow-sm transition hover:-translate-y-0.5 active:scale-[0.97] ${dark ? 'bg-gold text-forest-deep hover:bg-gold-light' : 'bg-forest text-cream hover:bg-forest-soft'}`}
                    >
                      {s.primary.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    {s.secondary.hash ? (
                      <button
                        type="button"
                        onClick={scrollToCategories}
                        className={`inline-flex items-center rounded-full border px-6 py-3 text-sm font-bold transition active:scale-[0.97] ${dark ? 'border-cream/40 text-cream hover:bg-cream/10' : 'border-forest/30 text-forest hover:bg-forest/5'}`}
                      >
                        {s.secondary.label}
                      </button>
                    ) : (
                      <Link
                        to={s.secondary.to}
                        className={`inline-flex items-center rounded-full border px-6 py-3 text-sm font-bold transition active:scale-[0.97] ${dark ? 'border-cream/40 text-cream hover:bg-cream/10' : 'border-forest/30 text-forest hover:bg-forest/5'}`}
                      >
                        {s.secondary.label}
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Controls */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 sm:bottom-5">
        <div className="page-container flex items-center justify-start gap-3 md:justify-start">
          <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-forest-deep/80 px-2 py-1.5 text-cream backdrop-blur-sm on-dark">
            <button type="button" onClick={() => go(index - 1)} aria-label="Previous slide" className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"><ChevronLeft className="h-4 w-4" /></button>
            {SLIDES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => go(i)}
                aria-label={`Show slide ${i + 1}`}
                aria-current={i === index}
                className="flex h-7 items-center px-1"
              >
                <span className={`block h-2 rounded-full transition-all duration-300 ${i === index ? 'w-6 bg-gold' : 'w-2 bg-white/60'}`} />
              </button>
            ))}
            <button type="button" onClick={() => go(index + 1)} aria-label="Next slide" className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"><ChevronRight className="h-4 w-4" /></button>
            <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play slideshow' : 'Pause slideshow'} className="ml-1 flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15">
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
