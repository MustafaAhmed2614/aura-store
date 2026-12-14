"""Single authoritative source for storefront prices, visibility and categories.

Layers (later wins): legacy constants (the values that used to be hard-coded in the storefront and
backend) -> rows in `product_overrides`. If the table is unreachable the legacy layer still applies,
so checkout never fails open: a legacy-hidden product stays hidden and never gets a cheaper price.
Pure functions plus a small TTL cache; no network except the injected Supabase client.
"""
import threading
import time

LEGACY_PRICES = {186: 1450, 996: 1890}
LEGACY_CATEGORIES = {186: "Health & Personal Care", 996: "Electronics & Gadgets"}
LEGACY_HIDDEN = {3771851, 3771885, 3771871, 3771721}
PROFIT_MARGIN = 1000
FALLBACK_PRICE = 999
CACHE_TTL_SECONDS = 30


def effective(product_id, rows):
    """Resolved override for one product: {'hidden': bool, 'price': number|None, 'category': str|None}."""
    pid = int(product_id)
    row = rows.get(pid) or {}
    hidden = row.get("hidden")
    price = row.get("custom_price")
    category = row.get("custom_category")
    return {
        "hidden": bool(hidden) if hidden is not None else pid in LEGACY_HIDDEN,
        "price": float(price) if price is not None else LEGACY_PRICES.get(pid),
        "category": category or LEGACY_CATEGORIES.get(pid),
    }


def supplier_cost(product):
    return float(product.get("salePrice") or product.get("wholesalePrice") or product.get("price") or 0)


def selling_price(product, rows):
    """Customer price for a raw supplier product. Same rule as the old calculate_product_price."""
    ov = effective(product["id"], rows)
    if ov["price"] is not None:
        return ov["price"]
    cost = supplier_cost(product)
    return cost + PROFIT_MARGIN if cost > 0 else FALLBACK_PRICE


def is_hidden(product_id, rows):
    return effective(product_id, rows)["hidden"]


class OverridesUnavailable(RuntimeError):
    pass


class OverrideCache:
    """Per-process cache of product_overrides. `invalidate()` after every admin write."""

    def __init__(self, client_getter):
        self._client = client_getter
        self._rows = {}
        self._at = 0.0
        self._lock = threading.Lock()

    def invalidate(self):
        self._at = 0.0

    @staticmethod
    def _table_missing(error):
        text = f"{getattr(error, 'code', '')} {error}".lower()
        return "pgrst205" in text or "42p01" in text or "does not exist" in text

    def load(self, force=False, strict=False):
        """Override rows by product id.

        strict=True (checkout) never falls back to stale or legacy-only data when the table exists
        but cannot be read: it raises OverridesUnavailable so the order fails safely.
        A table that does not exist yet (migration not applied) means no admin overrides can exist,
        so the legacy layer alone is authoritative.
        """
        with self._lock:
            if not force and not strict and self._at and time.monotonic() - self._at < CACHE_TTL_SECONDS:
                return self._rows
            try:
                data = self._client().table("product_overrides").select("*").limit(5000).execute().data or []
                self._rows = {int(r["hhc_product_id"]): r for r in data}
                self._at = time.monotonic()
            except Exception as error:
                if self._table_missing(error):
                    self._rows, self._at = {}, time.monotonic()
                elif strict:
                    raise OverridesUnavailable("product overrides could not be read") from error
                else:
                    # Display paths only: keep the last good rows, retry soon.
                    self._at = time.monotonic() - CACHE_TTL_SECONDS + 5
            return self._rows


# ---------------------------------------------------------------------------------------------
# Promotions. ONE resolver used by the catalog index, public product list, sale endpoints, checkout
# and admin previews. Regular price (override > legacy > cost+margin) is always computed first and is
# never modified here, so a future automatic pricing engine can keep writing product_overrides while
# active promotions keep resolving on their own. Overlapping promotions never stack: the lowest SAFE
# price wins. A promotion price below the profit floor is simply not applied (regular price is used).
# ---------------------------------------------------------------------------------------------
import math
import re
from datetime import datetime, timezone

