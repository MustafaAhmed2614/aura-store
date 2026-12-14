import { useEffect, useMemo, useRef } from 'react';
import { useCart, useProducts } from '../hooks/useStore';
import { expireSale, nextExpiry } from '../utils/sale';

const keys = (p) => ({ price: p.price, originalPrice: p.originalPrice, discountPercent: p.discountPercent, saleEndsAt: p.saleEndsAt });

/**
 * Keeps cart prices honest without any polling: (1) adopts the latest catalog price whenever a fresher
 * copy of a cart product is loaded, and (2) reverts a cart line to its regular price the moment its
 * sale ends. The server re-prices every order at checkout regardless; this only keeps the display right.
 */
export default function PriceSync() {
  const { cart, cartReady, syncPrices } = useCart();
  const { products } = useProducts();
  const seen = useRef(new Map()); // catalog price signature already applied per product
  const byId = useMemo(() => new Map(products.map((p) => [String(p.id), p])), [products]);

  useEffect(() => {
    if (!cartReady || !cart.length) return;
    const updates = {};
    for (const item of cart) {
      const id = String(item.id);
      const fresh = byId.get(id);
      // Adopt a catalog price only when the catalog copy itself changed: a stale catalog entry must never
      // overwrite a newer price the server returned at checkout.
      const sig = fresh ? JSON.stringify(keys(fresh)) : '';
      const adopt = fresh && seen.current.get(id) !== sig;
      if (fresh) seen.current.set(id, sig);
      updates[id] = keys(expireSale(adopt ? { ...item, ...keys(fresh) } : item));
    }
    syncPrices(updates);
  });

  const wait = cartReady ? nextExpiry(cart) : null;
  useEffect(() => {
    if (wait == null) return undefined;
    const id = setTimeout(() => {
      const updates = {};
      for (const item of cart) updates[String(item.id)] = keys(expireSale(item));
      syncPrices(updates);
    }, wait);
    return () => clearTimeout(id);
  });
  return null;
}
