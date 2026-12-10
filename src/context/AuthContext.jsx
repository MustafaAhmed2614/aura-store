import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './contexts';
import { supabase } from '../services/supabase';

export function AuthProvider({ children }) {
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');

  // Session restore + auth state changes (unchanged behaviour).
  useEffect(() => {
    if (!supabase) return;

    let active = true;

    supabase.auth.getUser().then(({ data, error }) => {
      if (active) {
        if (!error) setAuthUser(data.user ?? null);
        setAuthLoading(false);
      }
    }).catch(() => {
      if (active) setAuthLoading(false);
    });

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        setAuthUser(session?.user ?? null);
        if (session?.user) setIsAuthOpen(false);
        setAuthLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const openAuth = useCallback((mode = 'login') => {
    setAuthMode(mode);
    setIsAuthOpen(true);
  }, []);

  const closeAuth = useCallback(() => setIsAuthOpen(false), []);

  const logout = useCallback(async () => {
    if (!supabase) return { ok: false, message: 'Supabase is not configured.' };
    const { error } = await supabase.auth.signOut();
    if (error) return { ok: false, message: error.message };
    setAuthUser(null);
    return { ok: true };
  }, []);

  const displayName =
    authUser?.user_metadata?.full_name ||
    authUser?.user_metadata?.name ||
    authUser?.email?.split('@')[0] ||
    'My Account';

  const value = useMemo(() => ({
    authUser, authLoading, isAuthOpen, authMode, setAuthMode,
    openAuth, closeAuth, logout, displayName
  }), [authUser, authLoading, isAuthOpen, authMode, openAuth, closeAuth, logout, displayName]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
