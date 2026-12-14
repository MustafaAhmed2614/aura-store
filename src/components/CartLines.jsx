import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import SafeImage from './ui/SafeImage';
import QuantityStepper from './ui/QuantityStepper';
import { useCart } from '../hooks/useStore';
import { formatPKR } from '../utils/format';
import { isLive } from '../utils/sale';
import { productPath } from '../utils/seo';

export default function CartLines({ compact = false }) {
  const { cart, updateQuantity, removeFromCart } = useCart();

  return (
    <ul className="space-y-3">
      {cart.map((item) => {
        const max = Number(item.stockQuantity) > 0 ? Number(item.stockQuantity) : Infinity;
        return (
          <li key={item.id} className="flex gap-3 rounded-2xl border border-forest/10 bg-white p-3 shadow-card sm:gap-4">
            <Link to={productPath(item)} className={`shrink-0 overflow-hidden rounded-xl bg-[#faf8f2] ${compact ? 'h-20 w-20' : 'h-24 w-24 sm:h-28 sm:w-28'}`}>
              <SafeImage src={item.image} alt={item.name} className="h-full w-full p-1.5" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-forest">
                    <Link to={productPath(item)} className="hover:underline">{item.name}</Link>
                  </h3>
                  <p className="mt-0.5 text-xs text-forest/70">
                    {isLive(item) && <s className="mr-1.5 text-forest/50">{formatPKR(item.originalPrice)}</s>}
                    <span className={isLive(item) ? 'font-bold text-red-800' : ''}>{formatPKR(item.price)}</span> each
                    {isLive(item) && <span className="ml-1.5 font-bold text-emerald-800">Save {formatPKR((item.originalPrice - item.price) * item.quantity)}</span>}
                  </p>
                </div>
                <button type="button" onClick={() => removeFromCart(item.id)} aria-label={`Remove ${item.name} from cart`} className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-forest/60 transition hover:bg-red-50 hover:text-red-700">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <QuantityStepper
                  size="sm"
                  value={item.quantity}
                  onDecrease={() => updateQuantity(item.id, -1)}
                  onIncrease={() => updateQuantity(item.id, 1)}
                  canIncrease={item.quantity < max}
                  label={`Quantity of ${item.name}`}
                />
                <span className="text-sm font-extrabold text-forest">{formatPKR(item.price * item.quantity)}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
