"""Product-page verification for organic search candidates.

A search-result title/snippet price is NEVER trusted. A price counts only when an individual product page publishes it in
structured data (schema.org Product/Offer JSON-LD, or product:price meta tags). The fetcher is polite: it identifies itself, obeys
robots.txt, rate-limits per host, never follows redirects off-site, never retries blocked pages and never tries to get around
403/429/CAPTCHA responses."""
import asyncio
import ipaddress
import json
import re
import time
import urllib.robotparser
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import httpx

USER_AGENT = "BazaarRetailPriceCheck/1.0 (+https://bazaarretail.com)"
MAX_BYTES = 600_000
HOST_DELAY = 3.0
ROBOTS_TTL = 24 * 3600
PAGE_TTL = 24 * 3600

# ------------------------------------------------------------------------------------------ URL classification
LISTING_PATH = re.compile(r"/(tags?|categor(?:y|ies)|catalog|collections?(?=/?$)|search|shop-by|brands?|blogs?|pages?|compare|cart|wishlist|c|cat|s)(/|$)", re.I)
LISTING_QUERY = {"q", "query", "search", "keyword", "s", "page", "sort", "filter"}
PRODUCT_HINT = re.compile(r"(/products?/|/product-|/p/|/item/|-i\d+(?:-s\d+)?\.html|/[^/]+-p-?\d+|/buy-[^/]+\.html$)", re.I)


def host_of(url):
    return (urlsplit(url).hostname or "").lower().removeprefix("www.")


def classify_url(url):
    """-> (ok, reason). Rejects category/tag/collection/search pages before any fetch. A passing URL is still only a candidate."""
    try:
        u = urlsplit(url)
    except ValueError:
        return False, "invalid URL"
    if u.scheme not in ("http", "https") or not u.hostname:
        return False, "not an http(s) URL"
    host = u.hostname.lower()
    if host == "localhost" or host.endswith((".local", ".internal", ".invalid")):
        return False, "not a public host"
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            return False, "private address"
        return False, "raw IP address"
    except ValueError:
        pass
    path = u.path or "/"
    if path.rstrip("/") == "":
        return False, "home page"
    if LISTING_QUERY & {k.lower() for k in parse_qs(u.query)}:
        return False, "search or filtered listing page"
    if host.endswith("daraz.pk"):
        # Daraz product pages end in -i<ID>(-s<ID>).html under /products/. Everything else is a category, tag or shop page.
        return (True, "") if path.startswith("/products/") and re.search(r"-i\d+(-s\d+)?\.html$", path) else (False, "category, tag or shop page (not a product page)")
    if re.search(r"/collections/[^/]+/?$", path) and "/products/" not in path:
        return False, "collection page"
    if LISTING_PATH.search(path) and not PRODUCT_HINT.search(path):
        return False, "category, tag or search-result page"
    return True, ""


