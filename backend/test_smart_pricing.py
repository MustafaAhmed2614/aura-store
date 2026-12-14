"""Mocked-only Smart Pricing tests: fake provider, in-memory Supabase, no network, no paid API, no HHC.
Run: venv/bin/python -m unittest -v"""
import asyncio
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import test_admin as ta
import admin_smart
import catalog
import main
import market
import market_logic as ml
import pricing

OWN = "Acme Blender X200 Black 1.5L"
CFG = {"sp_fee_percent": 5, "sp_shipping_cost": 0, "sp_min_profit": 100, "sp_min_margin_percent": 5, "sp_strategy": "competitive", "sp_offset_percent": 3,
       "sp_offset_amount": 0, "sp_max_change_percent": 20, "sp_tolerance_percent": 5, "sp_min_matches": 3}


def L(title, price, store, ship=None, free=None, stock=True):
    return {"title": title, "price": price, "shipping": ship, "shipping_free": free, "store": store, "url": f"https://{store}.example/p", "in_stock": stock, "price_source": "product page (json-ld)"}


GOOD = [L(OWN, 1700, "daraz", ship=150), L("Acme Blender X200 Black 1.5L Original", 1750, "shopA", free=True), L("Acme X200 Blender 1.5L Black", 1650, "shopB", ship=200),
        L("Acme Blender X200 Black 1.5 L", 1800, "shopC", ship=100)]


class MatchingTests(unittest.TestCase):
    def accepted(self, title):
        return ml.match_listing(OWN, title)

    def test_exact_and_equivalent_titles_match(self):
        for t in (OWN, "Acme Blender X200 Black 1.5 Ltr", "Acme X200 Blender Black 1.5L Original"):
            m = self.accepted(t)
            self.assertTrue(m["accepted"] and m["confidence"] >= 0.8, (t, m))

    def test_wrong_variants_are_rejected(self):
        bad = {"Acme Blender X200 White 1.5L": "colour", "Acme Blender X200 Black 2L": "size", "Acme Blender X300 Black 1.5L": "model",
               "Acme Blender X200 Black 1.5L Pack of 2": "pack", "Acme Blender X200 Black 1.5L Replacement Jar": "different item type",
               "Acme Blender X200 Black 1.5L Refurbished": "different item type", "Acme Blender X200 Black 1.5L 2 pcs": "pack",
               "Hamilton Toaster 4 Slice": "model"}
        for title, why in bad.items():
            m = self.accepted(title)
            self.assertFalse(m["accepted"], title)
            self.assertIn(why, m["reject"], (title, m["reject"]))

    def test_other_quantity_and_unit_cases(self):
        self.assertFalse(ml.match_listing("Aloe Shampoo 400ml", "Aloe Shampoo 200 ml")["accepted"])
        self.assertTrue(ml.match_listing("Aloe Shampoo 400ml", "Aloe Shampoo 400 ml bottle")["accepted"])
        self.assertFalse(ml.match_listing("Soap Pack of 3", "Soap Single")["accepted"])
        self.assertFalse(ml.match_listing("Power Bank 10000mAh", "Power Bank 20000mAh")["accepted"])

    def test_generic_or_empty_names_never_match(self):
        self.assertFalse(ml.match_listing("", "anything")["accepted"])
        self.assertFalse(ml.match_listing("New Original 100", "New Original 100")["accepted"])

    def test_price_parsing_rejects_foreign_currency(self):
        self.assertEqual(ml.parse_price("Rs. 1,299.00"), 1299.0)
        self.assertEqual(ml.parse_price("PKR 1299"), 1299.0)
        for bad in ("$12.99", "USD 10", "free", None, 0, -5, True):
            self.assertIsNone(ml.parse_price(bad), bad)


class SanitizeStatsTests(unittest.TestCase):
    def test_suspicious_and_unreliable_listings_rejected(self):
        raw = GOOD + [L(OWN, 100, "scam"), L(OWN, 1700, "oos", stock=False), L("Acme Blender", 1700, "vague"), L(OWN, "$40", "usd"), L(OWN, 9000, "greedy")]
        out = ml.sanitize(raw, OWN, 500)
        by = {r["store"]: r for r in out}
        self.assertIn("suspiciously low", by["scam"]["reject_reason"])
        self.assertEqual(by["oos"]["reject_reason"], "out of stock")
        self.assertFalse(by["vague"]["accepted"])
        self.assertIn("PKR", by["usd"]["reject_reason"])
        self.assertIn("outlier", by["greedy"]["reject_reason"])
        self.assertEqual(sum(r["accepted"] for r in out), 4)

    def test_delivered_price_includes_known_shipping(self):
        out = {r["store"]: r for r in ml.sanitize(GOOD, OWN, 500)}
        self.assertEqual(out["daraz"]["delivered"], 1850)
        self.assertEqual(out["shopA"]["delivered"], 1750)  # free shipping is known (0)
        self.assertTrue(out["shopA"]["shipping_known"])

    def test_insufficient_data_rules(self):
        two = ml.market_stats(ml.sanitize(GOOD[:2], OWN, 500))
        self.assertFalse(two["enough"])
        one_store = ml.market_stats(ml.sanitize([L(OWN, 1700 + i, "same") for i in range(4)], OWN, 500))
        self.assertFalse(one_store["enough"])  # four listings from one seller are not a market
        self.assertTrue(ml.market_stats(ml.sanitize(GOOD, OWN, 500))["enough"])


class EngineTests(unittest.TestCase):
    stats = ml.market_stats(ml.sanitize(GOOD, OWN, 500))  # median delivered = 1800 -> item-price equivalent 1550

    def rec(self, cost=500, current=1500, **cfg):
        return ml.recommend(cost, current, self.stats, {**CFG, **cfg})

    def test_strategies(self):
        self.assertEqual(self.stats["median"], 1850)                     # item-price equivalent 1850 - 250 = 1600
        self.assertEqual(self.rec()["recommended"], 1552)               # 1600 less 3%
        self.assertEqual(self.rec(sp_strategy="match")["recommended"], 1600)
        self.assertEqual(self.rec(sp_strategy="premium", sp_offset_percent=2)["recommended"], 1632)
        self.assertEqual(self.rec(sp_offset_percent=0, sp_offset_amount=50)["recommended"], 1550)

    def test_profit_floor_is_never_violated(self):
        r = self.rec(cost=1500, current=1700, sp_min_profit=200)  # market ~1600 but cost 1500 needs a much higher price
        self.assertTrue(r["at_floor"])
        self.assertGreaterEqual(r["recommended"], r["floor"])
        self.assertGreaterEqual(ml.net_profit(r["recommended"], 1500, 5, 0), 200 - 1e-6)
        self.assertGreaterEqual(r["recommended"], ml.profit_floor(1500, 5, 0, 200, 5))

    def test_margin_floor_and_fees_and_shipping_are_applied(self):
        f = ml.profit_floor(500, 5, 0, 100, 5)
        self.assertAlmostEqual(f, max(600 / 0.95, 500 / 0.9))
        self.assertGreater(ml.profit_floor(500, 10, 150, 100, 20), ml.profit_floor(500, 5, 0, 100, 20))
        self.assertGreaterEqual(ml.net_profit(ml.profit_floor(500, 10, 150, 100, 20), 500, 10, 150), 100)

    def test_missing_configuration_is_flagged_never_assumed_zero(self):
        for key in ("sp_fee_percent", "sp_shipping_cost", "sp_min_profit", "sp_min_margin_percent"):
            r = self.rec(**{key: None})
            self.assertIsNone(r["recommended"], key)
            self.assertTrue(any(f.startswith("pricing_config_missing") and key in f for f in r["flags"]), key)
        r = ml.recommend(None, 1500, self.stats, CFG)
        self.assertIsNone(r["recommended"])
        self.assertIn("supplier_cost_missing", r["flags"])

    def test_max_change_limit_and_floor_priority(self):
        r = ml.recommend(500, 1000, self.stats, {**CFG, "sp_max_change_percent": 10})
        self.assertEqual(r["recommended"], 1100)
        self.assertIn("limited_by_max_change", r["flags"])
        # a current price that already loses money is still lifted to the floor even beyond the change cap
        r = ml.recommend(1500, 1500, self.stats, {**CFG, "sp_max_change_percent": 1, "sp_min_profit": 300})
        self.assertGreaterEqual(r["recommended"], r["floor"])
        self.assertIn("floor_exceeds_change_limit", r["flags"])

    def test_classifications(self):
        self.assertEqual(self.rec(current=1900)["classification"], "overpriced")
        self.assertEqual(self.rec(current=1200)["classification"], "underpriced")
        self.assertEqual(self.rec(current=1590)["classification"], "competitive")
        self.assertEqual(ml.recommend(500, 1500, ml.market_stats([]), CFG)["classification"], "no_match")
        self.assertEqual(ml.recommend(500, 1500, ml.market_stats(ml.sanitize(GOOD[:2], OWN, 500)), CFG)["classification"], "insufficient_data")
        self.assertIsNone(ml.recommend(500, 1500, ml.market_stats(ml.sanitize(GOOD[:2], OWN, 500)), CFG)["recommended"])

    def test_cheapest_listing_is_not_followed_blindly(self):
        raw = GOOD + [L(OWN, 1200, "cheap1"), L(OWN, 1210, "cheap2")]
        s = ml.market_stats(ml.sanitize(raw, OWN, 500))
        self.assertGreater(s["median"], s["low"] + 200)
        self.assertGreater(ml.recommend(500, 1500, s, CFG)["recommended"], s["low"] - 250)


