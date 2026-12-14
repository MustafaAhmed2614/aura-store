// Pure sale helpers shared by the storefront contexts and components.
let skew = 0; // serverTime - clientTime, learned from the sale endpoints so countdowns are accurate on any clock

export const setServerTime = (iso) => {
  const t = Date.parse(iso);
  if (Number.isFinite(t)) skew = t - Date.now();
};
export const serverNow = () => Date.now() + skew;

export const isLive = (p) => Boolean(p?.originalPrice && p.originalPrice > p.price && (!p.saleEndsAt || Date.parse(p.saleEndsAt) > serverNow()));

/** Back to regular pricing once the sale end has passed (the server is still the authority at checkout). */
export const expireSale = (p) => {
  if (!p?.originalPrice || !p.saleEndsAt || Date.parse(p.saleEndsAt) > serverNow()) return p;
  return { ...p, price: p.originalPrice, originalPrice: null, discountPercent: 0, saleEndsAt: null };
};

export const expireAll = (list) => {
  let changed = false;
  const next = list.map((p) => { const q = expireSale(p); if (q !== p) changed = true; return q; });
  return changed ? next : list;
};

/** Milliseconds until the earliest sale end in `list` (null if none), capped for setTimeout. */
export const nextExpiry = (list) => {
  let min = Infinity;
  for (const p of list) if (p?.originalPrice && p.saleEndsAt) min = Math.min(min, Date.parse(p.saleEndsAt));
  return Number.isFinite(min) ? Math.min(Math.max(min - serverNow(), 0) + 250, 2 ** 31 - 1) : null;
};

export const savings = (p) => (isLive(p) ? p.originalPrice - p.price : 0);
