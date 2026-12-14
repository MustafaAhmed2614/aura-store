"""Market research providers (provider-independent) and request budgeting.

Providers only ever return what a real source returned. MockProvider data is generated locally for development and is
always flagged is_mock=True: it can be previewed but never applied to live prices unless SMART_PRICING_ALLOW_MOCK_APPLY=true.
No provider is active unless configured through environment variables (nothing is purchased or enabled by default)."""
import asyncio
import hashlib
import logging
import os
import re
from datetime import datetime, timezone

import httpx

import market_logic
import market_pages

logger = logging.getLogger("bazaar.market")


class ProviderError(Exception):
    """Clear, admin-displayable failure (never contains keys)."""


class BudgetExceeded(Exception):
    pass


class Provider:
    name = "none"
    is_mock = False
    est_credits = 1          # provider credits one request is expected to use (actual usage is read from responses)
    cost_per_credit = 0.0    # USD per credit, budgeting only

    @property
    def max_credits(self):
        """Most credits one lookup can possibly use (the budget reserves this BEFORE the request)."""
        return self.est_credits

    @property
    def cost_per_request(self):
        return self.max_credits * self.cost_per_credit

    def configured(self):
        return False

    async def search(self, query, hint_price=None):  # -> list[dict(title, price, shipping, shipping_free, url, store, in_stock, image)]
        raise ProviderError("No market data provider is configured.")

    async def query(self, title, hint_price=None):
        """-> (listings, credits_used). Providers that bill variably override this and report what the API charged."""
        return await self.search(title, hint_price), self.est_credits


class MockProvider(Provider):
    """Deterministic fake listings around `hint_price`, including deliberate wrong-variant decoys. DEVELOPMENT ONLY."""
    name = "mock"
    is_mock = True

    def configured(self):
        return True

    async def search(self, query, hint_price=None):
        base = float(hint_price or 1500)
        h = int(hashlib.sha256(query.lower().encode()).hexdigest(), 16)
        stores = ["MockMart", "DemoBazaar", "SampleShop", "TestStore"]
        out = []
        for i, store in enumerate(stores):
            factor = 0.9 + ((h >> (i * 5)) % 21) / 100.0  # 0.90 .. 1.10
            out.append({"title": query, "price": round(base * factor), "shipping": 150 if i % 2 else None, "shipping_free": i % 2 == 0 and i > 0,
                        "url": f"https://mock.invalid/{store.lower()}/{h % 100000}", "store": store, "in_stock": True, "image": ""})
        out.append({"title": f"{query} Cover Case", "price": round(base * 0.2), "shipping": None, "url": "https://mock.invalid/decoy-accessory", "store": "MockMart", "in_stock": True})
        out.append({"title": f"{query} Pack of 3", "price": round(base * 2.7), "shipping": None, "url": "https://mock.invalid/decoy-pack", "store": "DemoBazaar", "in_stock": True})
        return out


DEFAULT_RETAILERS = "priceoye.pk,telemart.pk,homeshopping.pk,shophive.com,czone.com.pk,naheed.pk,goto.com.pk"


def retailers():
    raw = os.getenv("SMART_PRICING_RETAILERS", DEFAULT_RETAILERS)
    return [d.strip().lower().removeprefix("www.") for d in raw.split(",") if d.strip()]


