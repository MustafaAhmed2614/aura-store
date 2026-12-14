import { useEffect, useRef, useState } from 'react';
import { useProducts, useToast } from './useStore';

const PAGE_SIZE = 20;
// Automatic fetch rounds (each up to 5 API pages) per filter before handing control to "Load More".
const MAX_AUTO_ROUNDS = 3;

/**
 * Filtering + "Load More" for a list of products.
 * Shows PAGE_SIZE matches at a time. When the loaded products hold fewer matches than
 * that and the catalog has more pages, further pages are fetched automatically (bounded)
 * so a category is not left showing 2-3 items beside a Load More button.
 * `filterKey` must change whenever the filter changes (it resets the count and the budget).
 */
export function useProductList(filterFn, sortFn, filterKey, paused = false) {
  const { products, hasMore, loadingMore, fetchMore } = useProducts();
  const { toast } = useToast();
  const [shown, setShown] = useState({ key: filterKey, count: PAGE_SIZE });
  const visibleCount = shown.key === filterKey ? shown.count : PAGE_SIZE;

  const filtered = products.filter(filterFn);
  const sorted = sortFn ? [...filtered].sort(sortFn) : filtered;
  const visible = sorted.slice(0, visibleCount);
  const canLoadMore = visibleCount < sorted.length || hasMore;

  const filterRef = useRef(filterFn);
  const budget = useRef({ key: filterKey, rounds: 0 });
  const [autoFilling, setAutoFilling] = useState(false);

  // Fill the initial view for this filter.
  const matchCount = sorted.length;
  useEffect(() => {
    filterRef.current = filterFn;
    if (budget.current.key !== filterKey) budget.current = { key: filterKey, rounds: 0 };
    const b = budget.current;
    if (paused || matchCount >= visibleCount || !hasMore || loadingMore || b.rounds >= MAX_AUTO_ROUNDS) return;
    b.rounds++;
    setAutoFilling(true);
    fetchMore({ match: (p) => filterRef.current(p), target: visibleCount - matchCount })
      .catch((error) => {
        b.rounds = MAX_AUTO_ROUNDS; // stop retrying; the user can still press Load More
        console.error('Category fill failed:', error);
      })
      .finally(() => setAutoFilling(false));
    // filterFn is read through filterRef; it is a new closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, filterKey, matchCount, visibleCount, hasMore, loadingMore, fetchMore]);

  const loadMore = async () => {
    if (loadingMore) return;

    if (visibleCount < sorted.length) {
      setShown({ key: filterKey, count: visibleCount + PAGE_SIZE });
      return;
    }
    if (!hasMore) return;

    try {
      await fetchMore({ match: filterFn, target: PAGE_SIZE });
      setShown({ key: filterKey, count: visibleCount + PAGE_SIZE });
    } catch (error) {
      console.error('Load More failed:', error);
      toast('More products could not be loaded. Please try again.', { type: 'error' });
    }
  };

  return { filtered: sorted, visible, canLoadMore, loadMore, loadingMore: loadingMore || autoFilling, hasMore };
}
