"""Smart Pricing admin API + scan runner. Same guard as the rest of the admin API (require_admin on every route, audit-before-write,
write rate limits). Approved prices are written ONLY to product_overrides.custom_price (the existing regular-price layer);
promotion records are never touched. Supplier cost and API keys never leave the backend except to authenticated admins (cost)."""
import asyncio
import logging
import math
import os
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import market
import market_logic as ml
import market_pages
import pricing
from admin import SETTING_RULES, Admin, _m, _sb, audit, require_admin, upsert_override, write_limit

logger = logging.getLogger("bazaar.smart")
router = APIRouter(prefix="/api/admin/smart-pricing", tags=["admin-smart-pricing"])
SP_KEYS = [k for k in SETTING_RULES if k.startswith("sp_")]
PAGE = 25
CONCURRENCY = 2
STALE_JOB_SECONDS = 180
budget = market.Budget(lambda: _sb())
_tasks = set()


def now():
    return datetime.now(timezone.utc)


def iso(dt=None):
    return (dt or now()).isoformat()


def load_cfg():
    cfg = {k: SETTING_RULES[k][3] for k in SP_KEYS}
    try:
        rows = _sb().table("admin_settings").select("key,value").in_("key", SP_KEYS).execute().data or []
        for r in rows:
            if "v" in (r.get("value") or {}):
                cfg[r["key"]] = r["value"]["v"]
    except Exception as error:
        logger.error("smart settings unreadable err=%s", type(error).__name__)
    return cfg


def items_by_id():
    idx = _m().catalog_index
    if not idx.ready:
        raise HTTPException(status_code=503, detail="Catalog is warming up. Try again in a moment.")
    return idx, {it[0]: it for it in idx.items}


def regular_of(it, rows):
    return pricing.selling_price({"id": it[0], "salePrice": it[7]}, rows)


def table(name):
    return _sb().table(name)


class Reject(Exception):
    """A safe, human-readable reason a price was not applied."""


# --------------------------------------------------------------------------- state / recommendation helpers
def state_row(pid):
    rows = table("smart_pricing").select("*").eq("hhc_product_id", pid).limit(1).execute().data
    return rows[0] if rows else None


def limits(cfg):
    """(request limit, spend limit USD, credit limit) from settings."""
    return int(cfg["sp_daily_request_limit"]), float(cfg["sp_daily_spend_limit_usd"]), int(cfg["sp_daily_credit_limit"])


def listings_for(pid):
    return table("market_listings").select("*").eq("hhc_product_id", pid).limit(100).execute().data or []


def listing_stats(rows, cfg):
    ok = []
    for r in rows:
        if not r.get("accepted") or r.get("price") is None:
            continue
        price = float(r["price"])
        delivered = float(r["delivered"]) if r.get("delivered") is not None else None  # null = shipping unknown (item price only)
        ok.append({**r, "price": price, "delivered": delivered, "shipping_known": delivered is not None,
                   "comparable": delivered if delivered is not None else price + ml.SHIPPING_FEE})
    return ok, ml.market_stats(ok, int(cfg["sp_min_matches"]), 2)


def manual_listings(rows, cfg):
    """Manual competitor entries as comparable listings (fresh ones only). Always flagged manual, never 'verified' automatically."""
    out, cutoff = [], now().date() - timedelta(days=int(cfg["sp_manual_max_age_days"]))
    for r in rows or []:
        try:
            when = datetime.fromisoformat(str(r["verified_on"])[:10]).date()
        except (KeyError, ValueError):
            continue
        if when < cutoff:
            continue
        price = float(r["price"])
        ship = float(r["shipping"]) if r.get("shipping") is not None else None
        delivered = price + ship if ship is not None else None
        out.append({"store": r["retailer"], "price": price, "shipping": ship, "delivered": delivered, "shipping_known": ship is not None, "accepted": True,
                    "confidence": 1.0, "manual": True, "comparable": delivered if delivered is not None else price + ml.SHIPPING_FEE})
    return out


def evaluate(cost, regular, listings, cfg, manual=None, rule=None):
    """Fresh recommendation from CURRENT cost/price/settings. Source priority: market (auto-verified, enough matches) >
    manual competitor entries > cost-based rule. rec['source'] is None when nothing can be recommended."""
    ok, stats = listing_stats(listings, cfg)
    rec = ml.recommend(cost, regular, stats, cfg)
    conf = round(sum(float(r["confidence"]) for r in ok) / len(ok), 2) if ok else 0.0
    rec["source"] = "market" if stats["enough"] else None
    if stats["enough"]:
        return rec, stats, conf
    entries = manual_listings(manual, cfg)
    if entries:
        mstats = ml.market_stats(entries, 1, 1)
        mrec = ml.recommend(cost, regular, mstats, cfg)
        mrec["source"] = "manual"
        if any(not e["shipping_known"] for e in entries):
            mrec["flags"].append("competitor_shipping_unknown")  # comparison assumes our standard delivery fee; shown separately in the UI
        return mrec, mstats, 1.0
    crec = ml.cost_price(cost, regular, rule, cfg) if rule else None
    if crec and crec["recommended"] is not None:
        return crec, stats, 0.0
    return rec, stats, conf


def usable_listings(pid, row, cfg):
    """Stored automatic listings, only while their scan is fresh and (for MOCK data) never as a basis for live prices."""
    if not row or not row.get("last_scan_at") or is_stale(row, cfg) or (row.get("is_mock") and not market.allow_mock_apply()):
        return []
    return listings_for(pid)


def manual_for(pid):
    return table("manual_competitors").select("*").eq("hhc_product_id", pid).order("created_at", desc=True).limit(50).execute().data or []


def load_rules():
    return table("pricing_rules").select("*").limit(1000).execute().data or []


def rule_for(pid, category, rules):
    """product override > category rule > global default. -> {method,value,ending,scope} or None."""
    cat = str(category or "").casefold()
    for scope, key in (("product", str(pid)), ("category", cat), ("global", "")):
        for r in rules:
            if r["scope"] == scope and str(r["scope_key"]).casefold() == key and r.get("enabled", True):
                return {"method": r["method"], "value": float(r["value"]), "ending": r.get("ending") or "none", "scope": scope}
    return None


