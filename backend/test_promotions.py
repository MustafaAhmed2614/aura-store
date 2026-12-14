"""Mocked-only Sales & Promotions tests (in-memory Supabase fake, no network, no HHC orders).
Run: venv/bin/python -m unittest -v"""
import asyncio
import json
import os
import time
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import test_admin as ta
import admin_promos
import catalog
import main
import pricing
from fastapi import HTTPException

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)


def promo(pid="p1", **kw):
    base = {"id": pid, "status": "active", "scope_type": "products", "product_ids": [9], "categories": [], "discount_type": "percent",
            "discount_value": 20, "starts_at": (NOW - timedelta(hours=1)).isoformat(), "ends_at": (NOW + timedelta(hours=1)).isoformat()}
    base.update(kw)
    return base


def iso(delta):
    return (datetime.now(timezone.utc) + delta).isoformat()


class ResolverTests(unittest.TestCase):
    def deal(self, rows, cost=500, cat="Home", now=NOW, **kw):
        return pricing.PromoSet(rows, now, **kw).deal(9, cat, cost + 1000, cost)

    def test_percent_fixed_and_custom_price(self):
        self.assertEqual(self.deal([promo()])["price"], 1200)
        self.assertEqual(self.deal([promo(discount_type="fixed", discount_value=250)])["price"], 1250)
        d = self.deal([promo(discount_type="price", discount_value=999)])
        self.assertEqual((d["price"], d["percent"], d["savings"]), (999, 33.4, 501))

    def test_expired_scheduled_paused_ended_do_not_apply(self):
        past, future = (NOW - timedelta(minutes=1)).isoformat(), (NOW + timedelta(minutes=1)).isoformat()
        self.assertIsNone(self.deal([promo(ends_at=past)]))
        self.assertIsNone(self.deal([promo(starts_at=future, ends_at=None)]))
        self.assertIsNone(self.deal([promo(status="paused")]))
        self.assertIsNone(self.deal([promo(status="ended")]))
        # scheduled promotion starts exactly on time
        sched = [promo(starts_at=future, ends_at=None)]
        self.assertIsNone(self.deal(sched))
        self.assertEqual(self.deal(sched, now=NOW + timedelta(minutes=2))["price"], 1200)

    def test_overlap_best_price_wins_no_stacking(self):
        d = self.deal([promo("a", discount_value=10), promo("b", discount_value=30), promo("c", scope_type="category", categories=["home"], discount_value=20)])
        self.assertEqual((d["price"], d["promo_id"]), (1050, "b"))

    def test_below_cost_and_profit_floor_blocked(self):
        # cost 500 -> floor 600 at the default Rs.100 minimum profit
        self.assertIsNone(self.deal([promo(discount_type="price", discount_value=550)]))
        self.assertIsNone(self.deal([promo(discount_type="price", discount_value=599)]))
        self.assertEqual(self.deal([promo(discount_type="price", discount_value=600)])["price"], 600)
        # a fee eats into the margin: 600 / (1-0.1) = 666.67
        self.assertIsNone(self.deal([promo(discount_type="price", discount_value=650)], fee_percent=10))
        # unknown cost can never be sold at a discount
        self.assertIsNone(pricing.PromoSet([promo()], NOW).deal(9, "Home", 1500, 0))
        # an unsafe overlapping promo is skipped while a safe one still applies
        d = self.deal([promo("bad", discount_type="price", discount_value=100), promo("ok")])
        self.assertEqual(d["promo_id"], "ok")

    def test_category_scope_and_override_price(self):
        rows = [promo(scope_type="category", categories=["HOME"], product_ids=[])]
        self.assertEqual(self.deal(rows, cat="home")["price"], 1200)
        self.assertIsNone(self.deal(rows, cat="Toys"))
        # percent discounts follow a changed regular price (e.g. a future pricing engine writing an override)
        ov = {9: {"custom_price": 2000}}
        res = pricing.resolve_price({"id": 9, "salePrice": 500, "categories": [{"name": "Home"}]}, ov, pricing.PromoSet([promo()], NOW))
        self.assertEqual((res["regular"], res["price"]), (2000, 1600))

    def test_discount_percent_is_exact_not_truncated(self):
        # Whole-rupee rounding of the sale price must never turn a configured 10% into 9%.
        for cost in (333, 477, 521, 999, 1234):
            regular = cost + 1000
            d = pricing.PromoSet([promo(discount_value=10)], NOW).deal(9, "Home", regular, cost)
            self.assertEqual(d["percent"], 10, (cost, d))
        d = pricing.PromoSet([promo(discount_value=12.5)], NOW).deal(9, "Home", 1500, 500)
        self.assertEqual((d["price"], d["percent"], d["savings"]), (1313, 12.5, 187))
        self.assertEqual(pricing.discount_percent(1500, 1200), 20)

    def test_valid_until_tracks_next_change(self):
        s = pricing.PromoSet([promo(ends_at=(NOW + timedelta(minutes=5)).isoformat())], NOW)
        self.assertEqual(s.valid_until, (NOW + timedelta(minutes=5)).timestamp())


