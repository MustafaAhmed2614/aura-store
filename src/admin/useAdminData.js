import { useCallback, useEffect, useState } from 'react';
import { adminFetch, qs } from './api';

// Fetches `path` + params; refetches when they change. Stale data stays visible while reloading.
export function useAdminData(path, params, { enabled = true } = {}) {
  const url = `${path}${qs(params)}`;
  const [state, setState] = useState({ url: null, data: null, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    adminFetch(url)
      .then((data) => live && setState({ url, data, error: null }))
      .catch((error) => live && setState({ url, data: null, error }));
    return () => { live = false; };
  }, [url, tick, enabled]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const current = state.url === url;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: enabled && !current,
    reload,
  };
}

export function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}
