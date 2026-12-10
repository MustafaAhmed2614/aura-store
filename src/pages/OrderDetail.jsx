import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PackageX } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import EmptyState from '../components/ui/EmptyState';
import OrderStatus from '../components/OrderStatus';
import { useOrders, useProducts } from '../hooks/useStore';
import { formatDate, orderItems, orderTotal } from '../utils/format';

export default function OrderDetail() {
  const { id } = useParams();
  const { orders, loaded, loading, error, loadOrders } = useOrders();
  const { products } = useProducts();
  const order = orders.find((o) => String(o.id) === String(id));

  usePageMeta(order ? `Order #${String(order.id).slice(0, 12)}` : 'Order details', undefined, { noindex: true });

  // Orders are only ever read for the signed-in user. Fetch (or refresh) if this one is not loaded.
  useEffect(() => {
    if (!order) loadOrders(!loaded ? false : true);
  }, [order, loaded, loadOrders]);

  const crumbs = [
    { label: 'Home', to: '/' },
    { label: 'My account', to: '/account' },
    { label: 'My orders', to: '/account/orders' },
    { label: order ? `#${String(order.id).slice(0, 12)}` : 'Order' },
  ];

  if (!order) {
    return (
      <div className="page-container max-w-4xl py-8 sm:py-10">
        <Breadcrumbs items={crumbs} />
        {loading || (!loaded && !error) ? (
          <div className="skeleton h-64 rounded-3xl" role="status" aria-label="Loading order" />
        ) : (
          <EmptyState icon={PackageX} title={error ? 'Could not load your order' : 'Order not found'} text={error || 'We could not find this order on your account.'} action={{ to: '/account/orders', label: 'Back to my orders' }} />
        )}
      </div>
    );
  }

  const items = orderItems(order);

  return (
    <div className="page-container max-w-4xl py-8 sm:py-10">
      <Breadcrumbs items={crumbs} />

      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Order details</p>
          <h1 className="mt-2 font-serif text-2xl font-semibold sm:text-3xl">Order #{String(order.id).slice(0, 12)}</h1>
          <p className="mt-1 text-sm text-forest/70">Placed on {formatDate(order.created_at)}</p>
        </div>
        <OrderStatus status={order.status} />
      </header>

      {order.status === 'validated_test' && (
        <p className="mb-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">This is a test order. No supplier order was placed.</p>
      )}

      <div className="grid gap-5 md:grid-cols-[1fr_20rem]">
        <section className="rounded-3xl border border-forest/10 bg-white p-5 shadow-card sm:p-6" aria-labelledby="items-h">
          <h2 id="items-h" className="font-serif text-lg font-semibold">Items</h2>
          <ul className="mt-3 divide-y divide-forest/10">
            {items.map((item, index) => {
              const product = products.find((p) => String(p.id) === String(item.product_id));
              const name = item.name || product?.name || `Product #${item.product_id}`;
              return (
                <li key={index} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <span className="min-w-0 font-medium">{product ? <Link to={`/product/${product.id}`} className="hover:underline">{name}</Link> : name}</span>
                  <span className="shrink-0 text-forest/70">Qty {item.quantity}</span>
                </li>
              );
            })}
            {items.length === 0 && <li className="py-3 text-sm text-forest/70">No item details available.</li>}
          </ul>
          <p className="mt-2 flex justify-between border-t border-forest/10 pt-4 text-base"><span className="font-semibold">Total</span><strong>{orderTotal(order)}</strong></p>
        </section>

        <section className="space-y-4 rounded-3xl border border-forest/10 bg-white p-5 text-sm shadow-card sm:p-6" aria-labelledby="info-h">
          <h2 id="info-h" className="font-serif text-lg font-semibold">Delivery &amp; payment</h2>
          <dl className="space-y-3">
            <div><dt className="text-xs font-bold uppercase tracking-wider text-forest/60">Payment</dt><dd className="mt-0.5">{order.payment_method === 'cod' ? 'Cash on Delivery' : order.payment_method || 'N/A'}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wider text-forest/60">Delivery address</dt><dd className="mt-0.5 break-words">{order.customer_address || 'N/A'}</dd></div>
            <div><dt className="text-xs font-bold uppercase tracking-wider text-forest/60">Tracking number</dt><dd className="mt-0.5">{order.tracking_number || 'Not available yet'}</dd></div>
          </dl>
        </section>
      </div>

      <Link to="/account/orders" className="mt-6 inline-block text-sm font-bold underline-offset-4 hover:underline">← Back to my orders</Link>
    </div>
  );
}
