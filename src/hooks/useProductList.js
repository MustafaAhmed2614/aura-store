import { useState } from 'react';
import { useProducts, useToast } from './useStore';

const PAGE_SIZE = 24;

/**
 * Filtering + "Load More" for a list of products.
 * Behaviour matches the original catalog: reveal 24 more from what is already
 * loaded, otherwise fetch further API pages (up to 5 per click).
 * `filterKey` must change whenever the filter changes (it resets the count).
 */
export function useProductList(filterFn, sortFn, filterKey) {
  const { products, hasMore, loadingMore, fetchMore } = useProducts();
  const { toast } = useToast();
  const [shown, setShown] = useState({ key: filterKey, count: PAGE_SIZE });
  const visibleCount = shown.key === filterKey ? shown.count : PAGE_SIZE;

  const filtered = products.filter(filterFn);
  const sorted = sortFn ? [...filtered].sort(sortFn) : filtered;
  const visible = sorted.slice(0, visibleCount);
  const canLoadMore = visibleCount < sorted.length || hasMore;

  const loadMore = async () => {
    if (loadingMore) return;

    if (visibleCount < sorted.length) {
      setShown({ key: filterKey, count: visibleCount + PAGE_SIZE });
      return;
    }
    if (!hasMore) return;

    try {
      await fetchMore({ match: filterFn });
      setShown({ key: filterKey, count: visibleCount + PAGE_SIZE });
    } catch (error) {
      console.error('Load More failed:', error);
      toast('More products could not be loaded. Please try again.', { type: 'error' });
    }
  };

  return { filtered: sorted, visible, canLoadMore, loadMore, loadingMore, hasMore };
}