class PromoBase(ta.AdminBase):
    def setUp(self):
        super().setUp()
        main.promo_cache.invalidate()
        self.idx = catalog.CatalogIndex(fetch_page=None, cache_path="/nonexistent/x.json")
        self.idx._swap([catalog.trim({"id": i, "name": f"Item {i}", "quantity": 5, "stockStatus": 1, "product_status": "publish", "salePrice": c,
                                      "categories": [{"name": cat}]}) for i, c, cat in [(9, 500, "Home"), (10, 300, "Home"), (11, 400, "Toys")]])
        for p in (mock.patch.object(main, "catalog_index", self.idx),):
            p.start()
            self.addCleanup(p.stop)
        self.db.tables["promotions"] = []

    def add(self, pid="p1", **kw):
        row = promo(pid, **kw)
        row.update(starts_at=kw.get("starts_at", iso(timedelta(hours=-1))), ends_at=kw.get("ends_at", iso(timedelta(hours=1))))
        self.db.tables["promotions"].append(row)
        main.promo_cache.invalidate()
        return row

    def sale(self, path="/api/sale", **params):
        return self.client.get(path, params=params).json()


class PublicTests(PromoBase):
    def test_sale_endpoints_and_catalog_reflect_promotion(self):
        self.assertEqual(self.sale("/api/sale")["total"], 0)
        self.assertFalse(self.sale("/api/sale/summary")["active"])
        self.add()
        d = self.sale("/api/sale")
        self.assertEqual(d["total"], 1)
        bz = d["data"][0]["bz"]
        self.assertEqual((bz["price"], bz["original"], bz["percent"], bz["savings"]), (1200, 1500, 20, 300))
        self.assertEqual(self.sale("/api/sale/summary")["max_percent"], 20)
        cat = self.sale("/api/catalog", category="home")["data"]
        self.assertEqual({p["id"]: p["bz"]["price"] for p in cat}, {9: 1200, 10: 1300})

    def test_expiry_restores_regular_price_immediately(self):
        self.add(ends_at=iso(timedelta(seconds=1)))
        self.assertEqual(self.sale("/api/sale")["total"], 1)
        time.sleep(1.2)  # the clock passes the end: no invalidation, no background worker
        self.assertEqual(self.sale("/api/sale")["total"], 0)
        self.assertEqual(self.sale("/api/catalog", category="home")["data"][0]["bz"]["price"], 1500)

    def test_sale_filters_sort_search_and_no_supplier_cost(self):
        self.add(scope_type="category", categories=["Home", "Toys"], product_ids=[], discount_value=10)
        self.add("p2", discount_value=40)
        self.assertEqual(self.sale("/api/sale")["total"], 3)
        self.assertEqual(self.sale("/api/sale", sort="discount")["data"][0]["id"], 9)
        self.assertEqual(self.sale("/api/sale", category="toys")["total"], 1)
        self.assertEqual(self.sale("/api/sale", q="item 10")["data"][0]["id"], 10)
        body = json.dumps(self.sale("/api/sale"))
        for secret in ("cost", "wholesale", "salePrice", "floor", "profit"):
            self.assertNotIn(secret, body)

    def test_hidden_products_never_on_sale(self):
        self.add()
        self.post("/products/9/override", {"hidden": True})
        self.assertEqual(self.sale("/api/sale")["total"], 0)

    def test_public_products_route_applies_deal(self):
        self.add()
        out = main.apply_public_overrides([{"id": 9, "salePrice": 500, "categories": [{"name": "Home"}]}])
        self.assertEqual((out[0]["bz"]["price"], out[0]["bz"]["original"]), (1200, 1500))