def category_of(it, rows):
    return pricing.effective(it[0], rows)["category"] or it[5]


def rec_source_of(rec):
    return rec.get("source")


def promo_state(it, rows, promos):
    return promos.promo_state(it[0], category_of(it, rows)) if promos is not None else None


def custom_price_state(pid):
    """-> (custom_price or None, owned_by_smart_pricing). A price is 'owned' only if the newest live price-history entry produced it."""
    ov = (table("product_overrides").select("custom_price").eq("hhc_product_id", pid).limit(1).execute().data or [{}])[0].get("custom_price")
    if ov is None:
        legacy = pricing.LEGACY_PRICES.get(int(pid))
        return (float(legacy), False) if legacy is not None else (None, False)
    hist = table("price_history").select("*").eq("hhc_product_id", pid).order("created_at", desc=True).limit(20).execute().data or []
    last = next((h for h in hist if not h.get("rolled_back_at") and h["source"] != "rollback"), None)
    return float(ov), bool(last and last.get("new_price") is not None and abs(float(last["new_price"]) - float(ov)) < 0.01)


def rec_fresh(row, cfg):
    t = pricing.parse_ts(row.get("rec_at")) if row else None
    return t is not None and now() - t <= timedelta(hours=int(cfg["sp_cache_ttl_hours"]))


def is_stale(row, cfg):
    t = pricing.parse_ts(row.get("last_scan_at")) if row else None
    return t is None or now() - t > timedelta(hours=int(cfg["sp_cache_ttl_hours"]))




# --------------------------------------------------------------------------- applying prices (approval + automatic)
def apply_price(actor, pid, source, cfg, *, expect_version=None, expect_price=None, replace_existing=False, job_created_by=None):
    """The ONLY place a recommended price becomes a live regular price. Raises Reject with a clear reason, never fails open."""
    idx, by_id = items_by_id()
    it = by_id.get(pid)
    if not it:
        raise Reject("Product is no longer in the supplier catalog.")
    row = state_row(pid)
    if not row or row.get("recommended_price") is None:
        raise Reject("No recommendation for this product. Scan it first.")
    if expect_version is not None and int(row["version"]) != int(expect_version):
        raise Reject("This product changed since you loaded it (new scan, lock or price). Refresh and review again.")
    if row.get("price_locked"):
        raise Reject("Price is locked. Unlock it first.")
    if row.get("is_mock") and (row.get("rec_source") or "market") == "market" and not market.allow_mock_apply():
        raise Reject("Recommendation is based on MOCK data, which is never applied to live prices.")
    rec_source = row.get("rec_source") or "market"
    stamp = pricing.parse_ts(row.get("last_scan_at") if rec_source == "market" else row.get("rec_at"))
    if stamp is None or now() - stamp > timedelta(hours=int(cfg["sp_cache_ttl_hours"])):
        raise Reject("Market data is stale. Rescan before approving." if rec_source == "market" else "This recommendation is stale. Preview it again before approving.")
    rows = _m().override_cache.load(force=True)
    promo = promo_state(it, rows, _m().promo_cache.current())
    if promo:
        raise Reject(f"Protected: this product is in {'an active' if promo == 'active' else 'a scheduled'} promotion. End or exclude it first; its regular price is not changed automatically.")
    cost, regular = it[7], regular_of(it, rows)
    if not cost or cost <= 0:
        raise Reject("Supplier cost is unknown, so profit cannot be verified.")
    if row.get("cost_at_scan") is None or abs(float(row["cost_at_scan"]) - cost) > 0.5:
        raise Reject("Supplier cost changed since the scan. Rescan before approving.")
    if row.get("regular_at_scan") is None or abs(float(row["regular_at_scan"]) - regular) > 0.5:
        raise Reject("The regular price was changed since the scan. Rescan before approving.")
    rec, stats, conf = evaluate(cost, regular, usable_listings(pid, row, cfg), cfg, manual_for(pid), rule_for(pid, category_of(it, rows), load_rules()))
    new = rec["recommended"]
    if rec.get("source") != rec_source:
        raise Reject("The basis of this recommendation changed (competitor data or pricing rules). Review it again.")
    if new is None or rec["flags"] and any(f.startswith(("pricing_config_missing", "supplier_cost")) for f in rec["flags"]):
        raise Reject("Profit cannot be verified (fees, shipping or profit floor not configured).")
    if expect_price is not None and abs(float(expect_price) - new) > 0.5:
        raise Reject(f"The recommendation is now Rs. {new:,.0f} (was Rs. {float(expect_price):,.0f}) because costs, prices or settings changed. Review again.")
    floor = rec["floor"]
    if floor is None or new < floor or new <= cost:
        raise Reject("Price would fall below the profit floor.")
    if new == regular:
        raise Reject("The recommended price equals the current price.")
    if source == "auto":
        verified = [l for l in listings_for(pid) if l.get("accepted")]
        if rec_source != "market" or not stats["enough"] or conf < float(cfg["sp_auto_min_confidence"]):
            raise Reject("Automatic repricing needs enough high-confidence automatically verified market matches.")
        if not verified or not all(str(l.get("price_source") or "").startswith("product page") for l in verified):
            raise Reject("Automatic repricing needs prices verified on the competitor's own product page.")
    prev, owned = custom_price_state(pid)
    if prev is not None and not owned and not replace_existing:
        raise Reject(f"existing_custom_price: this product has a manually set price of Rs. {prev:,.0f}. Approve again with 'replace existing manual prices' to overwrite it.")
    details = {"source": rec_source, "replaced_manual_price": bool(prev is not None and not owned), "old_regular": regular, "new_regular": new, "cost": cost, "floor": floor, "confidence": conf, "classification": rec["classification"],
               "market_median_delivered": stats["median"], "matches": stats["matches"], "stores": stats["stores"], "flags": rec["flags"], "provider": row.get("provider")}
    audit(actor, f"smartprice.{source}", "product", pid, details)
    upsert_override(actor, pid, {"custom_price": new})
    _m().override_cache.invalidate()
    hid = str(uuid.uuid4())
    table("price_history").insert({"id": hid, "hhc_product_id": pid, "old_price": prev, "new_price": new, "source": source, "details": details, "actor": actor.id}).execute()
    table("smart_pricing").update({"version": int(row["version"]) + 1, "regular_at_scan": new, "classification": "cost_based" if rec_source == "cost" else "competitive",
                                   "updated_by": actor.id, "updated_at": iso()}).eq("hhc_product_id", pid).execute()
    return {"product_id": pid, "old": regular, "new": new, "history_id": hid, "source": rec_source}


