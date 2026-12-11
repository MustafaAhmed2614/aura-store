import { supabase } from './supabase';
import { apiBase } from './productService';

async function authed(path, options = {}) {
  const base = apiBase();
  if (!base || !supabase) throw new Error('This feature is unavailable right now.');
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Your session has expired. Please log in again.');
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Something went wrong. Please try again.');
  return body;
}

export const fetchOrderFeatures = () =>
  fetch(`${apiBase()}/api/order-features`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

export const requestOrderCancellation = (orderId, reason) =>
  authed(`/api/orders/${encodeURIComponent(orderId)}/cancel-request`, { method: 'POST', body: JSON.stringify({ reason }) });

export const refreshOrderStatus = (orderId) =>
  authed(`/api/orders/${encodeURIComponent(orderId)}/refresh`, { method: 'POST' });

// Read-only rows protected by RLS (own orders only). Missing tables (migration not applied) yield [].
export async function fetchOrderTimeline(orderId) {
  if (!supabase) return { history: [], shipments: [] };
  const [h, s] = await Promise.all([
    supabase.from('order_status_history').select('to_status, created_at').eq('order_id', orderId).order('created_at'),
    supabase.from('order_shipments').select('courier_name, tracking_number, tracking_url, status_text, updated_at').eq('order_id', orderId),
  ]);
  return { history: h.data || [], shipments: s.data || [] };
}
