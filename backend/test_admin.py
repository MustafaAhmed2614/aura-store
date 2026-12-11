"""Mocked-only admin tests: in-memory Supabase fake, no network, no real HHC orders or customer data.
Run: venv/bin/python -m unittest -v"""
import os
import unittest
from types import SimpleNamespace
from unittest import mock

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test")
os.environ.setdefault("SUPABASE_KEY", "test")

import admin_logic as al
import main
import pricing
from fastapi import HTTPException
from fastapi.testclient import TestClient


class Result:
    def __init__(self, data, count=None):
        self.data, self.count = data, count


class Query:
    def __init__(self, db, name):
        self.db, self.name, self.op, self.payload = db, name, "select", None
        self.filters, self.opts, self._lim, self._count = [], {}, None, False
        self._order = None
        self._rng = None

    def select(self, cols="*", count=None):
        self._count = bool(count)
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def upsert(self, payload, on_conflict=None, ignore_duplicates=False):
        self.op, self.payload, self.opts = "upsert", payload, {"key": on_conflict, "ignore": ignore_duplicates}
        return self

    def eq(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) == str(v))
        return self

    def neq(self, k, v):
        self.filters.append(lambda r: r.get(k) != v)
        return self

    def in_(self, k, vals):
        self.filters.append(lambda r: r.get(k) in vals)
        return self

    def is_(self, k, v):
        self.filters.append(lambda r: (r.get(k) is None) == (v == "null"))
        return self

    @property
    def not_(self):
        outer = self

        class Neg:
            def is_(self, k, v):
                outer.filters.append(lambda r: (r.get(k) is None) != (v == "null"))
                return outer
        return Neg()

    def gte(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) >= str(v))
        return self

    def lt(self, k, v):
        self.filters.append(lambda r: str(r.get(k)) < str(v))
        return self

    def or_(self, expr):
        return self

    def order(self, k, desc=False):
        self._order = (k, desc)
        return self

    def range(self, a, b):
        self._rng = (a, b)
        return self

    def limit(self, n):
        self._lim = n
        return self

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        match = [r for r in rows if all(f(r) for f in self.filters)]
        if self.op == "select":
            if self._order:
                match = sorted(match, key=lambda r: str(r.get(self._order[0])), reverse=self._order[1])
            total = len(match)
            if self._rng:
                match = match[self._rng[0]: self._rng[1] + 1]
            if self._lim is not None:
                match = match[: self._lim]
            return Result([dict(r) for r in match], total if self._count else None)
        if self.op == "insert":
            if self.db.fail_insert == self.name:
                raise RuntimeError("down")
            new = [dict(p) for p in (self.payload if isinstance(self.payload, list) else [self.payload])]
            for n in new:
                n.setdefault("id", f"{len(rows) + 1:08x}-0000-0000-0000-000000000000")
            rows.extend(new)
            return Result(new)
        if self.op == "update":
            for r in match:
                r.update(self.payload)
            return Result([dict(r) for r in match])
        if self.op == "delete":
            for r in match:
                rows.remove(r)
            return Result([])
        key = self.opts["key"]
        out = []
        for p in (self.payload if isinstance(self.payload, list) else [self.payload]):
            keys = key.split(",")
            existing = next((r for r in rows if all(r.get(k) == p.get(k) for k in keys)), None)
            if existing and self.opts["ignore"]:
                continue
            if existing:
                existing.update(p)
            else:
                rows.append({"id": f"{len(rows) + 1:08x}-0000-0000-0000-000000000000", **p} if self.name == "admin_notifications" else dict(p))
            out.append(dict(p))
        return Result(out)


class FakeDb:
    def __init__(self):
        self.tables, self.fail_insert = {}, None
        self.users = {}
        self.auth = SimpleNamespace(get_user=self._get_user)

    def _get_user(self, token):
        user = self.users.get(token)
        if not user:
            raise RuntimeError("bad token")
        return SimpleNamespace(user=user)

    def table(self, name):
        return Query(self, name)

    def rpc(self, *a, **k):
        raise RuntimeError("not used")


