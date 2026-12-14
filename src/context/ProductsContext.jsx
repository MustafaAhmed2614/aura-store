import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ProductsContext } from './contexts';
import {
  fetchProductsPage, fetchCities, fetchFallbackProducts,
  readProductCache, writeProductCache
} from '../services/productService';
import { fetchCatalogCategories } from '../services/catalogService';
import { slugify } from '../utils/format';
import { expireAll, nextExpiry } from '../utils/sale';

// One shared first-page request for the whole session (also survives
// React StrictMode's double-mount in development).
let initialRequest = null;
function loadFirstPage() {
  if (!initialRequest) {
    initialRequest = fetchProductsPage(1).catch((error) => {
      initialRequest = null;
      throw error;
    });
  }
  return initialRequest;
}

let citiesRequest = null;
let categoriesRequest = null;

export function ProductsProvider({ children }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [serverCategories, setServerCategories] = useState([]);
  const [cities, setCities] = useState([]);
  const [citiesLoading, setCitiesLoading] = useState(false);

  const productsRef = useRef([]);
  const pageRef = useRef(1);
  const hasMoreRef = useRef(true);
  const moreRef = useRef(null);

  const applyProducts = useCallback((list) => {
    productsRef.current = list;
    setProducts(list);
  }, []);

  // A sale that ends while the page is open reverts to the regular price on its own (no refetch needed).
  const saleWait = nextExpiry(products);
  useEffect(() => {
    if (saleWait == null) return undefined;
    const id = setTimeout(() => {
      const next = expireAll(productsRef.current);
      if (next !== productsRef.current) applyProducts(next);
    }, saleWait);
    return () => clearTimeout(id);
  }, [saleWait, products, applyProducts]);

  const applyHasMore = useCallback((value) => {
    hasMoreRef.current = value;
    setHasMore(value);
  }, []);

  useEffect(() => {
    let mounted = true;

    // Show cached products immediately while the fresh page loads.
    queueMicrotask(() => {
      if (!mounted || productsRef.current.length) return;
      const cached = readProductCache();
      if (cached) {
        applyProducts(cached.products);
        pageRef.current = 1;
        applyHasMore(Boolean(cached.hasMore));
        setLoading(false);
      }
    });

    loadFirstPage()
      .then(({ products: fresh, hasMore: more }) => {
        if (!mounted) return;
        applyProducts(fresh);
        pageRef.current = 1;
        applyHasMore(more);
        setLoadError(false);
        writeProductCache(fresh, more);
      })
      .catch(async (error) => {
        console.error('API Fetch Error:', error);
        if (!mounted) return;
        if (!productsRef.current.length) {
          try {
            const fallback = await fetchFallbackProducts();
            if (mounted && fallback.length) applyProducts(fallback);
            else if (mounted) setLoadError(true);
          } catch {
            if (mounted) setLoadError(true);
          }
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => { mounted = false; };
  }, [applyProducts, applyHasMore]);

  // Accurate category list and counts from the backend catalog index (once per session).
  useEffect(() => {
    if (!categoriesRequest) {
      categoriesRequest = fetchCatalogCategories().catch((error) => { categoriesRequest = null; throw error; });
    }
    let live = true;
    categoriesRequest.then((list) => { if (live && list.length) setServerCategories(list); }).catch(() => {});
    return () => { live = false; };
  }, []);

  // Products fetched through the server-paged catalog join the shared list (product pages, cart, wishlist).
  const addProducts = useCallback((list) => {
    const known = new Set(productsRef.current.map((p) => String(p.id)));
    const fresh = list.filter((p) => !known.has(String(p.id)));
    if (fresh.length) applyProducts([...productsRef.current, ...fresh]);
  }, [applyProducts]);

  // Cities are only needed at checkout, so they load on demand (once).
  const loadCities = useCallback(() => {
    if (!citiesRequest) {
      setCitiesLoading(true);
      citiesRequest = fetchCities()
        .then((list) => { setCities(list); return list; })
        .catch((error) => {
          console.error('Failed to fetch cities:', error);
          citiesRequest = null;
          return [];
        })
        .finally(() => setCitiesLoading(false));
    }
    return citiesRequest;
  }, []);

  // Same paging rules as the original "Load More": up to 5 pages per call,
  // stopping once enough matching products have been collected.
  const fetchMore = useCallback(async ({ match = () => true, target = 12, maxPages = 5 } = {}) => {
    if (moreRef.current) {
      await moreRef.current;
      return;
    }
    if (!hasMoreRef.current) return;

    const run = (async () => {
      setLoadingMore(true);
      try {
        let page = pageRef.current;
        let moreAvailable = hasMoreRef.current;
        let matchingCount = 0;
        let pagesFetched = 0;
        const collected = [];
        const knownIds = new Set(productsRef.current.map((p) => String(p.id)));

        while (moreAvailable && matchingCount < target && pagesFetched < maxPages) {
          const nextPage = page + 1;
          const result = await fetchProductsPage(nextPage);

          for (const product of result.products) {
            const id = String(product.id);
            if (knownIds.has(id)) continue;
            knownIds.add(id);
            collected.push(product);
            if (match(product)) matchingCount++;
          }

          page = nextPage;
          pagesFetched++;
          moreAvailable = result.hasMore;
        }

        if (collected.length) applyProducts([...productsRef.current, ...collected]);
        pageRef.current = page;
        applyHasMore(moreAvailable);
      } finally {
        setLoadingMore(false);
      }
    })();

    moreRef.current = run.finally(() => { moreRef.current = null; });
    return moreRef.current;
  }, [applyProducts, applyHasMore]);

  // Used by direct links to /product/:id when the product is not loaded yet.
  const ensureProduct = useCallback(async (id) => {
    const find = () => productsRef.current.find((p) => String(p.id) === String(id));
    let product = find();
    let guard = 0;
    while (!product && hasMoreRef.current && guard < 6) {
      await fetchMore({ match: (p) => String(p.id) === String(id), target: 1, maxPages: 5 });
      product = find();
      guard++;
    }
    return product || null;
  }, [fetchMore]);

  const derivedCategories = useMemo(() => {
    const map = new Map();
    for (const product of products) {
      if (!product.category) continue;
      const entry = map.get(product.category);
      if (entry) {
        entry.count++;
        if (!entry.image && product.image) entry.image = product.image;
      } else {
        map.set(product.category, {
          name: product.category,
          slug: slugify(product.category),
          count: 1,
          image: product.image || ''
        });
      }
    }
    return [...map.values()];
  }, [products]);
  const categories = serverCategories.length ? serverCategories : derivedCategories;

  const value = useMemo(() => ({
    products, loading, loadingMore, hasMore, loadError, cities, citiesLoading, categories,
    loadCities, fetchMore, ensureProduct, addProducts
  }), [products, loading, loadingMore, hasMore, loadError, cities, citiesLoading, categories, loadCities, fetchMore, ensureProduct, addProducts]);

  return <ProductsContext.Provider value={value}>{children}</ProductsContext.Provider>;
}