# --------------------------------------------------------------------------- scanning
def clean_query(name):
    return " ".join(str(name).split()[:14])[:120]


async def scan_product(provider, pid, cfg, semaphore, force=False):
    """Scan one product. Returns 'cached' | 'scanned'. Raises ProviderError / BudgetExceeded."""
    idx, by_id = items_by_id()
    it = by_id.get(pid)
    if not it:
        raise market.ProviderError(f"Product {pid} is not in the catalog.")
    row = await asyncio.to_thread(state_row, pid)
    if row and not force and not is_stale(row, cfg) and row.get("provider") == provider.name:
        return "cached"
    rows = _m().override_cache.load()
    regular = regular_of(it, rows)
    lim = limits(cfg)
    reserved = provider.max_credits  # worst case is reserved BEFORE the request; settled to the actual charge afterwards
    await budget.reserve(provider.name, reserved, provider.cost_per_credit, *lim)
    credits = reserved
    try:
        async with semaphore:
            raw, credits = await asyncio.wait_for(provider.query(it[1], hint_price=regular), timeout=90)
    except asyncio.TimeoutError:
        raise market.ProviderError("The market data lookup timed out.")
    finally:
        await budget.settle(provider.name, reserved, credits, provider.cost_per_credit)
    listings = ml.sanitize(raw, it[1], it[7], float(cfg["sp_min_confidence"]))
    for l in listings:
        l["provider"] = provider.name
    manual, rules = await asyncio.to_thread(manual_for, pid), await asyncio.to_thread(load_rules)
    rec, stats, conf = evaluate(it[7], regular, listings, cfg, manual, rule_for(pid, category_of(it, rows), rules))
    conf = conf or None
    stamp = iso()

    def write():
        table("market_listings").delete().eq("hhc_product_id", pid).execute()
        if listings:
            table("market_listings").insert([{
                "hhc_product_id": pid, "provider": provider.name, "is_mock": provider.is_mock, "store": l.get("store"), "title": str(l.get("title") or "")[:300],
                "url": l.get("url"), "price": l["price"], "shipping": l["shipping"], "delivered": l["delivered"], "in_stock": l.get("in_stock"), "price_source": l.get("price_source"),
                "confidence": l["confidence"], "accepted": l["accepted"], "reject_reason": l["reject_reason"], "match_reasons": l["match_reasons"], "fetched_at": stamp,
            } for l in listings[:60]]).execute()
        fields = {"classification": rec["classification"], "recommended_price": rec["recommended"], "floor_price": rec["floor"], "confidence": conf,
                  "flags": rec["flags"], "rec_source": rec.get("source"), "rec_at": stamp, "market": {k: (round(v, 2) if isinstance(v, float) else v) for k, v in stats.items()},
                  "cost_at_scan": it[7], "regular_at_scan": regular, "provider": provider.name, "is_mock": provider.is_mock,
                  "last_scan_at": stamp, "scan_error": None, "updated_at": stamp}
        if row:
            table("smart_pricing").update({**fields, "version": int(row["version"]) + 1}).eq("hhc_product_id", pid).execute()
        else:
            table("smart_pricing").insert({"hhc_product_id": pid, **fields, "version": 1}).execute()
    await asyncio.to_thread(write)
    return "scanned"


def resolve_targets(body, cfg, limit):
    """Product ids for a scan request: explicit ids and/or a category, capped at the configured batch size."""
    idx, by_id = items_by_id()
    rows = _m().override_cache.load()
    ids = []
    if body.product_ids:
        ids = [i for i in dict.fromkeys(body.product_ids) if i in by_id]
    elif body.category:
        ids = [t[0][0] for t in idx.targets(rows, None, [body.category])]
    return ids, limit


async def run_job(job_id, provider):
    cfg = load_cfg()
    sem = asyncio.Semaphore(CONCURRENCY)
    job = (await asyncio.to_thread(lambda: table("pricing_jobs").select("*").eq("id", job_id).limit(1).execute().data))[0]
    ids = [int(i) for i in job["product_ids"]]
    force = bool((job.get("message") or "") == "force")
    done = failed = requests = 0
    status, message, streak = "done", None, 0
    await asyncio.to_thread(lambda: table("pricing_jobs").update({"status": "running", "heartbeat_at": iso(), "message": None}).eq("id", job_id).execute())
    actor = SimpleNamespace(id=job.get("created_by"), ip=None, email=None, role="system", preferences={})
    for pid in ids:
        cur = (await asyncio.to_thread(lambda: table("pricing_jobs").select("status").eq("id", job_id).limit(1).execute().data) or [{}])[0].get("status")
        cfg = load_cfg()
        if cur == "cancelled":
            return
        if job["kind"] == "scheduled" and cfg["sp_kill_switch"]:
            status, message = "cancelled", "Stopped by the automation kill switch."
            break
        try:
            result = await scan_product(provider, pid, cfg, sem, force)
            requests += result == "scanned"
            streak = 0
            if result == "scanned" and cfg["sp_auto_enabled"] and not cfg["sp_kill_switch"]:
                try:
                    await asyncio.to_thread(apply_price, actor, pid, "auto", cfg)
                except Reject as why:
                    logger.info("auto reprice skipped product=%s reason=%s", pid, why)
        except market.BudgetExceeded as error:
            status, message = "stopped_budget", str(error)
            break
        except (market.ProviderError, asyncio.TimeoutError) as error:
            failed += 1
            streak += 1
            message = str(error) or "Market data request timed out."
            await asyncio.to_thread(lambda: table("smart_pricing").upsert({"hhc_product_id": pid, "scan_error": message[:300], "updated_at": iso()}, on_conflict="hhc_product_id").execute())
            if streak >= 3 or "rejected the API key" in message:
                status = "failed"
                message = f"Stopped after repeated failures: {message}"
                break
        except Exception as error:  # never leave a job 'running' forever
            logger.error("scan failed product=%s err=%s", pid, type(error).__name__)
            failed += 1
            message = f"Unexpected error ({type(error).__name__})."
        done += 1
        await asyncio.to_thread(lambda: table("pricing_jobs").update({"done": done, "failed": failed, "requests": requests, "heartbeat_at": iso(), "message": message}).eq("id", job_id).execute())
    if status == "done" and failed and failed == done:
        status = "failed"
    await asyncio.to_thread(lambda: table("pricing_jobs").update({"status": status, "done": done, "failed": failed, "requests": requests, "message": message,
                                                                  "finished_at": iso(), "heartbeat_at": iso()}).eq("id", job_id).execute())