def order(i, **kw):
    base = {"id": f"a{i}", "user_id": f"0000000{i}-0000-0000-0000-000000000000", "request_id": f"req-{i:04d}", "status": "submitted", "hhc_order_id": str(1000 + i),
            "customer_name": f"Cust {i}", "customer_phone": f"0300000{i:04d}", "customer_city": "Lahore", "total_amount": 2000,
            "created_at": f"2026-12-{10 + i % 5:02d}T10:00:00+00:00", "fulfillment_status": "processing", "is_test": False,
            "items": [{"product_id": 186, "quantity": 1}]}
    base.update(kw)
    return base


class AdminBase(unittest.TestCase):
    def setUp(self):
        self.db = FakeDb()
        self.db.users = {
            "admin-token": SimpleNamespace(id="11111111-1111-1111-1111-111111111111", email="a@example.com"),
            "cust-token": SimpleNamespace(id="22222222-2222-2222-2222-222222222222", email="c@example.com"),
            "off-token": SimpleNamespace(id="33333333-3333-3333-3333-333333333333", email="o@example.com"),
        }
        self.db.tables["admin_users"] = [
            {"user_id": "11111111-1111-1111-1111-111111111111", "role": "owner", "disabled": False, "preferences": {}},
            {"user_id": "33333333-3333-3333-3333-333333333333", "role": "admin", "disabled": True, "preferences": {}},
        ]
        patches = [mock.patch.object(main, "supabase", self.db)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        main._rate_hits.clear()
        main.override_cache.invalidate()
        import admin
        admin._orders_cache.update(at=0.0, rows=[])
        self.client = TestClient(main.app)
        self.H = {"Authorization": "Bearer admin-token"}

    def get(self, path, **kw):
        return self.client.get(f"/api/admin{path}", headers=self.H, **kw)

    def post(self, path, body=None):
        return self.client.post(f"/api/admin{path}", headers=self.H, json=body or {})


class AuthTests(AdminBase):
    ROUTES = ["/me", "/dashboard", "/orders", "/orders/export", "/orders/a1", "/uncertain", "/cancellations", "/products",
              "/customers", "/reports", "/reports/export", "/notifications", "/settings"]

    def test_default_deny_without_token(self):
        for path in self.ROUTES:
            self.assertEqual(self.client.get(f"/api/admin{path}").status_code, 401, path)

    def test_customer_and_disabled_admin_get_403(self):
        for token in ("cust-token", "off-token"):
            for path in self.ROUTES:
                main._rate_hits.clear()  # the deny throttle is tested separately
                r = self.client.get(f"/api/admin{path}", headers={"Authorization": f"Bearer {token}"})
                self.assertEqual(r.status_code, 403, (token, path))

    def test_invalid_token_is_401(self):
        self.assertEqual(self.client.get("/api/admin/me", headers={"Authorization": "Bearer nope"}).status_code, 401)

    def test_admin_ok_and_no_store(self):
        r = self.get("/me")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["cache-control"], "no-store")

    def test_writes_also_denied_for_customer(self):
        h = {"Authorization": "Bearer cust-token"}
        for path, body in [("/products/5/override", {"hidden": True}), ("/products/bulk", {"ids": [1], "hidden": True, "confirm": True}),
                           ("/orders/a1/test-flag", {"is_test": True}), ("/settings", {"business": {"low_stock_threshold": 1}})]:
            self.assertEqual(self.client.post(f"/api/admin{path}", headers=h, json=body).status_code, 403, path)
        self.assertEqual(self.db.tables.get("product_overrides", []), [])

    def test_privilege_escalation_cannot_write_admin_users(self):
        # No admin endpoint touches admin_users membership; a customer cannot create one through the API.
        paths = {r.path for r in main.app.routes if hasattr(r, "path")} | {
            getattr(x, "path", "") for r in main.app.routes for x in getattr(getattr(r, "router", None), "routes", [])}
        self.assertFalse([p for p in paths if "admin_users" in p or "grant" in p])
        self.client.post("/api/admin/settings", headers={"Authorization": "Bearer cust-token"}, json={"business": {}})
        self.assertEqual(len(self.db.tables["admin_users"]), 2)

    def test_deny_rate_limit(self):
        h = {"Authorization": "Bearer cust-token"}
        codes = [self.client.get("/api/admin/me", headers=h).status_code for _ in range(22)]
        self.assertEqual(codes[0], 403)
        self.assertEqual(codes[-1], 429)

    def test_fails_closed_when_lookup_breaks(self):
        with mock.patch.object(self.db, "table", side_effect=RuntimeError("down")):
            self.assertEqual(self.client.get("/api/admin/me", headers=self.H).status_code, 503)

    def test_audit_failure_blocks_write(self):
        self.db.fail_insert = "admin_audit_logs"
        r = self.post("/products/5/override", {"hidden": True})
        self.assertEqual(r.status_code, 500)
        self.assertEqual(self.db.tables.get("product_overrides", []), [])


