import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import Overlay from './ui/Overlay';
import { requestOrderCancellation } from '../services/orderService';

export default function CancelOrderModal({ orderId, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await requestOrderCancellation(orderId, reason.trim());
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Overlay label="Cancel order" onClose={busy ? () => {} : onClose} maxWidth="max-w-md">
      <form onSubmit={submit} className="relative space-y-4 p-6 sm:p-7">
        <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-forest/70 hover:bg-cream-deep"><X className="h-5 w-5" /></button>
        <h2 className="font-serif text-xl font-semibold">Cancel this order?</h2>
        <p className="text-sm leading-6 text-forest/80">Your request is sent to our team. If the order is already with our supplier it is only cancelled once the supplier confirms, and it may not be possible after dispatch.</p>
        <div>
          <label htmlFor="cancel-reason" className="mb-1.5 block text-xs font-semibold">Reason for cancelling</label>
          <textarea id="cancel-reason" required minLength={3} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-forest/20 bg-white px-3.5 py-3 text-sm outline-none focus:border-gold focus:ring-2 focus:ring-gold/25" />
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-forest/25 px-6 py-2.5 text-sm font-bold hover:bg-cream-deep">Keep order</button>
          <button type="submit" disabled={busy || reason.trim().length < 3} className="flex items-center justify-center gap-2 rounded-full bg-red-700 px-6 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Request cancellation
          </button>
        </div>
      </form>
    </Overlay>
  );
}