class FakeProvider(market.Provider):
    name, is_mock, est_credits, cost_per_credit = "fake", False, 1, 0.01

    def __init__(self, listings=None, fail=None):
        self.listings, self.fail, self.calls = listings if listings is not None else GOOD, fail, 0

    def configured(self):
        return True

    async def search(self, query, hint_price=None):
        self.calls += 1
        if self.fail:
            raise self.fail
        return [{**l, "title": l["title"].replace(OWN, query) if OWN in l["title"] else l["title"]} for l in self.listings]


class SmartBase(ta.AdminBase):
    def setUp(self):
        super().setUp()
        main.promo_cache.invalidate()
        self.idx = catalog.CatalogIndex(fetch_page=None, cache_path="/nonexistent/x.json")
        self.idx._swap([catalog.trim({"id": i, "name": OWN, "quantity": 5, "stockStatus": 1, "product_status": "publish", "salePrice": 500,
                                      "categories": [{"name": "Home"}]}) for i in (9, 10, 11)])
        patches = [mock.patch.object(main, "catalog_index", self.idx), mock.patch.object(admin_smart, "budget", market.Budget(lambda: self.db))]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        for t in ("promotions", "smart_pricing", "market_listings", "price_history", "pricing_jobs", "pricing_usage", "product_overrides"):
            self.db.tables[t] = []
        self.provider = FakeProvider()
        pp = mock.patch.object(market, "get_provider", lambda: self.provider)
        pp.start()
        self.addCleanup(pp.stop)
        self.settings(**CFG, sp_daily_request_limit=50, sp_daily_spend_limit_usd=5.0)

    def settings(self, **kv):
        rows = self.db.tables.setdefault("admin_settings", [])
        for k, v in kv.items():
            rows[:] = [r for r in rows if r["key"] != k] + [{"key": k, "value": {"v": v}}]

    def sp(self, method, path, body=None):
        r = (self.client.get if method == "get" else self.client.post)(f"/api/admin/smart-pricing{path}", headers=self.H, **({} if method == "get" else {"json": body or {}}))
        return r

    def scan_all(self, ids=(9,), force=False, created_by="11111111-1111-1111-1111-111111111111", kind="manual"):
        jid = "00000000-0000-0000-0000-0000000000a1"
        self.db.tables["pricing_jobs"][:] = [{"id": jid, "status": "queued", "kind": kind, "product_ids": list(ids), "total": len(ids), "created_by": created_by, "message": "force" if force else None}]
        asyncio.run(admin_smart.run_job(jid, self.provider))
        return self.db.tables["pricing_jobs"][0]

    def state(self, pid=9):
        return next(r for r in self.db.tables["smart_pricing"] if r["hhc_product_id"] == pid)

    def approve(self, pid=9, price=None, version=None):
        st = self.state(pid)
        return self.sp("post", "/approve", {"items": [{"product_id": pid, "version": st["version"] if version is None else version,
                                                      "recommended_price": st["recommended_price"] if price is None else price}]}).json()["results"][0]


class AuthTests(SmartBase):
    def test_default_deny(self):
        gets = ["/overview", "/products", "/products/9", "/jobs/current", "/rules"]
        posts = ["/estimate", "/scan", "/approve", "/lock", "/watch", "/rules", "/rules/delete", "/manual", "/manual/delete", "/cost/preview", "/jobs/00000000-0000-0000-0000-000000000001/cancel", "/history/00000000-0000-0000-0000-000000000001/rollback"]
        for token, want in ((None, 401), ("cust-token", 403), ("off-token", 403)):
            h = {"Authorization": f"Bearer {token}"} if token else {}
            for p in gets:
                main._rate_hits.clear()
                self.assertEqual(self.client.get(f"/api/admin/smart-pricing{p}", headers=h).status_code, want, (token, p))
            for p in posts:
                main._rate_hits.clear()
                self.assertEqual(self.client.post(f"/api/admin/smart-pricing{p}", headers=h, json={}).status_code, want, (token, p))
        self.assertEqual(self.provider.calls, 0)
        self.assertEqual(self.db.tables["price_history"], [])


