"""Admin API for Sales & Promotions. Same guard as the rest of the admin API (require_admin on every route,
audit-before-write, rate limits). Promotions only ever change what customers PAY through the central
resolver in pricing.py; they never touch product_overrides, orders or supplier data, and no endpoint
calls HHC (targets come from the in-memory catalog index)."""
import math
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import pricing
from admin import Admin, _m, _sb, audit, get_setting, require_admin, write_limit

router = APIRouter(prefix="/api/admin/promotions", tags=["admin-promotions"])
PREVIEW_ROWS = 200
STATE_ORDER = {"active": 0, "scheduled": 1, "paused": 2, "expired": 3}


def now_utc():
    return datetime.now(timezone.utc)


def state_of(p, now=None):
    now = now or now_utc()
    start, end = pricing.parse_ts(p.get("starts_at")), pricing.parse_ts(p.get("ends_at"))
    if p.get("status") == "ended" or (end and end <= now):
        return "expired"
    if p.get("status") == "paused":
        return "paused"
    if start and start > now:
        return "scheduled"
    return "active"


def guard_settings():
    return float(get_setting("promo_min_profit")), float(get_setting("promo_fee_percent"))


def index():
    idx = _m().catalog_index
    if not idx.ready:
        raise HTTPException(status_code=503, detail="Catalog is warming up. Try again in a moment.")
    return idx


class PromoBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    scope_type: Literal["products", "category"]
    product_ids: list[int] = Field(default_factory=list, max_length=500)
    categories: list[str] = Field(default_factory=list, max_length=20)
    discount_type: Literal["percent", "fixed", "price"]
    discount_value: float = Field(gt=0, lt=10_000_000)
    starts_at: str | None = None   # ISO instant (the admin UI converts Pakistan time to UTC); empty = start now
    ends_at: str | None = None
    exclude_blocked: bool = False


def clean(body: PromoBody, now):
    """Validated column values. Raises 400 on anything unsafe."""
    ids = sorted({i for i in body.product_ids if i > 0})
    cats = sorted({c.strip()[:80] for c in body.categories if c.strip()})
    if body.scope_type == "products" and not ids:
        raise HTTPException(status_code=400, detail="Select at least one product.")
    if body.scope_type == "category" and not cats:
        raise HTTPException(status_code=400, detail="Select at least one category.")
    if body.discount_type == "percent" and not 0 < body.discount_value <= 90:
        raise HTTPException(status_code=400, detail="Percentage discount must be between 1 and 90.")
    start = pricing.parse_ts(body.starts_at) if body.starts_at else now
    end = pricing.parse_ts(body.ends_at) if body.ends_at else None
    if start is None or (body.ends_at and end is None):
        raise HTTPException(status_code=400, detail="Invalid date.")
    if end is not None and (end <= start or end <= now):
        raise HTTPException(status_code=400, detail="The end date must be in the future and after the start.")
    return {
        "name": body.name.strip(), "scope_type": body.scope_type,
        "product_ids": ids if body.scope_type == "products" else [],
        "categories": cats if body.scope_type == "category" else [],
        "discount_type": body.discount_type, "discount_value": round(body.discount_value, 2),
        "starts_at": start.isoformat(), "ends_at": end.isoformat() if end else None,
    }


def evaluate(fields):
    """Per-product economics for a promotion definition, using current regular price and supplier cost."""
    min_profit, fee = guard_settings()
    idx = index()
    rows = _m().override_cache.load()
    targets = idx.targets(rows, fields["product_ids"] or None, fields["categories"] or None)
    promo = {"discount_type": fields["discount_type"], "discount_value": fields["discount_value"]}
    out = []
    for it, cat, regular in targets:
        cost = it[7]
        sale = pricing.discounted_price(promo, regular)
        floor = pricing.sale_floor(cost, min_profit, fee)
        reason = None
        if floor is None:
            reason = "Supplier cost unknown"
        elif sale <= 0 or sale >= regular:
            reason = "Sale price is not below the regular price"
        elif sale < floor:
            reason = f"Below minimum profit (needs at least Rs. {math.ceil(floor):,})"
        profit = pricing.unit_profit(sale, cost, fee) if sale > 0 else None
        out.append({
            "id": it[0], "name": it[1], "image": it[3], "category": cat, "regular_price": regular, "sale_price": sale,
            "supplier_cost": cost or None, "estimated_profit": round(profit, 2) if profit is not None else None,
            "margin_percent": round(profit / sale * 100, 1) if profit is not None and sale > 0 else None,
            "blocked": reason is not None, "reason": reason,
            "discount_percent": int(math.floor((regular - sale) / regular * 100)) if regular and sale < regular else 0,
        })
    found = {r["id"] for r in out}
    return {
        "rows": out, "missing_ids": [i for i in fields["product_ids"] if i not in found],
        "targeted": len(out), "blocked": sum(1 for r in out if r["blocked"]),
        "eligible": sum(1 for r in out if not r["blocked"]),
        "settings": {"min_profit": min_profit, "fee_percent": fee},
        "note": "Profit per unit = sale price minus the fee percentage minus supplier cost. The Rs. 250 delivery fee paid by the "
                "customer is assumed to cover supplier shipping; checkout also rejects any order below HHC's own charges.",
    }


def require_safe(ev, exclude_blocked):
    if ev["eligible"] == 0:
        raise HTTPException(status_code=400, detail="No product in this promotion can be sold safely at this discount.")
    if ev["blocked"] and not exclude_blocked:
        raise HTTPException(status_code=400, detail=f"{ev['blocked']} product(s) would sell below the minimum profit. "
                            "Lower the discount or exclude them.")


class PreviewBody(PromoBody):
    name: str = Field(default="preview", max_length=80)