class PricingTests(AdminBase):
    def test_legacy_defaults_preserved(self):
        rows = {}
        self.assertEqual(pricing.selling_price({"id": 186, "salePrice": 100}, rows), 1450)
        self.assertEqual(pricing.selling_price({"id": 5, "salePrice": 500}, rows), 1500)
        self.assertEqual(pricing.selling_price({"id": 5}, rows), 999)
        for pid in (3771851, 3771885, 3771871, 3771721):
            self.assertTrue(pricing.is_hidden(pid, rows))
        self.assertEqual(pricing.effective(996, rows)["category"], "Electronics & Gadgets")

    def test_override_persists_and_wins(self):
        r = self.post("/products/5/override", {"custom_price": 1999, "custom_category": "Kitchen"})
        self.assertEqual(r.status_code, 200)
        main.override_cache.invalidate()
        self.assertEqual(main.calculate_product_price({"id": 5, "salePrice": 500}), 1999)
        self.assertEqual(pricing.effective(5, main.override_cache.load())["category"], "Kitchen")
        self.post("/products/5/reset")
        main.override_cache.invalidate()
        self.assertEqual(main.calculate_product_price({"id": 5, "salePrice": 500}), 1500)
        self.assertEqual([a["action"] for a in self.db.tables["admin_audit_logs"]], ["product.override", "product.reset"])

    def test_explicit_unhide_of_legacy_hidden(self):
        self.post("/products/3771851/override", {"hidden": False})
        main.override_cache.invalidate()
        self.assertFalse(pricing.is_hidden(3771851, main.override_cache.load()))

    def test_validation_and_bulk_requires_confirm(self):
        self.assertEqual(self.post("/products/5/override", {"custom_price": -5}).status_code, 422)
        self.assertEqual(self.post("/products/5/override", {}).status_code, 400)
        self.assertEqual(self.post("/products/bulk", {"ids": [1, 2], "hidden": True}).status_code, 400)
        self.assertEqual(self.post("/products/bulk", {"ids": [1, 2], "hidden": True, "confirm": True}).json()["count"], 2)
        main.override_cache.invalidate()
        self.assertTrue(pricing.is_hidden(2, main.override_cache.load()))

    def test_public_catalog_hides_and_exposes_authoritative_price_without_cost_when_stripped(self):
        self.post("/products/7/override", {"hidden": True})
        main.override_cache.invalidate()
        raw = [{"id": 7, "salePrice": 100}, {"id": 8, "salePrice": 200}, {"id": 3771851, "salePrice": 1}]
        out = main.apply_public_overrides(raw)
        self.assertEqual([p["id"] for p in out], [8])
        self.assertEqual(out[0]["bz"]["price"], 1200)
        with mock.patch.dict(os.environ, {"STRIP_SUPPLIER_COST": "true"}):
            stripped = main.apply_public_overrides(raw)
        self.assertNotIn("salePrice", stripped[0])
        self.assertEqual(stripped[0]["bz"]["price"], 1200)

    def test_pricing_falls_back_to_legacy_if_table_missing(self):
        with mock.patch.object(self.db, "table", side_effect=RuntimeError("no table")):
            main.override_cache.invalidate()
            rows = main.override_cache.load(force=True)
        self.assertEqual(rows, {})
        self.assertTrue(pricing.is_hidden(3771851, rows))


