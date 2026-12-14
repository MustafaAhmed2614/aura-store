"""Admin API. Every route depends on `require_admin`, which re-validates the bearer token with
Supabase Auth and looks the user up in `admin_users` (service role, RLS deny-all) on EVERY request.
Nothing here trusts frontend state, user metadata or an email address. Default deny.

Supplier safety: the only HHC calls are read-only GETs (product list, order list). No endpoint
creates, resubmits or cancels a supplier order, and none can flip the live-order flags.
"""
import asyncio
import json
import logging
import os
import re
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field

import admin_logic as al
import pricing

logger = logging.getLogger("bazaar.admin")
router = APIRouter(prefix="/api/admin", tags=["admin"])

ORDER_ID_RE = re.compile(r"^[0-9a-fA-F-]{1,40}$")
PAGE_SIZES = (10, 25, 50)
MAX_ROWS = 20000
EXPORT_LIMIT = 5000
HHC_PRODUCTS_URL = "https://api.hhcdropshipping.com/api/dropshipper/open/products"
SUBMISSION_FILTERS = {
    "submitted": ["submitted"],
    "uncertain": ["submission_unknown", "submitting"],
    "pending": ["pending"],
    "failed": ["validation_failed", "verification_failed"],
    "cancelled": ["cancelled"],
}
FULFILLMENT_FILTERS = {
    "processing": ["confirmed", "processing"], "shipped": ["shipped", "out_for_delivery"],
    "delivered": ["delivered"], "cancelled": ["cancelled"], "returned": ["returned"],
}
SETTING_RULES = {
    "low_stock_threshold": ("int", 0, 1000, 5),
    "support_note": ("str", 0, 500, ""),
    # Promotion profit guard (see pricing.PromoSet): minimum PKR profit per unit and fee % of the sale price.
    "promo_min_profit": ("num", 0, 1_000_000, pricing.DEFAULT_MIN_PROFIT),
    "promo_fee_percent": ("num", 0, 50, pricing.DEFAULT_FEE_PERCENT),
    # Smart Pricing (see admin_smart.py / market_logic.py). Fees, shipping and profit floors default to None = NOT configured:
    # the engine flags that instead of assuming zero.
    "sp_strategy": ("enum", None, ("competitive", "match", "premium"), "competitive"),
    "sp_offset_percent": ("num", 0, 50, 3),
    "sp_offset_amount": ("num", 0, 100000, 0),
    "sp_min_profit": ("num", 0, 1_000_000, None),
    "sp_min_margin_percent": ("num", 0, 90, None),
    "sp_fee_percent": ("num", 0, 50, None),
    "sp_shipping_cost": ("num", 0, 100000, None),
    "sp_max_change_percent": ("num", 1, 100, 20),
    "sp_tolerance_percent": ("num", 0, 50, 5),
    "sp_min_matches": ("int", 1, 20, 3),
    "sp_min_confidence": ("num", 0.5, 1, 0.75),
    "sp_cache_ttl_hours": ("int", 1, 720, 72),
    "sp_batch_size": ("int", 1, 100, 25),
    "sp_daily_request_limit": ("int", 0, 100000, 200),
    "sp_daily_spend_limit_usd": ("num", 0, 10000, 0.5),
    "sp_daily_credit_limit": ("num", 0, 1000000, 100),
    "sp_manual_max_age_days": ("num", 1, 365, 14),
    "sp_auto_enabled": ("bool", None, None, False),
    "sp_auto_min_confidence": ("num", 0.8, 1, 0.9),
    "sp_kill_switch": ("bool", None, None, False),
}


def _m():
    import main  # late import: main.py includes this router
    return main


def _sb():
    return _m().supabase


# ------------------------------------------------------------------ authorization
@dataclass
class Admin:
    id: str
    email: str | None
    role: str
    ip: str
    preferences: dict


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return (forwarded or (request.client.host if request.client else "unknown"))[:64]


def require_admin(request: Request, authorization: str | None = Header(default=None)) -> Admin:
    m = _m()
    ip = client_ip(request)
    if m.rate_limited(f"admin-ip:{ip}", 300, 60):
        raise HTTPException(status_code=429, detail="Too many requests.")
    user = m.get_order_customer(authorization)  # 401 on a malformed/invalid token
    if user is None:
        raise HTTPException(status_code=401, detail="Sign in required.")
    try:
        rows = (
            m.supabase.table("admin_users").select("user_id,role,disabled,preferences")
            .eq("user_id", str(user.id)).limit(1).execute().data
        )
    except Exception as error:
        logger.error("admin lookup failed err=%s", type(error).__name__)
        raise HTTPException(status_code=503, detail="Admin service unavailable.")  # fail closed
    if not rows or rows[0].get("disabled") or rows[0].get("role") not in ("owner", "admin"):
        if m.rate_limited(f"admin-deny:{ip}", 20, 300):
            raise HTTPException(status_code=429, detail="Too many requests.")
        raise HTTPException(status_code=403, detail="Not authorized.")
    if m.rate_limited(f"admin:{user.id}", 240, 60):
        raise HTTPException(status_code=429, detail="Too many requests.")
    return Admin(id=str(user.id), email=getattr(user, "email", None), role=rows[0]["role"], ip=ip, preferences=rows[0].get("preferences") or {})


def write_limit(admin: Admin, per_minute=40):
    if _m().rate_limited(f"admin-write:{admin.id}", per_minute, 60):
        raise HTTPException(status_code=429, detail="Too many changes. Slow down.")