class SerperProvider(Provider):
    """Serper.dev for Pakistan. PREFERRED mode is 'organic' (/search, 1 credit): the results are only CANDIDATES and each one is
    verified on its own product page (JSON-LD / product meta). 'shopping' (/shopping, billed 2 credits) is optional via
    SERPER_MODE=shopping or SERPER_SHOPPING_FALLBACK=true. Snippet prices are never used. Credits are read from each response."""
    name = "serper"
    BASE = "https://google.serper.dev"
    MAX_CHECKS = 5

    def __init__(self, key, client_factory=None, verifier=None, mode=None, fallback=None):
        self._key = key
        self.mode = (mode or os.getenv("SERPER_MODE", "organic")).strip().lower()
        self.fallback = fallback if fallback is not None else os.getenv("SERPER_SHOPPING_FALLBACK", "false").strip().lower() == "true"
        self.cost_per_credit = float(os.getenv("MARKET_COST_PER_CREDIT_USD", "0.001"))
        self.est_credits = 2 if self.mode == "shopping" else 1
        self.max_checks = int(os.getenv("SERPER_MAX_PAGE_CHECKS", self.MAX_CHECKS))
        self._client = client_factory or (lambda: httpx.AsyncClient(timeout=15))
        self.verifier = verifier or market_pages.PageVerifier()

    def configured(self):
        return bool(self._key)

    @property
    def max_credits(self):
        return 2 if self.mode == "shopping" else 1 + (2 if self.fallback else 0)

    async def _post(self, endpoint, payload):
        """-> (json, credits). `credits` is what Serper reports for THIS call (falls back to the endpoint's documented cost)."""
        last = None
        for attempt in range(3):
            try:
                async with self._client() as client:
                    r = await client.post(f"{self.BASE}/{endpoint}", headers={"X-API-KEY": self._key, "Content-Type": "application/json"}, json=payload)
                if r.status_code in (401, 403):
                    raise ProviderError("The market data provider rejected the API key or the account has no credits.")
                if r.status_code == 429 or r.status_code >= 500:
                    last = ProviderError(f"Market data provider is busy or failing (HTTP {r.status_code}).")
                    await asyncio.sleep(2 ** attempt)
                    continue
                r.raise_for_status()
                data = r.json()
                credits = data.get("credits") if isinstance(data, dict) else None
                return data, int(credits) if isinstance(credits, (int, float)) and credits >= 0 else (2 if endpoint == "shopping" else 1)
            except ProviderError:
                raise
            except (httpx.TransportError, ValueError) as error:
                last = ProviderError(f"Market data provider unreachable ({type(error).__name__}).")
                await asyncio.sleep(2 ** attempt)
        raise last or ProviderError("Market data provider failed.")

    async def query(self, title, hint_price=None):
        credits = 0
        listings = []
        if self.mode != "shopping":
            found, used = await self._organic(title)
            listings, credits = found, credits + used
        if self.mode == "shopping" or (self.fallback and not any(l.get("verified") for l in listings)):
            data, used = await self._post("shopping", {"q": market_logic.build_query(title)[:200], "gl": "pk", "hl": "en", "num": 20})
            listings, credits = listings + self._parse_shopping(data), credits + used
        return listings, credits

    async def search(self, query, hint_price=None):
        return (await self.query(query, hint_price))[0]

    async def _organic(self, title):
        sites = retailers()
        q = f"{market_logic.build_query(title)[:150]} ({' OR '.join('site:' + d for d in sites)})"
        data, credits = await self._post("search", {"q": q, "gl": "pk", "hl": "en", "num": 10})
        out, checked = [], 0
        for it in (data.get("organic") or []) if isinstance(data, dict) else []:
            url, label = str(it.get("link") or ""), str(it.get("title") or "")
            host = market_pages.host_of(url)
            base = {"title": label, "url": url, "store": host, "price": None, "price_source": "organic-search"}
            if not any(host == d or host.endswith("." + d) for d in sites):
                out.append({**base, "pre_reject": "not one of the configured Pakistani retailers"})
                continue
            ok, why = market_pages.classify_url(url)
            if not ok:
                out.append({**base, "pre_reject": why})  # category / tag / collection / search-result page: never a competitor listing
                continue
            if market_logic.match_listing(title, label)["confidence"] < 0.4 and market_logic.match_listing(title, label)["reject"]:
                out.append({**base, "pre_reject": "search result title does not match the product"})
                continue
            if checked >= self.max_checks:
                out.append({**base, "pre_reject": "not checked (page-check limit per scan reached)"})
                continue
            checked += 1
            v = await self.verifier.verify(url)
            if not v["ok"]:
                out.append({**base, "pre_reject": v["reason"]})
                continue
            out.append({**base, "title": v["name"] or label, "price": v["price"], "shipping": v["shipping"], "in_stock": v["in_stock"],
                        "verified": True, "price_source": f"product page ({v['source']})"})
        return out, credits

    @staticmethod
    def _parse_shopping(data):
        out = []
        for it in (data.get("shopping") or []) if isinstance(data, dict) else []:
            delivery = str(it.get("delivery") or "")
            out.append({"title": it.get("title"), "price": it.get("price"), "url": it.get("link"), "store": it.get("source"), "image": it.get("imageUrl") or "",
                        "in_stock": None, "verified": True, "price_source": "google shopping",
                        "shipping_free": bool(re.search(r"free", delivery, re.I)) or None,
                        "shipping": (re.search(r"[\d,]+", delivery).group(0) if re.search(r"\+\s*(?:rs|pkr)", delivery, re.I) and re.search(r"[\d,]+", delivery) else None)})
        return out


