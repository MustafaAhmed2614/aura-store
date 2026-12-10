import { Link, useNavigate } from 'react-router-dom';
import { ShoppingBag, X } from 'lucide-react';
import Overlay from './ui/Overlay';
import CartLines from './CartLines';
import CartSummary from './CartSummary';
import { useCart, useUI } from '../hooks/useStore';

export default function CartDrawer() {
  const { isCartOpen, setIsCartOpen } = useUI();
  const { cart, cartReady } = useCart();
  const navigate = useNavigate();

  if (!isCartOpen) return null;
  const close = () => setIsCartOpen(false);

  return (
    <Overlay side="right" label="Shopping cart" onClose={close}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-forest/10 bg-white px-5 py-4">
          <h2 className="font-serif text-xl font-semibold">Your cart</h2>
          <button type="button" onClick={close} aria-label="Close cart" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-cream-deep"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {!cartReady ? (
            <div className="space-y-3" role="status" aria-label="Loading cart">
              {[0, 1].map((i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}
            </div>
          ) : cart.length === 0 ? (
            <div className="py-16 text-center">
              <ShoppingBag className="mx-auto mb-3 h-12 w-12 text-forest/30" aria-hidden="true" />
              <p className="font-semibold">Your cart is empty</p>
              <Link to="/shop" onClick={close} className="mt-4 inline-block rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Start shopping</Link>
            </div>
          ) : (
            <CartLines compact />
          )}
        </div>

        {cart.length > 0 && (
          <div className="space-y-4 border-t border-forest/10 bg-white p-5">
            <CartSummary />
            <button
              type="button"
              onClick={() => { close(); navigate('/checkout'); }}
              className="w-full rounded-full bg-forest py-3.5 text-sm font-bold text-cream transition hover:bg-forest-soft active:scale-[0.98]"
            >
              Proceed to checkout (COD)
            </button>
            <Link to="/cart" onClick={close} className="block text-center text-sm font-semibold text-forest underline-offset-4 hover:underline">View full cart</Link>
          </div>
        )}
      </div>
    </Overlay>
  );
}