def audit(admin: Admin, action, target_type=None, target_id=None, details=None):
    """Mandatory for writes and exports: if the audit row cannot be stored, the action is refused."""
    _orders_cache["at"] = 0.0  # every audited action may change orders: drop the short read cache
    try:
        _sb().table("admin_audit_logs").insert({
            "admin_id": admin.id, "action": action, "target_type": target_type,
            "target_id": str(target_id) if target_id is not None else None,
            "details": details or {}, "ip": admin.ip,
        }).execute()
    except Exception as error:
        logger.error("audit insert failed action=%s err=%s", action, type(error).__name__)
        raise HTTPException(status_code=500, detail="Audit log unavailable. Nothing was changed.")


def check_order_id(order_id: str):
    if not ORDER_ID_RE.match(order_id):
        raise HTTPException(status_code=404, detail="Order not found.")


def get_order(order_id: str):
    check_order_id(order_id)
    rows = _sb().table("orders").select("*").eq("id", order_id).limit(1).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Order not found.")
    return rows[0]


def add_history(order, to_status, note, from_status=None):
    _m().add_status_history(order["id"], "admin", from_status if from_status is not None else order.get("fulfillment_status"), to_status, note=note)


def shape_order(o, names=None):
    names = names or {}
    snap = o.get("cost_snapshot") or {}
    snap_items = {int(i["product_id"]): i for i in snap.get("items", []) if isinstance(i, dict) and "product_id" in i}
    items = []
    for it in o.get("items") or []:
        pid = it.get("product_id")
        s = snap_items.get(int(pid)) if str(pid).isdigit() else None
        items.append({
            "product_id": pid, "quantity": it.get("quantity"),
            "name": ((s or {}).get("name") or names.get(int(pid))) if str(pid).isdigit() else None,
            "unit_price": (s or {}).get("unit_price"),
        })
    profit = None
    if al.has_cost(o):
        profit = round(al.num(o["total_amount"]) - al.num(o["supplier_charge_total"]), 2)
    return {
        "id": o.get("id"), "request_id": o.get("request_id"), "hhc_order_id": o.get("hhc_order_id"),
        "created_at": o.get("created_at"), "customer_name": o.get("customer_name"),
        "customer_phone": o.get("customer_phone"), "email": o.get("email"),
        "address": o.get("customer_address") or o.get("address"),
        "city": o.get("customer_city") or o.get("city"), "guest": not o.get("user_id"),
        "items": items, "total_amount": o.get("total_amount"), "payment_method": o.get("payment_method"),
        "submission_status": o.get("status"), "fulfillment_status": o.get("fulfillment_status"),
        "group": al.group_of(o), "supplier_status_text": o.get("supplier_status_text"),
        "shipment_status_text": o.get("supplier_shipment_status_text"),
        "courier_name": o.get("courier_name"), "tracking_number": o.get("tracking_number"),
        "last_synced_at": o.get("last_synced_at"), "cancellation_status": o.get("cancellation_status"),
        "cancellation_reason": o.get("cancellation_reason"),
        "cancellation_requested_at": o.get("cancellation_requested_at"),
        "cancellation_admin_note": o.get("cancellation_admin_note"),
        "is_test": bool(o.get("is_test")), "supplier_charge_total": o.get("supplier_charge_total"),
        "estimated_profit": profit, "cod_settled_amount": o.get("cod_settled_amount"),
        "cod_settled_at": o.get("cod_settled_at"),
    }


_orders_cache = {"at": 0.0, "rows": []}


def fetch_orders(cols, since=None, until=None, limit=MAX_ROWS):
    """Paged read. The unfiltered business set is cached 15 s so concurrent dashboards share one copy."""
    shared = cols == BUSINESS_COLS and since is None and until is None
    if shared and time.monotonic() - _orders_cache["at"] < 15 and _orders_cache["rows"]:
        return _orders_cache["rows"]
    rows = _fetch_orders(cols, since, until, limit)
    if shared:
        _orders_cache.update(at=time.monotonic(), rows=rows)
    return rows


def _fetch_orders(cols, since, until, limit):
    rows, start = [], 0
    while start < limit:
        q = _sb().table("orders").select(cols).order("created_at", desc=False).order("id").range(start, start + 999)
        if since:
            q = q.gte("created_at", since)
        if until:
            q = q.lt("created_at", until)
        data = q.execute().data or []
        rows.extend(data)
        if len(data) < 1000:
            break
        start += 1000
    return rows


BUSINESS_COLS = (
    "id,user_id,email,request_id,status,customer_name,customer_phone,customer_city,city,total_amount,"
    "hhc_order_id,created_at,fulfillment_status,cancellation_status,cancellation_requested_at,"
    "is_test,supplier_charge_total,cod_settled_amount,courier_name,tracking_number"
)


@router.get("/me")
def me(admin: Admin = Depends(require_admin)):
    return {"id": admin.id, "role": admin.role, "email": admin.email, "preferences": admin.preferences}


# ------------------------------------------------------------------ dashboard
def period_starts(group, count, today):
    out = []
    for i in range(count - 1, -1, -1):
        if group == "month":
            y, mth = today.year, today.month - i
            while mth < 1:
                mth += 12
                y -= 1
            out.append(today.replace(year=y, month=mth, day=1))
        elif group == "week":
            out.append(today - timedelta(days=today.weekday()) - timedelta(weeks=i))
        else:
            out.append(today - timedelta(days=i))
    return [d.isoformat() for d in out]


