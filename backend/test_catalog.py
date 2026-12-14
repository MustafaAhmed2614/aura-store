import asyncio
import json
import os
import tempfile
import unittest
from unittest import mock

os.environ.setdefault("SUPABASE_URL", "http://localhost")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test")

import httpx
import catalog
import main
from fastapi.testclient import TestClient


def raw(pid, cat, cost=100, qty=5, stock=1, status="publish"):
    return {"id": pid, "name": f"P{pid}", "description": "<b>d</b>", "quantity": qty, "stockStatus": stock, "product_status": status,
            "salePrice": cost, "wholesalePrice": cost, "product_thumbnail": f"i{pid}.jpg", "categories": [{"name": cat}]}


def fake_pages(products, per=100):
    pages = [products[i:i + per] for i in range(0, len(products), per)] or [[]]
    async def fetch(n):
        return {"data": pages[n - 1], "per_page": per, "total": len(products), "current_page": n}
    return fetch


def make(products, **kw):
    idx = catalog.CatalogIndex(fetch_page=fake_pages(products, kw.pop("per", 100)), cache_path=kw.pop("cache_path", os.path.join(tempfile.mkdtemp(), "c.json")))
    asyncio.run(idx.refresh(force=True))
    return idx


def mixed():
    items, pid = [], 1
    for cat, n in (("Three", 3), ("Twenty", 20), ("TwentyOne", 21), ("FortyFive", 45)):
        for _ in range(n):
            items.append(raw(pid, cat)); pid += 1
    items += [raw(900, "Three", qty=0), raw(901, "Three", stock=0), raw(902, "Three", status="draft")]  # unavailable
    return items