_serper = {}


def get_provider():
    name = os.getenv("SMART_PRICING_PROVIDER", "none").strip().lower()
    if name == "mock":
        return MockProvider()
    if name == "serper":
        key = os.getenv("SERPER_API_KEY", "")
        if _serper.get("key") != key:  # one instance: keeps the product-page cache and per-host rate limits across scans
            _serper.update(key=key, provider=SerperProvider(key))
        return _serper["provider"]
    return Provider()


def allow_mock_apply():
    return os.getenv("SMART_PRICING_ALLOW_MOCK_APPLY", "false").strip().lower() == "true"


# ----------------------------------------------------------------------------- budget
def today():
    return datetime.now(timezone.utc).date().isoformat()


class Budget:
    """Daily request / credit / spend counters in `pricing_usage`. Single worker + a lock, so check-and-increment is race free.
    Credits are reserved at the endpoint's expected cost and corrected to what the provider actually charged."""

    def __init__(self, client_getter):
        self._sb = client_getter
        self._lock = asyncio.Lock()

    def usage(self, provider):
        rows = self._sb().table("pricing_usage").select("requests,spend_usd,credits").eq("day", today()).eq("provider", provider).limit(1).execute().data
        return (int(rows[0]["requests"]), float(rows[0]["spend_usd"]), int(rows[0].get("credits") or 0)) if rows else (0, 0.0, 0)

    def remaining(self, provider, est_credits, cost_per_credit, req_limit, spend_limit, credit_limit):
        """-> (requests still possible, requests used, spend used, credits used)."""
        used, spent, credits = self.usage(provider)
        n = max(req_limit - used, 0)
        n = min(n, max(credit_limit - credits, 0) // max(est_credits, 1))
        if cost_per_credit > 0:
            n = min(n, int(max(spend_limit - spent, 0) / (est_credits * cost_per_credit)))
        return n, used, spent, credits

    async def reserve(self, provider, est_credits, cost_per_credit, req_limit, spend_limit, credit_limit):
        async with self._lock:
            left, used, spent, credits = await asyncio.to_thread(self.remaining, provider, est_credits, cost_per_credit, req_limit, spend_limit, credit_limit)
            if left < 1:
                raise BudgetExceeded("Daily API request, credit or spending limit reached. Raise the limit in Smart Pricing settings or try tomorrow.")
            await self._write(provider, used + 1, spent + est_credits * cost_per_credit, credits + est_credits)

    async def settle(self, provider, est_credits, actual_credits, cost_per_credit):
        """Correct the reservation to the credits the provider actually charged."""
        delta = int(actual_credits) - int(est_credits)
        if delta == 0:
            return
        async with self._lock:
            used, spent, credits = await asyncio.to_thread(self.usage, provider)
            await self._write(provider, used, max(spent + delta * cost_per_credit, 0), max(credits + delta, 0))

    async def _write(self, provider, requests, spend, credits):
        await asyncio.to_thread(lambda: self._sb().table("pricing_usage").upsert(
            {"day": today(), "provider": provider, "requests": requests, "spend_usd": round(spend, 6), "credits": credits}, on_conflict="day,provider").execute())
