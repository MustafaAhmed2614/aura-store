import { useCallback, useMemo, useState } from 'react';
import { WishlistContext } from './contexts';

const WISHLIST_KEY = 'bazaar_wishlist_v1';

function readWishlist() {
  try {
    const value = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

// Wishlist is stored on this device only (no database changes).
export function WishlistProvider({ children }) {
  const [items, setItems] = useState(readWishlist);

  const persist = (next) => {
    try { localStorage.setItem(WISHLIST_KEY, JSON.stringify(next)); } catch { /* storage full/blocked */ }
    return next;
  };

  const isWishlisted = useCallback(
    (id) => items.some((item) => String(item.id) === String(id)),
    [items]
  );

  const toggleWishlist = useCallback((product) => {
    const exists = items.some((item) => String(item.id) === String(product.id));
    const snapshot = {
      id: product.id, name: product.name, price: product.price,
      image: product.image, category: product.category,
      stockQuantity: product.stockQuantity
    };
    setItems(persist(exists
      ? items.filter((item) => String(item.id) !== String(product.id))
      : [snapshot, ...items]));
    return !exists;
  }, [items]);

  const value = useMemo(
    () => ({ wishlist: items, isWishlisted, toggleWishlist }),
    [items, isWishlisted, toggleWishlist]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}