@router.get("/dashboard")
def dashboard(range: str = "daily", admin: Admin = Depends(require_admin)):
    group = {"daily": "day", "weekly": "week", "monthly": "month"}.get(range)
    if not group:
        raise HTTPException(status_code=400, detail="Invalid range.")
    rows = fetch_orders(BUSINESS_COLS)
    business = [o for o in rows if al.is_business_order(o)]
    today = datetime.now(al.PKT).date()
    today_start = al.range_to_utc(today, today)[0]
    count = {"day": 30, "week": 12, "month": 12}[group]
    series = {b["period"]: b for b in al.bucketize(business, group)}
    chart = []
    for p in period_starts(group, count, today):
        b = series.get(p)
        chart.append({"period": p, "orders": b["orders"] if b else 0, "submitted_value": b["submitted_value"] if b else 0,
                      "delivered_value": b["delivered_value"] if b else 0})
    uncertain = _sb().table("orders").select("id", count="exact").eq("status", "submission_unknown").eq("is_test", False).limit(1).execute().count or 0
    recent = [shape_order(o) for o in sorted(business, key=lambda o: str(o.get("created_at")), reverse=True)[:8]]
    return {
        "summary": al.summarize(business),
        "today_orders": sum(1 for o in business if str(o.get("created_at")) >= today_start),
        "pending_cancellations": sum(1 for o in business if o.get("cancellation_status") == "requested"),
        "uncertain_submissions": uncertain,
        "chart": chart, "range": range, "recent_orders": recent,
        "truncated": len(rows) >= MAX_ROWS,
    }


# ------------------------------------------------------------------ orders
def apply_order_filters(q, search, fulfillment, submission, date_from, date_to, include_test):
    if not include_test:
        q = q.eq("is_test", False).neq("status", "validated_test")
    if submission in SUBMISSION_FILTERS:
        q = q.in_("status", SUBMISSION_FILTERS[submission])
    ors = []
    if fulfillment == "pending":
        ors.append("fulfillment_status.is.null,fulfillment_status.in.(placed,verification_pending)")
    elif fulfillment in FULFILLMENT_FILTERS:
        q = q.in_("fulfillment_status", FULFILLMENT_FILTERS[fulfillment])
    f = al.search_filter(search)
    if f:
        ors.append(f)
    if len(ors) == 1:
        q = q.or_(ors[0])
    elif ors:
        # One explicit AND of both OR groups: does not depend on how repeated `or` params are handled.
        q.request.params = q.request.params.add("and", "(" + ",".join(f"or({x})" for x in ors) + ")")
    start, end = al.parse_date(date_from), al.parse_date(date_to)
    if start:
        q = q.gte("created_at", al.range_to_utc(start, start)[0])
    if end:
        q = q.lt("created_at", al.range_to_utc(end, end)[1])
    return q


@router.get("/orders")
def list_orders(page: int = 1, page_size: int = 25, q: str = "", fulfillment: str = "", submission: str = "",
                date_from: str = "", date_to: str = "", include_test: bool = False,
                admin: Admin = Depends(require_admin)):
    page, size = max(page, 1), page_size if page_size in PAGE_SIZES else 25
    query = _sb().table("orders").select("*", count="exact")
    query = apply_order_filters(query, q, fulfillment, submission, date_from, date_to, include_test)
    res = query.order("created_at", desc=True).range((page - 1) * size, page * size - 1).execute()
    return {"orders": [shape_order(o) for o in res.data or []], "total": res.count or 0, "page": page, "page_size": size}


ORDER_EXPORT_COLUMNS = [
    ("id", "Order ID"), ("hhc_order_id", "HHC order ID"), ("created_at", "Created"), ("customer_name", "Customer"),
    ("customer_phone", "Phone"), ("city", "City"), ("total_amount", "Total PKR"), ("payment_method", "Payment"),
    ("submission_status", "Submission"), ("fulfillment_status", "Fulfilment"), ("courier_name", "Courier"),
    ("tracking_number", "Tracking"), ("estimated_profit", "Estimated profit PKR"),
]


