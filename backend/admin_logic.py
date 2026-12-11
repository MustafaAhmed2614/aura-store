"""Pure admin helpers (no network, no database): metrics, reports, CSV, search, notifications.

Business metrics count only REAL supplier orders: not flagged is_test, not a validated_test run and
with a supplier order id. Money is never invented: profit needs the order-time cost snapshot and is
reported as unknown otherwise; settled COD amounts exist only when an admin recorded them.
"""
import csv
import io
import re
from datetime import date, datetime, timedelta, timezone

PKT = timezone(timedelta(hours=5))  # Pakistan has no DST
NOT_BUSINESS_STATUSES = {"validated_test", "validation_failed", "verification_failed", "pending"}
FULFILLMENT_GROUP = {
    None: "pending", "": "pending", "placed": "pending", "verification_pending": "pending",
    "confirmed": "processing", "processing": "processing",
    "shipped": "shipped", "out_for_delivery": "shipped",
    "delivered": "delivered", "cancelled": "cancelled", "returned": "returned",
}
GROUPS = ("pending", "processing", "shipped", "delivered", "cancelled", "returned")
UNCERTAIN_STATUSES = ("submission_unknown", "submitting")


def num(value):
    try:
        return float(value) if value is not None else 0.0
    except (TypeError, ValueError):
        return 0.0


def is_business_order(order):
    return (
        not order.get("is_test")
        and order.get("status") not in NOT_BUSINESS_STATUSES
        and bool(order.get("hhc_order_id"))
    )


def group_of(order):
    return FULFILLMENT_GROUP.get(order.get("fulfillment_status"), "processing")


