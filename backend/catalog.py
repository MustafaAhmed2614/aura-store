"""Shared, memory-bounded public catalog index with server-side category filtering and paging.

One process-wide copy of the supplier catalog is kept in compact tuples (about 1-2 KB per product,
~20 MB for 12k products). It is built page by page (raw pages are trimmed immediately and never
accumulated), refreshed in the background (stale data keeps being served), and written to a small
local file so a restart is instant. Supplier cost stays server-side: it is only used to compute the
customer price and never appears in a response.
"""
import asyncio
import json
import logging
import os
import re
import tempfile
import time

import httpx

import pricing

logger = logging.getLogger("bazaar.catalog")

PAGE_SIZE = 20
TTL_SECONDS = int(os.getenv("CATALOG_TTL_SECONDS", "1800"))
RETRY_SECONDS = 300
MAX_PAGES = 200
CONCURRENCY = 3
DESC_MAX = 1200
GALLERY_MAX = 5
CACHE_PATH = os.getenv("CATALOG_CACHE_PATH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "catalog_cache.json"))
SORTS = ("featured", "price-asc", "price-desc", "name-asc", "discount")

HHC_URL = "https://api.hhcdropshipping.com/api/dropshipper/open/products"

# (id, name, description, image, gallery, category, quantity, cost)
_ID, _NAME, _DESC, _IMG, _GAL, _CAT, _QTY, _COST = range(8)


def slugify(value):
    """Same rule as src/utils/format.js slugify."""
    s = re.sub(r"[^\w]+", "-", str(value or "").lower().replace("&", " "), flags=re.UNICODE).replace("_", "-")
    return re.sub(r"-{2,}", "-", s).strip("-") or "other"


_WORD = re.compile(r"[^\W_]+", re.UNICODE)
SEARCH_DESC = 300  # characters of description searched (keywords/model numbers); keeps the extra index ~4 MB
MAX_TOKENS = 6


def words(text):
    return _WORD.findall(str(text or "").lower())


def _within(a, b, k):
    """True when Levenshtein(a, b) <= k (bounded, early exit)."""
    if abs(len(a) - len(b)) > k:
        return False
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > k:
            return False
        prev = cur
    return prev[-1] <= k


def _plain(html, limit):
    text = re.sub(r"<[^>]*>?", " ", str(html or ""))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def trim(raw):
    """Compact public record for an available product, or None. Cost is kept for pricing only."""
    try:
        pid = int(raw["id"])
    except (KeyError, TypeError, ValueError):
        return None
    try:
        qty = int(raw.get("quantity") or 0)
        stock = int(raw.get("stockStatus") or 0)
    except (TypeError, ValueError):
        return None
    if qty <= 0 or stock != 1 or str(raw.get("product_status", "")).lower() != "publish":
        return None
    cats = raw.get("categories")
    if isinstance(cats, str):
        try:
            cats = json.loads(cats)
        except ValueError:
            cats = []
    cat = (cats[0].get("name") if isinstance(cats, list) and cats and isinstance(cats[0], dict) else None) or "General"
    galleries = raw.get("product_galleries")
    gallery = []
    for g in galleries if isinstance(galleries, list) else []:
        url = g if isinstance(g, str) else (g or {}).get("url") or (g or {}).get("image") or (g or {}).get("src") or (g or {}).get("original_url")
        if isinstance(url, str) and url:
            gallery.append(url)
        if len(gallery) >= GALLERY_MAX:
            break
    image = raw.get("product_thumbnail") or raw.get("featured_image") or raw.get("main_image") or raw.get("image") or raw.get("image_url") or (gallery[0] if gallery else "")
    return (pid, str(raw.get("name") or raw.get("title") or "Product")[:200], _plain(raw.get("description"), DESC_MAX),
            image if isinstance(image, str) else "", tuple(gallery), str(cat)[:120], qty, pricing.supplier_cost(raw))


class CatalogIndex:
    def __init__(self, fetch_page=None, cache_path=CACHE_PATH, ttl=TTL_SECONDS):
        self.items = []
        self.version = 0
        self.loaded_at = 0.0  # monotonic
        self.error_at = 0.0
        self._fetch_page = fetch_page
        self._cache_path = cache_path
        self._ttl = ttl
        self._lock = asyncio.Lock()
        self._memo = None
        self._prep = None

    # -- state
    @property
    def ready(self):
        return bool(self.items)

    @property
    def stale(self):
        return time.monotonic() - self.loaded_at >= self._ttl

    # -- loading
    async def _build(self):
        first = await self._fetch_page(1)
        per = int(first.get("per_page") or 100)
        pages = min(-(-int(first.get("total") or per) // per), MAX_PAGES)
        total = int(first.get("total") or 0)
        seen, items, rows = set(), [], [0]

        def keep(data):
            for raw in data.get("data") or []:
                rows[0] += 1
                t = trim(raw)
                if t and t[_ID] not in seen:
                    seen.add(t[_ID])
                    items.append(t)

        keep(first)
        for start in range(2, pages + 1, CONCURRENCY):
            for data in await asyncio.gather(*[self._fetch_page(n) for n in range(start, min(start + CONCURRENCY, pages + 1))]):
                keep(data)
        # Incomplete pagination (a page returned empty/short with HTTP 200) must never replace a good catalog.
        if total and rows[0] < total * 0.98:
            raise ValueError(f"incomplete catalog: {rows[0]} of {total} rows")
        return items

    async def refresh(self, force=False):
        """Single-flight rebuild. A failure keeps serving the previous data."""
        if self._lock.locked():
            return False
        async with self._lock:
            if not force and self.ready and not self.stale:
                return True
            try:
                items = await self._build()
            except (httpx.HTTPError, ValueError, TypeError, KeyError) as error:
                self.error_at = time.monotonic()
                logger.error("catalog refresh failed err=%s", type(error).__name__)
                return False
            if not items or (self.ready and len(items) < len(self.items) * 0.5):
                self.error_at = time.monotonic()
                logger.error("catalog refresh rejected: %d items vs %d current", len(items), len(self.items))
                return False
            self._swap(items)
            await asyncio.to_thread(self._save)  # ~20 MB of JSON: keep it off the event loop
            return True

    def _swap(self, items):
        self.items = items
        self.version += 1
        self.loaded_at = time.monotonic()
        self._memo = None
        self._prep = None

    def load_disk(self):
        try:
            age = time.time() - os.path.getmtime(self._cache_path)
            with open(self._cache_path, encoding="utf-8") as fh:
                rows = json.load(fh)
            items = [(r[0], r[1], r[2], r[3], tuple(r[4]), r[5], r[6], r[7]) for r in rows]
        except (OSError, ValueError, IndexError, TypeError):
            return False
        if not items:
            return False
        self._swap(items)
        self.loaded_at = time.monotonic() - min(age, self._ttl)  # an old file counts as old
        return True

    def _save(self):
        try:
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(self._cache_path) or ".", suffix=".tmp")
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self.items, fh, separators=(",", ":"))
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, self._cache_path)
        except OSError as error:
            logger.warning("catalog cache not written err=%s", type(error).__name__)

    async def run_forever(self):
        """Startup task: use the disk snapshot if present, then keep the index fresh."""
        await asyncio.to_thread(self.load_disk)
        while True:
            if not self.ready or self.stale:
                ok = await self.refresh(force=True)
                await asyncio.sleep(self._ttl if ok else RETRY_SECONDS)
            else:
                await asyncio.sleep(max(30.0, self._ttl - (time.monotonic() - self.loaded_at)))

    # -- reading
    def _resolved(self, rows, promos=None):
        """(item, category, price, slug, pos, deal) for every visible product, in catalog order.
        Overrides and promotions apply at read time; `deal` is None unless a safe promotion applies.
        The memo is keyed by the catalog, the override snapshot and the PromoSet object, which the
        PromoCache replaces the moment a promotion starts or ends, so expiry is never served stale."""
        items, memo = self.items, self._memo
        if memo and memo[0] is items and memo[1] is rows and memo[2] is promos:
            return memo[3]
        out = []
        for pos, it in enumerate(items):
            ov = pricing.effective(it[_ID], rows)
            if ov["hidden"]:
                continue
            cat = ov["category"] or it[_CAT]
            regular = pricing.selling_price({"id": it[_ID], "salePrice": it[_COST]}, rows)
            deal = promos.deal(it[_ID], cat, regular, it[_COST]) if promos else None
            out.append((it, cat, deal["price"] if deal else regular, slugify(cat), pos, deal))
        self._memo = (items, rows, promos, out)
        return out

    def targets(self, rows, ids=None, cats=None):
        """Admin: [(item, category, regular price)] for explicit ids and/or category names (no promotions applied)."""
        ids, cats = set(ids or ()), {str(c).strip().casefold() for c in (cats or ())}
        return [(e[0], e[1], e[2]) for e in self._resolved(rows) if e[0][_ID] in ids or e[1].strip().casefold() in cats]

    def sale_summary(self, rows, promos):
        """Public summary of live deals: count, best percent, soonest end of the best deal, category facets."""
        deals = [e for e in self._resolved(rows, promos) if e[5]]
        if not deals:
            return {"active": False, "count": 0, "max_percent": 0, "ends_at": None, "categories": []}
        best = max(deals, key=lambda e: (e[5]["percent"], e[5]["savings"]))
        cats = {}
        for e in deals:
            c = cats.setdefault(e[3], [e[1], 0])
            c[1] += 1
        return {"active": True, "count": len(deals), "max_percent": best[5]["percent"], "ends_at": best[5]["ends_at"],
                "categories": [{"name": n, "slug": s, "count": c} for s, (n, c) in sorted(cats.items(), key=lambda kv: -kv[1][1])]}

    def categories(self, rows):
        counts, images = {}, {}
        for it, cat, _, slug, _pos, _deal in self._resolved(rows):
            c = counts.setdefault(slug, [cat, 0])
            c[1] += 1
            if it[_IMG] and slug not in images:
                images[slug] = it[_IMG]
        return [{"name": n, "slug": s, "count": c, "image": images.get(s, "")} for s, (n, c) in counts.items()]

    # -- search
    def _prepared(self):
        """Lowercase name words / description prefix per item plus the name vocabulary. Built once per catalog version."""
        items, prep = self.items, self._prep
        if prep and prep[0] is items:
            return prep
        names, name_words, descs, vocab = [], [], [], set()
        for it in items:
            nl = it[_NAME].lower()
            w = frozenset(words(nl))
            names.append(nl)
            name_words.append(w)
            descs.append(it[_DESC][:SEARCH_DESC].lower())
            vocab |= w
        prep = (items, names, name_words, descs, vocab, {})
        self._prep = prep
        return prep

    def _typo_alternatives(self, token, vocab, cache):
        """Close vocabulary words for a token that is not itself a known word/prefix (basic typo tolerance)."""
        hit = cache.get(token)
        if hit is not None:
            return hit
        alts = frozenset()
        if len(token) >= 4 and token not in vocab and not any(v.startswith(token) for v in vocab):
            k = 1 if len(token) < 8 else 2
            alts = frozenset(v for v in vocab if abs(len(v) - len(token)) <= k and v[0] == token[0] and _within(token, v, k))
        if len(cache) < 2000:
            cache[token] = alts
        return alts

    def _rank(self, resolved, query):
        """[(score, entry)] for entries matching every query word, best first (stable in catalog order)."""
        tokens = [t for t in dict.fromkeys(words(query)) if len(t) > 1][:MAX_TOKENS] or words(query)[:1]
        _, names, name_words, descs, vocab, cache = self._prepared()
        info = [(t, self._typo_alternatives(t, vocab, cache)) for t in tokens]
        phrase = " ".join(tokens)
        ranked = []
        for entry in resolved:
            pos = entry[4]
            nw, nl, dl, cl = name_words[pos], names[pos], descs[pos], entry[1].lower()
            score = 0
            for t, alts in info:
                if t in nw:
                    score += 10
                elif any(w.startswith(t) for w in nw):
                    score += 7
                elif t in nl:
                    score += 5
                elif t in cl:
                    score += 4
                elif alts and not alts.isdisjoint(nw):
                    score += 3
                elif t in dl:
                    score += 1
                else:
                    score = -1
                    break
            if score < 0:
                continue
            if len(tokens) > 1 and phrase in nl:
                score += 15
            if nl == phrase:
                score += 40
            elif nl.startswith(phrase):
                score += 10
            ranked.append((score, entry))
        ranked.sort(key=lambda r: (-r[0], len(r[1][0][_NAME])))  # ties: shorter (more specific) name, then catalog order
        return ranked

    def page(self, rows, category=None, sort="featured", page=1, size=PAGE_SIZE, query="", promos=None, sale_only=False):
        resolved = [e for e in self._resolved(rows, promos) if (not category or e[3] == category) and (not sale_only or e[5])]
        if query and words(query):
            matched = [(e[0], e[1], e[2], e[5]) for _, e in self._rank(resolved, query)]
        else:
            matched = [(e[0], e[1], e[2], e[5]) for e in resolved]
        if sort == "price-asc":
            matched.sort(key=lambda m: m[2])
        elif sort == "price-desc":
            matched.sort(key=lambda m: -m[2])
        elif sort == "name-asc":
            matched.sort(key=lambda m: m[0][_NAME].casefold())
        elif sort == "discount":
            matched.sort(key=lambda m: -(m[3]["percent"] if m[3] else 0))
        total = len(matched)
        start = (page - 1) * size
        data = [public_item(it, cat, price, deal) for it, cat, price, deal in matched[start:start + size]]
        return {"data": data, "page": page, "page_size": size, "total": total, "has_more": start + size < total}