def active_job():
    rows = table("pricing_jobs").select("*").in_("status", ["queued", "running"]).limit(1).execute().data or []
    if rows:
        job = rows[0]
        beat = pricing.parse_ts(job.get("heartbeat_at") or job.get("created_at"))
        if (not beat or now() - beat > timedelta(seconds=STALE_JOB_SECONDS)) and not any(not t.done() for t in _tasks):
            table("pricing_jobs").update({"status": "failed", "message": "Interrupted (server restarted). Start a new scan; cached results are kept.", "finished_at": iso()}).eq("id", job["id"]).execute()
            return None
        return job
    return None


def start_job(ids, created_by, kind, force=False, est_cost=0.0):
    """Create the single active job and launch it in the running event loop (no external worker)."""
    if active_job():
        raise HTTPException(status_code=409, detail="A scan is already running. Wait for it to finish or cancel it.")
    provider = market.get_provider()
    job_id = str(uuid.uuid4())
    try:
        table("pricing_jobs").insert({"id": job_id, "status": "queued", "kind": kind, "product_ids": ids, "total": len(ids), "est_cost_usd": round(est_cost, 4),
                                      "created_by": created_by, "heartbeat_at": iso(), "message": "force" if force else None}).execute()
    except Exception:
        raise HTTPException(status_code=409, detail="A scan is already running.")
    task = asyncio.get_running_loop().create_task(run_job(job_id, provider))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return job_id


# --------------------------------------------------------------------------- serialization
def serialize(it, rows, promos, st, cfg):
    cost, regular = it[7], regular_of(it, rows)
    cat = pricing.effective(it[0], rows)["category"] or it[5]
    promo = promos.promo_state(it[0], cat) if promos is not None else None
    custom = (rows.get(it[0]) or {}).get("custom_price")
    deal = promos.deal(it[0], cat, regular, cost) if promos else None
    sale = deal["price"] if deal else None
    rec = st.get("recommended_price") if st else None
    fee, ship = cfg.get("sp_fee_percent"), cfg.get("sp_shipping_cost")
    cur_profit = ml.net_profit(regular, cost, fee, ship)
    new_profit = ml.net_profit(rec, cost, fee, ship) if rec else None
    market_info = (st or {}).get("market") or {}
    return {
        "id": it[0], "name": it[1], "image": it[3], "category": cat, "supplier_cost": cost or None, "regular_price": regular, "sale_price": sale,
        "promo_active": deal is not None, "promo_state": promo, "has_custom_price": custom is not None or it[0] in pricing.LEGACY_PRICES,
        "rec_source": (st.get("rec_source") or "market") if st and st.get("recommended_price") is not None else None, "locked": bool(st and st.get("price_locked")), "watch": bool(st and st.get("watch")),
        "classification": st.get("classification") if st else None, "recommended_price": rec, "floor_price": st.get("floor_price") if st else None,
        "current_net_profit": round(cur_profit, 2) if cur_profit is not None else None,
        "est_net_profit": round(new_profit, 2) if new_profit is not None else None,
        "est_margin_percent": round(new_profit / rec * 100, 1) if new_profit is not None and rec else None,
        "change_percent": round((rec - regular) / regular * 100, 1) if rec and regular else None,
        "confidence": float(st["confidence"]) if st and st.get("confidence") is not None else None,
        "matches": market_info.get("matches"), "stores": market_info.get("stores"),
        "market": {k: market_info.get(k) for k in ("low", "median", "high")}, "flags": (st or {}).get("flags") or [],
        "last_scan_at": st.get("last_scan_at") if st else None, "rec_at": st.get("rec_at") if st else None,
        "stale": bool(st and ((st.get("rec_source") or "market") == "market" and st.get("last_scan_at") and is_stale(st, cfg)
                              or (st.get("rec_source") in ("manual", "cost") and not rec_fresh(st, cfg)))),
        "is_mock": bool(st and st.get("is_mock")), "provider": st.get("provider") if st else None, "scan_error": st.get("scan_error") if st else None,
        "version": int(st["version"]) if st else 0,
        "approvable": bool(st and rec and not promo and not st.get("price_locked") and rec != regular
                           and not (st.get("is_mock") and (st.get("rec_source") or "market") == "market" and not market.allow_mock_apply())),
    }


