import { orderStatusLabel } from '../utils/format';

export default function OrderStatus({ status }) {
  const test = status === 'validated_test';
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${test ? 'bg-amber-100 text-amber-900' : 'bg-forest/10 text-forest'}`}>
      {orderStatusLabel(status)}
    </span>
  );
}
