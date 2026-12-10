import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import CartLines from '../components/CartLines';
import CartSummary from '../components/CartSummary';
import { useCart } from '../hooks/useStore';

export default function Cart() {
  usePageMeta('Shopping cart', undefined, { noindex: true });
  const { cart, cartReady } = useCart();

  return (
    <div className="page-container py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Cart' }]} />
      <PageHeader eyebrow="Your order" title="Shopping cart" />

      {!cartReady ? (
        <div className="space-y-3" role="status" aria-label="Loading cart">
          {[0, 1].map((i) => <div key={i} className="skeleton h-32 rounded-2xl" />)}
        </div>
      ) : cart.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="Your cart is empty" text="Add a few products and they will show up here." action={{ to: '/shop', label: 'Start shopping' }} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
          <CartLines />
          <aside className="h-fit space-y-5 rounded-3xl border border-forest/10 bg-white p-5 shadow-card lg:sticky lg:top-[calc(var(--header-h)+1rem)]">
            <h2 className="font-serif text-xl font-semibold">Order summary</h2>
            <CartSummary />
            <Link to="/checkout" className="block w-full rounded-full bg-forest py-3.5 text-center text-sm font-bold text-cream transition hover:bg-forest-soft">Proceed to checkout (COD)</Link>
            <Link to="/shop" className="block text-center text-sm font-semibold underline-offset-4 hover:underline">Continue shopping</Link>
          </aside>
        </div>
      )}
    </div>
  );
}