class SafetyTests(AdminBase):
    def test_overrides_unreadable_fails_closed_at_checkout(self):
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=1)], full_name="T", phone="0300", address="x", destination_city="Lahore")
        import asyncio
        statuses = []
        real_table = self.db.table

        def table(name):
            if name == "product_overrides":
                raise RuntimeError("connection reset")
            return real_table(name)
        with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1"}), \
                mock.patch.object(main.httpx, "AsyncClient", FakeHttp), \
                mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                mock.patch.object(main, "update_supabase_order_status", side_effect=lambda r, s, *a: statuses.append(s) or True), \
                mock.patch.object(main, "get_hhc_checkout_preview") as preview, mock.patch.object(self.db, "table", side_effect=table):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(main.create_order(req, None))
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(statuses, ["verification_failed"])
        preview.assert_not_called()

    def test_stale_cache_never_used_for_checkout(self):
        self.post("/products/9/override", {"hidden": True})
        main.override_cache.load(force=True)
        with mock.patch.object(self.db, "table", side_effect=RuntimeError("down")):
            with self.assertRaises(pricing.OverridesUnavailable):
                main.override_cache.load(strict=True)

    def test_missing_table_means_legacy_only(self):
        err = Exception("relation public.product_overrides does not exist (42P01)")
        with mock.patch.object(self.db, "table", side_effect=err):
            self.assertEqual(main.override_cache.load(strict=True), {})

    def test_search_and_status_filters_combine_with_explicit_and(self):
        from postgrest import SyncPostgrestClient
        import admin
        q = SyncPostgrestClient("http://localhost").from_("orders").select("*")
        q = admin.apply_order_filters(q, "ali", "pending", "submitted", "", "", False)
        params = dict(q.request.params.multi_items())
        self.assertNotIn("or", params)
        self.assertTrue(params["and"].startswith("(or(fulfillment_status.is.null"))
        self.assertIn("),or(customer_name.ilike.*ali*", params["and"])
        self.assertEqual(params["status"], "in.(submitted)")
        q2 = admin.apply_order_filters(SyncPostgrestClient("http://localhost").from_("orders").select("*"), "ali", "shipped", "", "", "", False)
        self.assertIn("or", dict(q2.request.params.multi_items()))


class FakeHttp:
    def __init__(self, *a, **k):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def get(self, *a, **k):
        resp = mock.Mock()
        resp.raise_for_status = lambda: None
        resp.json = lambda: {"data": [{"id": 9, "quantity": 5, "stockStatus": 1, "product_status": "publish", "salePrice": 500, "name": "Thing"}]}
        return resp


class CheckoutTests(AdminBase):
    def test_hidden_product_rejected_before_supplier_preview(self):
        self.post("/products/9/override", {"hidden": True})
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=1)], full_name="T", phone="0300", address="x", destination_city="Lahore")
        statuses = []
        with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1"}), \
                mock.patch.object(main.httpx, "AsyncClient", FakeHttp), \
                mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                mock.patch.object(main, "update_supabase_order_status", side_effect=lambda r, s, *a: statuses.append(s) or True), \
                mock.patch.object(main, "get_hhc_checkout_preview") as preview:
            with self.assertRaises(HTTPException) as ctx:
                import asyncio
                asyncio.run(main.create_order(req, None))
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertEqual(statuses, ["validation_failed"])
        preview.assert_not_called()

    def test_visible_product_priced_from_override_and_snapshot_saved(self):
        self.post("/products/9/override", {"custom_price": 2500})
        self.db.tables["orders"] = [{"id": "a1", "request_id": "req-12345678", "status": "pending", "hhc_order_id": None, "cost_snapshot": None}]
        req = main.OrderRequest(request_id="req-12345678", products=[main.OrderItem(product_id=9, quantity=2)], full_name="T", phone="0300", address="x", destination_city="Lahore")
        seen = {}

        async def preview(**k):
            return {"total": {"total": 1000}, "items": [{"total": {"total": 1000}}]}

        import asyncio
        with mock.patch.object(main, "HHC_API_KEY", "k"), mock.patch.dict(os.environ, {"HHC_BP_ID": "1", "HHC_LIVE_ORDERS_ENABLED": "false"}), \
                mock.patch.object(main.httpx, "AsyncClient", FakeHttp), \
                mock.patch.object(main, "register_supabase_order", return_value={"status": "new", "order": {"payload_hash": "h"}}), \
                mock.patch.object(main, "update_supabase_order_status", return_value=True), \
                mock.patch.object(main, "save_supabase_order_total", side_effect=lambda r, t: seen.setdefault("total", t) or True), \
                mock.patch.object(main, "get_hhc_checkout_preview", side_effect=preview):
            result = asyncio.run(main.create_order(req, None))
        self.assertEqual(result["subtotal"], 5000)
        self.assertEqual(seen["total"], 5250)
        snap = self.db.tables["orders"][0]
        self.assertEqual(snap["supplier_charge_total"], 1000)
        self.assertEqual(snap["cost_snapshot"]["items"][0]["supplier_unit_cost"], 500)
        self.assertEqual(snap["cost_snapshot"]["items"][0]["unit_price"], 2500)
        # Snapshot is write-once.
        main.save_cost_snapshot("req-12345678", [], 0, 0, {"required_amount": 1})
        self.assertEqual(self.db.tables["orders"][0]["supplier_charge_total"], 1000)