class CatalogIndexTests(unittest.TestCase):
    def setUp(self):
        self.idx = make(mixed(), per=7)  # many small pages exercise the page loop

    def page(self, cat, n=1, rows=None, sort="featured"):
        return self.idx.page(rows or {}, cat, sort, n)

    def test_sizes_and_has_more(self):
        for slug, total, pages in (("three", 3, [3]), ("twenty", 20, [20]), ("twentyone", 21, [20, 1]), ("fortyfive", 45, [20, 20, 5])):
            for n, expect in enumerate(pages, 1):
                r = self.page(slug, n)
                self.assertEqual((r["total"], len(r["data"]), r["has_more"]), (total, expect, n < len(pages)), (slug, n))

    def test_no_duplicates_across_pages(self):
        ids = [p["id"] for n in (1, 2, 3) for p in self.page("fortyfive", n)["data"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(ids), 45)

    def test_unavailable_excluded(self):
        self.assertEqual(self.page("three")["total"], 3)

    def test_no_supplier_cost_exposed(self):
        body = json.dumps(self.page("three"))
        for key in ("salePrice", "wholesalePrice", "costPrice", "cost"):
            self.assertNotIn(key, body)
        self.assertEqual(self.page("three")["data"][0]["bz"]["price"], 1100)

    def test_overrides_detail(self):
        rows = {1: {"hidden": True}, 2: {"custom_price": 777}, 3: {"custom_category": "Twenty"}}
        three = self.page("three", rows=rows)
        self.assertEqual([p["id"] for p in three["data"]], [2])
        self.assertEqual(three["data"][0]["bz"]["price"], 777)
        self.assertEqual(self.page("twenty", rows=rows)["total"], 21)

    def test_categories_counts(self):
        counts = {c["slug"]: c["count"] for c in self.idx.categories({})}
        self.assertEqual(counts, {"three": 3, "twenty": 20, "twentyone": 21, "fortyfive": 45})

    def test_sorting(self):
        rows = {i: {"custom_price": 1000 - i} for i in range(1, 4)}
        asc = [p["bz"]["price"] for p in self.page("three", rows=rows, sort="price-asc")["data"]]
        self.assertEqual(asc, sorted(asc))
        desc = [p["bz"]["price"] for p in self.page("three", rows=rows, sort="price-desc")["data"]]
        self.assertEqual(desc, sorted(desc, reverse=True))

    def test_unknown_category_empty(self):
        r = self.page("nope")
        self.assertEqual((r["total"], r["data"], r["has_more"]), (0, [], False))


class CatalogSearchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        def p(pid, name, cat="Gadgets", desc="", **kw):
            r = raw(pid, cat, **kw); r["name"] = name; r["description"] = desc; return r
        items = [p(1, "Samsung Galaxy Buds Pro"), p(2, "Wireless Earbuds Samsung"), p(3, "Galaxy Buds", desc="model SM-R190"),
                 p(4, "Stainless Steel Water Bottle", "Kitchen"), p(5, "Glass Bottle Brush", "Kitchen"), p(6, "Hidden Gem Lamp"),
                 p(7, "Hairdryer Professional", "Beauty"), p(8, "Face Cream", "Beauty", desc="with vitamin C serum"),
                 p(9, "Out of stock thing", qty=0)]
        items += [p(100 + i, f"Bulk Widget {i}", "Widgets") for i in range(45)]
        cls.idx = make(items)

    def ids(self, q, **kw):
        return [d["id"] for d in self.idx.page(kw.pop("rows", {}), kw.pop("category", None), kw.pop("sort", "featured"), kw.pop("page", 1), query=q)["data"]]

    def test_case_insensitive_and_multiword(self):
        self.assertEqual(self.ids("SAMSUNG buds"), self.ids("samsung BUDS"))
        self.assertEqual(self.ids("samsung buds"), [1, 2])  # whole-word match ranks above the "earbuds" substring
        self.assertEqual(self.ids("buds")[:2], [3, 1])
        self.assertEqual(set(self.ids("buds")), {1, 2, 3})

    def test_exact_and_closest_first(self):
        self.assertEqual(self.ids("galaxy buds")[0], 3)  # shortest/exact phrase beats longer name
        self.assertEqual(self.ids("water bottle")[0], 4)

    def test_typo_tolerance(self):
        self.assertIn(1, self.ids("samsng"))
        self.assertIn(7, self.ids("hairdrier"))
        self.assertEqual(self.ids("zzzzqq"), [])

    def test_category_and_description_keywords(self):
        self.assertEqual(set(self.ids("kitchen")), {4, 5})
        self.assertEqual(self.ids("SM-R190"), [3])
        self.assertEqual(self.ids("vitamin"), [8])

    def test_combines_with_category_filter(self):
        self.assertEqual(self.ids("bottle", category="kitchen"), [5, 4])
        self.assertEqual(self.ids("samsung", category="kitchen"), [])

    def test_hidden_unavailable_and_overrides(self):
        self.assertEqual(self.ids("gem"), [6])
        self.assertEqual(self.ids("gem", rows={6: {"hidden": True}}), [])
        self.assertEqual(self.ids("thing"), [])  # quantity 0
        self.assertEqual(self.ids("lamp", rows={6: {"custom_category": "Lighting"}}), [6])
        self.assertEqual(self.ids("lighting", rows={6: {"custom_category": "Lighting"}}), [6])
        r = self.idx.page({6: {"custom_price": 4321}}, None, "featured", 1, query="lamp")
        self.assertEqual(r["data"][0]["bz"]["price"], 4321)

    def test_pagination_total_and_has_more(self):
        a, b, c = (self.idx.page({}, None, "featured", n, query="widget") for n in (1, 2, 3))
        self.assertEqual((a["total"], len(a["data"]), a["has_more"]), (45, 20, True))
        self.assertEqual((len(b["data"]), b["has_more"], len(c["data"]), c["has_more"]), (20, True, 5, False))
        ids = [d["id"] for r in (a, b, c) for d in r["data"]]
        self.assertEqual(len(set(ids)), 45)

    def test_sort_applies_to_results_and_no_cost(self):
        r = self.idx.page({}, None, "name-asc", 1, query="bottle")
        self.assertEqual([d["id"] for d in r["data"]], [5, 4])
        self.assertNotIn("salePrice", json.dumps(r))

    def test_endpoint_q(self):
        client = TestClient(main.app)
        with mock.patch.object(main, "catalog_index", self.idx), mock.patch.object(main.override_cache, "load", return_value={}):
            r = client.get("/api/catalog?q=hairdrier")
            self.assertEqual([d["id"] for d in r.json()["data"]], [7])
            self.assertEqual(client.get("/api/catalog?q=" + "x" * 101).status_code, 400)


class CatalogLoadingTests(unittest.TestCase):
    def test_incomplete_pagination_never_replaces_good_snapshot(self):
        idx = make([raw(i, "A") for i in range(1, 301)], per=100)
        good = idx.items
        full = fake_pages([raw(i, "A") for i in range(1, 301)], per=100)
        async def hollow(n):  # page 2 answers 200 but empty
            d = await full(n)
            return {**d, "data": [] if n == 2 else d["data"]}
        idx._fetch_page = hollow
        self.assertFalse(asyncio.run(idx.refresh(force=True)))
        self.assertIs(idx.items, good)

    def test_collapsed_catalog_rejected(self):
        idx = make([raw(i, "A") for i in range(1, 11)])
        good = idx.items
        idx._fetch_page = fake_pages([raw(1, "A")])
        self.assertFalse(asyncio.run(idx.refresh(force=True)))
        self.assertIs(idx.items, good)

    def test_snapshot_private_and_atomic(self):
        path = os.path.join(tempfile.mkdtemp(), "c.json")
        make([raw(1, "A")], cache_path=path)
        self.assertEqual(os.stat(path).st_mode & 0o777, 0o600)
        self.assertEqual([f for f in os.listdir(os.path.dirname(path)) if f.endswith(".tmp")], [])

    def test_hhc_page_retries_429_then_succeeds(self):
        calls = []
        def handler(request):
            calls.append(1)
            return httpx.Response(429, headers={"Retry-After": "0"}) if len(calls) < 3 else httpx.Response(200, json={"data": []})
        real = httpx.AsyncClient
        with mock.patch.object(catalog.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)):
            self.assertEqual(asyncio.run(catalog.hhc_page("k", 1)), {"data": []})
        self.assertEqual(len(calls), 3)

    def test_failure_keeps_previous_data(self):
        idx = make([raw(1, "A")])
        calls = {"n": 0}
        async def boom(n):
            calls["n"] += 1
            raise httpx.ConnectError("down")
        idx._fetch_page = boom
        self.assertFalse(asyncio.run(idx.refresh(force=True)))
        self.assertTrue(idx.ready)
        self.assertEqual(idx.page({}, "a")["total"], 1)

    def test_cold_failure_not_ready(self):
        async def boom(n):
            raise httpx.ConnectError("down")
        idx = catalog.CatalogIndex(fetch_page=boom, cache_path=os.path.join(tempfile.mkdtemp(), "c.json"))
        self.assertFalse(asyncio.run(idx.refresh(force=True)))
        self.assertFalse(idx.ready)

    def test_single_flight(self):
        calls = {"n": 0}
        base = fake_pages([raw(i, "A") for i in range(1, 5)])
        async def slow(n):
            calls["n"] += 1
            await asyncio.sleep(0.05)
            return await base(n)
        idx = catalog.CatalogIndex(fetch_page=slow, cache_path=os.path.join(tempfile.mkdtemp(), "c.json"))
        async def go():
            return await asyncio.gather(*[idx.refresh() for _ in range(5)])
        res = asyncio.run(go())
        self.assertEqual(calls["n"], 1)
        self.assertEqual(res.count(True), 1)

    def test_disk_snapshot_roundtrip(self):
        path = os.path.join(tempfile.mkdtemp(), "c.json")
        make([raw(1, "A"), raw(2, "B")], cache_path=path)
        fresh = catalog.CatalogIndex(cache_path=path)
        self.assertTrue(fresh.load_disk())
        self.assertEqual(fresh.page({}, "b")["total"], 1)


