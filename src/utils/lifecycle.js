// Normalized order lifecycle. `fulfillment_status` comes from the supplier sync; legacy orders
// (before the migration, or not yet synced) fall back to the submission `status`.
export const STAGES = ['placed', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered'];

export const LABELS = {
  placed: 'Order placed',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  returned: 'Returned',
  cancellation_requested: 'Cancellation requested',
  verification_pending: 'Verification pending',
  test: 'Test order',
};

const TONES = {
  delivered: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-red-100 text-red-800',
  returned: 'bg-red-100 text-red-800',
  cancellation_requested: 'bg-amber-100 text-amber-900',
  verification_pending: 'bg-amber-100 text-amber-900',
  test: 'bg-amber-100 text-amber-900',
};

export function lifecycleKey(order) {
  if (!order) return 'placed';
  if (order.status === 'validated_test') return 'test';
  const fulfil = order.fulfillment_status;
  if (order.cancellation_status === 'requested' && fulfil !== 'cancelled') return 'cancellation_requested';
  if (fulfil) return fulfil;
  if (order.status === 'cancelled') return 'cancelled';
  if (['submission_unknown', 'verification_failed'].includes(order.status) && !order.hhc_order_id) return 'verification_pending';
  return 'placed';
}

export const lifecycleStatus = (order) => {
  const key = lifecycleKey(order);
  return { key, label: LABELS[key] || key, tone: TONES[key] || 'bg-forest/10 text-forest' };
};

// Cancellation is only offered while it can still succeed; the backend re-checks everything.
export function canRequestCancel(order) {
  if (!order || order.cancellation_status === 'requested') return false;
  const key = lifecycleKey(order);
  if (['delivered', 'cancelled', 'returned', 'shipped', 'out_for_delivery', 'verification_pending', 'test', 'cancellation_requested'].includes(key)) return false;
  return Boolean(order.hhc_order_id) || order.status === 'pending';
}