class CancellationTests(AdminBase):
    def setUp(self):
        super().setUp()
        self.db.tables["orders"] = [order(1, cancellation_status="requested", cancellation_reason="changed mind",
                                          cancellation_requested_at="2026-12-11T09:00:00+00:00")]

    def test_reject_needs_note_and_is_atomic(self):
        self.assertEqual(self.post("/cancellations/a1/reject", {"note": "x"}).status_code, 422)
        self.assertEqual(self.post("/cancellations/a1/reject", {"note": "Already dispatched"}).status_code, 200)
        o = self.db.tables["orders"][0]
        self.assertEqual((o["cancellation_status"], o["cancellation_admin_note"]), ("rejected", "Already dispatched"))
        self.assertEqual(self.post("/cancellations/a1/reject", {"note": "again please"}).status_code, 409)

    def test_not_marked_cancelled_without_supplier_confirmation(self):
        self.post("/cancellations/a1/note", {"note": "Called HHC"})
        o = self.db.tables["orders"][0]
        self.assertEqual(o["fulfillment_status"], "processing")
        self.assertEqual(o["cancellation_status"], "requested")

    def test_conflict_when_supplier_already_cancelled(self):
        self.db.tables["orders"][0]["fulfillment_status"] = "cancelled"
        self.assertEqual(self.post("/cancellations/a1/reject", {"note": "too late"}).status_code, 409)

    def test_list_pending(self):
        data = self.get("/cancellations").json()
        self.assertEqual(len(data["orders"]), 1)
        self.assertIn("manual", data["note"])

    def test_refresh_completes_request_only_from_supplier_status(self):
        async def fake_sync(orders):
            self.db.tables["orders"][0].update(fulfillment_status="cancelled", cancellation_status="completed")
            return 1
        with mock.patch.object(main, "sync_orders", fake_sync):
            r = self.post("/orders/a1/refresh")
        self.assertEqual(r.json()["refreshed"], True)
        self.assertEqual(self.db.tables["orders"][0]["cancellation_status"], "completed")


