import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { productPath } from '../utils/seo';
import SafeImage from './ui/SafeImage';
import WishlistButton from './ui/WishlistButton';
import { useCart } from '../hooks/useStore';
import PriceTag, { DiscountBadge } from './PriceTag';
import { stockState } from '../utils/product';

function ProductCard({ product }) {
  const { addToCart } = useCart();
  const stock = stockState(product);

  return (
    <article className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-forest/10 bg-white shadow-card transition duration-300 hover:-translate-y-1 hover:border-gold/60 hover:shadow-lift">
      <div className="relative aspect-square overflow-hidden bg-[#faf8f2]">
        <SafeImage
          src={product.image}
          alt={product.name}
          className="h-full w-full p-4 transition-transform duration-500 ease-out group-hover:scale-105"
        />
        <DiscountBadge product={product} className="absolute left-2.5 top-2.5 z-10" />
        <WishlistButton
          product={product}
          className="absolute right-2.5 top-2.5 z-10 h-9 w-9 rounded-full bg-white/95 shadow-sm hover:bg-white"
        />
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-4">
        {product.category && (
          <p className="mb-1.5 truncate text-[11px] font-semibold uppercase tracking-wider text-gold-ink">{product.category}</p>
        )}
        <h3 className="line-clamp-2 min-h-[2.6rem] text-sm font-semibold leading-snug text-forest sm:text-[15px]">
          <Link to={productPath(product)} className="after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-2xl">
            {product.name}
          </Link>
        </h3>

        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1 pt-3">
          <PriceTag product={product} showSavings />
          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${stock.low ? 'text-amber-800' : 'text-emerald-800'}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${stock.low ? 'bg-amber-600' : 'bg-emerald-600'}`} />
            {stock.short}
          </span>
        </div>

        <button
          type="button"
          onClick={() => addToCart(product)}
          className="relative z-10 mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-forest px-3 py-2.5 text-sm font-bold text-cream transition hover:bg-forest-soft active:scale-[0.97]"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          Add to cart
        </button>
      </div>
    </article>
  );
}

export default memo(ProductCard);
