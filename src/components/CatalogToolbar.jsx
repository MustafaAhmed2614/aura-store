import { SlidersHorizontal } from 'lucide-react';
import SortSelect from './SortSelect';

export default function CatalogToolbar({ sort, onSort, shown, total, hasMore, sidebarOpen, onToggleSidebar, onOpenFilters }) {
  const btn = 'inline-flex h-10 items-center gap-2 rounded-full border border-forest/20 bg-white px-4 text-sm font-semibold transition hover:border-gold';
  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-forest/10 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="lg:hidden">
            <button type="button" onClick={onOpenFilters} className={btn}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters
            </button>
          </div>
          <div className="hidden lg:block">
            <button type="button" onClick={onToggleSidebar} aria-expanded={sidebarOpen} className={btn}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> {sidebarOpen ? 'Hide filters' : 'Show filters'}
            </button>
          </div>
          <p className="text-sm text-forest/75" aria-live="polite">
            Showing <strong className="text-forest">{shown}</strong> of {total} loaded {total === 1 ? 'product' : 'products'}
          </p>
        </div>
        <SortSelect value={sort} onChange={onSort} />
      </div>
      {sort !== 'featured' && hasMore && (
        <p className="mt-2 text-xs text-forest/70">Sorting applies to the products loaded so far. Use Load More to bring in more.</p>
      )}
    </div>
  );
}
