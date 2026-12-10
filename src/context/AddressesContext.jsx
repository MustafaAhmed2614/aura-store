import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddressesContext } from './contexts';
import { supabase } from '../services/supabase';
import { useAuth } from '../hooks/useStore';

const EMPTY = { owner: null, addresses: [], loading: false, error: '' };
const COLUMNS = 'id, label, full_name, phone, city_id, city_name, address, is_default, created_at';

// Saved delivery addresses live in Supabase (table customer_addresses, RLS by
// auth.uid()). Nothing is persisted locally and nothing is logged.
export function AddressesProvider({ children }) {
  const { authUser } = useAuth();
  const userId = authUser?.id || null;

  const [state, setState] = useState(EMPTY);
  const userRef = useRef(userId);
  const loadingRef = useRef(false);
  const ownerRef = useRef(null);

  const loadAddresses = useCallback(async (force = false) => {
    if (!supabase || !userId || loadingRef.current) return;
    if (!force && ownerRef.current === userId) return;

    loadingRef.current = true;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const { data, error } = await supabase
        .from('customer_addresses')
        .select(COLUMNS)
        .eq('user_id', userId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      // Discard the response if the customer changed while it was in flight.
      if (userRef.current !== userId) return;
      ownerRef.current = userId;
      setState({ owner: userId, addresses: data || [], loading: false, error: '' });
    } catch {
      if (userRef.current !== userId) return;
      ownerRef.current = null;
      setState({ ...EMPTY, error: 'Unable to load your saved addresses. Please try again.' });
    } finally {
      loadingRef.current = false;
    }
  }, [userId]);

  // Clear everything on logout / account switch.
  useEffect(() => {
    userRef.current = userId;
    ownerRef.current = null;
    queueMicrotask(() => setState(EMPTY));
  }, [userId]);

  const rpc = async (fn, args) => {
    if (!supabase || !userId) throw new Error('Please log in to manage addresses.');
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error('Could not update your addresses. Please try again.');
    if (userRef.current !== userId) throw new Error('Account changed. Please try again.');
    await loadAddresses(true);
    return data;
  };

  const saveAddress = (values, { id = null, makeDefault = false } = {}) =>
    rpc('save_customer_address', {
      p_id: id,
      p_label: values.label,
      p_full_name: values.full_name,
      p_phone: values.phone,
      p_city_id: String(values.city_id),
      p_city_name: values.city_name,
      p_address: values.address,
      p_make_default: makeDefault
    });

  const setDefaultAddress = (id) => rpc('set_default_customer_address', { p_id: id });
  const deleteAddress = (id) => rpc('delete_customer_address', { p_id: id });

  const owned = state.owner === userId && userId !== null;

  const value = useMemo(() => ({
    addresses: owned ? state.addresses : [],
    loaded: owned,
    loading: state.loading,
    error: state.error,
    loadAddresses, saveAddress, setDefaultAddress, deleteAddress
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [owned, state.addresses, state.loading, state.error, loadAddresses, userId]);

  return <AddressesContext.Provider value={value}>{children}</AddressesContext.Provider>;
}
