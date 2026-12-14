import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { RotateCcw, ShoppingBag, Truck, ZoomIn, X, PackageX } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import EmptyState from '../components/ui/EmptyState';
import Overlay from '../components/ui/Overlay';
import SafeImage from '../components/ui/SafeImage';
import QuantityStepper from '../components/ui/QuantityStepper';
import WishlistButton from '../components/ui/WishlistButton';
import ProductGrid from '../components/ProductGrid';
import PriceTag from '../components/PriceTag';
import { useCart, useProducts } from '../hooks/useStore';
import { formatPKR, slugify } from '../utils/format';
import { breadcrumbLd, categoryPath, productIdFromParam, productLd, productPath } from '../utils/seo';
import { cleanDescription, stockState } from '../utils/product';

function Gallery({ images, name }) {
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(null);
  const [lightbox, setLightbox] = useState(false);
  const current = images[active] || images[0];

  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    setZoom({ x: ((e.clientX - rect.left) / rect.width) * 100, y: ((e.clientY - rect.top) / rect.height) * 100 });
  };

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setLightbox(true)}
        onPointerMove={onMove}
        onPointerLeave={() => setZoom(null)}
        aria-label={`Enlarge image of ${name}`}
        className="group relative block aspect-square w-full cursor-zoom-in overflow-hidden rounded-3xl border border-forest/10 bg-white shadow-card"
      >
        <div
          className="h-full w-full transition-transform duration-200 ease-out"
          style={zoom ? { transform: 'scale(1.9)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
        >
          <SafeImage src={current} alt={name} className="h-full w-full p-4 sm:p-8" priority />
        </div>
        <span className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 shadow-sm"><ZoomIn className="h-4 w-4" aria-hidden="true" /></span>
      </button>

      {images.length > 1 && (
        <ul className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {images.map((src, i) => (
            <li key={src} className="shrink-0">
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-label={`Show image ${i + 1} of ${images.length}`}
                aria-current={i === active}
                className={`block h-16 w-16 overflow-hidden rounded-xl border-2 bg-white sm:h-20 sm:w-20 ${i === active ? 'border-forest' : 'border-transparent hover:border-gold'}`}
              >
                <SafeImage src={src} alt="" className="h-full w-full p-1" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {lightbox && (
        <Overlay label={`${name} image preview`} onClose={() => setLightbox(false)} maxWidth="max-w-4xl" panelClassName="relative rounded-3xl">
          <button type="button" onClick={() => setLightbox(false)} aria-label="Close preview" className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-md hover:bg-forest hover:text-white"><X className="h-5 w-5" /></button>
          <div className="flex h-[78dvh] items-center justify-center rounded-3xl bg-white p-4">
            <SafeImage src={current} alt={name} className="h-full w-full" />
          </div>
        </Overlay>
      )}
    </div>
  );
}

function Detail({ product }) {
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { products } = useProducts();
  const [qty, setQty] = useState(1);
  const stock = stockState(product);
  const max = Math.max(1, Number(product.stockQuantity) || 1);
  const images = product.gallery?.length ? product.gallery : [product.image];

  const related = [
    ...products.filter((p) => p.category === product.category && String(p.id) !== String(product.id)),
    ...products.filter((p) => p.category !== product.category),
  ].slice(0, 4);

  const buyNow = () => {
    if (addToCart(product, qty)) navigate('/checkout');
  };

  return (
    <div className="page-container py-8 sm:py-10">
      <Breadcrumbs items={[
        { label: 'Home', to: '/' },
        { label: 'Shop', to: '/shop' },
        { label: product.category, to: `/category/${slugify(product.category)}` },
        { label: product.name },
      ]} />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-14">
        <Gallery images={images} name={product.name} />

        <div className="min-w-0">
          <Link to={`/category/${slugify(product.category)}`} className="eyebrow hover:underline">{product.category}</Link>
          <h1 className="mt-2 font-serif text-2xl font-semibold leading-tight tracking-tight sm:text-4xl">{product.name}</h1>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <PriceTag product={product} size="lg" showSavings showCountdown />
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${stock.low ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${stock.low ? 'bg-amber-600' : 'bg-emerald-600'}`} /> {stock.long}
            </span>
          </div>
          <p className="mt-1 text-xs text-forest/70">Delivery charges are added at checkout.</p>

          <div className="mt-6 border-t border-forest/10 pt-5">
            <h2 className="text-xs font-bold uppercase tracking-wider">Description</h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-7 text-forest/80 [overflow-wrap:anywhere]">{cleanDescription(product.description)}</p>
          </div>

          <div className="mt-6 space-y-4 border-t border-forest/10 pt-6">
            <div className="flex items-center gap-4">
              <span className="text-sm font-semibold">Quantity</span>
              <QuantityStepper value={qty} onDecrease={() => setQty((q) => Math.max(1, q - 1))} onIncrease={() => setQty((q) => Math.min(max, q + 1))} canDecrease={qty > 1} canIncrease={qty < max} />
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={() => addToCart(product, qty)} disabled={!stock.inStock} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-forest px-6 py-3.5 text-sm font-bold text-cream transition hover:bg-forest-soft active:scale-[0.98] disabled:opacity-50">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" /> Add to cart · {formatPKR(product.price * qty)}
              </button>
              <button type="button" onClick={buyNow} disabled={!stock.inStock} className="flex flex-1 items-center justify-center rounded-full border border-forest/30 px-6 py-3.5 text-sm font-bold transition hover:bg-forest hover:text-cream active:scale-[0.98] disabled:opacity-50">Buy now</button>
              <WishlistButton product={product} withLabel className="rounded-full border border-forest/20 px-5 py-3 hover:bg-cream-deep" />
            </div>
          </div>

          <ul className="mt-6 space-y-3 rounded-2xl border border-forest/10 bg-white p-4 text-sm">
            <li className="flex items-start gap-3"><Truck className="mt-0.5 h-5 w-5 shrink-0 text-gold-ink" aria-hidden="true" /><span><strong>3–7 working days</strong> nationwide delivery with Cash on Delivery. <Link to="/shipping" className="font-semibold underline underline-offset-2">Shipping details</Link></span></li>
            <li className="flex items-start gap-3"><RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-gold-ink" aria-hidden="true" /><span>Request a return within <strong>7 days</strong> if the item arrives damaged or incorrect. <Link to="/returns" className="font-semibold underline underline-offset-2">Returns policy</Link></span></li>
          </ul>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-16" aria-labelledby="related">
          <h2 id="related" className="mb-6 font-serif text-2xl font-semibold">You may also like</h2>
          <ProductGrid products={related} />
        </section>
      )}
    </div>
  );
}

export default function ProductDetail() {
  const { id: idParam } = useParams();
  // Accepts /product/123 and the SEO form /product/123-product-name.
  const id = productIdFromParam(idParam);
  const { products, loading, ensureProduct } = useProducts();
  const product = products.find((p) => String(p.id) === String(id));
  const [lookup, setLookup] = useState({ id: null, status: 'idle' });

  const desc = cleanDescription(product?.description).slice(0, 155) || undefined;
  const notFound = !product && !loading && lookup.id === id && lookup.status === 'missing';
  usePageMeta(product?.name || (notFound ? 'Product not found' : 'Product'), desc, product ? {
    path: productPath(product),
    image: product.image || undefined,
    type: 'product',
    jsonLd: [
      productLd(product, cleanDescription(product.description).slice(0, 500)),
      breadcrumbLd([{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: product.category, to: categoryPath(product.category) }, { label: product.name }], productPath(product)),
    ],
  } : { noindex: true });

  // Direct links: look further through the paged catalog if needed.
  useEffect(() => {
    if (product || loading) return;
    let active = true;
    ensureProduct(id)
      .then((p) => active && setLookup({ id, status: p ? 'found' : 'missing' }))
      .catch(() => active && setLookup({ id, status: 'error' }));
    return () => { active = false; };
  }, [id, product, loading, ensureProduct]);

  if (product) return <Detail key={product.id} product={product} />;

  if (loading || lookup.id !== id || lookup.status === 'found') {
    return (
      <div className="page-container py-10" role="status" aria-label="Loading product">
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="skeleton aspect-square rounded-3xl" />
          <div className="space-y-4"><div className="skeleton h-4 w-32 rounded" /><div className="skeleton h-9 w-3/4 rounded" /><div className="skeleton h-8 w-40 rounded" /><div className="skeleton h-32 rounded" /></div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container py-12">
      <EmptyState
        icon={PackageX}
        title={lookup.status === 'error' ? 'Could not load this product' : 'Product not found'}
        text={lookup.status === 'error' ? 'Please check your connection and try again.' : 'This product may no longer be available.'}
        action={{ to: '/shop', label: 'Browse all products' }}
      />
    </div>
  );
}