@router.get("/orders/export")
def export_orders(q: str = "", fulfillment: str = "", submission: str = "", date_from: str = "", date_to: str = "",
                  include_test: bool = False, admin: Admin = Depends(require_admin)):
    if _m().rate_limited(f"admin-export:{admin.id}", 6, 60):
        raise HTTPException(status_code=429, detail="Too many exports.")
    query = _sb().table("orders").select("*")
    query = apply_order_filters(query, q, fulfillment, submission, date_from, date_to, include_test)
    rows = query.order("created_at", desc=True).limit(EXPORT_LIMIT).execute().data or []
    audit(admin, "orders.export", "orders", None, {"rows": len(rows), "filters": {"submission": submission, "fulfillment": fulfillment}})
    body = al.to_csv(ORDER_EXPORT_COLUMNS, [shape_order(o) for o in rows])
    return Response(body, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="orders.csv"'})


@router.get("/orders/{order_id}")
def order_detail(order_id: str, admin: Admin = Depends(require_admin)):
    o = get_order(order_id)
    sb = _sb()
    history = sb.table("order_status_history").select("*").eq("order_id", o["id"]).order("created_at", desc=True).limit(50).execute().data or []
    shipments = sb.table("order_shipments").select("*").eq("order_id", o["id"]).execute().data or []
    names = {int(p["id"]): p["name"] for p in _catalog["items"]} if _catalog["items"] else {}
    return {"order": shape_order(o, names), "history": history, "shipments": shipments,
            "hhc_dashboard_url": hhc_dashboard_url()}


def hhc_dashboard_url():
    url = os.getenv("HHC_DASHBOARD_URL", "").strip()
    return url if url.startswith("https://") else None


@router.post("/orders/{order_id}/refresh")
async def refresh_order(order_id: str, admin: Admin = Depends(require_admin)):
    """Reuses the existing read-only HHC synchronization (the same code as the customer refresh)."""
    m = _m()
    write_limit(admin, 20)
    o = get_order(order_id)
    if not o.get("hhc_order_id"):
        return {"refreshed": False, "reason": "not_submitted"}
    last = al.parse_ts(o.get("last_synced_at"))
    if last and (datetime.now(timezone.utc) - last).total_seconds() < 10:
        return {"refreshed": False, "reason": "recently_updated"}
    if m._sync_lock.locked():
        return {"refreshed": False, "reason": "sync_in_progress"}
    async with m._sync_lock:
        try:
            matched = await m.sync_orders([o])
        except (httpx.HTTPError, ValueError, RuntimeError) as error:
            logger.error("admin refresh failed err=%s", type(error).__name__)
            raise HTTPException(status_code=502, detail="Could not reach the supplier.")
    audit(admin, "order.refresh", "order", o["id"], {"matched": bool(matched)})
    return {"refreshed": bool(matched), "reason": None if matched else "not_found_at_supplier"}


class TestFlag(BaseModel):
    is_test: bool


@router.post("/orders/{order_id}/test-flag")
def set_test_flag(order_id: str, body: TestFlag, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    o = get_order(order_id)
    audit(admin, "order.test_flag", "order", o["id"], {"from": bool(o.get("is_test")), "to": body.is_test})
    _sb().table("orders").update({"is_test": body.is_test}).eq("id", o["id"]).execute()
    return {"ok": True, "is_test": body.is_test}


class Settlement(BaseModel):
    amount: float | None = Field(default=None, gt=0, lt=10_000_000)
    confirm: bool = False


@router.post("/orders/{order_id}/cod-settlement")
def record_settlement(order_id: str, body: Settlement, admin: Admin = Depends(require_admin)):
    """Manual record of a COD amount actually received. Nothing is inferred or invented."""
    write_limit(admin)
    if not body.confirm:
        raise HTTPException(status_code=400, detail="Confirmation required.")
    o = get_order(order_id)
    if al.group_of(o) != "delivered":
        raise HTTPException(status_code=409, detail="Only delivered orders can have a COD settlement.")
    if body.amount is not None and body.amount > al.num(o.get("total_amount")) + 0.01:
        raise HTTPException(status_code=400, detail="Settled amount cannot exceed the order total.")
    audit(admin, "order.cod_settlement", "order", o["id"], {"amount": body.amount, "previous": o.get("cod_settled_amount")})
    _sb().table("orders").update({
        "cod_settled_amount": body.amount,
        "cod_settled_at": datetime.now(timezone.utc).isoformat() if body.amount is not None else None,
    }).eq("id", o["id"]).execute()
    return {"ok": True}


# ------------------------------------------------------------------ uncertain submissions
@router.get("/uncertain")
def uncertain_queue(admin: Admin = Depends(require_admin)):
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    rows = (
        _sb().table("orders").select("*").eq("is_test", False)
        .in_("status", ["submission_unknown", "submitting"]).order("created_at", desc=True).limit(100).execute().data or []
    )
    # "submitting" is normal for a few seconds; only older ones are stuck.
    rows = [o for o in rows if o["status"] == "submission_unknown" or str(o.get("updated_at") or o.get("created_at")) < cutoff]
    return {"orders": [shape_order(o) for o in rows], "hhc_dashboard_url": hhc_dashboard_url()}


async def fetch_recent_hhc_orders(max_pages=5):
    """READ ONLY GETs of the newest HHC orders."""
    m = _m()
    if not m.HHC_API_KEY:
        raise RuntimeError("HHC API key is missing")
    headers = {"Accept": "application/json", "app-key": m.HHC_API_KEY, "User-Agent": "BazaarRetail-Backend/1.0"}
    rows = []
    async with httpx.AsyncClient(timeout=20) as client:
        for page in range(1, max_pages + 1):
            r = await client.get(m.HHC_ORDERS_URL, headers=headers, params={"page": page})
            r.raise_for_status()
            data = r.json()
            batch = data.get("data") if isinstance(data, dict) else None
            if not isinstance(batch, list) or not batch:
                break
            rows.extend(b for b in batch if isinstance(b, dict))
    return rows


@router.post("/orders/{order_id}/reconcile-candidates")
async def reconcile_candidates(order_id: str, admin: Admin = Depends(require_admin)):
    """Read-only lookup of possible supplier matches. A match is a lead, never proof."""
    m = _m()
    write_limit(admin, 10)
    o = get_order(order_id)
    if o.get("status") != "submission_unknown" or o.get("hhc_order_id"):
        raise HTTPException(status_code=409, detail="Order is not awaiting reconciliation.")
    try:
        hhc = await fetch_recent_hhc_orders()
    except (httpx.HTTPError, ValueError, RuntimeError):
        raise HTTPException(status_code=502, detail="Could not reach the supplier.")
    found = m.find_hhc_reconciliation_candidates(hhc, o.get("customer_phone"), al.num(o.get("total_amount")))
    return {"candidates": found, "assessment": m.assess_hhc_reconciliation_candidates(found)}


class Reconcile(BaseModel):
    hhc_order_id: str = Field(min_length=1, max_length=20)
    confirm: bool = False
    confirm_request_id: str = Field(default="", max_length=100)


@router.post("/orders/{order_id}/reconcile")
async def reconcile_order(order_id: str, body: Reconcile, admin: Admin = Depends(require_admin)):
    """Link a VERIFIED existing supplier order to an uncertain order. Never submits anything."""
    m = _m()
    write_limit(admin, 10)
    o = get_order(order_id)
    if not body.confirm or body.confirm_request_id.strip() != str(o.get("request_id")):
        raise HTTPException(status_code=400, detail="Explicit confirmation required: retype the order request id.")
    hhc_id = body.hhc_order_id.strip()
    if not hhc_id.isdigit():
        raise HTTPException(status_code=400, detail="Supplier order id must be numeric.")
    try:
        found = await m.fetch_hhc_orders_by_id({int(hhc_id)}, max_pages=10)
    except (httpx.HTTPError, ValueError, RuntimeError):
        raise HTTPException(status_code=502, detail="Could not verify the supplier order. Try again.")
    owners = _sb().table("orders").select("id").eq("hhc_order_id", hhc_id).limit(1).execute().data or []
    problems = al.check_reconciliation(o, hhc_id, found.get(int(hhc_id)), owners)
    if problems:
        raise HTTPException(status_code=409, detail=" ".join(problems))
    audit(admin, "order.reconcile", "order", o["id"], {"hhc_order_id": hhc_id, "request_id": o.get("request_id")})
    res = (
        _sb().table("orders").update({"hhc_order_id": hhc_id, "status": "submitted"})
        .eq("id", o["id"]).eq("status", "submission_unknown").is_("hhc_order_id", "null").execute()
    )
    if not res.data:
        raise HTTPException(status_code=409, detail="Order changed while reconciling. Reload and check again.")
    add_history(o, o.get("fulfillment_status") or "placed", f"Admin linked verified supplier order {hhc_id}", from_status="submission_unknown")
    try:  # first status/tracking sync straight away; failure is harmless (the job retries)
        async with m._sync_lock:
            await m.sync_orders([{**o, "hhc_order_id": hhc_id, "status": "submitted"}])
    except Exception as error:
        logger.error("post-reconcile sync failed err=%s", type(error).__name__)
    return {"ok": True}


# ------------------------------------------------------------------ cancellations
@router.get("/cancellations")
def list_cancellations(status: str = "requested", admin: Admin = Depends(require_admin)):
    q = _sb().table("orders").select("*").eq("is_test", False)
    q = q.eq("cancellation_status", "requested") if status == "requested" else q.not_.is_("cancellation_status", "null")
    rows = q.order("cancellation_requested_at", desc=True).limit(100).execute().data or []
    return {"orders": [shape_order(o) for o in rows], "hhc_dashboard_url": hhc_dashboard_url(),
            "note": "HHC cancellation is manual. An order is marked cancelled only after HHC itself reports it."}


class Note(BaseModel):
    note: str = Field(min_length=3, max_length=1000)


@router.post("/cancellations/{order_id}/note")
def cancellation_note(order_id: str, body: Note, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    o = get_order(order_id)
    if not o.get("cancellation_status"):
        raise HTTPException(status_code=409, detail="This order has no cancellation request.")
    audit(admin, "cancellation.note", "order", o["id"], {"length": len(body.note)})
    _sb().table("orders").update({"cancellation_admin_note": body.note.strip()}).eq("id", o["id"]).execute()
    return {"ok": True}


@router.post("/cancellations/{order_id}/reject")
def reject_cancellation(order_id: str, body: Note, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    o = get_order(order_id)
    if o.get("cancellation_status") != "requested":
        raise HTTPException(status_code=409, detail="This request is not pending.")
    if o.get("fulfillment_status") == "cancelled":
        raise HTTPException(status_code=409, detail="HHC already shows this order as cancelled. Refresh supplier status instead.")
    audit(admin, "cancellation.reject", "order", o["id"], {"length": len(body.note)})
    res = (
        _sb().table("orders").update({"cancellation_status": "rejected", "cancellation_admin_note": body.note.strip()})
        .eq("id", o["id"]).eq("cancellation_status", "requested").execute()
    )
    if not res.data:
        raise HTTPException(status_code=409, detail="This request was already handled.")
    add_history(o, "cancellation_rejected", "Cancellation request rejected by admin")
    return {"ok": True}


# ------------------------------------------------------------------ products
_catalog = {"at": 0.0, "items": []}
_catalog_lock = asyncio.Lock()
CATALOG_TTL = 300


def trim_product(raw):
    categories = raw.get("categories")
    if isinstance(categories, str):
        try:
            categories = json.loads(categories)
        except ValueError:
            categories = []
    cat = (categories[0].get("name") if isinstance(categories, list) and categories and isinstance(categories[0], dict) else None) or "General"
    image = raw.get("product_thumbnail") or raw.get("featured_image") or raw.get("main_image") or raw.get("image") or raw.get("image_url") or ""
    return {
        "id": int(raw["id"]), "name": str(raw.get("name") or raw.get("title") or "Product")[:200], "image": image if isinstance(image, str) else "",
        "category": cat, "quantity": int(raw.get("quantity") or 0), "stock_status": int(raw.get("stockStatus") or 0),
        "published": str(raw.get("product_status", "")).lower() == "publish", "cost": pricing.supplier_cost(raw),
    }


async def hhc_products_page(client, page):
    m = _m()
    r = await client.get(HHC_PRODUCTS_URL, headers={"Accept": "application/json", "app-key": m.HHC_API_KEY, "User-Agent": "BazaarRetail-Backend/1.0"},
                         params={"paginate": 100, "page": page})
    r.raise_for_status()
    return r.json()


async def load_catalog(force=False):
    if not _m().HHC_API_KEY:
        raise HTTPException(status_code=500, detail="HHC is not configured.")
    async with _catalog_lock:
        if not force and _catalog["items"] and time.monotonic() - _catalog["at"] < CATALOG_TTL:
            return _catalog["items"]
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                first = await hhc_products_page(client, 1)
                per = int(first.get("per_page") or 100)
                pages = min(-(-int(first.get("total") or per) // per), 200)
                seen, items = set(), []

                def keep(page_data):
                    for r in page_data.get("data") or []:
                        try:
                            p = trim_product(r)
                        except (KeyError, TypeError, ValueError):
                            continue
                        if p["id"] not in seen:
                            seen.add(p["id"])
                            items.append(p)

                keep(first)  # raw pages are trimmed immediately and never accumulated
                for start in range(2, pages + 1, 3):
                    for d in await asyncio.gather(*[hhc_products_page(client, n) for n in range(start, min(start + 3, pages + 1))]):
                        keep(d)
        except (httpx.HTTPError, ValueError):
            raise HTTPException(status_code=502, detail="Unable to load the HHC catalog.")
        _catalog.update(at=time.monotonic(), items=items)
        return items


def shape_product(p, rows, threshold):
    row = rows.get(p["id"]) or {}
    ov = pricing.effective(p["id"], rows)
    raw = {"id": p["id"], "salePrice": p["cost"]}
    qty = p["quantity"]
    available = p["published"] and p["stock_status"] == 1 and qty > 0
    return {
        "id": p["id"], "name": p["name"], "image": p["image"], "supplier_category": p["category"],
        "category": ov["category"] or p["category"], "quantity": qty, "supplier_cost": p["cost"] or None,
        "availability": "unavailable" if not available else ("low" if qty <= threshold else "in_stock"),
        "default_price": pricing.selling_price(raw, {}), "selling_price": pricing.selling_price(raw, rows),
        "hidden": ov["hidden"],
        "override": {"hidden": row.get("hidden"), "custom_price": row.get("custom_price"),
                     "custom_category": row.get("custom_category"), "source": row.get("source")} if row else None,
    }


def get_setting(key):
    rule = SETTING_RULES[key]
    try:
        rows = _sb().table("admin_settings").select("value").eq("key", key).limit(1).execute().data
        if rows and "v" in rows[0]["value"]:
            return rows[0]["value"]["v"]
    except Exception:
        pass
    return rule[3]


@router.get("/products")
async def list_products(page: int = 1, q: str = "", filter: str = "all", refresh: bool = False,
                        admin: Admin = Depends(require_admin)):
    page = max(page, 1)
    rows = _m().override_cache.load(force=True)
    threshold = get_setting("low_stock_threshold")
    q = al.sanitize_search(q).lower()
    if not q and filter == "all" and not refresh:
        # Fast path: one live HHC page (no full-catalog scan).
        async with httpx.AsyncClient(timeout=30) as client:
            try:
                data = await hhc_products_page(client, page)
            except (httpx.HTTPError, ValueError):
                raise HTTPException(status_code=502, detail="Unable to fetch HHC products.")
        items = []
        for r in data.get("data") or []:
            try:
                items.append(shape_product(trim_product(r), rows, threshold))
            except (KeyError, TypeError, ValueError):
                continue
        return {"products": items, "total": int(data.get("total") or len(items)), "page": page, "page_size": int(data.get("per_page") or 100), "mode": "page"}
    catalog = await load_catalog(force=refresh)
    pool = catalog
    if filter == "hidden":
        pool = [p for p in pool if pricing.is_hidden(p["id"], rows)]
    elif filter == "overridden":
        pool = [p for p in pool if p["id"] in rows]
    if q:
        pool = [p for p in pool if q in p["name"].lower() or q == str(p["id"])]
    size = 50
    return {"products": [shape_product(p, rows, threshold) for p in pool[(page - 1) * size: page * size]],
            "total": len(pool), "page": page, "page_size": size, "mode": "catalog"}


class Override(BaseModel):
    hidden: bool | None = None
    custom_price: float | None = Field(default=None, gt=0, lt=10_000_000)
    custom_category: str | None = Field(default=None, max_length=80)


def upsert_override(admin, pid, fields):
    sb = _sb()
    existing = (sb.table("product_overrides").select("*").eq("hhc_product_id", pid).limit(1).execute().data or [None])[0] or {}
    merged = {k: existing.get(k) for k in ("hidden", "custom_price", "custom_category")}
    merged.update(fields)
    if merged.get("custom_category") is not None:
        merged["custom_category"] = merged["custom_category"].strip() or None
    if merged.get("custom_price") is not None:
        merged["custom_price"] = round(float(merged["custom_price"]), 2)
    if all(v is None for v in merged.values()):
        sb.table("product_overrides").delete().eq("hhc_product_id", pid).execute()
    else:
        sb.table("product_overrides").upsert({
            "hhc_product_id": pid, **merged, "source": "admin", "updated_by": admin.id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }, on_conflict="hhc_product_id").execute()
    return existing, merged


class BulkBody(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)
    hidden: bool
    confirm: bool = False


@router.post("/products/bulk")
def bulk_products(body: BulkBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 10)
    if not body.confirm:
        raise HTTPException(status_code=400, detail="Confirmation required.")
    ids = sorted({i for i in body.ids if i > 0})
    audit(admin, "product.bulk_visibility", "product", None, {"ids": ids, "hidden": body.hidden})
    for pid in ids:
        upsert_override(admin, pid, {"hidden": body.hidden})
    _m().override_cache.invalidate()
    return {"ok": True, "count": len(ids)}


@router.post("/products/{product_id}/override")
def set_override(product_id: int, body: Override, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    if product_id < 1:
        raise HTTPException(status_code=400, detail="Invalid product id.")
    fields = {k: getattr(body, k) for k in body.model_fields_set}
    if not fields:
        raise HTTPException(status_code=400, detail="Nothing to change.")
    known = next((p for p in _catalog["items"] if p["id"] == product_id), None)
    if known and fields.get("custom_price") and known["cost"] and fields["custom_price"] <= known["cost"]:
        raise HTTPException(status_code=400, detail="Price must be above the supplier cost.")
    audit(admin, "product.override", "product", product_id, fields)
    before, after = upsert_override(admin, product_id, fields)
    _m().override_cache.invalidate()
    return {"ok": True, "override": after}


@router.post("/products/{product_id}/reset")
def reset_override(product_id: int, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    audit(admin, "product.reset", "product", product_id, {})
    _sb().table("product_overrides").delete().eq("hhc_product_id", product_id).execute()
    _m().override_cache.invalidate()
    return {"ok": True}


# ------------------------------------------------------------------ customers
@router.get("/customers")
def list_customers(page: int = 1, q: str = "", admin: Admin = Depends(require_admin)):
    people = [p for p in al.aggregate_customers(fetch_orders(BUSINESS_COLS)) if al.matches_customer(p, q)]
    page, size = max(page, 1), 25
    return {"customers": people[(page - 1) * size: page * size], "total": len(people), "page": page, "page_size": size}


@router.get("/customers/{key}")
def customer_detail(key: str, admin: Admin = Depends(require_admin)):
    if not re.match(r"^[0-9a-fA-F-]{8,40}$|^guest-[0-9a-f]{16}$", key):
        raise HTTPException(status_code=404, detail="Customer not found.")
    ids = [o["id"] for o in fetch_orders(BUSINESS_COLS) if al.is_business_order(o) and al.customer_key(o) == key][-200:]
    if not ids:
        raise HTTPException(status_code=404, detail="Customer not found.")
    rows = _sb().table("orders").select("*").in_("id", ids).execute().data or []
    person = al.aggregate_customers(rows)[0]
    return {"customer": person, "orders": [shape_order(o) for o in sorted(rows, key=lambda o: str(o.get("created_at")), reverse=True)]}


# ------------------------------------------------------------------ reports
def report_rows(date_from, date_to, group):
    today = datetime.now(al.PKT).date()
    end = al.parse_date(date_to, today)
    start = al.parse_date(date_from, end - timedelta(days=29))
    if start > end or (end - start).days > 366:
        raise HTTPException(status_code=400, detail="Choose a range of at most 366 days.")
    if group not in ("day", "week", "month"):
        raise HTTPException(status_code=400, detail="Invalid grouping.")
    lo, hi = al.range_to_utc(start, end)
    business = [o for o in fetch_orders(BUSINESS_COLS, lo, hi) if al.is_business_order(o)]
    return start, end, business, al.bucketize(business, group)


@router.get("/reports")
def report(date_from: str = "", date_to: str = "", group: str = "day", admin: Admin = Depends(require_admin)):
    start, end, business, rows = report_rows(date_from, date_to, group)
    return {"from": start.isoformat(), "to": end.isoformat(), "group": group, "summary": al.summarize(business), "rows": rows}


REPORT_COLUMNS = [
    ("period", "Period (PKT start)"), ("orders", "Orders"), ("submitted_value", "Submitted value PKR"),
    ("delivered_value", "Delivered value PKR"), ("cancelled_count", "Cancelled orders"), ("returned_count", "Returned orders"),
    ("estimated_profit", "Estimated profit PKR (known costs only)"), ("profit_unknown_orders", "Orders with unknown cost"),
    ("settled_cod", "Settled COD PKR (recorded)"),
]


@router.get("/reports/export")
def export_report(date_from: str = "", date_to: str = "", group: str = "day", admin: Admin = Depends(require_admin)):
    if _m().rate_limited(f"admin-export:{admin.id}", 6, 60):
        raise HTTPException(status_code=429, detail="Too many exports.")
    start, end, _, rows = report_rows(date_from, date_to, group)
    audit(admin, "report.export", "report", None, {"from": start.isoformat(), "to": end.isoformat(), "group": group})
    flat = [{**r, "cancelled_count": r["counts"]["cancelled"], "returned_count": r["counts"]["returned"]} for r in rows]
    return Response(al.to_csv(REPORT_COLUMNS, flat), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="report.csv"'})


# ------------------------------------------------------------------ notifications
_scan = {"at": 0.0}


def scan_notifications():
    """Create missing notifications from current data. `dedupe_key` is unique, so repeats are no-ops."""
    if time.monotonic() - _scan["at"] < 20:
        return
    _scan["at"] = time.monotonic()
    sb = _sb()
    rows = sb.table("admin_settings").select("value").eq("key", "notifications_since").limit(1).execute().data
    if rows:
        since = rows[0]["value"]["v"]
    else:
        since = datetime.now(timezone.utc).isoformat()
        sb.table("admin_settings").upsert({"key": "notifications_since", "value": {"v": since}}, on_conflict="key").execute()
    cols = BUSINESS_COLS + ",updated_at"
    orders = {}
    for q in (
        sb.table("orders").select(cols).gte("created_at", since).limit(500),
        sb.table("orders").select(cols).eq("status", "submission_unknown").limit(100),
        sb.table("orders").select(cols).eq("cancellation_status", "requested").limit(100),
    ):
        for o in q.execute().data or []:
            orders[str(o["id"])] = o
    history = (
        sb.table("order_status_history").select("id,order_id,source,to_status").eq("source", "supplier_sync")
        .gte("created_at", since).in_("to_status", sorted(al.STATUS_NOTIFY)).limit(200).execute().data or []
    )
    missing = {str(h["order_id"]) for h in history} - set(orders)
    if missing:
        for o in sb.table("orders").select(cols).in_("id", sorted(missing)).execute().data or []:
            orders[str(o["id"])] = o
    found = al.build_notifications(list(orders.values()), history, since)
    if found:
        sb.table("admin_notifications").upsert(found, on_conflict="dedupe_key", ignore_duplicates=True).execute()


@router.get("/notifications")
def notifications(admin: Admin = Depends(require_admin)):
    try:
        scan_notifications()
    except Exception as error:  # polling must never break the admin UI
        logger.error("notification scan failed err=%s", type(error).__name__)
    sb = _sb()
    items = sb.table("admin_notifications").select("*").order("created_at", desc=True).limit(50).execute().data or []
    read = set()
    if items:
        reads = sb.table("admin_notification_reads").select("notification_id").eq("admin_id", admin.id).in_("notification_id", [i["id"] for i in items]).execute().data or []
        read = {r["notification_id"] for r in reads}
    for i in items:
        i["read"] = i["id"] in read
    return {"notifications": items, "unread": sum(1 for i in items if not i["read"])}


class ReadBody(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=100)
    all: bool = False


@router.post("/notifications/read")
def mark_read(body: ReadBody, admin: Admin = Depends(require_admin)):
    sb = _sb()
    ids = body.ids
    if body.all:
        ids = [i["id"] for i in sb.table("admin_notifications").select("id").order("created_at", desc=True).limit(100).execute().data or []]
    ids = [i for i in ids if al.UUID_RE.match(i)]
    if ids:
        sb.table("admin_notification_reads").upsert(
            [{"admin_id": admin.id, "notification_id": i} for i in ids],
            on_conflict="admin_id,notification_id", ignore_duplicates=True).execute()
    return {"ok": True}


# ------------------------------------------------------------------ settings
@router.get("/settings")
def get_settings(admin: Admin = Depends(require_admin)):
    m = _m()
    prefs = (_sb().table("admin_users").select("preferences").eq("user_id", admin.id).limit(1).execute().data or [{}])[0].get("preferences") or {}
    audit_rows = _sb().table("admin_audit_logs").select("id,action,target_type,target_id,created_at,admin_id").order("created_at", desc=True).limit(30).execute().data or []
    return {
        "business": {k: get_setting(k) for k in SETTING_RULES},
        "preferences": {"default_range": prefs.get("default_range", "daily"), "page_size": prefs.get("page_size", 25)},
        # Read-only status. These flags can only be changed on the server environment, never here.
        "system": {
            "live_orders_enabled": m.is_hhc_live_submission_enabled(),
            "production_approved": m.env_flag("HHC_PRODUCTION_APPROVED"),
            "status_sync_enabled": m.env_flag("ORDER_SYNC_ENABLED"),
            "cancel_requests_enabled": m.env_flag("ORDER_CANCEL_REQUESTS_ENABLED"),
            "hhc_configured": bool(m.HHC_API_KEY),
            "strip_supplier_cost": m.env_flag("STRIP_SUPPLIER_COST"),
            "hhc_dashboard_url": hhc_dashboard_url(),
        },
        "audit": audit_rows,
    }


class SettingsBody(BaseModel):
    business: dict | None = None
    preferences: dict | None = None


@router.post("/settings")
def save_settings(body: SettingsBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    sb = _sb()
    clean = {}
    for key, value in (body.business or {}).items():
        rule = SETTING_RULES.get(key)
        if not rule:
            raise HTTPException(status_code=400, detail=f"Unknown setting: {key}")
        kind, lo, hi, _ = rule
        if kind == "int":
            if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
                raise HTTPException(status_code=400, detail=f"{key} must be a whole number {lo}-{hi}.")
        elif kind == "bool":
            if not isinstance(value, bool):
                raise HTTPException(status_code=400, detail=f"{key} must be true or false.")
        elif kind == "enum":
            if value not in hi:
                raise HTTPException(status_code=400, detail=f"{key} must be one of {', '.join(hi)}.")
        elif kind == "num":
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not lo <= value <= hi:
                raise HTTPException(status_code=400, detail=f"{key} must be a number {lo}-{hi}.")
        elif not isinstance(value, str) or len(value) > hi:
            raise HTTPException(status_code=400, detail=f"{key} is too long.")
        clean[key] = value
    prefs = {}
    for key, value in (body.preferences or {}).items():
        if key == "default_range" and value in ("daily", "weekly", "monthly"):
            prefs[key] = value
        elif key == "page_size" and value in PAGE_SIZES:
            prefs[key] = value
        else:
            raise HTTPException(status_code=400, detail=f"Invalid preference: {key}")
    audit(admin, "settings.update", "settings", None, {"business": list(clean), "preferences": list(prefs)})
    for key, value in clean.items():
        sb.table("admin_settings").upsert({"key": key, "value": {"v": value}, "updated_by": admin.id,
                                           "updated_at": datetime.now(timezone.utc).isoformat()}, on_conflict="key").execute()
    if prefs:
        current = (sb.table("admin_users").select("preferences").eq("user_id", admin.id).limit(1).execute().data or [{}])[0].get("preferences") or {}
        sb.table("admin_users").update({"preferences": {**current, **prefs}}).eq("user_id", admin.id).execute()
    if any(k.startswith("promo_") for k in clean):
        _m().promo_cache.invalidate()  # profit guard changed: re-evaluate every live promotion on the next request
    return {"ok": True}
