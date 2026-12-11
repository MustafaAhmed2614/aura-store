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
