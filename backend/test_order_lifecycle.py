"""Mocked-only tests: no network, no real HHC orders, no Supabase. Run: venv/bin/python -m unittest -v"""
import asyncio
import os
import unittest
from types import SimpleNamespace
from unittest import mock

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test")
os.environ.setdefault("SUPABASE_KEY", "test")

import httpx
import order_lifecycle as lc
import main
from fastapi import HTTPException
from fastapi.testclient import TestClient

ORDER_FIELDS = {"shipmentStatus": 1, "order_status_name": "Pending", "consignee_phone": "0300"}


class ParseTests(unittest.TestCase):
    def test_top_level(self):
        self.assertEqual(lc.extract_hhc_order_id({"id": 42}), "42")

    def test_nested_shapes(self):
        for body in (
            {"success": True, "data": {"id": 7, **ORDER_FIELDS}},
            {"status": True, "message": "ok", "order": {"id": "7", **ORDER_FIELDS}},
            {"data": {"order": {"id": 7, **ORDER_FIELDS}}},
            {"data": [{"id": 7, **ORDER_FIELDS}]},
        ):
            self.assertEqual(lc.extract_hhc_order_id(body), "7", body)

    def test_ambiguous_or_invalid(self):
        for body in (
            {"success": True, "data": {"id": 7}},                      # nested id without order fields
            {"data": {"products": [{"id": 9, **ORDER_FIELDS}]}},        # product list is not a container
            {"data": [{"id": 1, **ORDER_FIELDS}, {"id": 2, **ORDER_FIELDS}]},
            {"message": "created"}, [], "text", None, {"id": True}, {"id": -3}, {"id": 0},
        ):
            with self.assertRaises(lc.HhcResponseError, msg=body):
                lc.extract_hhc_order_id(body)

    def test_conflicting_ids(self):
        with self.assertRaises(lc.HhcResponseError):
            lc.extract_hhc_order_id({"id": 1, "data": {"id": 2, **ORDER_FIELDS}})

    def test_explicit_rejection(self):
        with self.assertRaises(lc.HhcResponseError) as cm:
            lc.extract_hhc_order_id({"success": False, "id": 5})
        self.assertTrue(cm.exception.rejected)

    def test_shape_has_no_values(self):
        shape = lc.shape_of({"data": {"consignee_phone": "0300123", "id": 5}})
        self.assertNotIn("0300123", str(shape))


class StatusTests(unittest.TestCase):
    def test_verified_names(self):
        row = lambda o, s: {"order_status_name": o, "shipment_status_name": s}
        self.assertEqual(lc.normalize_status(row("Cancelled", "Cancelled")), "cancelled")
        for s in ("Delivered", "Delivered (Terminal Status)", "Shipment - Delivered"):
            self.assertEqual(lc.normalize_status(row("Delivered", s)), "delivered")

    def test_other_names_are_keyword_mapped(self):
        self.assertEqual(lc.normalize_status({"shipment_status_name": "Out For Delivery"}), "out_for_delivery")
        self.assertEqual(lc.normalize_status({"shipment_status_name": "In Transit"}), "shipped")
        self.assertEqual(lc.normalize_status({"shipment_status_name": "Returned to shipper"}), "returned")
        self.assertEqual(lc.normalize_status({"order_status_name": "Pending"}), "processing")

    def test_terminal_status_is_sticky(self):
        upd, _, _ = lc.sync_changes({"fulfillment_status": "cancelled"}, {"order_status_name": "Pending"})
        self.assertEqual(upd["fulfillment_status"], "cancelled")
        upd, _, _ = lc.sync_changes({"fulfillment_status": "delivered"}, {"order_status_name": "Returned"})
        self.assertEqual(upd["fulfillment_status"], "returned")

    def test_tracking_never_fabricated(self):
        upd, _, ships = lc.sync_changes({}, {"order_status_name": "Pending", "tracking_no": "", "courier_name": ""})
        self.assertIsNone(upd["courier_name"]); self.assertEqual(ships, [])
        upd, _, ships = lc.sync_changes({}, {"order_status_name": "Shipped", "tracking_no": "PX1", "courier_name": "Postex"})
        self.assertEqual(ships[0]["tracking_number"], "PX1")
        self.assertNotIn("tracking_url", ships[0])

    def test_backoff_bounded(self):
        self.assertEqual(lc.next_sync_delay_seconds(0, True), 900)
        self.assertEqual(lc.next_sync_delay_seconds(30, False), 6 * 3600)

    def test_cancel_eligibility(self):
        self.assertEqual(lc.cancel_eligibility({"status": "pending"})[:2], (True, "local"))
        self.assertEqual(lc.cancel_eligibility({"status": "submitted", "hhc_order_id": "1"})[:2], (True, "request"))
        self.assertFalse(lc.cancel_eligibility({"status": "submitted", "hhc_order_id": "1", "fulfillment_status": "shipped"})[0])
        self.assertFalse(lc.cancel_eligibility({"status": "submitted", "hhc_order_id": "1", "fulfillment_status": "delivered"})[0])
        self.assertFalse(lc.cancel_eligibility({"status": "submitted", "hhc_order_id": "1", "cancellation_status": "requested"})[0])
        self.assertFalse(lc.cancel_eligibility({"status": "submission_unknown"})[0])


class SubmissionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.calls = {"submit": 0, "saved": [], "unknown": 0}
        self.patches = [
            mock.patch.object(main, "is_hhc_live_submission_enabled", lambda: True),
            mock.patch.object(main, "mark_supabase_submission_unknown", self._unknown),
            mock.patch.object(main, "save_supabase_hhc_order_id", self._save),
        ]
        for p in self.patches: p.start()
        self.save_ok = True

    def tearDown(self):
        for p in self.patches: p.stop()

    def _unknown(self, *_): self.calls["unknown"] += 1; return True
    def _save(self, rid, h, oid): self.calls["saved"].append(oid); return self.save_ok

    def _submit(self, result):
        async def fake(_payload):
            self.calls["submit"] += 1
            if isinstance(result, Exception): raise result
            return result
        return mock.patch.object(main, "execute_hhc_submission", fake)

    async def run_one(self):
        return await main.execute_hhc_submission_with_tracking({}, "req-12345678", "hash")

    async def test_nested_success_saves_supplier_id(self):
        with self._submit({"success": True, "data": {"id": 321, **ORDER_FIELDS}}):
            out = await self.run_one()
        self.assertEqual(out, {"success": True, "hhc_order_id": "321"})
        self.assertEqual(self.calls["saved"], ["321"]); self.assertEqual(self.calls["unknown"], 0)

    async def test_failures_are_uncertain_and_never_retried(self):
        cases = [{"message": "created"}, ValueError("invalid json"), httpx.ReadTimeout("slow"),
                 httpx.ConnectError("down"), {"success": False}]
        for case in cases:
            self.calls.update(submit=0, unknown=0, saved=[])
            with self._submit(case):
                with self.assertRaises(HTTPException) as cm:
                    await self.run_one()
            self.assertEqual(cm.exception.status_code, 503, case)
            self.assertEqual(self.calls["submit"], 1, "must not resubmit")
            self.assertEqual(self.calls["unknown"], 1); self.assertEqual(self.calls["saved"], [])

    async def test_confirmation_save_failure_is_safe(self):
        self.save_ok = False
        with self._submit({"id": 55}):
            with self.assertRaises(HTTPException) as cm:
                await self.run_one()
        self.assertEqual(cm.exception.status_code, 503)
        self.assertIn("do not place it again", cm.exception.detail.lower().replace("please ", ""))
        self.assertEqual(self.calls["unknown"], 1)

    async def test_concurrent_submissions_claim_once(self):
        claimed = {"n": 0}
        def claim(*_):
            claimed["n"] += 1
            return claimed["n"] == 1   # atomic claim: only the first caller wins
        with mock.patch.object(main, "prepare_hhc_order_submission", claim), self._submit({"id": 9}):
            results = await asyncio.gather(
                *[main.process_live_hhc_order({}, "req-12345678", "h") for _ in range(5)], return_exceptions=True)
        self.assertEqual(self.calls["submit"], 1)
        self.assertEqual(sum(isinstance(r, HTTPException) and r.status_code == 409 for r in results), 4)


class FakeQuery:
    def __init__(self, db, table): self.db, self.table, self.op, self.payload = db, table, None, None
    def select(self, *_): self.op = "select"; return self
    def update(self, p): self.op, self.payload = "update", p; return self
    def insert(self, p): self.op, self.payload = "insert", p; return self
    def delete(self): self.op = "delete"; return self
    def eq(self, *_): return self
    def is_(self, *_): return self
    def execute(self):
        self.db.log.append((self.table, self.op, self.payload))
        data = [{"id": 1}] if self.op == "update" and self.db.update_hits else []
        return SimpleNamespace(data=data)


class FakeDb:
    def __init__(self): self.log, self.update_hits = [], True
    def table(self, name): return FakeQuery(self, name)