# --------------------------------------------------------------------------- routes
@router.get("/overview")
def overview(admin: Admin = Depends(require_admin)):
    cfg = load_cfg()
    provider = market.get_provider()
    left, used, spent, credits = budget.remaining(provider.name, provider.max_credits, provider.cost_per_credit, *limits(cfg))
    job = active_job() or (table("pricing_jobs").select("*").order("created_at", desc=True).limit(1).execute().data or [None])[0]
    missing = [k for k in ("sp_fee_percent", "sp_shipping_cost", "sp_min_profit", "sp_min_margin_percent") if cfg.get(k) is None]
    idx = _m().catalog_index
    cats = sorted({it[5] for it in idx.items}) if idx.ready else []
    return {"provider": {"name": provider.name, "configured": provider.configured(), "is_mock": provider.is_mock, "cost_per_request_usd": provider.cost_per_request,
                                                                                                                                                                       "credits_per_request": provider.est_credits, "max_credits_per_request": provider.max_credits, "mode": getattr(provider, "mode", None)},
            "settings": cfg, "missing_config": missing, "categories": cats,
            "usage": {"requests_today": used, "spend_today_usd": round(spent, 4), "requests_left": left, "credits_today": credits,
                      "credit_limit": int(cfg["sp_daily_credit_limit"]), "credits_left": max(int(cfg["sp_daily_credit_limit"]) - credits, 0),
                      "spend_limit_usd": float(cfg["sp_daily_spend_limit_usd"]), "spend_left_usd": round(max(float(cfg["sp_daily_spend_limit_usd"]) - spent, 0), 4)},
            "job": job, "mock_apply_allowed": market.allow_mock_apply()}


@router.get("/products")
def list_products(q: str = "", category: str = "", classification: str = "", page: int = 1, admin: Admin = Depends(require_admin)):
    cfg = load_cfg()
    idx, by_id = items_by_id()
    rows = _m().override_cache.load()
    promos = _m().promo_cache.current()
    page = max(1, min(page, 500))
    if classification:
        if classification not in ("overpriced", "underpriced", "competitive", "insufficient_data", "no_match", "cost_based", "unscanned"):
            raise HTTPException(status_code=400, detail="Unknown classification.")
        if classification == "unscanned":
            known = {r["hhc_product_id"] for r in table("smart_pricing").select("hhc_product_id").limit(5000).execute().data or []}
            ids = [i for i in by_id if i not in known]
        else:
            ids = [r["hhc_product_id"] for r in table("smart_pricing").select("hhc_product_id").eq("classification", classification).limit(2000).execute().data or []]
        ids = [i for i in ids if i in by_id and (not category or (pricing.effective(i, rows)["category"] or by_id[i][5]).casefold() == category.casefold())]
        if q:
            ql = q.casefold()
            ids = [i for i in ids if ql in by_id[i][1].casefold()]
        total, ids = len(ids), ids[(page - 1) * PAGE: page * PAGE]
    else:
        res = idx.page(rows, category.strip().lower() or None, "featured", page, size=PAGE, query=q[:100], promos=promos)
        total, ids = res["total"], [p["id"] for p in res["data"]]
    states = {r["hhc_product_id"]: r for r in (table("smart_pricing").select("*").in_("hhc_product_id", ids).execute().data if ids else [])}
    return {"products": [serialize(by_id[i], rows, promos, states.get(i), cfg) for i in ids if i in by_id], "total": total, "page": page, "page_size": PAGE}


@router.get("/products/{pid}")
def product_detail(pid: int, admin: Admin = Depends(require_admin)):
    cfg = load_cfg()
    idx, by_id = items_by_id()
    if pid not in by_id:
        raise HTTPException(status_code=404, detail="Product not found.")
    st = state_row(pid)
    listings = sorted(listings_for(pid), key=lambda r: (not r.get("accepted"), float(r.get("delivered") or 0)))
    hist = table("price_history").select("*").eq("hhc_product_id", pid).order("created_at", desc=True).limit(20).execute().data or []
    latest = next((h for h in hist if not h.get("rolled_back_at") and h["source"] != "rollback"), None)
    rows = _m().override_cache.load()
    custom, owned = custom_price_state(pid)
    return {"product": serialize(by_id[pid], rows, _m().promo_cache.current(), st, cfg),
            "manual": [{**{k: m.get(k) for k in ("id", "retailer", "url", "price", "shipping", "variant", "verified_on", "created_at")},
                        "stale": not manual_listings([m], cfg)} for m in manual_for(pid)],
            "rule": rule_for(pid, category_of(by_id[pid], rows), load_rules()), "custom_price": custom, "custom_price_owned": owned,
            "listings": [{k: l.get(k) for k in ("store", "title", "url", "price", "shipping", "delivered", "in_stock", "confidence", "accepted", "reject_reason",
                                               "match_reasons", "fetched_at", "provider", "is_mock", "price_source")} for l in listings],
            "history": [{**{k: h.get(k) for k in ("id", "old_price", "new_price", "source", "created_at", "rolled_back_at")}, "can_rollback": latest is not None and h["id"] == latest["id"]} for h in hist]}


class TargetBody(BaseModel):
    product_ids: list[int] = Field(default_factory=list, max_length=500)
    category: str | None = Field(default=None, max_length=120)
    force: bool = False


def plan_scan(body, cfg):
    provider = market.get_provider()
    ids, _ = resolve_targets(body, cfg, None)
    if not ids:
        raise HTTPException(status_code=400, detail="Select products or a category to scan.")
    wanted = set(ids)  # one bounded read (no giant IN list in the URL), filtered locally
    states = {r["hhc_product_id"]: r for r in table("smart_pricing").select("hhc_product_id,last_scan_at,provider").limit(20000).execute().data or [] if r["hhc_product_id"] in wanted}
    fresh = [] if body.force else [i for i in ids if i in states and not is_stale(states[i], cfg) and states[i].get("provider") == provider.name]
    todo = [i for i in ids if i not in set(fresh)]
    batch = int(cfg["sp_batch_size"])
    chosen = todo[:batch]
    left, used, spent, credits = budget.remaining(provider.name, provider.max_credits, provider.cost_per_credit, *limits(cfg))
    return provider, {"matching": len(ids), "cached_skipped": len(fresh), "to_scan": len(chosen), "deferred_over_batch_size": max(len(todo) - batch, 0),
                      "estimated_requests": len(chosen), "estimated_credits": len(chosen) * provider.est_credits, "max_credits": len(chosen) * provider.max_credits,
                      "estimated_cost_usd": round(len(chosen) * provider.cost_per_request, 4),
                      "requests_left_today": left, "allowed": provider.configured() and 0 < len(chosen) <= left, "provider": provider.name, "is_mock": provider.is_mock,
                      "reason": None if not provider.configured() or len(chosen) == 0 or len(chosen) <= left else "Daily request/spend limit would be exceeded."}, chosen


