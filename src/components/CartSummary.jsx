import { useCart } from '../hooks/useStore';
import { formatPKR } from '../utils/format';

export default function CartSummary() {
  const { subtotal, shippingFee, grandTotal, totalSavings } = useCart();
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between text-forest/80"><dt>Subtotal</dt><dd className="font-semibold">{formatPKR(subtotal)}</dd></div>
      {totalSavings > 0 && <div className="flex justify-between font-semibold text-emerald-800"><dt>You save</dt><dd>-{formatPKR(totalSavings)}</dd></div>}
      <div className="flex justify-between text-forest/80"><dt>Shipping fee</dt><dd className="font-semibold">{formatPKR(shippingFee)}</dd></div>
      <div className="flex justify-between border-t border-forest/15 pt-3 text-base font-bold text-forest"><dt>Total (Cash on Delivery)</dt><dd>{formatPKR(grandTotal)}</dd></div>
    </dl>
  );
}