class ScanAndRecommendTests(SmartBase):
    def test_scan_stores_verified_listings_and_recommendation(self):
        job = self.scan_all()
        self.assertEqual((job["status"], job["done"], job["failed"], job["requests"]), ("done", 1, 0, 1))
        st = self.state()
        self.assertEqual((st["classification"], st["recommended_price"], st["provider"], st["is_mock"]), ("underpriced", 1552, "fake", False))
        rows = self.db.tables["market_listings"]
        self.assertEqual(sum(1 for r in rows if r["accepted"]), 4)
        self.assertTrue(all(r["url"].startswith("https://") and r["fetched_at"] for r in rows))
        self.assertTrue(all("cost" not in json.dumps(r).lower() for r in rows))

    def test_list_endpoint_shows_profit_margin_and_sale_and_never_leaks_keys(self):
        self.scan_all()
        self.db.tables["promotions"].append({"id": "p1", "status": "active", "scope_type": "products", "product_ids": [9], "categories": [], "discount_type": "percent",
                                             "discount_value": 20, "starts_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(), "ends_at": None})
        main.promo_cache.invalidate()
        row = next(p for p in self.sp("get", "/products").json()["products"] if p["id"] == 9)
        self.assertEqual((row["supplier_cost"], row["regular_price"], row["sale_price"], row["promo_active"]), (500, 1500, 1200, True))
        self.assertEqual(row["recommended_price"], 1552)
        self.assertAlmostEqual(row["est_net_profit"], 1552 * 0.95 - 500, places=1)
        self.assertEqual(row["market"]["median"], 1850)
        d = self.sp("get", "/products/9").json()
        self.assertEqual(len(d["listings"]), 4)
        self.assertTrue(d["listings"][0]["accepted"] and d["listings"][0]["url"])
        self.assertEqual(self.sp("get", "/products?classification=underpriced").json()["total"], 1)
        self.assertEqual(self.sp("get", "/products?classification=unscanned").json()["total"], 2)

    def test_insufficient_and_no_match_never_recommend(self):
        self.provider.listings = GOOD[:2]
        self.scan_all()
        self.assertEqual((self.state()["classification"], self.state()["recommended_price"]), ("insufficient_data", None))
        self.provider.listings = [L("Totally Different Kettle", 900, "x")]
        self.scan_all(force=True)
        self.assertEqual(self.state()["classification"], "no_match")
        self.assertEqual(self.approve(price=1500)["ok"], False)

    def test_cache_prevents_repeat_api_calls(self):
        self.scan_all()
        calls = self.provider.calls
        self.scan_all()
        self.assertEqual(self.provider.calls, calls)  # fresh result served from cache
        self.scan_all(force=True)
        self.assertEqual(self.provider.calls, calls + 1)
        self.settings(sp_cache_ttl_hours=1)
        self.state()["last_scan_at"] = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        self.scan_all()
        self.assertEqual(self.provider.calls, calls + 2)  # expired cache is refreshed

    def test_estimate_shows_usage_and_budget(self):
        r = self.sp("post", "/estimate", {"product_ids": [9, 10, 11]}).json()
        self.assertEqual((r["to_scan"], r["estimated_requests"], r["estimated_cost_usd"], r["allowed"]), (3, 3, 0.03, True))
        self.scan_all()
        r = self.sp("post", "/estimate", {"product_ids": [9, 10, 11]}).json()
        self.assertEqual((r["cached_skipped"], r["to_scan"]), (1, 2))
        self.settings(sp_batch_size=1)
        self.assertEqual(self.sp("post", "/estimate", {"category": "Home"}).json()["deferred_over_batch_size"], 1)
        self.settings(sp_daily_request_limit=1)
        self.assertFalse(self.sp("post", "/estimate", {"product_ids": [10, 11]}).json()["allowed"])

    def test_budget_stops_a_scan_cleanly(self):
        self.settings(sp_daily_request_limit=2)
        job = self.scan_all(ids=(9, 10, 11))
        self.assertEqual(job["status"], "stopped_budget")
        self.assertEqual(self.provider.calls, 2)
        self.assertIn("limit", job["message"])
        self.assertEqual(self.sp("post", "/scan", {"product_ids": [11], "confirm": True}).status_code, 429)

    def test_spend_limit_blocks(self):
        self.settings(sp_daily_spend_limit_usd=0.015)  # one request at $0.01
        job = self.scan_all(ids=(9, 10))
        self.assertEqual((job["status"], self.provider.calls), ("stopped_budget", 1))

    def test_provider_failure_is_reported_clearly(self):
        self.provider.fail = market.ProviderError("Market data provider is busy or failing (HTTP 500).")
        job = self.scan_all(ids=(9, 10, 11))
        self.assertEqual(job["status"], "failed")
        self.assertIn("busy or failing", job["message"])
        self.assertIn("busy", self.state(9)["scan_error"])
        self.provider.fail = market.ProviderError("The market data provider rejected the API key or the account has no credits.")
        self.assertEqual(self.scan_all(ids=(9, 10), force=True)["failed"], 1)  # stops at once, does not burn credits

    def test_scan_requires_confirmation_provider_and_blocks_duplicates(self):
        self.assertEqual(self.sp("post", "/scan", {"product_ids": [9]}).status_code, 400)
        with mock.patch.object(admin_smart, "start_job", side_effect=lambda *a, **k: "jid") as start:
            self.assertEqual(self.sp("post", "/scan", {"product_ids": [9], "confirm": True}).json()["job_id"], "jid")
            self.assertEqual(start.call_args.args[0], [9])
        self.db.tables["pricing_jobs"].append({"id": "00000000-0000-0000-0000-0000000000b1", "status": "running", "heartbeat_at": datetime.now(timezone.utc).isoformat(), "created_at": datetime.now(timezone.utc).isoformat()})
        self.assertEqual(self.sp("post", "/scan", {"product_ids": [10], "confirm": True}).status_code, 409)
        self.provider = market.Provider()
        self.db.tables["pricing_jobs"].clear()
        self.assertEqual(self.sp("post", "/scan", {"product_ids": [10], "confirm": True}).status_code, 400)

    def test_stale_running_job_is_recovered_after_restart(self):
        self.db.tables["pricing_jobs"].append({"id": "00000000-0000-0000-0000-0000000000b2", "status": "running", "created_at": "2026-01-01T00:00:00+00:00", "heartbeat_at": "2026-01-01T00:00:00+00:00"})
        self.assertIsNone(admin_smart.active_job())
        self.assertEqual(self.db.tables["pricing_jobs"][0]["status"], "failed")

    def test_cancel(self):
        self.db.tables["pricing_jobs"].append({"id": "00000000-0000-0000-0000-0000000000b3", "status": "running", "heartbeat_at": datetime.now(timezone.utc).isoformat()})
        self.assertEqual(self.sp("post", "/jobs/00000000-0000-0000-0000-0000000000b3/cancel").status_code, 200)
        self.assertEqual(self.sp("post", "/jobs/00000000-0000-0000-0000-0000000000b3/cancel").status_code, 409)


class ApprovalTests(SmartBase):
    def setUp(self):
        super().setUp()
        self.scan_all()

    def test_approval_updates_override_history_audit_and_storefront(self):
        r = self.approve()
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.db.tables["product_overrides"][0]["custom_price"], 1552)
        self.assertEqual((self.db.tables["price_history"][0]["old_price"], self.db.tables["price_history"][0]["new_price"], self.db.tables["price_history"][0]["source"]), (None, 1552, "approval"))
        self.assertIn("smartprice.approval", [a["action"] for a in self.db.tables["admin_audit_logs"]])
        self.assertEqual(main.catalog_index.page(main.override_cache.load(), "home", "featured", 1)["data"][0]["bz"]["price"] in (1552,), True)
        self.assertFalse(self.approve()["ok"])  # version moved on: a replay cannot double-apply

    def test_hidden_and_category_overrides_are_preserved(self):
        self.db.tables["product_overrides"].append({"hhc_product_id": 9, "hidden": False, "custom_price": None, "custom_category": "Kitchen", "source": "admin"})
        main.override_cache.invalidate()
        self.scan_all(force=True)
        self.assertTrue(self.approve()["ok"])
        row = self.db.tables["product_overrides"][0]
        self.assertEqual((row["custom_price"], row["custom_category"], row["hidden"]), (1552, "Kitchen", False))

    def test_promotions_are_not_modified_and_still_resolve(self):
        promo = {"id": "p1", "status": "active", "scope_type": "products", "product_ids": [9], "categories": [], "discount_type": "percent", "discount_value": 20,
                 "starts_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(), "ends_at": None}
        self.db.tables["promotions"].append(dict(promo))
        main.promo_cache.invalidate()
        r = self.approve()
        self.assertFalse(r["ok"])  # active promotions protect the product from any repricing
        self.assertIn("active", r["error"])
        self.assertEqual(self.db.tables["promotions"][0], promo)
        self.assertEqual(self.db.tables["product_overrides"], [])

    def test_lock_blocks_approval_and_auto(self):
        self.assertEqual(self.sp("post", "/lock", {"product_id": 9, "locked": True, "reason": "negotiated"}).status_code, 200)
        r = self.approve(version=self.state()["version"])
        self.assertFalse(r["ok"])
        self.assertIn("locked", r["error"])
        self.assertEqual(self.db.tables["product_overrides"], [])
        self.assertTrue(self.state()["price_locked"])
        self.sp("post", "/lock", {"product_id": 9, "locked": False})
        self.assertTrue(self.approve()["ok"])

    def test_stale_data_cost_change_and_price_edit_block_approval(self):
        self.state()["last_scan_at"] = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat()
        self.assertIn("stale", self.approve()["error"])
        self.state()["last_scan_at"] = datetime.now(timezone.utc).isoformat()
        self.state()["cost_at_scan"] = 450  # the supplier raised the cost since the scan
        self.assertIn("cost changed", self.approve()["error"])
        self.state()["cost_at_scan"] = 500
        self.state()["regular_at_scan"] = 1400  # someone edited the price since the scan
        self.assertIn("regular price was changed", self.approve()["error"])
        self.assertEqual(self.db.tables["product_overrides"], [])

    def test_concurrent_edit_version_conflict(self):
        st = self.state()
        v = st["version"]
        st["version"] = v + 1  # another admin acted first
        self.assertIn("changed since you loaded", self.approve(version=v)["error"])

    def test_changed_recommendation_must_be_reviewed(self):
        r = self.approve(price=1400)
        self.assertFalse(r["ok"])
        self.assertIn("1,552", r["error"])

    def test_mock_data_is_never_applied(self):
        self.state()["is_mock"] = True
        self.assertIn("MOCK", self.approve()["error"])
        with mock.patch.dict("os.environ", {"SMART_PRICING_ALLOW_MOCK_APPLY": "true"}):
            self.assertTrue(self.approve()["ok"])

    def test_price_below_floor_is_refused_even_if_settings_tightened_after_scan(self):
        self.settings(sp_min_profit=2000)
        self.assertFalse(self.approve()["ok"])  # recommendation changed (now the floor) so the client must re-review
        st = self.state()
        r = self.sp("post", "/approve", {"items": [{"product_id": 9, "version": st["version"], "recommended_price": 2632}]}).json()["results"][0]
        self.assertTrue(r["ok"], r)  # profit protection wins over the change cap: the floor price itself is what gets applied
        self.assertEqual(r["new"], 2632)
        self.assertTrue(all(h["new_price"] >= 2500 for h in self.db.tables["price_history"]))

    def test_unconfigured_fees_block_approval(self):
        self.settings(sp_fee_percent=None)
        r = self.approve()
        self.assertFalse(r["ok"])

    def test_bulk_approval_reports_each_product(self):
        self.scan_all(ids=(9, 10, 11), force=True)
        self.sp("post", "/lock", {"product_id": 10, "locked": True})
        items = [{"product_id": i, "version": self.state(i)["version"], "recommended_price": self.state(i)["recommended_price"]} for i in (9, 10, 11)]
        r = self.sp("post", "/approve", {"items": items}).json()
        self.assertEqual((r["applied"], r["rejected"]), (2, 1))
        self.assertEqual(sorted(o["hhc_product_id"] for o in self.db.tables["product_overrides"]), [9, 11])

    def test_audit_failure_blocks_the_change(self):
        self.db.fail_insert = "admin_audit_logs"
        with self.assertRaises(Exception):
            admin_smart.apply_price(SimpleNs(), 9, "approval", admin_smart.load_cfg())
        self.assertEqual(self.db.tables["product_overrides"], [])


def SimpleNs():
    from types import SimpleNamespace
    return SimpleNamespace(id="11111111-1111-1111-1111-111111111111", ip=None)


class RollbackTests(SmartBase):
    def test_guarded_rollback(self):
        self.scan_all()
        self.assertTrue(self.approve()["ok"])
        hid = self.db.tables["price_history"][0]["id"]
        detail = self.sp("get", "/products/9").json()
        self.assertTrue(detail["history"][0]["can_rollback"])
        # a later manual price edit makes the rollback unsafe
        self.db.tables["product_overrides"][0]["custom_price"] = 1600
        self.assertEqual(self.sp("post", f"/history/{hid}/rollback").status_code, 409)
        self.db.tables["product_overrides"][0]["custom_price"] = 1552
        self.assertEqual(self.sp("post", f"/history/{hid}/rollback").status_code, 200)
        self.assertEqual(self.db.tables["product_overrides"], [])  # back to default pricing
        self.assertEqual(self.sp("post", f"/history/{hid}/rollback").status_code, 409)  # not twice
        self.assertIn("smartprice.rollback", [a["action"] for a in self.db.tables["admin_audit_logs"]])

    def test_rollback_below_floor_refused(self):
        self.scan_all()
        self.approve()
        hid = self.db.tables["price_history"][0]["id"]
        self.settings(sp_min_profit=5000)
        self.assertEqual(self.sp("post", f"/history/{hid}/rollback").status_code, 409)


class AutoRepriceTests(SmartBase):
    def run_auto(self, **kw):
        self.scan_all(**kw)
        return self.db.tables["product_overrides"]

    def test_disabled_by_default(self):
        self.assertEqual(self.run_auto(), [])

    def test_enabled_high_confidence_applies_and_is_audited(self):
        self.settings(sp_auto_enabled=True)
        ov = self.run_auto()
        self.assertEqual(ov[0]["custom_price"], 1552)
        self.assertEqual(self.db.tables["price_history"][0]["source"], "auto")

    def test_kill_switch_locks_promos_mock_and_low_confidence_block_auto(self):
        self.settings(sp_auto_enabled=True, sp_kill_switch=True)
        self.assertEqual(self.run_auto(), [])
        self.settings(sp_kill_switch=False)
        self.sp("post", "/lock", {"product_id": 9, "locked": True})
        self.assertEqual(self.run_auto(force=True), [])
        self.sp("post", "/lock", {"product_id": 9, "locked": False})
        self.db.tables["promotions"].append({"id": "p1", "status": "active", "scope_type": "products", "product_ids": [9], "categories": [], "discount_type": "percent",
                                             "discount_value": 10, "starts_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(), "ends_at": None})
        main.promo_cache.invalidate()
        self.assertEqual(self.run_auto(force=True), [])
        self.db.tables["promotions"].clear()
        main.promo_cache.invalidate()
        self.settings(sp_auto_min_confidence=0.9, sp_min_confidence=0.7)
        self.provider.listings = [L("Acme Blender X200 Black Edition", 1700 + i * 10, s) for i, s in enumerate(("a", "b", "c", "d"))]
        self.assertEqual(self.run_auto(force=True), [])  # plausible but imperfect matches are never auto-applied
        self.assertIsNotNone(self.state()["recommended_price"])  # ...though they still inform a manual review
        self.provider.is_mock = True
        self.settings(sp_min_confidence=0.75)
        self.provider.listings = GOOD
        self.assertEqual(self.run_auto(force=True), [])

    def test_scheduled_picker_is_bounded_and_respects_kill_switch(self):
        self.settings(sp_auto_enabled=True, sp_batch_size=2)
        for i in (9, 10, 11):
            self.sp("post", "/watch", {"product_id": i, "watch": True})
        self.assertEqual(len(admin_smart.pick_scheduled(admin_smart.load_cfg())), 2)
        self.settings(sp_kill_switch=True)
        self.assertEqual(admin_smart.pick_scheduled(admin_smart.load_cfg()), [])
        self.settings(sp_kill_switch=False, sp_auto_enabled=False)
        self.assertEqual(admin_smart.pick_scheduled(admin_smart.load_cfg()), [])


class ProviderTests(unittest.TestCase):
    def test_default_provider_is_inactive_and_mock_is_flagged(self):
        with mock.patch.dict("os.environ", {}, clear=False):
            import os
            os.environ.pop("SMART_PRICING_PROVIDER", None)
            self.assertFalse(market.get_provider().configured())
        with mock.patch.dict("os.environ", {"SMART_PRICING_PROVIDER": "mock"}):
            p = market.get_provider()
            self.assertTrue(p.is_mock)
            out = asyncio.run(p.search(OWN, 1500))
            self.assertTrue(all(o["url"].startswith("https://mock.invalid") for o in out))
        self.assertFalse(market.allow_mock_apply())

    def test_mock_decoys_are_filtered_by_the_matcher(self):
        out = asyncio.run(market.MockProvider().search(OWN, 1500))
        listings = ml.sanitize(out, OWN, 500)
        self.assertEqual(sum(l["accepted"] for l in listings), 4)
        self.assertEqual(sum(1 for l in listings if not l["accepted"]), 2)

    def test_serper_shopping_parse_and_key_errors(self):
        data = {"shopping": [{"title": OWN, "source": "Daraz.pk", "link": "https://www.daraz.pk/x", "price": "Rs1,699", "delivery": "Free delivery"},
                             {"title": OWN, "source": "Other", "link": "https://o.example", "price": "$12.99"}]}
        out = ml.sanitize(market.SerperProvider._parse_shopping(data), OWN, 500)
        self.assertEqual((out[0]["price"], out[0]["shipping"], out[0]["accepted"]), (1699.0, 0.0, True))
        self.assertIsNone(out[1]["price"])
        p = market.SerperProvider("key", client_factory=lambda: FakeClient({"search": (401, {})}), verifier=FakeVerifier({}))
        with self.assertRaises(market.ProviderError) as ctx:
            asyncio.run(p.query(OWN))
        self.assertIn("rejected the API key", str(ctx.exception))
        self.assertNotIn("key'", str(ctx.exception))


class FakeResp:
    def __init__(self, status, data):
        self.status_code, self._d = status, data

    def json(self):
        return self._d

    def raise_for_status(self):
        pass


class FakeClient:
    calls = []

    def __init__(self, routes):
        self.routes = routes

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, headers=None, json=None):
        ep = url.rsplit("/", 1)[1]
        FakeClient.calls.append((ep, json))
        status, data = self.routes[ep]
        return FakeResp(status, data)


class FakeVerifier:
    def __init__(self, pages):
        self.pages, self.checked = pages, []

    async def verify(self, url):
        self.checked.append(url)
        return self.pages.get(url, {"ok": False, "reason": "no structured product data (price cannot be verified)"})


def page(price, name=OWN, **kw):
    return {"ok": True, "reason": "", "name": name, "price": price, "currency": "PKR", "in_stock": True, "shipping": None, "source": "json-ld", "valid_until": None, **kw}


ORGANIC = {"organic": [
    {"title": OWN + " - Daraz.pk", "link": "https://www.daraz.pk/products/acme-blender-x200-i1-s1.html"},
    {"title": "Blenders in Pakistan", "link": "https://www.daraz.pk/tag/blender/"},
    {"title": "Kitchen", "link": "https://www.daraz.pk/blenders/"},
    {"title": OWN, "link": "https://priceoye.pk/blenders/acme-x200"},
    {"title": OWN, "link": "https://random-shop.example/acme-x200"},
    {"title": OWN, "link": "https://www.telemart.pk/search?q=acme"},
    {"title": OWN, "link": "https://www.homeshopping.pk/products/acme-x200-blender.html"},
], "credits": 1}


class SerperOrganicTests(unittest.TestCase):
    def setUp(self):
        p = mock.patch.dict("os.environ", {"SMART_PRICING_RETAILERS": "daraz.pk,priceoye.pk,homeshopping.pk,telemart.pk"})
        p.start()
        self.addCleanup(p.stop)

    def test_default_retailers_exclude_daraz_which_publishes_no_structured_price(self):
        with mock.patch.dict("os.environ", {}, clear=False):
            import os
            os.environ.pop("SMART_PRICING_RETAILERS", None)
            r = market.retailers()
        self.assertNotIn("daraz.pk", r)
        self.assertIn("naheed.pk", r)

    def provider(self, pages, routes=None, **kw):
        FakeClient.calls = []
        self.v = FakeVerifier(pages)
        return market.SerperProvider("k", client_factory=lambda: FakeClient(routes or {"search": (200, ORGANIC)}), verifier=self.v, **kw)

    def test_organic_is_default_and_only_verified_product_pages_get_prices(self):
        p = self.provider({"https://www.daraz.pk/products/acme-blender-x200-i1-s1.html": page(1699),
                           "https://www.homeshopping.pk/products/acme-x200-blender.html": page(1749)})
        listings, credits = asyncio.run(p.query(OWN))
        self.assertEqual(credits, 1)
        self.assertEqual([c[0] for c in FakeClient.calls], ["search"])  # no shopping call by default
        q = FakeClient.calls[0][1]
        self.assertEqual(q["gl"], "pk")
        self.assertIn("site:daraz.pk", q["q"])
        self.assertIn("site:priceoye.pk", q["q"])
        by = {l["url"]: l for l in listings}
        self.assertEqual(by["https://www.daraz.pk/products/acme-blender-x200-i1-s1.html"]["price"], 1699)
        self.assertIn("tag", by["https://www.daraz.pk/tag/blender/"]["pre_reject"])
        self.assertIn("category", by["https://www.daraz.pk/blenders/"]["pre_reject"])
        self.assertIn("not one of the configured", by["https://random-shop.example/acme-x200"]["pre_reject"])
        self.assertIn("search", by["https://www.telemart.pk/search?q=acme"]["pre_reject"])
        self.assertIn("cannot be verified", by["https://priceoye.pk/blenders/acme-x200"]["pre_reject"])
        # category/tag/search/foreign pages were never even fetched
        self.assertEqual(sorted(self.v.checked), ["https://priceoye.pk/blenders/acme-x200", "https://www.daraz.pk/products/acme-blender-x200-i1-s1.html",
                                                  "https://www.homeshopping.pk/products/acme-x200-blender.html"])
        out = ml.sanitize(listings, OWN, 500)
        self.assertEqual([r["store"] for r in out if r["accepted"]], ["daraz.pk", "homeshopping.pk"])
        self.assertTrue(all(r["price"] is None for r in out if not r["accepted"]))

    def test_snippet_prices_are_never_used(self):
        data = {"organic": [{"title": OWN, "link": "https://www.daraz.pk/products/acme-i9-s9.html", "snippet": "Rs. 999 only", "price": "Rs 999"}], "credits": 1}
        listings, _ = asyncio.run(self.provider({}, {"search": (200, data)}).query(OWN))
        self.assertIsNone(listings[0]["price"])
        self.assertFalse(ml.sanitize(listings, OWN, 500)[0]["accepted"])

    def test_actual_credits_are_taken_from_the_response(self):
        data = {**ORGANIC, "credits": 3}
        _, credits = asyncio.run(self.provider({}, {"search": (200, data)}).query(OWN))
        self.assertEqual(credits, 3)
        _, credits = asyncio.run(self.provider({}, {"search": (200, {"organic": []})}).query(OWN))
        self.assertEqual(credits, 1)  # field missing: documented endpoint cost

    def test_shopping_only_as_explicit_mode_or_configured_fallback(self):
        shop = {"shopping": [{"title": OWN, "source": "Daraz.pk", "link": "https://www.daraz.pk/x", "price": "Rs1,699"}], "credits": 2}
        routes = {"search": (200, {"organic": [], "credits": 1}), "shopping": (200, shop)}
        _, credits = asyncio.run(self.provider({}, routes).query(OWN))
        self.assertEqual((credits, [c[0] for c in FakeClient.calls]), (1, ["search"]))
        listings, credits = asyncio.run(self.provider({}, routes, fallback=True).query(OWN))
        self.assertEqual((credits, [c[0] for c in FakeClient.calls]), (3, ["search", "shopping"]))
        self.assertEqual(len(listings), 1)
        p = self.provider({}, routes, mode="shopping")
        self.assertEqual(p.est_credits, 2)
        _, credits = asyncio.run(p.query(OWN))
        self.assertEqual((credits, [c[0] for c in FakeClient.calls]), (2, ["shopping"]))

    def test_page_check_limit_bounds_fetches(self):
        data = {"organic": [{"title": OWN, "link": f"https://www.daraz.pk/products/a-i{i}-s{i}.html"} for i in range(8)], "credits": 1}
        listings, _ = asyncio.run(self.provider({}, {"search": (200, data)}).query(OWN))
        self.assertEqual(len(self.v.checked), 5)
        self.assertEqual(sum("limit" in (l.get("pre_reject") or "") for l in listings), 3)


class PageTests(unittest.TestCase):
    def ld(self, obj):
        return f'<html><script type="application/ld+json">{json.dumps(obj)}</script></html>'

    def test_url_classification(self):
        import market_pages as mp
        good = ["https://www.daraz.pk/products/x-y-i123-s456.html", "https://shop.pk/products/acme-x200", "https://shop.pk/collections/kitchen/products/acme-x200"]
        bad = ["https://www.daraz.pk/tag/blender/", "https://www.daraz.pk/blenders/", "https://www.daraz.pk/catalog/?q=blender", "https://shop.pk/collections/kitchen",
               "https://shop.pk/category/blenders", "https://shop.pk/search?q=x", "https://shop.pk/", "http://192.168.0.5/p", "http://localhost/p", "ftp://x.pk/p"]
        for u in good:
            self.assertTrue(mp.classify_url(u)[0], u)
        for u in bad:
            self.assertFalse(mp.classify_url(u)[0], u)

    def test_structured_data_rules(self):
        import market_pages as mp
        offer = {"@type": "Offer", "price": "1,799", "priceCurrency": "PKR", "availability": "https://schema.org/InStock"}
        ok = mp.extract_product(self.ld({"@type": "Product", "name": "A", "offers": offer}))
        self.assertEqual((ok["ok"], ok["price"], ok["in_stock"]), (True, 1799.0, True))
        self.assertTrue(mp.extract_product(self.ld({"@graph": [{"@type": "Product", "name": "A", "offers": [offer]}]}))["ok"])
        cases = {
            "currency": {"@type": "Product", "name": "A", "offers": {**offer, "priceCurrency": "USD"}},
            "ambiguous": {"@type": "Product", "name": "A", "offers": {"@type": "AggregateOffer", "lowPrice": 10, "highPrice": 20, "priceCurrency": "PKR"}},
            "outdated": {"@type": "Product", "name": "A", "offers": {**offer, "priceValidUntil": "2020-01-01"}},
            "several": {"@type": "Product", "name": "A", "offers": [offer, {**offer, "price": "2000"}]},
            "no machine": {"@type": "Product", "name": "A", "offers": {"@type": "Offer"}},
            "listing": {"@type": "ItemList", "itemListElement": [{"@type": "Product", "name": "A", "offers": offer}]},
        }
        for why, obj in cases.items():
            r = mp.extract_product(self.ld(obj))
            self.assertFalse(r["ok"], why)
        self.assertFalse(mp.extract_product("<html><body>Rs. 999</body></html>")["ok"])  # plain text prices are never trusted
        self.assertFalse(mp.extract_product(self.ld([{"@type": "Product", "name": "A", "offers": offer}, {"@type": "Product", "name": "B", "offers": offer}]))["ok"])
        self.assertFalse(mp.extract_product(self.ld({"@type": "Product", "name": "A", "offers": {**offer, "availability": "OutOfStock"}}))["in_stock"])

    def test_polite_fetching_robots_refusals_and_rate_limits(self):
        import market_pages as mp

        class R:
            def __init__(self, status, text="", headers=None):
                self.status_code, self.text, self.headers = status, text, headers or {"content-type": "text/html"}

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def aiter_bytes(self):
                yield self.text.encode()

        html = f'<script type="application/ld+json">{json.dumps({"@type": "Product", "name": "A", "offers": {"price": 5, "priceCurrency": "PKR"}})}</script>'

        def factory(robots, page_resp, log):
            class C:
                async def __aenter__(self):
                    return self

                async def __aexit__(self, *a):
                    return False

                async def get(self, url, follow_redirects=False):
                    log.append(url)
                    return robots

                def stream(self, method, url, follow_redirects=False):
                    log.append(url)
                    return page_resp
            return lambda: C()

        url = "https://shop.pk/products/acme-x200"
        log = []
        v = mp.PageVerifier(factory(R(200, "User-agent: *\nDisallow: /products/"), R(200, html), log), host_delay=0)
        self.assertIn("robots.txt", asyncio.run(v.verify(url))["reason"])
        self.assertNotIn(url, log)  # disallowed page was never requested
        log = []
        v = mp.PageVerifier(factory(R(403), R(200, html), log), host_delay=0)
        self.assertIn("robots.txt", asyncio.run(v.verify(url))["reason"])  # unreadable rules: stay out
        for status in (403, 429):
            log = []
            v = mp.PageVerifier(factory(R(404), R(status), log), host_delay=0)
            r = asyncio.run(v.verify(url))
            self.assertIn("refused automated access", r["reason"])
            self.assertEqual(log.count(url), 1)  # never retried or worked around
        log = []
        v = mp.PageVerifier(factory(R(404), R(200, html), log), host_delay=0)
        self.assertTrue(asyncio.run(v.verify(url))["ok"])
        asyncio.run(v.verify(url))
        self.assertEqual(log.count(url), 1)  # cached
        slept = []
        t = [0.0]
        v = mp.PageVerifier(factory(R(404), R(200, html), []), host_delay=3.0, now=lambda: t[0])

        async def go():
            with mock.patch("market_pages.asyncio.sleep", side_effect=lambda s: slept.append(s) or asyncio.sleep(0)):
                await v.verify("https://shop.pk/products/a")
                await v.verify("https://shop.pk/products/b")
        asyncio.run(go())
        self.assertTrue(slept and max(slept) > 0)  # same host is rate limited


class QueryAndBudgetTests(SmartBase):
    def test_precise_query_from_supplier_title(self):
        q = ml.build_query("2024 Hot Sale Wholesale Acme Blender X200 Black 1.5L Free Shipping")
        self.assertEqual(q, 'Acme Blender X200 Black 1.5L "X200"')
        self.assertNotIn("Wholesale", q)

    def test_actual_credits_are_tracked_and_shown(self):
        class Pricey(FakeProvider):
            est_credits, cost_per_credit, max_credits = 1, 0.001, 3

            async def query(self, title, hint_price=None):
                return await self.search(title, hint_price), 2  # the API charged 2 of the 3 reserved

        self.provider = Pricey()
        self.scan_all()
        self.assertEqual(self.db.tables["pricing_usage"][0]["credits"], 2)  # reservation of 3 settled down to the actual 2
        self.assertAlmostEqual(self.db.tables["pricing_usage"][0]["spend_usd"], 0.002)
        ov = self.sp("get", "/overview").json()
        self.assertEqual((ov["usage"]["credits_today"], ov["usage"]["credit_limit"], ov["usage"]["credits_left"]), (2, 100, 98))

    def test_credit_limit_blocks_scans(self):
        self.settings(sp_daily_credit_limit=2)
        job = self.scan_all(ids=(9, 10, 11))
        self.assertEqual(job["status"], "stopped_budget")
        self.assertEqual(self.provider.calls, 2)

    def test_estimate_reports_credits(self):
        self.assertEqual(self.sp("post", "/estimate", {"product_ids": [9, 10]}).json()["estimated_credits"], 2)

    def test_rejected_results_are_stored_for_review(self):
        self.provider.listings = GOOD + [{**L(OWN, 0, "daraz.pk"), "price": None, "pre_reject": "category, tag or shop page (not a product page)", "url": "https://www.daraz.pk/tag/x/"}]
        self.scan_all()
        rows = self.db.tables["market_listings"]
        self.assertEqual(sum(1 for r in rows if r["accepted"]), 4)
        self.assertIn("tag", next(r for r in rows if not r["accepted"])["reject_reason"])



class PsychCostTests(unittest.TestCase):
    CFGX = {**CFG, "sp_max_change_percent": 100}

    def test_psychological_endings_never_go_below_the_floor(self):
        for ending in ("99", "49", "999"):
            for price in (632, 700.2, 1000, 1499.5, 1500, 2599, 9998):
                for floor in (632, 1000, 1499):
                    got = ml.psych_price(max(price, 0), floor, ending)
                    self.assertGreaterEqual(got, floor, (ending, price, floor))
                    self.assertEqual(int(got) % (1000 if ending == "999" else 100), int(ending))
        self.assertEqual(ml.psych_price(1480, 632, "99"), 1499)   # nearest charm price
        self.assertEqual(ml.psych_price(1520, 632, "99"), 1499)
        self.assertEqual(ml.psych_price(1560, 632, "99"), 1599)
        self.assertEqual(ml.psych_price(1500, 1500, "99"), 1599)  # 1499 would break the floor, so it goes up
        self.assertEqual(ml.psych_price(1480, 632, "49"), 1449)
        self.assertEqual(ml.psych_price(1480, 632, "999"), 999)
        self.assertEqual(ml.psych_price(1480, 1200, "999"), 1999)
        self.assertEqual(ml.psych_price(1480.2, 632, "none"), 1481)

    def test_cost_methods(self):
        r = lambda m, v, e="none", cost=500, cur=1500: ml.cost_price(cost, cur, {"method": m, "value": v, "ending": e}, self.CFGX)
        self.assertEqual(r("fixed_profit", 200)["recommended"], 737)      # (500+0+200)/0.95
        self.assertEqual(r("markup_percent", 50)["recommended"], 750)
        self.assertEqual(r("target_margin", 30)["recommended"], 770)      # 500/(1-.05-.30)
        self.assertEqual(r("fixed_profit", 200, "99")["recommended"], 699)  # nearest 99-ending that still clears the floor (632)
        self.assertIn("cost_based_unverified", r("fixed_profit", 200)["flags"])
        low = r("markup_percent", 1)                                       # below the floor -> floor wins
        self.assertEqual((low["recommended"], low["at_floor"]), (632, True))
        self.assertGreaterEqual(ml.net_profit(low["recommended"], 500, 5, 0), 100)
        self.assertEqual(r("markup_percent", 1, "99")["recommended"], 699)  # nearest charm price at/above the floor

    def test_cost_based_missing_inputs_are_flagged(self):
        none = ml.cost_price(500, 1500, None, self.CFGX)
        self.assertIsNone(none["recommended"])
        self.assertIn("no_pricing_rule", none["flags"])
        r = ml.cost_price(500, 1500, {"method": "markup_percent", "value": 50}, {**self.CFGX, "sp_fee_percent": None})
        self.assertIsNone(r["recommended"])
        self.assertTrue(any(f.startswith("pricing_config_missing") for f in r["flags"]))
        self.assertIn("supplier_cost_missing", ml.cost_price(None, 1500, {"method": "markup_percent", "value": 50}, self.CFGX)["flags"])
        self.assertIn("rule_margin_impossible", ml.cost_price(500, 1500, {"method": "target_margin", "value": 90}, {**self.CFGX, "sp_fee_percent": 20})["flags"])


class HybridBase(SmartBase):
    def setUp(self):
        super().setUp()
        for t in ("pricing_rules", "manual_competitors"):
            self.db.tables[t] = []
        self.idx._swap([catalog.trim({"id": i, "name": OWN, "quantity": 5, "stockStatus": 1, "product_status": "publish", "salePrice": cost,
                                      "categories": [{"name": cat}]}) for i, cost, cat in ((9, 500, "Home"), (10, 300, "Home"), (11, 400, "Toys"))])
        self.settings(sp_max_change_percent=100)
        self.today = datetime.now(timezone.utc).date().isoformat()

    def rule(self, scope="global", key="", method="fixed_profit", value=200, ending="none"):
        return self.sp("post", "/rules", {"scope": scope, "key": key, "method": method, "value": value, "ending": ending})

    def manual(self, pid=9, price=1200, **kw):
        body = {"product_id": pid, "retailer": "Naheed", "url": "https://www.naheed.pk/acme-blender-x200", "price": price, "shipping": 150, "variant": "Black 1.5L", "verified_on": self.today, **kw}
        return self.sp("post", "/manual", body)

    def preview(self, **body):
        return self.sp("post", "/cost/preview", body or {"product_ids": [9, 10, 11]})

    def approve_item(self, pid, **kw):
        st = self.state(pid)
        return self.sp("post", "/approve", {"items": [{"product_id": pid, "version": st["version"], "recommended_price": st["recommended_price"], **kw}]}).json()["results"][0]


class RulesTests(HybridBase):
    def test_precedence_global_category_product(self):
        self.assertEqual(self.rule(value=200).status_code, 200)
        self.rule("category", "Home", "markup_percent", 100)
        self.rule("product", "10", "target_margin", 30)
        items = {i["id"]: i for i in self.preview().json()["items"]}
        self.assertEqual((items[9]["recommended_price"], items[9]["rule_scope"]), (1000, "category"))   # 500 * 2
        self.assertEqual((items[10]["recommended_price"], items[10]["rule_scope"]), (462, "product"))   # 300/(0.65)
        self.assertEqual((items[11]["recommended_price"], items[11]["rule_scope"]), (632, "global"))    # Toys falls to the global default: (400+200)/0.95
        self.sp("post", "/rules/delete", {"scope": "product", "key": "10"})
        self.assertEqual({i["id"]: i for i in self.preview().json()["items"]}[10]["rule_scope"], "category")

    def test_validation_and_audit(self):
        bad = [dict(scope="global", method="fixed_profit", value=-5), dict(scope="global", method="target_margin", value=95), dict(scope="category", key="Nope", method="markup_percent", value=10),
               dict(scope="product", key="999999", method="markup_percent", value=10), dict(scope="product", key="abc", method="markup_percent", value=10),
               dict(scope="global", method="magic", value=10), dict(scope="global", method="markup_percent", value=10, ending="77")]
        for b in bad:
            self.assertEqual(self.sp("post", "/rules", b).status_code in (400, 422), True, b)
        self.assertEqual(self.db.tables["pricing_rules"], [])
        self.rule()
        self.assertIn("smartprice.rule", [a["action"] for a in self.db.tables["admin_audit_logs"]])
        got = self.sp("get", "/rules").json()
        self.assertEqual((len(got["rules"]), got["rules"][0]["scope"]), (1, "global"))

    def test_psychological_ending_through_the_api_and_floor(self):
        self.rule(method="markup_percent", value=1, ending="99")
        item = {i["id"]: i for i in self.preview().json()["items"]}[9]
        self.assertEqual(item["recommended_price"], 699)  # raw 505 -> floor 632 -> nearest 99-ending at/above the floor
        self.assertGreaterEqual(item["recommended_price"], item["floor_price"])


class ManualCompetitorTests(HybridBase):
    def test_manual_entry_drives_a_manual_recommendation_and_is_labelled(self):
        r = self.manual(price=1200).json()
        self.assertEqual(r["source"], "manual")
        st = self.state()
        self.assertEqual((st["rec_source"], st.get("is_mock", False), st.get("provider")), ("manual", False, None))
        self.assertIn("competitor_shipping_unknown", self.manual(pid=10, shipping=None).json() and self.state(10)["flags"])
        self.assertEqual(self.provider.calls, 0)  # no API credits involved
        d = self.sp("get", "/products/9").json()
        self.assertEqual((d["manual"][0]["retailer"], d["manual"][0]["price"], d["manual"][0]["shipping"]), ("Naheed", 1200, 150))
        self.assertEqual(d["listings"], [])  # manual prices are never mixed into the automatically verified listings
        self.assertEqual(d["product"]["rec_source"], "manual")
        self.assertIn("smartprice.manual_add", [a["action"] for a in self.db.tables["admin_audit_logs"]])

    def test_unknown_shipping_is_not_presented_as_verified_delivered_price(self):
        self.manual(pid=9, shipping=None)
        row = self.db.tables["manual_competitors"][0]
        self.assertIsNone(row["shipping"])
        st = self.state(9)
        self.assertIn("competitor_shipping_unknown", st["flags"])
        self.assertEqual(st["market"]["shipping_known"], 0)
        listings = admin_smart.manual_listings([row], admin_smart.load_cfg())
        self.assertIsNone(listings[0]["delivered"])
        self.assertFalse(listings[0]["shipping_known"])

    def test_market_data_outranks_manual_and_manual_outranks_cost(self):
        self.rule(value=200)
        self.manual(price=1200)
        self.assertEqual(self.state()["rec_source"], "manual")
        self.scan_all(ids=(9,), force=True)  # fresh automatic data with enough matches
        self.assertEqual((self.state()["rec_source"], self.state()["recommended_price"]), ("market", 1552))
        self.sp("post", "/manual/delete", {"id": self.db.tables["manual_competitors"][0]["id"]})
        self.assertEqual(self.state()["rec_source"], "market")  # market recommendation untouched
        self.assertIn("smartprice.manual_delete", [a["action"] for a in self.db.tables["admin_audit_logs"]])
        self.assertEqual(self.preview(product_ids=[10]).json()["items"][0]["rec_source"], "cost")

    def test_deleting_the_manual_entry_falls_back_to_cost_or_nothing(self):
        self.manual(price=1200)
        self.sp("post", "/manual/delete", {"id": self.db.tables["manual_competitors"][0]["id"]})
        self.assertIsNone(self.state()["recommended_price"])
        self.rule()
        self.manual(price=1200)
        self.sp("post", "/manual/delete", {"id": self.db.tables["manual_competitors"][0]["id"]})
        self.assertEqual((self.state()["rec_source"], self.state()["recommended_price"]), ("cost", 737))

    def test_old_manual_entries_are_ignored(self):
        old = (datetime.now(timezone.utc) - timedelta(days=40)).date().isoformat()
        self.manual(verified_on=old)
        self.assertIsNone(self.state()["recommended_price"])
        d = self.sp("get", "/products/9").json()
        self.assertTrue(d["manual"][0]["stale"])

    def test_validation(self):
        past = (datetime.now(timezone.utc) - timedelta(days=400)).date().isoformat()
        future = (datetime.now(timezone.utc) + timedelta(days=2)).date().isoformat()
        cases = [dict(url="https://www.daraz.pk/tag/blender/"), dict(url="https://shop.pk/search?q=x"), dict(url="not a url"), dict(price=0), dict(price=-5), dict(shipping=-1),
                 dict(verified_on=future), dict(verified_on=past), dict(verified_on="yesterday"), dict(retailer="x"), dict(pid=424242)]
        for c in cases:
            c = dict(c)
            if "pid" in c:
                c["pid"] = c.pop("pid")
            self.assertIn(self.manual(**c).status_code, (400, 404, 422), c)
        self.assertEqual(self.db.tables["manual_competitors"], [])

    def test_manual_is_never_auto_applied(self):
        self.settings(sp_auto_enabled=True)
        self.manual(price=1200)
        with self.assertRaises(admin_smart.Reject) as ctx:
            admin_smart.apply_price(SimpleNs(), 9, "auto", admin_smart.load_cfg())
        self.assertIn("automatically verified", str(ctx.exception))
        self.assertEqual(self.db.tables["product_overrides"], [])

    def test_manual_recommendation_is_approvable_and_audited_with_its_source(self):
        self.manual(price=1200)
        r = self.approve_item(9)
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["source"], "manual")
        self.assertEqual(self.db.tables["price_history"][0]["details"]["source"], "manual")
        audit = next(a for a in self.db.tables["admin_audit_logs"] if a["action"] == "smartprice.approval")
        self.assertEqual(audit["details"]["source"], "manual")


class CostPreviewTests(HybridBase):
    def test_preview_uses_no_credits_and_no_provider(self):
        self.rule(value=200)
        out = self.preview().json()
        self.assertEqual((out["credits_used"], self.provider.calls, self.db.tables["pricing_usage"]), (0, 0, []))
        item = out["items"][0]
        self.assertEqual((item["rec_source"], item["selectable"], item["est_net_profit"]), ("cost", True, 200.15))
        self.assertIn("smartprice.cost_preview", [a["action"] for a in self.db.tables["admin_audit_logs"]])

    def test_without_rules_or_config_nothing_is_recommended(self):
        item = self.preview().json()["items"][0]
        self.assertEqual((item["recommended_price"], item["selectable"]), (None, False))
        self.rule()
        self.settings(sp_fee_percent=None)
        item = self.preview().json()["items"][0]
        self.assertIsNone(item["recommended_price"])
        self.assertTrue(any(f.startswith("pricing_config_missing") for f in item["flags"]))

    def test_bulk_approval_of_cost_based_prices(self):
        self.rule(value=200)
        items = self.preview().json()["items"]
        res = self.sp("post", "/approve", {"items": [{"product_id": i["id"], "version": i["version"], "recommended_price": i["recommended_price"]} for i in items]}).json()
        self.assertEqual((res["applied"], res["rejected"]), (3, 0))
        self.assertEqual({h["details"]["source"] for h in self.db.tables["price_history"]}, {"cost"})
        for o in self.db.tables["product_overrides"]:
            cost = {9: 500, 10: 300, 11: 400}[o["hhc_product_id"]]
            self.assertGreaterEqual(ml.net_profit(o["custom_price"], cost, 5, 0), 100)

    def test_locked_and_promoted_products_are_skipped_and_cannot_be_approved(self):
        self.rule(value=200)
        self.sp("post", "/lock", {"product_id": 9, "locked": True})
        self.db.tables["promotions"].append({"id": "p1", "status": "active", "scope_type": "products", "product_ids": [10], "categories": [], "discount_type": "percent", "discount_value": 10,
                                             "starts_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(), "ends_at": None})
        self.db.tables["promotions"].append({"id": "p2", "status": "active", "scope_type": "products", "product_ids": [11], "categories": [], "discount_type": "percent", "discount_value": 10,
                                             "starts_at": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat(), "ends_at": None})
        main.promo_cache.invalidate()
        items = {i["id"]: i for i in self.preview().json()["items"]}
        self.assertEqual([(items[i]["selectable"], items[i]["note"]) for i in (9, 10, 11)],
                         [(False, "Price locked"), (False, "Active promotion"), (False, "Scheduled promotion")])
        for pid in (10, 11):
            r = self.approve_item(pid)
            self.assertFalse(r["ok"])
            self.assertIn("promotion", r["error"])
        self.assertFalse(self.approve_item(9)["ok"])
        self.assertEqual(self.db.tables["product_overrides"], [])
        self.assertEqual(len(self.db.tables["promotions"]), 2)

    def test_existing_manual_price_requires_explicit_replacement(self):
        self.rule(value=200)
        self.db.tables["product_overrides"].append({"hhc_product_id": 9, "hidden": None, "custom_price": 1111, "custom_category": None, "source": "admin"})
        main.override_cache.invalidate()
        item = {i["id"]: i for i in self.preview().json()["items"]}[9]
        self.assertEqual(item["existing_custom_price"], 1111)
        r = self.approve_item(9)
        self.assertFalse(r["ok"])
        self.assertEqual(r["code"], "existing_custom_price")
        self.assertEqual(self.db.tables["product_overrides"][0]["custom_price"], 1111)
        r = self.approve_item(9, replace_existing=True)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.db.tables["product_overrides"][0]["custom_price"], 737)
        self.assertTrue(self.db.tables["price_history"][0]["details"]["replaced_manual_price"])
        self.assertEqual(self.db.tables["price_history"][0]["old_price"], 1111)
        # the price now belongs to Smart Pricing, so a later smart update needs no extra confirmation
        self.rule(value=250)
        self.preview(product_ids=[9])
        self.assertTrue(self.approve_item(9)["ok"])

    def test_stale_cost_recommendation_must_be_previewed_again(self):
        self.rule(value=200)
        self.preview(product_ids=[9])
        self.state()["rec_at"] = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat()
        self.assertIn("stale", self.approve_item(9)["error"])
        self.preview(product_ids=[9])
        self.assertTrue(self.approve_item(9)["ok"])

    def test_rule_change_after_preview_forces_review(self):
        self.rule(value=200)
        self.preview(product_ids=[9])
        self.rule(value=300)
        r = self.approve_item(9)
        self.assertFalse(r["ok"])
        self.assertIn("now Rs.", r["error"])

    def test_cost_based_is_never_auto_applied_even_when_automation_is_on(self):
        self.settings(sp_auto_enabled=True)
        self.rule(value=200)
        self.preview(product_ids=[9])
        with self.assertRaises(admin_smart.Reject):
            admin_smart.apply_price(SimpleNs(), 9, "auto", admin_smart.load_cfg())
        self.assertEqual(self.db.tables["product_overrides"], [])

    def test_unverified_shopping_prices_are_never_auto_applied(self):
        self.settings(sp_auto_enabled=True)
        self.provider.listings = [{**l, "price_source": "google shopping"} for l in GOOD]
        self.scan_all()
        self.assertEqual(self.db.tables["product_overrides"], [])
        self.assertEqual(self.state()["recommended_price"], 1552)  # still available for manual review

    def test_preview_is_bounded(self):
        self.rule()
        ids = list(range(1000, 1130))
        self.idx._swap([catalog.trim({"id": i, "name": f"Item {i}", "quantity": 5, "stockStatus": 1, "product_status": "publish", "salePrice": 500,
                                      "categories": [{"name": "Home"}]}) for i in ids])
        out = self.preview(category="Home").json()
        self.assertEqual((out["count"], out["deferred"]), (100, 30))


class BudgetReservationTests(SmartBase):
    def test_maximum_credits_are_reserved_before_the_request(self):
        class Fallbacky(FakeProvider):
            est_credits, cost_per_credit, max_credits = 1, 0.001, 3

        self.provider = Fallbacky()
        self.settings(sp_daily_credit_limit=2)
        job = self.scan_all()
        self.assertEqual((job["status"], self.provider.calls), ("stopped_budget", 0))  # worst case (3) does not fit, so nothing was sent
        self.settings(sp_daily_credit_limit=3)
        self.assertEqual(self.scan_all(force=True)["status"], "done")
        self.assertEqual(self.db.tables["pricing_usage"][0]["credits"], 1)  # unused reservation was released
        self.assertEqual(self.sp("post", "/estimate", {"product_ids": [9, 10], "force": True}).json()["max_credits"], 6)

    def test_serper_max_credits_by_mode(self):
        v = FakeVerifier({})
        mk = lambda **kw: market.SerperProvider("k", verifier=v, **kw)
        self.assertEqual(mk().max_credits, 1)
        self.assertEqual(mk(fallback=True).max_credits, 3)
        self.assertEqual(mk(mode="shopping").max_credits, 2)

    def test_concurrent_reservations_cannot_overspend(self):
        b = market.Budget(lambda: self.db)

        async def go():
            res = await asyncio.gather(*[b.reserve("p", 3, 0.001, 100, 5.0, 7) for _ in range(5)], return_exceptions=True)
            return sum(isinstance(r, market.BudgetExceeded) for r in res)
        self.assertEqual(asyncio.run(go()), 3)  # only two 3-credit reservations fit in 7
        self.assertEqual(self.db.tables["pricing_usage"][0]["credits"], 6)


class PromoStateTests(unittest.TestCase):
    def test_scheduled_and_active_and_expired(self):
        n = datetime.now(timezone.utc)
        mk = lambda start, end, status="active": {"id": "x", "status": status, "scope_type": "products", "product_ids": [1], "categories": [], "discount_type": "percent",
                                                 "discount_value": 10, "starts_at": start.isoformat(), "ends_at": end.isoformat() if end else None}
        ps = lambda row: pricing.PromoSet([row], n)
        self.assertEqual(ps(mk(n - timedelta(hours=1), None)).promo_state(1, "Home"), "active")
        self.assertEqual(ps(mk(n + timedelta(days=1), None)).promo_state(1, "Home"), "scheduled")
        self.assertIsNone(ps(mk(n - timedelta(days=2), n - timedelta(days=1))).promo_state(1, "Home"))
        self.assertIsNone(ps(mk(n + timedelta(days=1), None, "draft")).promo_state(1, "Home"))
        self.assertIsNone(ps(mk(n - timedelta(hours=1), None)).promo_state(2, "Home"))


if __name__ == "__main__":
    unittest.main()