@router.post("/estimate")
def estimate(body: TargetBody, admin: Admin = Depends(require_admin)):
    provider, est, _ = plan_scan(body, load_cfg())
    if not provider.configured():
        est["reason"] = "No market data provider is configured (SMART_PRICING_PROVIDER)."
    elif est["to_scan"] == 0:
        est["reason"] = "Everything selected is already cached and fresh."
    return est


class ScanBody(TargetBody):
    confirm: bool = False


@router.post("/scan")
async def scan(body: ScanBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 10)
    if not body.confirm:
        raise HTTPException(status_code=400, detail="Confirm the estimated usage before scanning.")
    cfg = load_cfg()
    provider, est, chosen = plan_scan(body, cfg)
    if not provider.configured():
        raise HTTPException(status_code=400, detail="No market data provider is configured. Set SMART_PRICING_PROVIDER on the server.")
    if not chosen:
        raise HTTPException(status_code=400, detail="Everything selected is already cached and fresh.")
    if len(chosen) > est["requests_left_today"]:
        raise HTTPException(status_code=429, detail="Daily API request or spending limit would be exceeded.")
    audit(admin, "smartprice.scan", "product", None, {"count": len(chosen), "provider": provider.name, "estimated_cost_usd": est["estimated_cost_usd"], "category": body.category})
    job_id = start_job(chosen, admin.id, "manual", body.force, est["estimated_cost_usd"])
    return {"ok": True, "job_id": job_id, **est}


@router.get("/jobs/current")
def current_job(admin: Admin = Depends(require_admin)):
    job = active_job() or (table("pricing_jobs").select("*").order("created_at", desc=True).limit(1).execute().data or [None])[0]
    return {"job": job}


