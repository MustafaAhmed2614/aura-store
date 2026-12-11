export const input =
  'w-full rounded-xl border border-forest/20 bg-white px-3 py-2 text-sm text-forest placeholder:text-forest/40 focus:border-forest focus:outline-none';
export const btn =
  'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
export const btnPrimary = `${btn} bg-forest text-cream hover:bg-forest-soft`;
export const btnGhost = `${btn} border border-forest/25 text-forest hover:bg-cream-deep`;
export const btnDanger = `${btn} bg-red-700 text-white hover:bg-red-800`;

export const money = (value) => (value == null ? '—' : `Rs. ${Number(value).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`);
export const dateTime = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' });
};
export const label = (text) => String(text || '—').replace(/_/g, ' ');

export const groupTone = { pending: 'gold', processing: 'blue', shipped: 'blue', delivered: 'green', cancelled: 'red', returned: 'red' };
export const submissionTone = (s) => (s === 'submitted' ? 'green' : s === 'submission_unknown' ? 'red' : s === 'cancelled' ? 'red' : 'gray');