class ReconcileTests(AdminBase):
    def setUp(self):
        super().setUp()
        self.db.tables["orders"] = [order(1, status="submission_unknown", hhc_order_id=None, customer_phone="03001234567", total_amount=2000),
                                    order(2, hhc_order_id="555")]

    def run_reconcile(self, body, hhc_row):
        async def fake_fetch(ids, max_pages=5):
            return {int(i): hhc_row for i in ids if hhc_row}
        with mock.patch.object(main, "fetch_hhc_orders_by_id", fake_fetch), mock.patch.object(main, "sync_orders", mock.AsyncMock()):
            return self.post("/orders/a1/reconcile", body)

    GOOD = {"consignee_phone": "+92 300 1234567", "sellPrice": 2000}

    def test_requires_explicit_confirmation(self):
        r = self.run_reconcile({"hhc_order_id": "777", "confirm": True, "confirm_request_id": "wrong"}, self.GOOD)
        self.assertEqual(r.status_code, 400)
        self.assertIsNone(self.db.tables["orders"][0]["hhc_order_id"])

    def test_rejects_duplicate_unverified_and_mismatched(self):
        body = {"hhc_order_id": "555", "confirm": True, "confirm_request_id": "req-0001"}
        self.assertEqual(self.run_reconcile(body, self.GOOD).status_code, 409)  # already linked elsewhere
        body["hhc_order_id"] = "777"
        self.assertEqual(self.run_reconcile(body, None).status_code, 409)  # not found at supplier
        self.assertEqual(self.run_reconcile(body, {**self.GOOD, "sellPrice": 1}).status_code, 409)
        self.assertEqual(self.run_reconcile(body, {**self.GOOD, "consignee_phone": "0311"}).status_code, 409)
        self.assertEqual(self.run_reconcile({**body, "hhc_order_id": "abc"}, self.GOOD).status_code, 400)
        self.assertIsNone(self.db.tables["orders"][0]["hhc_order_id"])

    def test_verified_link_audited(self):
        r = self.run_reconcile({"hhc_order_id": "777", "confirm": True, "confirm_request_id": "req-0001"}, self.GOOD)
        self.assertEqual(r.status_code, 200)
        o = self.db.tables["orders"][0]
        self.assertEqual((o["hhc_order_id"], o["status"]), ("777", "submitted"))
        self.assertEqual(self.db.tables["admin_audit_logs"][-1]["action"], "order.reconcile")

    def test_uncertain_queue_lists_only_uncertain(self):
        self.assertEqual([o["id"] for o in self.get("/uncertain").json()["orders"]], ["a1"])

    def test_no_endpoint_submits_to_supplier(self):
        import inspect, admin
        src = inspect.getsource(admin)
        self.assertNotIn("process_live_hhc_order", src)
        self.assertNotIn("submit_hhc_order", src)
        self.assertNotIn("client.post", src)


class NotificationTests(AdminBase):
    def test_dedupe_and_read_state(self):
        self.db.tables["admin_settings"] = [{"key": "notifications_since", "value": {"v": "2026-12-01T00:00:00+00:00"}}]
        self.db.tables["orders"] = [order(1), order(2, status="submission_unknown", hhc_order_id=None),
                                    order(3, cancellation_status="requested", cancellation_requested_at="2026-12-11T09:00:00+00:00")]
        first = self.get("/notifications").json()
        kinds = sorted(n["kind"] for n in first["notifications"])
        self.assertEqual(kinds, ["cancellation_request", "new_order", "new_order", "uncertain_submission"])
        import admin
        admin._scan["at"] = 0
        again = self.get("/notifications").json()
        self.assertEqual(len(again["notifications"]), len(first["notifications"]))
        self.assertEqual(again["unread"], 4)
        self.post("/notifications/read", {"ids": [first["notifications"][0]["id"]]})
        admin._scan["at"] = 0
        self.assertEqual(self.get("/notifications").json()["unread"], 3)
        self.post("/notifications/read", {"all": True})
        self.assertEqual(self.get("/notifications").json()["unread"], 0)

    def test_old_orders_before_baseline_not_announced(self):
        self.db.tables["admin_settings"] = [{"key": "notifications_since", "value": {"v": "2026-12-20T00:00:00+00:00"}}]
        self.db.tables["orders"] = [order(1)]
        import admin
        admin._scan["at"] = 0
        self.assertEqual(self.get("/notifications").json()["notifications"], [])


