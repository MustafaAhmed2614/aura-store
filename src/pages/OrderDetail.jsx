import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2, PackageX, RefreshCw } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import EmptyState from '../components/ui/EmptyState';
import OrderStatus from '../components/OrderStatus';
import OrderTimeline from '../components/OrderTimeline';
import CancelOrderModal from '../components/CancelOrderModal';
import { fetchOrderFeatures, fetchOrderTimeline, refreshOrderStatus } from '../services/orderService';
import { canRequestCancel } from '../utils/lifecycle';
import { useOrders, useProducts, useToast } from '../hooks/useStore';
import { formatDate, orderItems, orderTotal } from '../utils/format';

export default function OrderDetail() {
  const { id } = useParams();
  const { orders, loaded, loading, error, loadOrders } = useOrders();
  const { products } = useProducts();
  const order = orders.find((o) => String(o.id) === String(id));
  const { toast } = useToast();
  const [timeline, setTimeline] = useState({ history: [], shipments: [] });
  const [features, setFeatures] = useState({});
  const [cancelOpen, setCancelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const orderId = order?.id;

  usePageMeta(order ? `Order #${String(order.id).slice(0, 12)}` : 'Order details', undefined, { noindex: true });

  // Orders are only ever read for the signed-in user. Fetch (or refresh) if this one is not loaded.
  useEffect(() => {
    if (!order) loadOrders(!loaded ? false : true);
  }, [order, loaded, loadOrders]);

  useEffect(() => {
    let active = true;
    fetchOrderFeatures().then((f) => active && setFeatures(f || {}));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!orderId) return undefined;
    let active = true;
    fetchOrderTimeline(orderId).then((t) => active && setTimeline(t)).catch(() => {});
    return () => { active = false; };
  }, [orderId, order?.fulfillment_status, order?.cancellation_status]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError('');
    try {
      const res = await refreshOrderStatus(order.id);
      await loadOrders(true);
      toast(res.refreshed ? 'Status updated.' : res.reason === 'recently_updated' ? 'Already up to date.' : 'No new supplier update yet.');
    } catch (err) {
      setRefreshError(err.message);
    } finally {
      setRefreshing(false);
    }
  };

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
        <OrderStatus order={order} />
      </header>

      <section className="mb-5 rounded-3xl border border-forest/10 bg-white p-5 shadow-card sm:p-6" aria-labelledby="progress-h">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="progress-h" className="font-serif text-lg font-semibold">Order progress</h2>
          <div className="flex flex-wrap gap-2">
            {features.status_refresh && order.hhc_order_id && (
              <button type="button" onClick={refresh} disabled={refreshing} className="flex items-center gap-2 rounded-full border border-forest/25 px-4 py-2 text-sm font-bold hover:bg-cream-deep disabled:opacity-60">
                {refreshing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}Refresh status
              </button>
            )}
            {features.cancel_requests && canRequestCancel(order) && (
              <button type="button" onClick={() => setCancelOpen(true)} className="rounded-full border border-red-300 px-4 py-2 text-sm font-bold text-red-800 hover:bg-red-50">Cancel order</button>
            )}
          </div>
        </div>
        <OrderTimeline order={order} history={timeline.history} />
        {refreshError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{refreshError}</p>}
        <p className="mt-4 text-xs text-forest/65">
          {order.supplier_status_text ? `Supplier status: ${order.supplier_status_text}. ` : ''}
          {order.last_synced_at ? `Last updated ${new Date(order.last_synced_at).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Updates appear here as your order progresses.'}
        </p>
      </section>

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
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-forest/60">Courier &amp; tracking</dt>
              <dd className="mt-0.5 space-y-1.5">
                {timeline.shipments.length > 0 ? timeline.shipments.map((s, i) => (
                  <span key={i} className="block break-words">
                    {s.courier_name || 'Courier'}{s.tracking_number ? ` · ${s.tracking_number}` : ' · tracking number not available yet'}
                    {s.tracking_url && <> · <a href={s.tracking_url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Track shipment</a></>}
                    {s.status_text && <span className="block text-xs text-forest/65">{s.status_text}</span>}
                  </span>
                )) : <span>{order.courier_name ? `${order.courier_name} · ` : ''}{order.tracking_number || 'Not available yet'}</span>}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {cancelOpen && (
        <CancelOrderModal
          orderId={order.id}
          onClose={() => setCancelOpen(false)}
          onDone={async () => { setCancelOpen(false); await loadOrders(true); toast('Cancellation request sent.'); }}
        />
      )}

      <Link to="/account/orders" className="mt-6 inline-block text-sm font-bold underline-offset-4 hover:underline">← Back to my orders</Link>
    </div>
  );
}
