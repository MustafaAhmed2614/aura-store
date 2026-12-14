import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import Breadcrumbs from './ui/Breadcrumbs';
import PageHeader from './ui/PageHeader';
import EmptyState from './ui/EmptyState';
import { ProductGridSkeleton } from './ui/Skeletons';
import CatalogToolbar from './CatalogToolbar';
import { SORTS } from '../utils/sorts';
import ProductGrid from './ProductGrid';
import LoadMore from './LoadMore';
import CategoryList from './CategoryList';
import Overlay from './ui/Overlay';
import { X } from 'lucide-react';
import { useProducts } from '../hooks/useStore';
import { useProductList } from '../hooks/useProductList';
import { useServerCatalog } from '../hooks/useServerCatalog';

/** Shared product listing used by /shop, /category/:slug and /search. */
export default function CatalogView({
  breadcrumbs, eyebrow, title, text, filterFn, filterKey, serverCategory, serverQuery = '',
  emptyTitle = 'No products found',
  emptyText = 'Try adjusting your search or category filter.',
  header
}) {
  const { loading, categories, loadError } = useProducts();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const sortKey = SORTS[params.get('sort')] ? params.get('sort') : 'featured';

  // /shop and /category/:slug page on the server (undefined serverCategory = client-side, e.g. search).
  const serverMode = serverCategory !== undefined;
  const server = useServerCatalog(serverMode, serverCategory || '', sortKey, serverQuery);
  const useServer = serverMode && !server.failed;
  const legacy = useProductList(filterFn, SORTS[sortKey].fn, `${filterKey}|${sortKey}`, useServer);

  const filtered = useServer ? server.items : legacy.filtered;
  const visible = useServer ? server.items : legacy.visible;
  const totalCount = useServer ? server.total : filtered.length;
  const canLoadMore = useServer ? server.hasMore : legacy.canLoadMore;
  const loadMore = useServer ? server.loadMore : legacy.loadMore;
  const loadingMore = useServer ? server.loadingMore : legacy.loadingMore;
  const hasMore = useServer ? server.hasMore : legacy.hasMore;
  const searching = useServer ? server.loading : loadingMore;

  const onSort = (value) => {
    const next = new URLSearchParams(params);
    if (value === 'featured') next.delete('sort');
    else next.set('sort', value);
    setParams(next, { replace: true });
  };

  return (
    <div className="page-container py-8 sm:py-10">
      <Breadcrumbs items={breadcrumbs} />
      <PageHeader eyebrow={eyebrow} title={title} text={text} />
      {header}

      <div className="lg:flex lg:items-start lg:gap-8">
        {sidebarOpen && (
          <aside className="hidden w-60 shrink-0 lg:sticky lg:top-[calc(var(--header-h)+1rem)] lg:block lg:max-h-[calc(100vh-var(--header-h)-2rem)] lg:overflow-y-auto">
            <CategoryList />
          </aside>
        )}
        <div className="min-w-0 flex-1">
          <CatalogToolbar
            sort={sortKey}
            onSort={onSort}
            shown={visible.length}
            total={totalCount}
            hasMore={hasMore}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            onOpenFilters={() => setFiltersOpen(true)}
          />


          {(loading || searching) && visible.length === 0 ? (
            <ProductGridSkeleton />
          ) : visible.length === 0 ? (
            loadError && categories.length === 0 ? (
              <EmptyState icon={SearchX} title="Products could not be loaded" text="Please check your connection and refresh the page." />
            ) : canLoadMore ? (
              <div className="rounded-3xl border border-forest/10 bg-white px-6 py-10 text-center">
                <p className="font-semibold">No matching products loaded yet</p>
                <p className="mt-1 text-sm text-forest/70">More of the catalog is available. Load more to keep looking.</p>
              </div>
            ) : (
              <EmptyState icon={SearchX} title={emptyTitle} text={emptyText} action={{ to: '/shop', label: 'Browse all products' }} />
            )
          ) : (
            <ProductGrid products={visible} cols={sidebarOpen ? 'sidebar' : 'wide'} />
          )}

      {canLoadMore && !loading && <LoadMore shown={visible.length} loading={loadingMore} onClick={loadMore} />}
        </div>
      </div>

      {filtersOpen && (
        <Overlay side="left" label="Filters" onClose={() => setFiltersOpen(false)}>
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-forest/10 px-4 py-3">
              <h2 className="font-serif text-lg font-semibold">Filters</h2>
              <button type="button" onClick={() => setFiltersOpen(false)} aria-label="Close filters" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-cream-deep"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3"><CategoryList onNavigate={() => setFiltersOpen(false)} /></div>
          </div>
        </Overlay>
      )}
    </div>
  );
}
