import { useSearchParams } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import CatalogView from '../components/CatalogView';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const needle = q.toLowerCase();

  usePageMeta(q ? `Search: ${q}` : 'Search', 'Search products at Bazaar Retail.', { noindex: true });

  const onChange = (value) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };

  return (
    <CatalogView
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Search' }]}
      eyebrow="Search"
      title={q ? `Results for “${q}”` : 'Search products'}
      filterFn={(p) =>
        (p.name || '').toLowerCase().includes(needle) ||
        (p.category || '').toLowerCase().includes(needle)}
      filterKey={`q:${needle}`}
      emptyTitle={q ? `No results for “${q}”` : 'Search the catalog'}
      emptyText={q ? 'Check the spelling or try a more general term.' : 'Type a product name above to get started.'}
      header={
        <form role="search" onSubmit={(e) => e.preventDefault()} className="relative mb-6 max-w-xl">
          <label htmlFor="page-search" className="sr-only">Search products</label>
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-forest/55" aria-hidden="true" />
          <input
            id="page-search"
            type="search"
            value={params.get('q') || ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Search products"
            autoFocus
            className="w-full rounded-full border border-forest/20 bg-white py-3 pl-11 pr-4 text-sm outline-none focus:border-gold focus:ring-2 focus:ring-gold/25"
          />
        </form>
      }
    />
  );
}