class CatalogEndpointTests(unittest.TestCase):
    def setUp(self):
        self.idx = make(mixed())
        self.client = TestClient(main.app)

    def get(self, url, ready=True, rows=None):
        idx = self.idx if ready else catalog.CatalogIndex()
        with mock.patch.object(main, "catalog_index", idx), mock.patch.object(main.override_cache, "load", return_value=rows or {}):
            return self.client.get(url)

    def test_page_endpoint(self):
        r = self.get("/api/catalog?category=twentyone&page=2")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.json()["total"], len(r.json()["data"]), r.json()["has_more"]), (21, 1, False))

    def test_categories_endpoint(self):
        r = self.get("/api/catalog/categories")
        self.assertEqual(len(r.json()["categories"]), 4)

    def test_warming_up_is_503(self):
        r = self.get("/api/catalog?category=three", ready=False)
        self.assertEqual((r.status_code, r.headers.get("retry-after")), (503, "10"))

    def test_bad_page_and_sort(self):
        self.assertEqual(self.get("/api/catalog?page=0").status_code, 400)
        self.assertEqual(self.get("/api/catalog?category=three&sort=evil").status_code, 200)

    def test_override_failure_is_503(self):
        with mock.patch.object(main, "catalog_index", self.idx), mock.patch.object(main.override_cache, "load", side_effect=RuntimeError("x")):
            self.assertEqual(self.client.get("/api/catalog").status_code, 503)


if __name__ == "__main__":
    unittest.main()