class EndpointTests(unittest.TestCase):
    def setUp(self):
        main._rate_hits.clear()
        self.db = FakeDb()
        self.order = {"id": "o1", "user_id": "u1", "status": "submitted", "hhc_order_id": "1001", "fulfillment_status": "processing"}
        self.owner = SimpleNamespace(id="u1", email="x@example.com")
        self.patches = [
            mock.patch.object(main, "supabase", self.db),
            mock.patch.object(main, "get_order_customer", lambda auth: self.owner if auth else None),
            mock.patch.object(main, "load_owned_order", lambda oid, uid: self.order if uid == "u1" and oid == "o1" else None),
            mock.patch.dict(os.environ, {"ORDER_CANCEL_REQUESTS_ENABLED": "true", "ORDER_SYNC_ENABLED": "true"}),
        ]
        for p in self.patches: p.start()
        self.client = TestClient(main.app)
        self.h = {"Authorization": "Bearer t"}

    def tearDown(self):
        for p in self.patches: p.stop()

    def cancel(self, oid="o1", headers=None, reason="Ordered by mistake"):
        return self.client.post(f"/api/orders/{oid}/cancel-request", json={"reason": reason}, headers=self.h if headers is None else headers)

    def test_unauthenticated(self):
        self.assertEqual(self.cancel(headers={}).status_code, 401)
        self.assertEqual(self.client.post("/api/orders/o1/refresh").status_code, 401)

    def test_other_customers_order_is_404(self):
        self.owner = SimpleNamespace(id="u2", email="y@example.com")
        self.assertEqual(self.cancel().status_code, 404)

    def test_flag_off(self):
        with mock.patch.dict(os.environ, {"ORDER_CANCEL_REQUESTS_ENABLED": "false"}):
            self.assertEqual(self.cancel().status_code, 503)

    def test_request_is_recorded_not_marked_cancelled(self):
        r = self.cancel()
        self.assertEqual(r.json(), {"success": True, "mode": "requested"})
        update = next(p for t, op, p in self.db.log if t == "orders" and op == "update")
        self.assertEqual(update["cancellation_status"], "requested")
        self.assertNotIn("fulfillment_status", update); self.assertNotIn("status", update)

    def test_duplicate_request_blocked(self):
        self.db.update_hits = False
        self.assertEqual(self.cancel().status_code, 409)

    def test_not_allowed_after_dispatch(self):
        self.order["fulfillment_status"] = "shipped"
        self.assertEqual(self.cancel().status_code, 409)

    def test_reason_required(self):
        self.assertEqual(self.cancel(reason="x").status_code, 422)

    def test_cancel_rate_limit(self):
        codes = [self.cancel().status_code for _ in range(6)]
        self.assertEqual(codes[-1], 429)

    def test_refresh_updates_status_and_tracking(self):
        row = {"id": 1001, "order_status_name": "Shipped", "shipment_status_name": "In Transit", "courier_name": "Postex", "tracking_no": "PX9", "latest_shipment_history": "Picked up"}
        async def fake(wanted, max_pages=5): return {1001: row}
        with mock.patch.object(main, "fetch_hhc_orders_by_id", fake):
            r = self.client.post("/api/orders/o1/refresh", headers=self.h)
        self.assertEqual(r.json()["refreshed"], True)
        upd = next(p for t, op, p in self.db.log if t == "orders" and op == "update")
        self.assertEqual((upd["fulfillment_status"], upd["tracking_number"], upd["courier_name"]), ("shipped", "PX9", "Postex"))
        self.assertTrue(any(t == "order_shipments" and op == "insert" for t, op, _ in self.db.log))

    def test_refresh_reflects_dashboard_cancellation_and_completes_request(self):
        self.order["cancellation_status"] = "requested"
        row = {"id": 1001, "order_status_name": "Cancelled", "shipment_status_name": "Cancelled"}
        async def fake(wanted, max_pages=5): return {1001: row}
        with mock.patch.object(main, "fetch_hhc_orders_by_id", fake):
            self.client.post("/api/orders/o1/refresh", headers=self.h)
        upd = next(p for t, op, p in self.db.log if t == "orders" and op == "update")
        self.assertEqual((upd["fulfillment_status"], upd["cancellation_status"]), ("cancelled", "completed"))

    def test_refresh_supplier_failure_is_502_and_rate_limited(self):
        async def boom(wanted, max_pages=5): raise httpx.ConnectTimeout("t")
        with mock.patch.object(main, "fetch_hhc_orders_by_id", boom):
            self.assertEqual(self.client.post("/api/orders/o1/refresh", headers=self.h).status_code, 502)
        self.assertEqual([self.client.post("/api/orders/o1/refresh", headers=self.h).status_code for _ in range(6)][-1], 429)

    def test_refresh_cooldown(self):
        from datetime import datetime, timezone
        self.order["last_synced_at"] = datetime.now(timezone.utc).isoformat()
        self.assertEqual(self.client.post("/api/orders/o1/refresh", headers=self.h).json()["reason"], "recently_updated")

    def test_sync_job_skips_without_lease(self):
        class Rpc:
            def __init__(s, data): s.data = data
            def execute(s): return s
        class Db(FakeDb):
            def rpc(s, name, args): return Rpc(False)
        with mock.patch.object(main, "supabase", Db()):
            self.assertEqual(asyncio.run(main.run_sync_job()), 0)


if __name__ == "__main__":
    unittest.main()
