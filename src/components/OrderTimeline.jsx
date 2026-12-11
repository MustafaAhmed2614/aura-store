import { Check, XCircle } from 'lucide-react';
import { LABELS, STAGES, lifecycleKey } from '../utils/lifecycle';
import { formatDate } from '../utils/format';

// Only real data is shown: stage times come from recorded status history, never invented.
export default function OrderTimeline({ order, history = [], compact = false }) {
  const key = lifecycleKey(order);
  const failed = key === 'cancelled' || key === 'returned';
  const reached = failed ? -1 : STAGES.indexOf(key === 'cancellation_requested' ? (order.fulfillment_status || 'placed') : key);
  const timeOf = (stage) => history.find((h) => h.to_status === stage)?.created_at;
  const width = `${Math.max(0, reached) / (STAGES.length - 1) * 100}%`;

  if (['verification_pending', 'test'].includes(key)) {
    return <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{key === 'test' ? 'This is a test order. No supplier order was placed.' : 'We are verifying your order with our fulfilment partner. Please do not place it again.'}</p>;
  }

  if (compact) {
    return failed ? (
      <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800"><XCircle className="h-4 w-4" aria-hidden="true" />{LABELS[key]}</p>
    ) : (
      <div>
        <div className="h-1.5 overflow-hidden rounded-full bg-forest/10" role="img" aria-label={`Progress: ${LABELS[key]}`}><div className="h-full rounded-full bg-gold transition-all" style={{ width: reached < 0 ? '4%' : `${Math.max(8, parseFloat(width))}%` }} /></div>
        <p className="mt-1 text-xs text-forest/70">{LABELS[key]}</p>
      </div>
    );
  }

  return (
    <div>
      {(failed || key === 'cancellation_requested') && (
        <p className={`mb-4 flex items-center gap-2 rounded-2xl p-3 text-sm font-semibold ${failed ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
          {failed && <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />}
          {key === 'cancellation_requested' ? 'Cancellation requested. It is only final once our supplier confirms it.' : `${LABELS[key]}${timeOf(key) ? ` on ${formatDate(timeOf(key))}` : ''}`}
        </p>
      )}
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-6 sm:gap-2">
        {STAGES.map((stage, i) => {
          const done = i <= reached;
          const current = i === reached;
          return (
            <li key={stage} className="flex items-center gap-3 sm:flex-col sm:items-center sm:text-center" aria-current={current ? 'step' : undefined}>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${done ? 'border-forest bg-forest text-gold' : 'border-forest/20 bg-white text-forest/40'} ${current ? 'ring-4 ring-gold/30' : ''}`}>
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className={`block text-xs font-semibold sm:text-[11px] ${done ? 'text-forest' : 'text-forest/50'}`}>{LABELS[stage]}</span>
                {timeOf(stage) && <span className="block text-[11px] text-forest/60">{formatDate(timeOf(stage))}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
