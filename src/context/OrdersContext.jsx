import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OrdersContext } from './contexts';
import { supabase } from '../services/supabase';
import { useAuth } from '../hooks/useStore';

const EMPTY = { owner: null, orders: [], loading: false, error: '' };

// Orders are always filtered by the signed-in user's id (same query as before;
// Supabase RLS remains the real access control).
export function OrdersProvider({ children }) {
  const { authUser } = useAuth();
  const userId = authUser?.id || null;

  const [state, setState] = useState(EMPTY);
  const loadingRef = useRef(false);
  const ownerRef = useRef(null);

  const loadOrders = useCallback(async (force = false) => {
    if (!supabase || !userId || loadingRef.current) return;
    if (!force && ownerRef.current === userId) return;

    loadingRef.current = true;
    setState((prev) => ({ ...prev, loading: true, error: '' }));

    try {
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, user_id, tracking_number, created_at, ' +
          'status, items, total_amount, payment_method, ' +
          'customer_address, customer_city'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      ownerRef.current = userId;
      setState({ owner: userId, orders: data || [], loading: false, error: '' });
    } catch {
      ownerRef.current = null;
      setState({ ...EMPTY, error: 'Unable to load your orders. Please try again.' });
    } finally {
      loadingRef.current = false;
    }
  }, [userId]);

  // Forget any previous account's orders when the signed-in user changes.
  useEffect(() => {
    ownerRef.current = null;
    queueMicrotask(() => setState(EMPTY));
  }, [userId]);

  // Never expose one account's orders to another.
  const owned = state.owner === userId && userId !== null;

  const value = useMemo(() => ({
    orders: owned ? state.orders : [],
    loaded: owned,
    loading: state.loading,
    error: state.error,
    loadOrders
  }), [owned, state.orders, state.loading, state.error, loadOrders]);

  return <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>;
}