DEFAULT_MIN_PROFIT = 100.0   # PKR per unit the sale must still earn after fees
DEFAULT_FEE_PERCENT = 0.0    # payment/COD handling fee, % of the collected sale price
NEVER = float("inf")
_FRACTION = re.compile(r"\.(\d+)")


def parse_ts(value):
    """ISO timestamp -> aware datetime (UTC). Tolerates PostgREST's variable fraction digits."""
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not value:
        return None
    text = _FRACTION.sub(lambda m: "." + (m.group(1) + "000000")[:6], str(value).replace("Z", "+00:00"), count=1)
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def raw_category(raw):
    """Supplier category name of a raw HHC product (same rule as the catalog index and storefront)."""
    cats = raw.get("categories")
    if isinstance(cats, str):
        try:
            import json
            cats = json.loads(cats)
        except ValueError:
            cats = []
    if isinstance(cats, list) and cats and isinstance(cats[0], dict) and cats[0].get("name"):
        return str(cats[0]["name"])
    return "General"


def sale_floor(cost, min_profit=DEFAULT_MIN_PROFIT, fee_percent=DEFAULT_FEE_PERCENT):
    """Lowest unit price that still earns `min_profit` after the fee. None when the cost is unknown."""
    if not cost or cost <= 0 or fee_percent >= 100:
        return None
    return (cost + min_profit) / (1 - fee_percent / 100.0)


def unit_profit(price, cost, fee_percent=DEFAULT_FEE_PERCENT):
    """Estimated profit per unit. The shipping fee the customer pays is assumed to cover supplier shipping;
    checkout additionally enforces order total >= HHC's own checkout charges."""
    return price * (1 - fee_percent / 100.0) - cost


def discounted_price(promo, regular):
    kind, value = promo["discount_type"], float(promo["discount_value"])
    price = regular * (1 - value / 100.0) if kind == "percent" else regular - value if kind == "fixed" else value
    return float(math.floor(price + 0.5))  # whole rupees


def discount_percent(regular, price):
    """Exact discount to one decimal (a configured 10% stays 10, never 9 through truncation). Whole numbers print without '.0'."""
    p = round((regular - price) / regular * 100, 1)
    return int(p) if p == int(p) else p


def _norm(name):
    return str(name or "").strip().casefold()


class PromoSet:
    """Immutable view of the promotions active at `now` plus the pricing guard settings."""

    def __init__(self, rows, now, min_profit=DEFAULT_MIN_PROFIT, fee_percent=DEFAULT_FEE_PERCENT):
        self.min_profit, self.fee_percent = min_profit, fee_percent
        self.active, self.valid_until = [], NEVER
        self.upcoming = []  # active-status promotions that have not started yet
        for r in rows:
            if r.get("status") != "active":
                continue
            start, end = parse_ts(r.get("starts_at")), parse_ts(r.get("ends_at"))
            if start is None:
                continue
            if start > now:
                self.valid_until = min(self.valid_until, start.timestamp())
                if end is None or end > start:
                    self.upcoming.append({"ids": set(int(i) for i in r.get("product_ids") or []), "cats": {_norm(c) for c in r.get("categories") or []}, "scope": r["scope_type"]})
                continue
            if end is not None:
                if end <= now:
                    continue
                self.valid_until = min(self.valid_until, end.timestamp())
            self.active.append({
                "id": r["id"], "type": r["discount_type"], "value": float(r["discount_value"]),
                "ids": set(int(i) for i in r.get("product_ids") or []),
                "cats": {_norm(c) for c in r.get("categories") or []},
                "scope": r["scope_type"], "ends_at": end.isoformat() if end else None,
                "discount_type": r["discount_type"], "discount_value": r["discount_value"],
            })

    def __bool__(self):
        return bool(self.active)

    def promo_state(self, product_id, category):
        """'active' | 'scheduled' | None: whether ANY promotion covers the product, regardless of whether its discount is currently safe."""
        pid, cat = int(product_id), _norm(category)
        for state, rows in (("active", self.active), ("scheduled", self.upcoming)):
            if any((p["scope"] == "products" and pid in p["ids"]) or (p["scope"] == "category" and cat in p["cats"]) for p in rows):
                return state
        return None

    def deal(self, product_id, category, regular, cost):
        """Best safe deal for one product or None. Needs a known supplier cost."""
        if not self.active or not regular or regular <= 0:
            return None
        floor = sale_floor(cost, self.min_profit, self.fee_percent)
        if floor is None:
            return None
        pid, cat, best = int(product_id), _norm(category), None
        for p in self.active:
            if not ((p["scope"] == "products" and pid in p["ids"]) or (p["scope"] == "category" and cat in p["cats"])):
                continue
            price = discounted_price(p, regular)
            if price <= 0 or price >= regular or price < floor:
                continue
            if best is None or price < best["price"]:
                best = {"price": price, "regular": regular, "promo_id": p["id"], "ends_at": p["ends_at"],
                        "savings": regular - price, "percent": discount_percent(regular, price)}
        return best