@router.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    try:
        uuid.UUID(job_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Job not found.")
    audit(admin, "smartprice.cancel", "job", job_id, {})
    res = table("pricing_jobs").update({"status": "cancelled", "message": "Cancelled by an admin.", "finished_at": iso()}).eq("id", job_id).in_("status", ["queued", "running"]).execute()
    if not res.data:
        raise HTTPException(status_code=409, detail="That scan is not running.")
    return {"ok": True}


class ApproveItem(BaseModel):
    product_id: int = Field(gt=0)
    version: int = Field(ge=0)
    recommended_price: float = Field(gt=0)
    replace_existing: bool = False


class ApproveBody(BaseModel):
    items: list[ApproveItem] = Field(min_length=1, max_length=100)


@router.post("/approve")
def approve(body: ApproveBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 10)
    cfg = load_cfg()
    results = []
    for item in body.items:
        try:
            r = apply_price(admin, item.product_id, "approval", cfg, expect_version=item.version, expect_price=item.recommended_price,
                            replace_existing=item.replace_existing)
            results.append({"product_id": item.product_id, "ok": True, "old": r["old"], "new": r["new"], "source": r["source"]})
        except Reject as why:
            msg = str(why)
            results.append({"product_id": item.product_id, "ok": False, "error": msg.split(": ", 1)[1] if msg.startswith("existing_custom_price") else msg,
                            "code": "existing_custom_price" if msg.startswith("existing_custom_price") else None})
    return {"results": results, "applied": sum(1 for r in results if r["ok"]), "rejected": sum(1 for r in results if not r["ok"])}


class LockBody(BaseModel):
    product_id: int = Field(gt=0)
    locked: bool
    reason: str | None = Field(default=None, max_length=200)


@router.post("/lock")
def lock(body: LockBody, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    audit(admin, "smartprice.lock" if body.locked else "smartprice.unlock", "product", body.product_id, {"reason": body.reason})
    row = state_row(body.product_id)
    fields = {"price_locked": body.locked, "lock_reason": body.reason if body.locked else None, "updated_by": admin.id, "updated_at": iso()}
    if row:
        table("smart_pricing").update({**fields, "version": int(row["version"]) + 1}).eq("hhc_product_id", body.product_id).execute()
    else:
        table("smart_pricing").insert({"hhc_product_id": body.product_id, **fields, "version": 1}).execute()
    return {"ok": True}


class WatchBody(BaseModel):
    product_id: int = Field(gt=0)
    watch: bool


@router.post("/watch")
def watch(body: WatchBody, admin: Admin = Depends(require_admin)):
    write_limit(admin)
    audit(admin, "smartprice.watch", "product", body.product_id, {"watch": body.watch})
    row = state_row(body.product_id)
    if row:
        table("smart_pricing").update({"watch": body.watch, "updated_at": iso()}).eq("hhc_product_id", body.product_id).execute()
    else:
        table("smart_pricing").insert({"hhc_product_id": body.product_id, "watch": body.watch, "version": 1}).execute()
    return {"ok": True}


# --------------------------------------------------------------------------- pricing rules (global default > category > product override)
RULE_LIMITS = {"fixed_profit": (0, 1_000_000), "markup_percent": (0, 1000), "target_margin": (0, 90)}


class RuleBody(BaseModel):
    scope: str = Field(pattern="^(global|category|product)$")
    key: str = Field(default="", max_length=120)
    method: str = Field(pattern="^(fixed_profit|markup_percent|target_margin)$")
    value: float
    ending: str = Field(default="none", pattern="^(none|99|49|999)$")
    enabled: bool = True


class RuleKey(BaseModel):
    scope: str = Field(pattern="^(global|category|product)$")
    key: str = Field(default="", max_length=120)


def clean_rule_key(scope, key, by_id, rows):
    key = (key or "").strip()
    if scope == "global":
        return ""
    if scope == "product":
        if not key.isdigit() or int(key) not in by_id:
            raise HTTPException(status_code=400, detail="Unknown product.")
        return str(int(key))
    cats = {category_of(it, rows).casefold() for it in by_id.values()}
    if key.casefold() not in cats:
        raise HTTPException(status_code=400, detail="Unknown category.")
    return key.casefold()


@router.get("/rules")
def get_rules(admin: Admin = Depends(require_admin)):
    return {"rules": [{k: r.get(k) for k in ("scope", "scope_key", "method", "value", "ending", "enabled", "updated_at")} for r in load_rules()],
            "methods": list(RULE_LIMITS), "endings": list(ml.ENDINGS)}


@router.post("/rules")
def save_rule(body: RuleBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    lo, hi = RULE_LIMITS[body.method]
    if not (lo <= body.value <= hi) or body.value != body.value:
        raise HTTPException(status_code=400, detail=f"Value for {body.method.replace('_', ' ')} must be between {lo} and {hi}.")
    idx, by_id = items_by_id()
    key = clean_rule_key(body.scope, body.key, by_id, _m().override_cache.load())
    audit(admin, "smartprice.rule", "rule", f"{body.scope}:{key}", {"method": body.method, "value": body.value, "ending": body.ending, "enabled": body.enabled})
    fields = {"method": body.method, "value": body.value, "ending": body.ending, "enabled": body.enabled, "updated_by": admin.id, "updated_at": iso()}
    existing = table("pricing_rules").select("scope").eq("scope", body.scope).eq("scope_key", key).limit(1).execute().data
    if existing:
        table("pricing_rules").update(fields).eq("scope", body.scope).eq("scope_key", key).execute()
    else:
        table("pricing_rules").insert({"scope": body.scope, "scope_key": key, **fields}).execute()
    return {"ok": True}


@router.post("/rules/delete")
def delete_rule(body: RuleKey, admin: Admin = Depends(require_admin)):
    write_limit(admin, 20)
    idx, by_id = items_by_id()
    key = clean_rule_key(body.scope, body.key, by_id, _m().override_cache.load())
    audit(admin, "smartprice.rule_delete", "rule", f"{body.scope}:{key}", {})
    table("pricing_rules").delete().eq("scope", body.scope).eq("scope_key", key).execute()
    return {"ok": True}


# --------------------------------------------------------------------------- manual competitor prices
class ManualBody(BaseModel):
    product_id: int = Field(gt=0)
    retailer: str = Field(min_length=2, max_length=80)
    url: str = Field(min_length=8, max_length=500)
    price: float = Field(gt=0, lt=10_000_000)
    shipping: float | None = Field(default=None, ge=0, lt=100_000)
    variant: str | None = Field(default=None, max_length=120)
    verified_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


def refresh_rec(it, cfg, rows, rules, promos=None):
    """Recompute the NON-market (manual / cost-based) recommendation for one product and store it. Uses no API credits.
    A fresh market-based recommendation is left untouched. Returns the stored state row (or None)."""
    pid = it[0]
    row = state_row(pid)
    regular, cat = regular_of(it, rows), category_of(it, rows)
    rec, stats, conf = evaluate(it[7], regular, usable_listings(pid, row, cfg), cfg, manual_for(pid), rule_for(pid, cat, rules))
    if rec.get("source") == "market" and row and (row.get("rec_source") or "market") == "market" and row.get("recommended_price") is not None:
        return row
    stamp = iso()
    fields = {"classification": rec["classification"], "recommended_price": rec["recommended"], "floor_price": rec["floor"], "confidence": None,
              "flags": rec["flags"], "rec_source": rec.get("source") if rec["recommended"] is not None else None, "rec_at": stamp,
              "market": {k: (round(v, 2) if isinstance(v, float) else v) for k, v in stats.items()},
              "cost_at_scan": it[7], "regular_at_scan": regular, "updated_at": stamp}
    if row:
        table("smart_pricing").update({**fields, "version": int(row["version"]) + 1}).eq("hhc_product_id", pid).execute()
    else:
        table("smart_pricing").insert({"hhc_product_id": pid, **fields, "version": 1}).execute()
    return state_row(pid)


@router.post("/manual")
def add_manual(body: ManualBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 30)
    idx, by_id = items_by_id()
    if body.product_id not in by_id:
        raise HTTPException(status_code=404, detail="Product not found.")
    ok, why = market_pages.classify_url(body.url.strip())
    if not ok:
        raise HTTPException(status_code=400, detail=f"Enter the competitor's individual product page URL ({why}).")
    try:
        when = datetime.fromisoformat(body.verified_on).date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid verification date.")
    if when > now().date() or when < now().date() - timedelta(days=365):
        raise HTTPException(status_code=400, detail="Verification date must be within the last 12 months and not in the future.")
    entry = {"id": str(uuid.uuid4()), "hhc_product_id": body.product_id, "retailer": body.retailer.strip(), "url": body.url.strip(), "price": body.price,
             "shipping": body.shipping, "variant": (body.variant or "").strip() or None, "verified_on": body.verified_on, "created_by": admin.id}
    audit(admin, "smartprice.manual_add", "product", body.product_id, {k: entry[k] for k in ("retailer", "url", "price", "shipping", "variant", "verified_on")})
    table("manual_competitors").insert(entry).execute()
    rows = _m().override_cache.load()
    st = refresh_rec(by_id[body.product_id], load_cfg(), rows, load_rules())
    return {"ok": True, "id": entry["id"], "recommended_price": st.get("recommended_price") if st else None, "source": st.get("rec_source") if st else None}


class ManualDelete(BaseModel):
    id: str


@router.post("/manual/delete")
def delete_manual(body: ManualDelete, admin: Admin = Depends(require_admin)):
    write_limit(admin, 30)
    try:
        uuid.UUID(body.id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Entry not found.")
    row = (table("manual_competitors").select("*").eq("id", body.id).limit(1).execute().data or [None])[0]
    if not row:
        raise HTTPException(status_code=404, detail="Entry not found.")
    audit(admin, "smartprice.manual_delete", "product", row["hhc_product_id"], {"retailer": row["retailer"], "price": row["price"]})
    table("manual_competitors").delete().eq("id", body.id).execute()
    idx, by_id = items_by_id()
    if row["hhc_product_id"] in by_id:
        refresh_rec(by_id[row["hhc_product_id"]], load_cfg(), _m().override_cache.load(), load_rules())
    return {"ok": True}


# --------------------------------------------------------------------------- cost-based bulk preview (never calls a provider, never spends credits)
PREVIEW_MAX = 100


@router.post("/cost/preview")
def cost_preview(body: TargetBody, admin: Admin = Depends(require_admin)):
    write_limit(admin, 10)
    cfg = load_cfg()
    idx, by_id = items_by_id()
    ids, _ = resolve_targets(body, cfg, None)
    if not ids:
        raise HTTPException(status_code=400, detail="Select products or a category.")
    chosen = ids[:PREVIEW_MAX]
    audit(admin, "smartprice.cost_preview", "product", None, {"count": len(chosen), "category": body.category})
    rows, rules, promos = _m().override_cache.load(), load_rules(), _m().promo_cache.current()
    out = []
    for pid in chosen:
        it = by_id[pid]
        st = refresh_rec(it, cfg, rows, rules)
        s = serialize(it, rows, promos, st, cfg)
        custom, owned = custom_price_state(pid)
        rule = rule_for(pid, s["category"], rules)
        note = None
        if s["locked"]:
            note = "Price locked"
        elif s["promo_state"]:
            note = "Active promotion" if s["promo_state"] == "active" else "Scheduled promotion"
        elif s["recommended_price"] is None:
            note = next((f for f in s["flags"]), "No recommendation")
        elif s["recommended_price"] == s["regular_price"]:
            note = "Already at the recommended price"
        out.append({**{k: s[k] for k in ("id", "name", "category", "supplier_cost", "regular_price", "sale_price", "recommended_price", "floor_price", "est_net_profit",
                                         "est_margin_percent", "change_percent", "flags", "version", "rec_source", "promo_state", "locked")},
                    "rule_scope": rule["scope"] if rule else None, "existing_custom_price": custom if not owned else None,
                    "selectable": bool(s["approvable"] and not note and s["rec_source"]), "note": note})
    return {"items": out, "count": len(out), "deferred": max(len(ids) - len(chosen), 0), "credits_used": 0}


@router.post("/history/{history_id}/rollback")
def rollback(history_id: str, admin: Admin = Depends(require_admin)):
    """Guarded: only the newest un-rolled-back change of a product, only if nobody changed the price since, never below the profit floor."""
    write_limit(admin, 10)
    try:
        uuid.UUID(history_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="History entry not found.")
    h = (table("price_history").select("*").eq("id", history_id).limit(1).execute().data or [None])[0]
    if not h:
        raise HTTPException(status_code=404, detail="History entry not found.")
    pid = h["hhc_product_id"]
    hist = table("price_history").select("*").eq("hhc_product_id", pid).order("created_at", desc=True).limit(50).execute().data or []
    latest = next((x for x in hist if not x.get("rolled_back_at") and x["source"] != "rollback"), None)
    if h.get("rolled_back_at") or h["source"] == "rollback" or not latest or latest["id"] != h["id"]:
        raise HTTPException(status_code=409, detail="Only the most recent price change can be rolled back.")
    st = state_row(pid)
    if st and st.get("price_locked"):
        raise HTTPException(status_code=409, detail="Price is locked. Unlock it first.")
    cur = (table("product_overrides").select("custom_price").eq("hhc_product_id", pid).limit(1).execute().data or [{}])[0].get("custom_price")
    if cur is None or abs(float(cur) - float(h["new_price"])) > 0.5:
        raise HTTPException(status_code=409, detail="The price was changed after this entry (manually or by another admin). Rollback refused.")
    idx, by_id = items_by_id()
    it = by_id.get(pid)
    cfg = load_cfg()
    restore = h.get("old_price")
    if it and it[7]:
        floor = ml.profit_floor(it[7], cfg.get("sp_fee_percent"), cfg.get("sp_shipping_cost"), cfg.get("sp_min_profit"), cfg.get("sp_min_margin_percent"))
        target = float(restore) if restore is not None else pricing.selling_price({"id": pid, "salePrice": it[7]}, {})
        if floor is None or target < floor:
            raise HTTPException(status_code=409, detail="Rolling back would price this product below the current profit floor (or profit settings are incomplete).")
    audit(admin, "smartprice.rollback", "product", pid, {"history_id": history_id, "from": float(h["new_price"]), "to": restore})
    upsert_override(admin, pid, {"custom_price": float(restore) if restore is not None else None})
    _m().override_cache.invalidate()
    table("price_history").update({"rolled_back_at": iso(), "rolled_back_by": admin.id}).eq("id", history_id).execute()
    table("price_history").insert({"hhc_product_id": pid, "old_price": h["new_price"], "new_price": restore, "source": "rollback", "details": {"of": history_id}, "actor": admin.id}).execute()
    if st:
        table("smart_pricing").update({"version": int(st["version"]) + 1, "recommended_price": None, "classification": None, "updated_at": iso()}).eq("hhc_product_id", pid).execute()
    return {"ok": True, "restored": restore}


# --------------------------------------------------------------------------- optional scheduled refresh (disabled unless SMART_PRICING_SCHEDULE=true)
def pick_scheduled(cfg):
    """Watched products whose cache expired, capped by batch size and remaining budget. Never the whole catalog."""
    provider = market.get_provider()
    if not provider.configured() or cfg["sp_kill_switch"] or not cfg["sp_auto_enabled"]:
        return []
    left = budget.remaining(provider.name, provider.max_credits, provider.cost_per_credit, *limits(cfg))[0]
    rows = table("smart_pricing").select("*").eq("watch", True).limit(1000).execute().data or []
    due = [r["hhc_product_id"] for r in rows if is_stale(r, cfg) or r.get("provider") != provider.name]
    return due[: min(int(cfg["sp_batch_size"]), left)]


async def scheduled_loop():
    await asyncio.sleep(120)
    while True:
        try:
            cfg = load_cfg()
            ids = await asyncio.to_thread(pick_scheduled, cfg)
            if ids and not await asyncio.to_thread(active_job):
                start_job(ids, None, "scheduled")
        except HTTPException:
            pass  # a scan is already running: never overlap
        except Exception as error:
            logger.error("scheduled pricing pass failed err=%s", type(error).__name__)
        await asyncio.sleep(3600)
