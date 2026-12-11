import { supabase } from '../services/supabase';
import { apiBase } from '../services/productService';

// Thin client for /api/admin/*. The token is only transport: the server re-checks admin
// membership on every request, so nothing here (or in localStorage) grants access.
export class AdminError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const { data } = (await supabase?.auth.getSession()) || {};
  const token = data?.session?.access_token;
  if (!token) throw new AdminError('Please sign in again.', 401);
  let response;
  try {
    response = await fetch(`${apiBase()}/api/admin${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AdminError('Network error. Check your connection.', 0);
  }
  if (!response.ok) {
    let detail = '';
    try {
      const json = await response.clone().json();
      detail = typeof json.detail === 'string' ? json.detail : 'Invalid request.';
    } catch { /* not JSON */ }
    throw new AdminError(detail || `Request failed (${response.status}).`, response.status);
  }
  return response;
}

export const adminFetch = async (path, options) => (await request(path, options)).json();
export const adminPost = (path, body = {}) => adminFetch(path, { method: 'POST', body });

export async function adminDownload(path, filename) {
  const blob = await (await request(path)).blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export const qs = (params) => {
  const search = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== '' && value != null && value !== false) search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
};
