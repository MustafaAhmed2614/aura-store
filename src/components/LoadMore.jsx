import { Loader2 } from 'lucide-react';

export default function LoadMore({ shown, loading, onClick }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10">
      <p className="text-sm text-forest/70">Showing {shown} products</p>
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-full bg-forest px-8 py-3 text-sm font-bold text-cream shadow-card transition hover:bg-forest-soft active:scale-[0.97] disabled:opacity-60"
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {loading ? 'Loading products...' : 'Load more products'}
      </button>
    </div>
  );
}
