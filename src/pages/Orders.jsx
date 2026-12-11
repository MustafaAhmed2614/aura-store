import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Package } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';
import { useOrders } from '../hooks/useStore';
import OrderStatus from '../components/OrderStatus';
import OrderTimeline from '../components/OrderTimeline';
import { formatDate, orderItems, orderTotal } from '../utils/format';

export default function Orders() {
  usePageMeta('My orders', undefined, { noindex: true });
  const { orders, loaded, loading, error, loadOrders } = useOrders();

  // Always fetch fresh when the list is opened.
  useEffect(() => { loadOrders(true); }, [loadOrders]);

  return (
    <div className="page-container max-w-4xl py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'My account', to: '/account' }, { label: 'My orders' }]} />
      <PageHeader eyebrow="Order history" title="My orders" />

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-800">
          {error}
          <button type="button" onClick={() => loadOrders(true)} className="rounded-full border border-red-300 px-4 py-1.5 font-bold hover:bg-red-100">Try again</button>
        </div>
      )}

      {loading && !loaded ? (
        <div className="space-y-3" role="status" aria-label="Loading orders">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div>
      ) : loaded && orders.length === 0 ? (
        <EmptyState icon={Package} title="No orders yet" text="Your future orders will appear here." action={{ to: '/shop', label: 'Start shopping' }} />
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => {
            const count = orderItems(order).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
            return (
              <li key={order.id}>
                <Link to={`/account/orders/${order.id}`} className="group flex items-center gap-4 rounded-2xl border border-forest/10 bg-white p-4 shadow-card transition hover:border-gold/60 hover:shadow-lift sm:p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold">Order #{String(order.id).slice(0, 12)}</p>
                      <OrderStatus order={order} />
                    </div>
                    <p className="mt-1 text-sm text-forest/70">{formatDate(order.created_at)}</p>
                    <div className="mt-3"><OrderTimeline order={order} compact /></div>
                    <p className="mt-3 flex justify-between gap-3 border-t border-forest/10 pt-3 text-sm"><span>{count} item(s)</span><strong>{orderTotal(order)}</strong></p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-forest/50 transition group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