def parse_ts(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def has_cost(order):
    return order.get("supplier_charge_total") is not None and order.get("total_amount") is not None


def empty_summary():
    return {
        "orders": 0, "submitted_value": 0.0, "delivered_value": 0.0, "active_value": 0.0,
        "cancelled_value": 0.0, "returned_value": 0.0, "settled_cod": 0.0,
        "counts": {g: 0 for g in GROUPS},
        "estimated_profit": 0.0, "estimated_profit_orders": 0, "profit_unknown_orders": 0,
        "delivered_estimated_profit": 0.0, "settled_profit": 0.0, "settled_profit_orders": 0,
    }


def summarize(orders):
    """Aggregate business orders. Cancelled/returned orders are never realized or active revenue."""
    s = empty_summary()
    for o in orders:
        if not is_business_order(o):
            continue
        g = group_of(o)
        amount = num(o.get("total_amount"))
        s["orders"] += 1
        s["counts"][g] += 1
        s["submitted_value"] += amount
        if g == "delivered":
            s["delivered_value"] += amount
        elif g == "cancelled":
            s["cancelled_value"] += amount
        elif g == "returned":
            s["returned_value"] += amount
        else:
            s["active_value"] += amount
        if o.get("cod_settled_amount") is not None:
            s["settled_cod"] += num(o["cod_settled_amount"])
        if g in ("cancelled", "returned"):
            continue
        if has_cost(o):
            profit = amount - num(o["supplier_charge_total"])
            s["estimated_profit"] += profit
            s["estimated_profit_orders"] += 1
            if g == "delivered":
                s["delivered_estimated_profit"] += profit
            if o.get("cod_settled_amount") is not None:
                s["settled_profit"] += num(o["cod_settled_amount"]) - num(o["supplier_charge_total"])
                s["settled_profit_orders"] += 1
        else:
            s["profit_unknown_orders"] += 1
    for key in [k for k, v in s.items() if isinstance(v, float)]:
        s[key] = round(s[key], 2)
    return s


def bucket_key(dt, group):
    local = dt.astimezone(PKT).date()
    if group == "week":
        return (local - timedelta(days=local.weekday())).isoformat()
    if group == "month":
        return local.replace(day=1).isoformat()
    return local.isoformat()


def bucketize(orders, group="day"):
    """Per-period summaries keyed by the period's first local date, sorted ascending."""
    buckets = {}
    for o in orders:
        dt = parse_ts(o.get("created_at"))
        if dt is None or not is_business_order(o):
            continue
        buckets.setdefault(bucket_key(dt, group), []).append(o)
    return [{"period": k, **summarize(v)} for k, v in sorted(buckets.items())]


def parse_date(value, default=None):
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return default


def range_to_utc(start, end):
    """Inclusive local (PKT) date range -> half-open UTC ISO bounds."""
    lo = datetime(start.year, start.month, start.day, tzinfo=PKT).astimezone(timezone.utc)
    hi = datetime(end.year, end.month, end.day, tzinfo=PKT).astimezone(timezone.utc) + timedelta(days=1)
    return lo.isoformat(), hi.isoformat()


# ---------------------------------------------------------------- search / CSV
SEARCH_CHARS = re.compile(r"[^A-Za-z0-9 @.+_\-]")
UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def sanitize_search(q):
    """Strip everything that could alter a PostgREST filter expression (commas, parens, wildcards)."""
    return SEARCH_CHARS.sub("", str(q or ""))[:60].strip()


def search_filter(q):
    q = sanitize_search(q)
    if not q:
        return None
    parts = [f"customer_name.ilike.*{q}*", f"customer_phone.ilike.*{q}*", f"request_id.ilike.*{q}*", f"email.ilike.*{q}*"]
    if q.isdigit():
        parts += [f"hhc_order_id.eq.{q}", f"id.eq.{q}"]
    elif UUID_RE.match(q):
        parts.append(f"id.eq.{q}")
    return ",".join(parts)


def safe_cell(value):
    """CSV cell safe against formula injection (=, +, -, @, tab, CR) in Excel/Sheets."""
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in "=+-@\t\r":
        return "'" + text
    return text


def to_csv(columns, rows):
    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    writer.writerow([label for _, label in columns])
    for row in rows:
        writer.writerow([safe_cell(row.get(key)) for key, _ in columns])
    return "﻿" + buf.getvalue()


# ---------------------------------------------------------------- customers
def customer_key(order):
    import hashlib
    if order.get("user_id"):
        return str(order["user_id"])
    phone = re.sub(r"\D", "", str(order.get("customer_phone") or ""))
    return "guest-" + hashlib.sha256(phone.encode()).hexdigest()[:16] if phone else None


def aggregate_customers(orders):
    """Group business orders per customer (account, or guest by phone). Excludes passwords/tokens by construction."""
    people = {}
    for o in orders:
        if not is_business_order(o):
            continue
        key = customer_key(o)
        if not key:
            continue
        p = people.setdefault(key, {
            "key": key, "guest": not o.get("user_id"), "name": None, "email": None, "phone": None,
            "city": None, "order_count": 0, "delivered_value": 0.0, "last_order_at": None,
        })
        p["order_count"] += 1
        if group_of(o) == "delivered":
            p["delivered_value"] = round(p["delivered_value"] + num(o.get("total_amount")), 2)
        if not p["last_order_at"] or str(o.get("created_at")) > p["last_order_at"]:
            p["last_order_at"] = str(o.get("created_at"))
            p["name"] = o.get("customer_name") or p["name"]
            p["phone"] = o.get("customer_phone") or p["phone"]
            p["city"] = o.get("customer_city") or o.get("city") or p["city"]
            p["email"] = o.get("email") or p["email"]
    return sorted(people.values(), key=lambda p: p["last_order_at"] or "", reverse=True)


def matches_customer(person, q):
    q = sanitize_search(q).lower()
    if not q:
        return True
    return any(q in str(person.get(k) or "").lower() for k in ("name", "email", "phone", "city"))


# ---------------------------------------------------------------- notifications
STATUS_NOTIFY = {"shipped", "delivered", "cancelled", "returned", "out_for_delivery"}


def build_notifications(orders, history, since_iso):
    """Candidate notifications. `dedupe_key` is unique in the table, so re-scans never duplicate."""
    out = []
    for o in orders:
        oid = str(o.get("id"))
        ref = str(o.get("hhc_order_id") or o.get("request_id") or oid)[:24]
        created = str(o.get("created_at") or "")
        if is_business_order(o) and created >= since_iso:
            out.append({"kind": "new_order", "dedupe_key": f"new_order:{oid}", "order_id": oid,
                        "title": "New live order", "body": f"Supplier order {ref} for PKR {num(o.get('total_amount')):,.0f}"})
        if o.get("status") == "submission_unknown":
            out.append({"kind": "uncertain_submission", "dedupe_key": f"uncertain:{oid}", "order_id": oid,
                        "title": "Uncertain submission", "body": f"Order {ref} needs manual reconciliation"})
        if o.get("cancellation_status") == "requested" and o.get("cancellation_requested_at"):
            out.append({"kind": "cancellation_request", "dedupe_key": f"cancel:{oid}:{o['cancellation_requested_at']}",
                        "order_id": oid, "title": "Cancellation request", "body": f"Customer asked to cancel order {ref}"})
    by_id = {str(o.get("id")): o for o in orders}
    for h in history:
        if h.get("source") != "supplier_sync" or h.get("to_status") not in STATUS_NOTIFY:
            continue
        o = by_id.get(str(h.get("order_id")))
        if not o or not is_business_order(o):
            continue
        ref = str(o.get("hhc_order_id") or o.get("id"))[:24]
        out.append({"kind": "supplier_status", "dedupe_key": f"status:{h['id']}", "order_id": str(h["order_id"]),
                    "title": f"Supplier status: {h['to_status'].replace('_', ' ')}", "body": f"Order {ref}"})
    return out


# ---------------------------------------------------------------- reconciliation
def check_reconciliation(order, hhc_order_id, hhc_row, existing_owner_ids):
    """Return a list of blocking problems (empty = safe to link). Never submits anything."""
    problems = []
    if order.get("status") != "submission_unknown":
        problems.append("Order is not in an uncertain submission state.")
    if order.get("hhc_order_id"):
        problems.append("Order already has a supplier order id.")
    if not str(hhc_order_id).isdigit() or int(hhc_order_id) <= 0:
        problems.append("Supplier order id must be a positive number.")
    if existing_owner_ids:
        problems.append("That supplier order id is already linked to another Bazaar Retail order.")
    if not isinstance(hhc_row, dict):
        problems.append("The supplier order could not be found at HHC. Verify the id.")
        return problems
    phone = re.sub(r"\D", "", str(hhc_row.get("consignee_phone") or ""))
    mine = re.sub(r"\D", "", str(order.get("customer_phone") or ""))
    if not phone or not mine or phone[-10:] != mine[-10:]:
        problems.append("Supplier order phone does not match this order.")
    try:
        if abs(num(hhc_row.get("sellPrice")) - num(order.get("total_amount"))) > 0.01:
            problems.append("Supplier sell price does not match this order total.")
    except Exception:
        problems.append("Supplier sell price is unreadable.")
    return problems