@router.post("/preview")
def preview(body: PreviewBody, admin: Admin = Depends(require_admin)):
    fields = clean(body, now_utc())
    ev = evaluate(fields)
    return {**ev, "rows": ev["rows"][:PREVIEW_ROWS], "truncated": len(ev["rows"]) > PREVIEW_ROWS}


@router.get("/catalog")
def catalog_search(q: str = "", category: str = "", page: int = 1, admin: Admin = Depends(require_admin)):
    """Product picker: served from the in-memory catalog (no supplier calls). Prices are regular prices."""
    idx = index()
    rows = _m().override_cache.load()
    page = max(1, min(page, 500))
    res = idx.page(rows, category.strip().lower() or None, "featured", page, size=20, query=q[:100])
    return {
        "products": [{"id": p["id"], "name": p["name"], "image": p["product_thumbnail"], "category": p["bz"]["category"], "price": p["bz"]["price"]}
                     for p in res["data"]],
        "total": res["total"], "has_more": res["has_more"],
        "categories": [{"name": c["name"], "slug": c["slug"], "count": c["count"]} for c in idx.categories(rows)] if page == 1 else None,
    }


def shape(p, now):
    return {**{k: p.get(k) for k in ("id", "name", "scope_type", "product_ids", "categories", "discount_type", "discount_value",
                                     "starts_at", "ends_at", "status", "created_at", "updated_at")}, "state": state_of(p, now)}


@router.get("")
def list_promotions(state: str = "all", admin: Admin = Depends(require_admin)):
    now = now_utc()
    rows = [shape(p, now) for p in _sb().table("promotions").select("*").order("created_at", desc=True).limit(500).execute().data or []]
    counts = {k: sum(1 for r in rows if r["state"] == k) for k in STATE_ORDER}
    if state in STATE_ORDER:
        rows = [r for r in rows if r["state"] == state]
    rows.sort(key=lambda r: STATE_ORDER[r["state"]])
    return {"promotions": rows, "counts": counts, "settings": dict(zip(("min_profit", "fee_percent"), guard_settings()))}


def load(promo_id):
    try:
        uuid.UUID(promo_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Promotion not found.")
    rows = _sb().table("promotions").select("*").eq("id", promo_id).limit(1).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Promotion not found.")
    return rows[0]


def summary(fields, ev=None):
    s = {k: fields[k] for k in ("name", "scope_type", "discount_type", "discount_value", "starts_at", "ends_at")}
    s["targets"] = len(fields["product_ids"]) or len(fields["categories"])
    if ev:
        s.update(eligible=ev["eligible"], blocked=ev["blocked"])
    return s


@router.post("")
def create(body: PromoBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    fields = clean(body, now_utc())
    ev = evaluate(fields)
    require_safe(ev, body.exclude_blocked)
    promo_id = str(uuid.uuid4())
    audit(admin, "promotion.create", "promotion", promo_id, summary(fields, ev))
    _sb().table("promotions").insert({"id": promo_id, **fields, "status": "active", "created_by": admin.id, "updated_by": admin.id}).execute()
    _m().promo_cache.invalidate()
    return {"ok": True, "id": promo_id, "eligible": ev["eligible"], "blocked": ev["blocked"]}


@router.post("/{promo_id}/update")
def update(promo_id: str, body: PromoBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    p = load(promo_id)
    now = now_utc()
    if state_of(p, now) == "expired":
        raise HTTPException(status_code=409, detail="This promotion has ended and cannot be edited. Create a new one.")
    fields = clean(body, now)
    ev = evaluate(fields)
    require_safe(ev, body.exclude_blocked)
    audit(admin, "promotion.update", "promotion", promo_id, {"before": {k: p.get(k) for k in ("discount_type", "discount_value", "starts_at", "ends_at")}, **summary(fields, ev)})
    _sb().table("promotions").update({**fields, "updated_by": admin.id, "updated_at": now.isoformat()}).eq("id", promo_id).execute()
    _m().promo_cache.invalidate()
    return {"ok": True, "eligible": ev["eligible"], "blocked": ev["blocked"]}


def change_state(promo_id, admin, action, allowed, new_status):
    write_limit(admin, 30)
    p = load(promo_id)
    now = now_utc()
    current = state_of(p, now)
    if current not in allowed:
        raise HTTPException(status_code=409, detail=f"Cannot {action} a promotion that is {current}.")
    update = {"status": new_status, "updated_by": admin.id, "updated_at": now.isoformat()}
    if action == "end":
        start, end = pricing.parse_ts(p["starts_at"]), pricing.parse_ts(p.get("ends_at"))
        if start and now > start and (end is None or end > now):
            update["ends_at"] = now.isoformat()  # stops exactly now; keeps history of the real run
    audit(admin, f"promotion.{action}", "promotion", promo_id, {"from": current})
    res = _sb().table("promotions").update(update).eq("id", promo_id).eq("status", p["status"]).execute()
    if not res.data:
        raise HTTPException(status_code=409, detail="The promotion changed. Reload and try again.")
    _m().promo_cache.invalidate()
    return {"ok": True, "state": state_of({**p, **update}, now)}


@router.post("/{promo_id}/pause")
def pause(promo_id: str, admin: Admin = Depends(require_admin)):
    return change_state(promo_id, admin, "pause", {"active", "scheduled"}, "paused")


@router.post("/{promo_id}/activate")
def activate(promo_id: str, admin: Admin = Depends(require_admin)):
    return change_state(promo_id, admin, "activate", {"paused"}, "active")


@router.post("/{promo_id}/end")
def end(promo_id: str, admin: Admin = Depends(require_admin)):
    return change_state(promo_id, admin, "end", {"active", "scheduled", "paused"}, "ended")