class AdminPromoTests(PromoBase):
    BODY = {"name": "Winter", "scope_type": "products", "product_ids": [9, 10], "discount_type": "percent", "discount_value": 20}

    def test_unauthorized_access(self):
        calls = [("get", ""), ("get", "/catalog"), ("post", ""), ("post", "/preview"), ("post", "/p1/update"), ("post", "/p1/pause"),
                 ("post", "/p1/activate"), ("post", "/p1/end")]
        for token, want in ((None, 401), ("cust-token", 403), ("off-token", 403)):
            for verb, path in calls:
                main._rate_hits.clear()
                h = {"Authorization": f"Bearer {token}"} if token else {}
                r = getattr(self.client, verb)(f"/api/admin/promotions{path}", headers=h, **({"json": self.BODY} if verb == "post" else {}))
                self.assertEqual(r.status_code, want, (token, verb, path))
        self.assertEqual(self.db.tables["promotions"], [])

    def test_preview_shows_cost_profit_margin_and_blocks_below_cost(self):
        d = self.post("/promotions/preview", {**self.BODY, "discount_type": "price", "discount_value": 550}).json()
        r9 = next(r for r in d["rows"] if r["id"] == 9)
        self.assertEqual((r9["regular_price"], r9["sale_price"], r9["supplier_cost"], r9["estimated_profit"]), (1500, 550, 500, 50))
        self.assertEqual(r9["margin_percent"], 9.1)
        self.assertTrue(r9["blocked"])
        d = self.post("/promotions/preview", self.BODY).json()
        self.assertEqual((d["eligible"], d["blocked"]), (2, 0))
        self.assertEqual(next(r for r in d["rows"] if r["id"] == 10)["estimated_profit"], 1040 - 300)

    def test_create_rejects_unsafe_and_invalid(self):
        for bad in ({"discount_type": "price", "discount_value": 400}, {"discount_value": 95}, {"product_ids": []},
                    {"ends_at": iso(timedelta(days=-1))}, {"starts_at": iso(timedelta(days=2)), "ends_at": iso(timedelta(days=1))}):
            r = self.post("/promotions", {**self.BODY, **bad})
            self.assertEqual(r.status_code, 400, bad)
        self.assertEqual(self.db.tables["promotions"], [])
        # a mixed batch needs explicit acknowledgement; blocked products are then simply not discounted
        mixed = {**self.BODY, "discount_type": "price", "discount_value": 450}  # ok for cost 300 (floor 400), not for 500 (floor 600)
        self.assertEqual(self.post("/promotions", mixed).status_code, 400)
        r = self.post("/promotions", {**mixed, "exclude_blocked": True})
        self.assertEqual((r.status_code, r.json()["blocked"]), (200, 1))
        prices = {p["id"]: p["bz"]["price"] for p in self.sale("/api/catalog", category="home")["data"]}
        self.assertEqual(prices, {9: 1500, 10: 450})

    def test_lifecycle_pause_activate_end_edit_with_audit(self):
        pid = self.post("/promotions", self.BODY).json()["id"]
        self.assertEqual(self.sale("/api/sale")["total"], 2)
        self.assertEqual(self.post(f"/promotions/{pid}/pause").json()["state"], "paused")
        self.assertEqual(self.sale("/api/sale")["total"], 0)
        self.assertEqual(self.post(f"/promotions/{pid}/pause").status_code, 409)
        self.assertEqual(self.post(f"/promotions/{pid}/activate").json()["state"], "active")
        self.assertEqual(self.post(f"/promotions/{pid}/update", {**self.BODY, "discount_value": 30}).status_code, 200)
        self.assertEqual(self.sale("/api/sale")["data"][0]["bz"]["percent"], 30)
        self.assertEqual(self.post(f"/promotions/{pid}/end").json()["state"], "expired")
        self.assertEqual(self.sale("/api/sale")["total"], 0)
        self.assertEqual(self.post(f"/promotions/{pid}/update", self.BODY).status_code, 409)
        self.assertEqual(self.post("/promotions/not-a-uuid/pause").status_code, 404)
        actions = [a["action"] for a in self.db.tables["admin_audit_logs"]]
        for a in ("promotion.create", "promotion.pause", "promotion.activate", "promotion.update", "promotion.end"):
            self.assertIn(a, actions)
        listing = self.get("/promotions").json()
        self.assertEqual(listing["counts"]["expired"], 1)

    def test_states_scheduled_and_expired_listed(self):
        self.post("/promotions", {**self.BODY, "starts_at": iso(timedelta(days=1)), "ends_at": iso(timedelta(days=2))})
        self.assertEqual(self.sale("/api/sale")["total"], 0)
        self.assertEqual(self.get("/promotions").json()["counts"]["scheduled"], 1)
        self.add("old", ends_at=iso(timedelta(seconds=-5)), starts_at=iso(timedelta(days=-1)))
        self.assertEqual(self.get("/promotions?state=expired").json()["promotions"][0]["state"], "expired")

    def test_audit_failure_blocks_create(self):
        self.db.fail_insert = "admin_audit_logs"
        self.assertGreaterEqual(self.post("/promotions", self.BODY).status_code, 500)
        self.assertEqual(self.db.tables["promotions"], [])

    def test_catalog_picker_has_no_cost(self):
        d = self.get("/promotions/catalog?q=item").json()
        self.assertEqual(d["total"], 3)
        self.assertNotIn("cost", json.dumps(d["products"]))

    def test_profit_settings_change_the_guard(self):
        self.assertEqual(self.post("/settings", {"business": {"promo_min_profit": 2000}}).status_code, 200)
        d = self.post("/promotions/preview", self.BODY).json()
        self.assertEqual(d["blocked"], 2)