def public_bz(category, price, deal=None):
    """The authoritative price block the storefront and SEO build read. Never contains supplier cost."""
    bz = {"price": price, "category": category}
    if deal:
        bz.update(original=deal["regular"], percent=deal["percent"], savings=deal["savings"], ends_at=deal["ends_at"])
    return bz


def public_item(it, category, price, deal=None):
    """Same shape the storefront already formats (src/services/hhcFormat.js). No supplier cost."""
    return {
        "id": it[_ID], "name": it[_NAME], "description": it[_DESC], "quantity": it[_QTY], "stockStatus": 1,
        "product_status": "publish", "product_thumbnail": it[_IMG], "product_galleries": list(it[_GAL]),
        "categories": [{"name": category}], "bz": public_bz(category, price, deal),
    }


async def hhc_page(api_key, n, tries=3):
    """One supplier page. Honors Retry-After on 429 and backs off on 5xx / network errors."""
    async with httpx.AsyncClient(timeout=30) as client:
        for attempt in range(1, tries + 1):
            try:
                r = await client.get(HHC_URL, headers={"Accept": "application/json", "app-key": api_key, "User-Agent": "BazaarRetail-Backend/1.0"},
                                     params={"paginate": 100, "page": n})
                if r.status_code == 429 or r.status_code >= 500:
                    if attempt == tries:
                        r.raise_for_status()
                    try:
                        wait = min(float(r.headers.get("Retry-After", "")), 30.0)
                    except ValueError:
                        wait = 2.0 * attempt
                    await asyncio.sleep(wait)
                    continue
                r.raise_for_status()
                return r.json()
            except httpx.TransportError:
                if attempt == tries:
                    raise
                await asyncio.sleep(2.0 * attempt)
