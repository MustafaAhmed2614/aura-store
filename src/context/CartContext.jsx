import { useEffect, useRef, useState } from 'react';
import { CartContext } from './contexts';
import { supabase } from '../services/supabase';
import { useAuth, useToast } from '../hooks/useStore';
import { isLive } from '../utils/sale';

// BAZAAR_USER_CART_SYNC_V1 (logic unchanged from App.jsx)
const GUEST_CART_KEY = 'bazaar_guest_cart';

function readGuestCart() {
  try {
    const value = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function mergeCartItems(saved, guest) {
  const items = new Map();

  for (const item of [...saved, ...guest]) {
    if (item?.id == null) continue;
    const key = String(item.id);
    const previous = items.get(key);
    const quantity = Math.max(1, Number(item.quantity) || 1);

    if (previous) {
      items.set(key, { ...previous, quantity: previous.quantity + quantity });
    } else {
      items.set(key, { ...item, quantity });
    }
  }

  return [...items.values()];
}

export function CartProvider({ children }) {
  const { authUser, authLoading } = useAuth();
  const { toast } = useToast();

  const [cart, setCart] = useState(readGuestCart);
  const [cartReady, setCartReady] = useState(false);
  const cartOwnerRef = useRef(null);
  const cartRevisionRef = useRef(0);
  const cartSyncQueueRef = useRef(Promise.resolve());
  const cartRef = useRef(cart);

  // Guest cart and account cart are kept separate.
  useEffect(() => {
    if (authLoading) return;

    const owner = authUser?.id || 'guest';
    const revision = ++cartRevisionRef.current;
    cartOwnerRef.current = null;

    const initializeCart = async () => {
      if (owner === 'guest') {
        const guest = readGuestCart();
        if (revision !== cartRevisionRef.current) return;
        cartRef.current = guest;
        setCart(guest);
        cartOwnerRef.current = 'guest';
        setCartReady(true);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('cart_items')
          .select('product_id, product_data, quantity')
          .eq('user_id', owner);

        if (error) throw error;
        if (revision !== cartRevisionRef.current) return;

        const saved = (data || []).map(row => ({
          ...row.product_data,
          id: row.product_id,
          quantity: row.quantity
        }));

        const guest = readGuestCart();
        const merged = mergeCartItems(saved, guest);

        if (guest.length) {
          const { error: saveError } = await supabase
            .from('cart_items')
            .upsert(
              merged.map(item => ({
                user_id: owner,
                product_id: String(item.id),
                product_data: item,
                quantity: item.quantity
              })),
              { onConflict: 'user_id,product_id' }
            );

          if (saveError) throw saveError;
          if (revision !== cartRevisionRef.current) return;
          localStorage.removeItem(GUEST_CART_KEY);
        }

        cartRef.current = merged;
        setCart(merged);
        cartOwnerRef.current = owner;
        setCartReady(true);
      } catch (error) {
        console.error('Could not load customer cart:', error);
        if (revision === cartRevisionRef.current) {
          cartRef.current = [];
          setCart([]);
          cartOwnerRef.current = null;
          setCartReady(false);
        }
      }
    };

    initializeCart();
  }, [authUser?.id, authLoading]);

  const changeCart = (updater) => {
    if (
      !cartReady ||
      !cartOwnerRef.current ||
      authLoading ||
      cartOwnerRef.current !== (authUser?.id || 'guest')
    ) return false;

    const owner = cartOwnerRef.current;
    const previous = cartRef.current;
    const next = typeof updater === 'function' ? updater(previous) : updater;

    cartRef.current = next;
    setCart(next);

    if (owner === 'guest') {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
      return true;
    }

    const revision = cartRevisionRef.current;
    const previousMap = new Map(previous.map(item => [String(item.id), item]));
    const nextMap = new Map(next.map(item => [String(item.id), item]));

    const removedIds = [...previousMap.keys()].filter(id => !nextMap.has(id));
    const changedItems = [...nextMap.values()].filter(item => {
      const oldItem = previousMap.get(String(item.id));
      return !oldItem || JSON.stringify(oldItem) !== JSON.stringify(item);
    });

    cartSyncQueueRef.current = cartSyncQueueRef.current
      .catch(() => {})
      .then(async () => {
        if (revision !== cartRevisionRef.current) return;

        if (changedItems.length) {
          const { error } = await supabase
            .from('cart_items')
            .upsert(
              changedItems.map(item => ({
                user_id: owner,
                product_id: String(item.id),
                product_data: item,
                quantity: item.quantity
              })),
              { onConflict: 'user_id,product_id' }
            );
          if (error) throw error;
        }

        if (revision !== cartRevisionRef.current) return;

        if (removedIds.length) {
          const { error } = await supabase
            .from('cart_items')
            .delete()
            .eq('user_id', owner)
            .in('product_id', removedIds);
          if (error) throw error;
        }
      })
      .catch(error => {
        console.error('Cart synchronization failed:', error);
      });

    return true;
  };

  const clearCartAfterOrder = async (expectedOwner, expectedRevision) => {
    const currentOwner = authUser?.id || 'guest';

    if (!cartReady || cartOwnerRef.current !== expectedOwner || currentOwner !== expectedOwner) {
      throw new Error('Account changed during checkout. Please refresh.');
    }

    if (expectedOwner === 'guest') {
      localStorage.setItem(GUEST_CART_KEY, '[]');
      cartRef.current = [];
      setCart([]);
      return;
    }

    // Finish all previously queued cart writes first.
    await cartSyncQueueRef.current;

    if (cartOwnerRef.current !== expectedOwner || cartRevisionRef.current !== expectedRevision) {
      throw new Error('Account changed during checkout.');
    }

    const { error } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', expectedOwner);

    if (error) throw error;

    cartRef.current = [];
    setCart([]);
  };

  const getCheckoutState = () => ({
    cartReady,
    owner: cartOwnerRef.current,
    revision: cartRevisionRef.current
  });

  const addToCart = (product, quantity = 1) => {
    if (!cartReady) {
      toast('Your cart is loading. Please try again.', { type: 'error' });
      return false;
    }
    // The gallery is display-only and is not stored with the cart item.
    // eslint-disable-next-line no-unused-vars
    const { gallery, ...cartProduct } = product;
    const added = changeCart((prevCart) => {
      const existing = prevCart.find((item) => String(item.id) === String(product.id));
      if (existing) {
        return prevCart.map((item) =>
          String(item.id) === String(product.id)
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prevCart, { ...cartProduct, quantity }];
    });
    if (added) {
      toast(`${product.name} added to cart`, { action: { label: 'View cart', to: '/cart' } });
    }
    return added;
  };

  const updateQuantity = (id, delta) => {
    changeCart((prevCart) =>
      prevCart.map((item) => {
        if (String(item.id) === String(id)) {
          const newQty = item.quantity + delta;
          return newQty > 0 ? { ...item, quantity: newQty } : null;
        }
        return item;
      }).filter(Boolean)
    );
  };

  // Price-only refresh from the catalog / server (never touches quantities or membership).
  // `updates` maps product id -> { price, originalPrice, discountPercent, saleEndsAt }.
  const syncPrices = (updates) => {
    const differs = (item, u) => ['price', 'originalPrice', 'discountPercent', 'saleEndsAt'].some((k) => (item[k] ?? null) !== (u[k] ?? null));
    if (!cartRef.current.some((item) => updates[String(item.id)] && differs(item, updates[String(item.id)]))) return;
    changeCart((prev) => prev.map((item) => {
      const u = updates[String(item.id)];
      return u && differs(item, u) ? { ...item, price: u.price, originalPrice: u.originalPrice ?? null, discountPercent: u.discountPercent ?? 0, saleEndsAt: u.saleEndsAt ?? null } : item;
    }));
  };

  const removeFromCart = (id) =>
    changeCart((prevCart) => prevCart.filter((item) => String(item.id) !== String(id)));

  // Cart calculations and shipping fee are unchanged.
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingFee = subtotal === 0 ? 0 : 250;
  const grandTotal = subtotal + shippingFee;
  const totalSavings = cart.reduce((sum, item) => sum + (isLive(item) ? (item.originalPrice - item.price) * item.quantity : 0), 0);
  const itemCount = cart.reduce((total, item) => total + (item.quantity || 1), 0);

  return (
    <CartContext.Provider
      value={{
        cart, cartReady, itemCount, subtotal, shippingFee, grandTotal, totalSavings, syncPrices,
        addToCart, updateQuantity, removeFromCart,
        clearCartAfterOrder, getCheckoutState
      }}
    >
      {children}
    </CartContext.Provider>
  );
}