class CheckoutPriceTests(PromoBase):
    def run_order(self, expected, preview_raises=True):
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=2)], full_name="T", phone="0300",
                                address="x", destination_city="Lahore", expected_total=expected)
        statuses = []
        with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1"}), \
                mock.patch.object(main.httpx, "AsyncClient", ta.FakeHttp), \
                mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                mock.patch.object(main, "update_supabase_order_status", side_effect=lambda r, s, *a: statuses.append(s) or True), \
                mock.patch.object(main, "get_hhc_checkout_preview", side_effect=HTTPException(status_code=418, detail="stop")) as preview:
            try:
                asyncio.run(main.create_order(req, None))
            except HTTPException as e:
                return e, statuses, preview
        return None, statuses, preview

    def test_price_mismatch_requires_confirmation_before_any_supplier_call(self):
        self.add()  # sale 1200 x2 + 250 shipping = 2650
        err, statuses, preview = self.run_order(expected=3250)  # customer saw regular pricing
        self.assertEqual(err.status_code, 409)
        self.assertEqual(err.detail["code"], "price_changed")
        self.assertEqual((err.detail["actual_total"], err.detail["items"][0]["unit_price"], err.detail["items"][0]["regular_price"]), (2650, 1200, 1500))
        self.assertEqual(statuses, ["verification_failed"])
        preview.assert_not_called()
        self.assertNotIn("cost", json.dumps(err.detail))

    def test_matching_total_proceeds_with_sale_price(self):
        self.add()
        err, _, preview = self.run_order(expected=2650)
        self.assertEqual(err.status_code, 418)  # reached the supplier preview
        preview.assert_called_once()

    def test_expired_sale_prices_at_regular_and_asks_to_confirm(self):
        self.add(ends_at=iso(timedelta(seconds=-1)))
        err, _, _ = self.run_order(expected=2650)
        self.assertEqual((err.status_code, err.detail["actual_total"]), (409, 3250))

    def test_promotions_unreadable_fails_closed(self):
        self.add()
        real = self.db.table
        def table(name):
            if name == "promotions":
                raise RuntimeError("connection reset")
            return real(name)
        with mock.patch.object(self.db, "table", side_effect=table):
            err, statuses, preview = self.run_order(expected=2650)
        self.assertEqual(err.status_code, 503)
        self.assertEqual(statuses, ["verification_failed"])
        preview.assert_not_called()

    def test_missing_promotions_table_means_regular_prices(self):
        real = self.db.table
        def table(name):
            if name == "promotions":
                raise RuntimeError("relation public.promotions does not exist (42P01)")
            return real(name)
        with mock.patch.object(self.db, "table", side_effect=table):
            err, _, _ = self.run_order(expected=3250)
        self.assertEqual(err.status_code, 418)

    def test_sale_never_submitted_when_real_supplier_charges_exceed_total(self):
        """Actual HHC shipping/fees above the assumed Rs.250 must block the order, not become a loss."""
        self.add()  # customer pays 2*1200 + 250 = 2650
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=2)], full_name="T", phone="0300",
                                address="x", destination_city="Lahore", expected_total=2650)
        statuses = []

        def run(hhc_total):
            preview = {"total": {"total": hhc_total}, "items": [{"total": {"total": hhc_total}}]}
            with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1"}), \
                    mock.patch.object(main.httpx, "AsyncClient", ta.FakeHttp), \
                    mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                    mock.patch.object(main, "update_supabase_order_status", side_effect=lambda r, s, *a: statuses.append(s) or True), \
                    mock.patch.object(main, "get_hhc_checkout_preview", new=mock.AsyncMock(return_value=preview)), \
                    mock.patch.object(main, "save_cost_snapshot", return_value=None), mock.patch.object(main, "save_supabase_order_total", return_value=True), \
                    mock.patch.object(main, "is_hhc_live_submission_enabled", return_value=False):
                try:
                    return asyncio.run(main.create_order(req, None))
                except HTTPException as e:
                    return e
        blocked = run(2651)  # supplier charges 1 rupee more than the customer pays
        self.assertEqual(blocked.status_code, 502)
        self.assertEqual(statuses, ["verification_failed"])
        self.assertEqual(run(2650).status_code, 502)  # break-even is no longer enough: minimum profit is enforced too

    def _order(self, qty, hhc_total, expected, bad_preview=None):
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=qty)], full_name="T", phone="0300",
                                address="x", destination_city="Lahore", expected_total=expected)
        statuses = []
        preview = bad_preview if bad_preview is not None else {"total": {"total": hhc_total}, "items": [{"total": {"total": hhc_total}}]}
        with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1"}), \
                mock.patch.object(main.httpx, "AsyncClient", ta.FakeHttp), \
                mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                mock.patch.object(main, "update_supabase_order_status", side_effect=lambda r, s, *a: statuses.append(s) or True), \
                mock.patch.object(main, "get_hhc_checkout_preview", new=mock.AsyncMock(return_value=preview)), \
                mock.patch.object(main, "save_cost_snapshot", return_value=None), mock.patch.object(main, "save_supabase_order_total", return_value=True), \
                mock.patch.object(main, "is_hhc_live_submission_enabled", return_value=False):
            try:
                return asyncio.run(main.create_order(req, None)), statuses
            except HTTPException as e:
                return e, statuses

    def test_minimum_profit_enforced_after_actual_charges(self):
        self.add()  # 1 unit at 1200 + 250 = 1450; default minimum profit Rs.100
        ok, _ = self._order(1, 1350, 1450)  # profit exactly 100
        self.assertNotIsInstance(ok, HTTPException)
        err, statuses = self._order(1, 1351, 1450)  # profit 99: above break-even but under the minimum
        self.assertEqual((err.status_code, statuses), (502, ["verification_failed"]))

    def test_minimum_profit_scales_with_promoted_units_and_fees(self):
        self.add()  # 2 units: 2400 + 250 = 2650 -> needs 200 profit
        self.assertNotIsInstance(self._order(2, 2450, 2650)[0], HTTPException)
        self.assertEqual(self._order(2, 2451, 2650)[0].status_code, 502)
        # a 10% configured fee removes 265 from the revenue
        self.db.tables["admin_settings"] = [{"key": "promo_fee_percent", "value": {"v": 10}}]
        main.promo_cache.invalidate()
        self.assertNotIsInstance(self._order(2, 2185, 2650)[0], HTTPException)  # 2385 - 2185 = 200: exactly enough
        self.assertEqual(self._order(2, 2186, 2650)[0].status_code, 502)

    def test_unverifiable_charges_block_promotional_order(self):
        self.add()
        for bad in ({"total": {"total": 0}, "items": [{"total": {"total": 0}}]}, {"total": {}}, "garbage"):
            err, statuses = self._order(1, 0, 1450, bad_preview=bad)
            self.assertEqual((err.status_code, statuses), (502, ["verification_failed"]), bad)

    def test_regular_priced_orders_are_not_subject_to_promo_margin(self):
        ok, _ = self._order(1, 1740, 1750)  # no promotion: only the existing break-even rule applies
        self.assertNotIsInstance(ok, HTTPException)

    def test_expected_total_not_part_of_payload_hash(self):
        self.assertIn("expected_total", main.ORDER_HASH_EXCLUDE)


if __name__ == "__main__":
    unittest.main()
