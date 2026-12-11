import { lifecycleStatus } from '../utils/lifecycle';

// Pass `order` for the full lifecycle badge (supplier status, cancellation, verification).
export default function OrderStatus({ order }) {
  const { label, tone } = lifecycleStatus(order);
  return <span className={`rounded-full px-3 py-1 text-xs font-bold ${tone}`}>{label}</span>;
}
