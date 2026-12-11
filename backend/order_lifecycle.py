"""Pure order-lifecycle helpers (no network, no database): easy to test with mocked HHC data.

Verified against the live HHC list endpoint (GET /api/dropshipper/open/orders, read-only):
each order has id, shipmentStatus (int), order_status_name, shipment_status_name,
courier_name, tracking_no, latest_shipment_history, shipmentStatusDate, ordStatusDate.
Observed status names: "Cancelled", "Delivered", "Delivered (Terminal Status)",
"Shipment - Delivered". All other names are mapped by keyword and are UNVERIFIED; the raw
supplier text is always stored next to the normalized status so nothing is hidden.
"""
import re

# Fields seen on real HHC order objects; used to confirm a nested dict is an order, not a product.
ORDER_MARKERS = (
    "shipmentStatus", "order_status_name", "shipment_status_name",
    "consignee_phone", "consignee_name", "sellPrice", "shpType", "paymentMethod",
)
CONTAINER_KEYS = ("data", "order", "result", "orders")

TERMINAL = {"delivered", "cancelled", "returned"}
STATUSES = (
    "placed", "verification_pending", "confirmed", "processing", "shipped",
    "out_for_delivery", "delivered", "cancelled", "returned",
)


class HhcResponseError(ValueError):
    """Response is unusable. `rejected` means HHC explicitly refused the order."""

    def __init__(self, message, rejected=False):
        super().__init__(message)
        self.rejected = rejected


def _valid_id(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        n = int(value.strip())
        return n if n > 0 else None
    return None


def _candidates(node, depth=0):
    """Yield dicts that might be the order object, searching a few known container levels."""
    if isinstance(node, dict):
        yield node, depth
        if depth < 3:
            for key in CONTAINER_KEYS:
                if key in node:
                    yield from _candidates(node[key], depth + 1)
    elif isinstance(node, list) and len(node) == 1 and depth < 3:
        yield from _candidates(node[0], depth + 1)


def extract_hhc_order_id(data):
    """Return the supplier order id as str or raise HhcResponseError.

    Accepts the order object at the top level or nested under data/order/result/orders.
    A nested object only counts when it carries real order fields next to `id`.
    Zero or conflicting ids are ambiguous and raise (the caller then marks the order uncertain).
    """
    if not isinstance(data, dict):
        raise HhcResponseError("response is not a JSON object")
    if data.get("success") is False or data.get("status") is False:
        raise HhcResponseError("HHC explicitly rejected the order", rejected=True)

    found = set()
    for node, depth in _candidates(data):
        order_id = _valid_id(node.get("id"))
        if order_id is None:
            continue
        if depth == 0 or any(marker in node for marker in ORDER_MARKERS):
            found.add(order_id)

    if len(found) == 1:
        return str(found.pop())
    raise HhcResponseError("no unique order id in response" if not found else "conflicting order ids in response")


def shape_of(value, depth=0):
    """Keys and value types only. Safe to log: contains no values, so no customer data or secrets."""
    if isinstance(value, dict):
        return {k: shape_of(v, depth + 1) for k, v in list(value.items())[:40]} if depth < 4 else "dict"
    if isinstance(value, list):
        return [shape_of(value[0], depth + 1)] if value else []
    return type(value).__name__


def normalize_status(row):
    """Map a supplier order row to one normalized fulfillment status (keyword based)."""
    text = " ".join(
        str(row.get(k) or "") for k in ("order_status_name", "shipment_status_name", "latest_shipment_history")
    ).lower()
    if "cancel" in text:
        return "cancelled"
    if re.search(r"\breturn|\brto\b", text):
        return "returned"
    if "out for delivery" in text:
        return "out_for_delivery"
    if "deliver" in text:
        return "delivered"
    if re.search(r"ship|dispatch|transit|picked|booked|handed|courier|hub", text):
        return "shipped"
    if re.search(r"confirm|approved|accept", text):
        return "confirmed"
    return "processing"


def sync_changes(order, hhc_row):
    """Compute the Supabase update for one local order from its matching HHC row.

    `order` is the local row; `hhc_row` the supplier row. Returns (updates, history_note|None, shipments).
    Terminal states are sticky (a delivered order can only become returned).
    """
    new_status = normalize_status(hhc_row)
    old_status = order.get("fulfillment_status")
    if old_status in TERMINAL and not (old_status == "delivered" and new_status == "returned") and new_status != old_status:
        new_status = old_status

    tracking = str(hhc_row.get("tracking_no") or "").strip()
    courier = str(hhc_row.get("courier_name") or "").strip()
    updates = {
        "fulfillment_status": new_status,
        "supplier_status_text": str(hhc_row.get("order_status_name") or "")[:120] or None,
        "supplier_shipment_status_text": str(hhc_row.get("shipment_status_name") or "")[:120] or None,
        "courier_name": courier or None,
        "tracking_number": tracking or order.get("tracking_number"),
    }
    shipments = []
    if courier or tracking:
        shipments.append({
            "courier_name": courier or None,
            "tracking_number": tracking or None,
            "status_text": str(hhc_row.get("latest_shipment_history") or hhc_row.get("shipment_status_name") or "")[:200] or None,
        })
    note = f"Supplier status: {updates['supplier_status_text'] or 'unknown'}" if new_status != old_status else None
    return updates, note, shipments


def next_sync_delay_seconds(attempts, changed):
    """Bounded exponential backoff: 15 min when active, doubling to a 6 h ceiling when nothing changes."""
    if changed:
        return 15 * 60
    return min(15 * 60 * (2 ** max(attempts, 0)), 6 * 3600)


def cancel_eligibility(order):
    """(allowed, mode, reason). mode: 'local' (never reached the supplier) or 'request' (supplier order exists).

    HHC exposes no documented cancellation endpoint, so supplier orders only get a cancellation
    REQUEST that staff process in the HHC dashboard; it is never reported as cancelled until the
    supplier status says so. Not allowed once shipped or finished.
    """
    status = order.get("status")
    supplier_id = order.get("hhc_order_id")
    fulfil = order.get("fulfillment_status")
    if order.get("cancellation_status") == "requested":
        return False, None, "A cancellation request is already pending."
    if fulfil in TERMINAL:
        return False, None, "This order can no longer be cancelled."
    if fulfil in ("shipped", "out_for_delivery"):
        return False, None, "This order has already been dispatched."
    if not supplier_id:
        if status == "pending":
            return True, "local", None
        return False, None, "This order is being verified. Please contact support."
    return True, "request", None