EMPTY_PROMOS = PromoSet([], datetime.now(timezone.utc))


class PromotionsUnavailable(RuntimeError):
    pass


class PromoCache:
    """Per-process promotions + guard settings. Rows refresh every 30 s; the PromoSet is rebuilt whenever
    a promotion starts or ends, so expiry takes effect on the very next request regardless of the TTL."""

    def __init__(self, client_getter, ttl=CACHE_TTL_SECONDS):
        self._client, self._ttl = client_getter, ttl
        self._rows, self._settings, self._at = [], {}, 0.0
        self._set, self._lock = None, threading.Lock()

    def invalidate(self):
        self._at = 0.0
        self._set = None

    def _reload(self, strict):
        try:
            sb = self._client()
            rows = sb.table("promotions").select("*").neq("status", "ended").limit(2000).execute().data or []
            cfg = {r["key"]: (r.get("value") or {}).get("v") for r in
                   sb.table("admin_settings").select("key,value").in_("key", ["promo_min_profit", "promo_fee_percent"]).execute().data or []}
            self._rows, self._settings, self._at, self._set = rows, cfg, time.monotonic(), None
        except Exception as error:
            if OverrideCache._table_missing(error):
                self._rows, self._settings, self._at, self._set = [], {}, time.monotonic(), None
            elif strict:
                raise PromotionsUnavailable("promotions could not be read") from error
            else:
                self._at = time.monotonic() - self._ttl + 5  # keep last good data, retry soon

    def current(self, strict=False, force=False, now=None):
        with self._lock:
            if force or strict or not self._at or time.monotonic() - self._at >= self._ttl:
                self._reload(strict)
            now = now or datetime.now(timezone.utc)
            if self._set is None or now.timestamp() >= self._set.valid_until:
                def num(key, default):
                    v = self._settings.get(key)
                    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else default
                self._set = PromoSet(self._rows, now, num("promo_min_profit", DEFAULT_MIN_PROFIT), num("promo_fee_percent", DEFAULT_FEE_PERCENT))
            return self._set


def resolve_price(product, rows, promos, category=None):
    """Single entry point for a raw supplier product -> {price, regular, deal}. `price` is what the customer pays."""
    regular = selling_price(product, rows)
    cat = category or effective(product["id"], rows)["category"] or raw_category(product)
    deal = promos.deal(product["id"], cat, regular, supplier_cost(product)) if promos else None
    return {"price": deal["price"] if deal else regular, "regular": regular, "deal": deal, "category": cat}


def require_promo_margin(customer_total, hhc_required, promo_units, promos):
    """Checkout guard for orders containing promoted items: customer total, after the configured fee, must exceed
    HHC's actual charges by at least min_profit per promoted unit. Raises ValueError (never fails open)."""
    try:
        total, required = float(customer_total), float(hhc_required)
    except (TypeError, ValueError):
        raise ValueError("charges could not be verified")
    if not (math.isfinite(total) and math.isfinite(required)) or required <= 0:
        raise ValueError("charges could not be verified")
    profit = total * (1 - promos.fee_percent / 100.0) - required
    if profit < promos.min_profit * promo_units:
        raise ValueError("promotional order below minimum profit")
    return profit
