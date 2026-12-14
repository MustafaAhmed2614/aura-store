import { formatPKR } from '../utils/format';
import { isLive } from '../utils/sale';
import Countdown from './Countdown';

/** Genuine sale pricing: regular price crossed out only while a real, live promotion applies. */
export function DiscountBadge({ product, className = '' }) {
  if (!isLive(product)) return null;
  return (
    <span className={`inline-flex items-center rounded-full bg-red-700 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white ${className}`}>
      {product.discountPercent > 0 ? `-${product.discountPercent}%` : 'Sale'}
    </span>
  );
}

export default function PriceTag({ product, quantity = 1, size = 'md', showSavings = false, showCountdown = false }) {
  const live = isLive(product);
  const big = size === 'lg';
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className={`font-extrabold tracking-tight ${big ? 'text-3xl' : 'text-base sm:text-lg'} ${live ? 'text-red-800' : 'text-forest'}`}>{formatPKR(product.price * quantity)}</span>
      {live && (
        <s className={`font-medium text-forest/55 ${big ? 'text-lg' : 'text-xs sm:text-sm'}`} aria-label={`Regular price ${formatPKR(product.originalPrice * quantity)}`}>
          {formatPKR(product.originalPrice * quantity)}
        </s>
      )}
      {live && showSavings && (
        <span className={`font-bold text-emerald-800 ${big ? 'text-sm' : 'text-xs'}`}>You save {formatPKR((product.originalPrice - product.price) * quantity)}</span>
      )}
      {live && showCountdown && product.saleEndsAt && (
        <Countdown endsAt={product.saleEndsAt} className={`w-full text-red-800 ${big ? 'text-sm' : 'text-xs'}`} />
      )}
    </span>
  );
}