# ------------------------------------------------------------------------------------------ structured data extraction
LD = re.compile(r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>", re.I | re.S)
META = re.compile(r"<meta\s+[^>]*?(?:property|name)=[\"']([^\"']+)[\"'][^>]*?content=[\"']([^\"']*)[\"'][^>]*>|<meta\s+[^>]*?content=[\"']([^\"']*)[\"'][^>]*?(?:property|name)=[\"']([^\"']+)[\"'][^>]*>", re.I)
LISTING_TYPES = {"itemlist", "collectionpage", "searchresultspage", "offercatalog"}


def _types(node):
    t = node.get("@type") if isinstance(node, dict) else None
    return {str(x).lower() for x in (t if isinstance(t, list) else [t])} if t else set()


def _walk(obj, out):
    if isinstance(obj, list):
        for x in obj:
            _walk(x, out)
    elif isinstance(obj, dict):
        out.append(obj)
        for k in ("@graph", "mainEntity"):  # items inside an ItemList are listing entries, not THE product
            if k in obj:
                _walk(obj[k], out)


def _num(v):
    try:
        f = float(str(v).replace(",", "").strip())
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def _offer_price(offer):
    """-> (price, currency, ambiguous). Handles Offer, AggregateOffer (only when low == high) and priceSpecification."""
    spec = offer.get("priceSpecification")
    spec = spec[0] if isinstance(spec, list) and spec else spec if isinstance(spec, dict) else {}
    price = _num(offer.get("price") or spec.get("price"))
    cur = offer.get("priceCurrency") or spec.get("priceCurrency")
    if price is None and "AggregateOffer".lower() in _types(offer):
        lo, hi = _num(offer.get("lowPrice")), _num(offer.get("highPrice"))
        if lo is not None and hi is not None and lo != hi:
            return None, cur, True
        price = lo
    return price, (str(cur).upper() if cur else None), False


def _shipping(offer):
    sd = offer.get("shippingDetails")
    sd = sd[0] if isinstance(sd, list) and sd else sd
    rate = (sd or {}).get("shippingRate") if isinstance(sd, dict) else None
    if isinstance(rate, dict):
        v = _num(rate.get("value")) if rate.get("value") not in (0, "0", 0.0) else 0.0
        cur = str(rate.get("currency") or "PKR").upper()
        if v is not None and cur == "PKR":
            return v
    return None


def extract_product(html, today=None):
    """-> dict(ok, reason, name, price, currency, in_stock, shipping, source, valid_until). Reasons are admin-readable."""
    today = today or datetime.now(timezone.utc).date()
    nodes = []
    for block in LD.findall(html or ""):
        try:
            _walk(json.loads(block.strip()), nodes)
        except ValueError:
            continue
    if any(_types(n) & LISTING_TYPES for n in nodes) and not any("product" in _types(n) for n in nodes):
        return {"ok": False, "reason": "listing page (no single product)"}
    products = [n for n in nodes if "product" in _types(n)]
    if len(products) > 1 and len({str(p.get("name")).strip().lower() for p in products}) > 1:
        return {"ok": False, "reason": "page lists several different products"}
    if products:
        p = products[0]
        offers = p.get("offers")
        offers = offers if isinstance(offers, list) else [offers] if isinstance(offers, dict) else []
        found = [_offer_price(o) for o in offers if isinstance(o, dict)]
        if any(amb for _, _, amb in found):
            return {"ok": False, "reason": "ambiguous price (price range or several variants)"}
        prices = {(pr, cur) for pr, cur, _ in found if pr is not None}
        if not prices:
            return {"ok": False, "reason": "product page has no machine-readable price"}
        if len(prices) > 1:
            return {"ok": False, "reason": "ambiguous price (several different offers)"}
        (price, cur), offer = next(iter(prices)), offers[0]
        if cur != "PKR":
            return {"ok": False, "reason": f"price currency is {cur or 'missing'}, not PKR"}
        until = str(offer.get("priceValidUntil") or "")[:10]
        if until:
            try:
                if datetime.fromisoformat(until).date() < today:
                    return {"ok": False, "reason": f"price expired on {until} (outdated)"}
            except ValueError:
                pass
        avail = str(offer.get("availability") or "").lower()
        stock = False if re.search(r"outofstock|soldout|discontinued", avail) else True if re.search(r"instock|limitedavailability|onlineonly|preorder", avail) else None
        return {"ok": True, "reason": "", "name": str(p.get("name") or "").strip(), "price": price, "currency": cur, "in_stock": stock,
                "shipping": _shipping(offer), "source": "json-ld", "valid_until": until or None}
    # fallback: Open Graph / product meta tags, only for pages that declare themselves a product
    meta = {}
    for m in META.finditer(html or ""):
        key, val = (m.group(1), m.group(2)) if m.group(1) else (m.group(4), m.group(3))
        meta.setdefault(key.lower(), val)
    amount = _num(meta.get("product:price:amount") or meta.get("og:price:amount"))
    cur = (meta.get("product:price:currency") or meta.get("og:price:currency") or "").upper()
    if amount and "product" in (meta.get("og:type") or "").lower():
        if cur != "PKR":
            return {"ok": False, "reason": f"price currency is {cur or 'missing'}, not PKR"}
        avail = (meta.get("product:availability") or meta.get("og:availability") or "").lower()
        return {"ok": True, "reason": "", "name": (meta.get("og:title") or "").strip(), "price": amount, "currency": cur,
                "in_stock": False if "out" in avail else True if "in" in avail else None, "shipping": None, "source": "meta", "valid_until": None}
    return {"ok": False, "reason": "no structured product data (price cannot be verified)"}


# ------------------------------------------------------------------------------------------ polite fetching
class PageVerifier:
    def __init__(self, client_factory=None, host_delay=HOST_DELAY, now=time.monotonic):
        self._client = client_factory or (lambda: httpx.AsyncClient(timeout=10, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"}))
        self.host_delay, self._now = host_delay, now
        self._robots, self._last, self._locks, self._pages = {}, {}, {}, {}
        self.fetches = 0

    async def _throttle(self, host):
        lock = self._locks.setdefault(host, asyncio.Lock())
        async with lock:
            wait = self._last.get(host, 0) + self.host_delay - self._now()
            if wait > 0:
                await asyncio.sleep(wait)
            self._last[host] = self._now()

    async def _allowed(self, client, url):
        u = urlsplit(url)
        key = f"{u.scheme}://{u.netloc}"
        entry = self._robots.get(key)
        if not entry or self._now() - entry[1] > ROBOTS_TTL:
            rp = urllib.robotparser.RobotFileParser()
            await self._throttle(u.hostname)
            try:
                r = await client.get(f"{key}/robots.txt", follow_redirects=False)
                if r.status_code >= 500 or r.status_code in (401, 403, 429):
                    rp = None  # cannot read the rules: stay out
                elif r.status_code >= 400:
                    rp.parse([])  # no robots.txt: allowed
                else:
                    rp.parse(r.text.splitlines())
            except (httpx.HTTPError, ValueError):
                rp = None
            entry = self._robots[key] = (rp, self._now())
        return entry[0] is not None and entry[0].can_fetch(USER_AGENT, url)

    async def verify(self, url):
        """-> extract_product()-shaped dict. Never raises; every failure is an explicit, displayable reason."""
        cached = self._pages.get(url)
        if cached and self._now() - cached[0] < PAGE_TTL:
            return cached[1]
        ok, why = classify_url(url)
        if not ok:
            return {"ok": False, "reason": why}
        result = await self._verify(url)
        if len(self._pages) > 500:
            self._pages.clear()
        self._pages[url] = (self._now(), result)
        return result

    async def _verify(self, url):
        host = urlsplit(url).hostname
        try:
            async with self._client() as client:
                if not await self._allowed(client, url):
                    return {"ok": False, "reason": "robots.txt does not permit automated access (not fetched)"}
                for _ in range(3):  # at most two same-site redirects
                    await self._throttle(host)
                    self.fetches += 1
                    async with client.stream("GET", url, follow_redirects=False) as r:
                        if r.status_code in (301, 302, 303, 307, 308):
                            nxt = urlsplit(r.headers.get("location", ""))
                            target = nxt.hostname or host
                            if target.removeprefix("www.") != host.removeprefix("www.") or not classify_url(r.headers.get("location", url))[0] and nxt.hostname:
                                return {"ok": False, "reason": "redirects away from the retailer or to a listing page"}
                            url = r.headers["location"] if nxt.hostname else f"{urlsplit(url).scheme}://{urlsplit(url).netloc}{r.headers['location']}"
                            continue
                        if r.status_code in (401, 403, 429, 503):
                            return {"ok": False, "reason": f"site refused automated access (HTTP {r.status_code}); not retried"}
                        if r.status_code >= 400:
                            return {"ok": False, "reason": f"page unavailable (HTTP {r.status_code})"}
                        if "html" not in r.headers.get("content-type", "html").lower():
                            return {"ok": False, "reason": "not an HTML page"}
                        body = b""
                        async for chunk in r.aiter_bytes():
                            body += chunk
                            if len(body) > MAX_BYTES:
                                break
                        return extract_product(body.decode("utf-8", "replace"))
                return {"ok": False, "reason": "too many redirects"}
        except (httpx.HTTPError, ValueError, asyncio.TimeoutError):
            return {"ok": False, "reason": "page could not be fetched (network error or timeout)"}