class MetricTests(AdminBase):
    def orders(self):
        return [
            order(1, fulfillment_status="delivered", total_amount=3000, supplier_charge_total=2000),
            order(2, fulfillment_status="processing", total_amount=1500),
            order(3, fulfillment_status="cancelled", total_amount=900, supplier_charge_total=500),
            order(4, is_test=True, total_amount=99999),
            order(5, status="validated_test", hhc_order_id=None, total_amount=88888),
            order(6, status="submission_unknown", hhc_order_id=None, total_amount=777),
            order(7, fulfillment_status="delivered", total_amount=2000, supplier_charge_total=1200, cod_settled_amount=1900),
        ]

    def test_summary_excludes_test_and_unknown_and_never_invents(self):
        s = al.summarize(self.orders())
        self.assertEqual(s["orders"], 4)
        self.assertEqual(s["submitted_value"], 7400)
        self.assertEqual(s["delivered_value"], 5000)
        self.assertEqual(s["cancelled_value"], 900)
        self.assertEqual(s["active_value"], 1500)
        self.assertEqual(s["estimated_profit"], 1000 + 800)  # cancelled excluded, unknown cost excluded
        self.assertEqual(s["profit_unknown_orders"], 1)
        self.assertEqual(s["settled_cod"], 1900)
        self.assertEqual(s["settled_profit"], 700)

    def test_dashboard_and_report_endpoints(self):
        self.db.tables["orders"] = self.orders()
        d = self.get("/dashboard?range=weekly").json()
        self.assertEqual(d["summary"]["orders"], 4)
        self.assertEqual(d["uncertain_submissions"], 1)
        self.assertEqual(len(d["chart"]), 12)
        self.assertTrue(all(not o["is_test"] for o in d["recent_orders"]))
        r = self.get("/reports?date_from=2026-12-01&date_to=2026-12-31&group=month").json()
        self.assertEqual(r["summary"]["orders"], 4)
        self.assertEqual(self.get("/reports?date_from=2024-01-01&date_to=2026-12-31").status_code, 400)
        self.assertEqual(self.get("/dashboard?range=bad").status_code, 400)

    def test_orders_list_excludes_test_and_paginates(self):
        self.db.tables["orders"] = self.orders()
        data = self.get("/orders?page_size=10").json()
        ids = {o["id"] for o in data["orders"]}
        self.assertNotIn("a4", ids)
        self.assertNotIn("a5", ids)
        self.assertEqual(data["total"], 5)

    def test_csv_export_escapes_and_audits(self):
        self.db.tables["orders"] = [order(1, customer_name='=HYPERLINK("http://x")', customer_phone="+92300")]
        r = self.get("/orders/export")
        self.assertEqual(r.status_code, 200)
        self.assertIn("'=HYPERLINK", r.text)
        self.assertNotIn(',"=HYPERLINK', r.text)
        self.assertEqual(self.db.tables["admin_audit_logs"][-1]["action"], "orders.export")

    def test_search_sanitizer(self):
        f = al.search_filter("a,b).or(id.eq.1")
        self.assertNotIn(")", f.replace("ilike.*", "").split(",")[0])
        self.assertNotIn("(", f)
        self.assertEqual(al.sanitize_search("*;drop"), "drop")

    def test_customers_aggregate_without_secrets(self):
        self.db.tables["orders"] = self.orders()
        data = self.get("/customers").json()
        self.assertEqual(data["total"], 4)
        blob = str(data)
        self.assertNotIn("password", blob.lower())
        key = data["customers"][0]["key"]
        self.assertEqual(self.get(f"/customers/{key}").status_code, 200)
        self.assertEqual(self.get("/customers/../x").status_code, 404)

    def test_test_flag_changes_metrics(self):
        self.db.tables["orders"] = self.orders()
        self.post("/orders/a2/test-flag", {"is_test": True})
        self.assertEqual(self.get("/dashboard").json()["summary"]["orders"], 3)

    def test_cod_settlement_requires_confirm_and_delivered(self):
        self.db.tables["orders"] = self.orders()
        self.assertEqual(self.post("/orders/a1/cod-settlement", {"amount": 2500}).status_code, 400)
        self.assertEqual(self.post("/orders/a2/cod-settlement", {"amount": 1000, "confirm": True}).status_code, 409)
        self.assertEqual(self.post("/orders/a1/cod-settlement", {"amount": 9999, "confirm": True}).status_code, 400)
        self.assertEqual(self.post("/orders/a1/cod-settlement", {"amount": 2800, "confirm": True}).status_code, 200)


class SettingsTests(AdminBase):
    def test_no_secrets_and_no_live_toggle(self):
        data = self.get("/settings").json()
        blob = str(data).lower()
        for secret in ("service_role", "app-key", "hhc_api_key", "sk_"):
            self.assertNotIn(secret, blob)
        self.assertEqual(self.post("/settings", {"business": {"HHC_LIVE_ORDERS_ENABLED": True}}).status_code, 400)
        self.assertEqual(self.post("/settings", {"business": {"low_stock_threshold": 3}}).status_code, 200)
        self.assertEqual(self.get("/settings").json()["business"]["low_stock_threshold"], 3)


if __name__ == "__main__":
    unittest.main()
