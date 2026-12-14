from fastapi import FastAPI
from fastapi import HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import asyncio
import hashlib
import json
import logging
import time
from collections import defaultdict, deque
import sqlite3
from decimal import Decimal, InvalidOperation
from supabase import create_client
from datetime import datetime, timedelta, timezone
import order_lifecycle as lifecycle
import pricing
import catalog

logger = logging.getLogger("bazaar.orders")
app = FastAPI(title="Bazaar Retail Backend")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://bazaarretail.com",
        "https://www.bazaarretail.com",
        "https://aura-store-429c3n5x5-mustafa-5eca.vercel.app",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.get("/")
def home():
    return {
        "message": "Bazaar Retail Backend is running",
        "status": "success"
    }


import os
import httpx
from dotenv import load_dotenv

load_dotenv()

# Supabase connection - backend only
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
    raise RuntimeError("Supabase configuration missing")

supabase = create_client(
    SUPABASE_URL,
    SUPABASE_SECRET_KEY
)


HHC_API_KEY = os.getenv("HHC_API_KEY")

# Admin-managed visibility / price / category overrides (see pricing.py).
override_cache = pricing.OverrideCache(lambda: supabase)
# Sales & promotions (see pricing.PromoSet). Read-only here; admins manage them via admin_promos.py.
promo_cache = pricing.PromoCache(lambda: supabase)


async def get_hhc_checkout_preview(products, destination_city):
    url = "https://api.hhcdropshipping.com/api/dropshipper/open/checkout"

    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    payload = {
        "products": [
            {
                "product_id": item.product_id,
                "quantity": item.quantity
            }
            for item in products
        ],
        "payment_method": "cod",
        "shp_type": 1,
        "destination_city": destination_city
    }

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            url,
            headers=headers,
            json=payload
        )
        response.raise_for_status()
        return response.json()



@app.get("/api/test-hhc")
async def test_hhc():
    if not HHC_API_KEY:
        return {"success": False, "message": "HHC API key not configured"}

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/products?paginate=1"

    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.get(url, headers=headers)

        if response.status_code == 200:
            return {
                "success": True,
                "message": "HHC API connected successfully",
                "status_code": response.status_code
            }

        return {
            "success": False,
            "message": "HHC API connection failed",
            "status_code": response.status_code
        }

    except httpx.RequestError:
        return {
            "success": False,
            "message": "Could not reach HHC API"
        }




def apply_public_overrides(items):
    """Drop hidden products and attach the authoritative price/category as `bz`.

    The storefront and the SEO build read `bz` instead of recomputing, so every surface agrees.
    STRIP_SUPPLIER_COST=true also removes raw cost fields (deploy the frontend first).
    """
    rows = override_cache.load()
    promos = promo_cache.current()
    strip = env_flag("STRIP_SUPPLIER_COST")
    out = []
    for item in items if isinstance(items, list) else []:
        try:
            pid = int(item["id"])
        except (KeyError, TypeError, ValueError):
            continue
        ov = pricing.effective(pid, rows)
        if ov["hidden"]:
            continue
        item = dict(item)
        res = pricing.resolve_price(item, rows, promos)
        item["bz"] = catalog.public_bz(ov["category"], res["price"], res["deal"])
        if strip:
            for key in ("salePrice", "wholesalePrice", "price", "costPrice"):
                item.pop(key, None)
        out.append(item)
    return out


@app.get("/api/products")
async def get_products(page: int = 1):
    if page < 1:
        raise HTTPException(
            status_code=400,
            detail="Page must be greater than zero"
        )

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/products"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(
                url,
                headers=headers,
                params={
                    "paginate": 100,
                    "page": page
                }
            )

            response.raise_for_status()
            data = response.json()

            return {
                "data": apply_public_overrides(data.get("data", [])),
                "current_page": data.get("current_page", page),
                "total": data.get("total"),
                "per_page": data.get("per_page", 100)
            }

    except (httpx.HTTPStatusError, httpx.RequestError):
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch HHC products"
        )


@app.get("/api/cities")
async def get_cities():
    url = "https://api.hhcdropshipping.com/api/dropshipper/open/courier_cities"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            return response.json()

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch HHC cities"
        )

    except httpx.RequestError:
        raise HTTPException(
            status_code=502,
            detail="HHC connection failed"
        )



class OrderItem(BaseModel):
    product_id: int
    quantity: int = Field(ge=1, le=10)


class OrderRequest(BaseModel):
    request_id: str = Field(min_length=8, max_length=100)
    products: list[OrderItem] = Field(min_length=1)
    full_name: str
    phone: str
    address: str
    destination_city: str
    # Policy acceptance. Optional so the live checkout keeps working during rollout;
    # see enforce_terms_acceptance().
    terms_accepted: bool | None = None
    terms_version: str | None = None
    # Total the customer saw. If the server's total differs (sale started/ended, price or cost changed)
    # the order is NOT submitted until the customer confirms the new total. Excluded from the payload hash.
    expected_total: float | None = Field(default=None, ge=0, le=100_000_000)


# Policy versions customers may accept. Keep in sync with src/content/policies.js.
SUPPORTED_POLICY_VERSIONS = {"2026-12-10"}
# Fields that must not change the order fingerprint, so retries and old orders stay comparable.
ORDER_HASH_EXCLUDE = {"request_id", "terms_accepted", "terms_version", "expected_total"}


def enforce_terms_acceptance(order: "OrderRequest"):
    """Reject orders without valid policy acceptance.

    - terms_accepted explicitly false, or a version we do not know: always rejected.
    - terms_accepted missing (old frontend): rejected only when
      REQUIRE_TERMS_ACCEPTANCE=true. Leave it unset until the new frontend is live.
    """
    require = os.getenv("REQUIRE_TERMS_ACCEPTANCE", "false").lower() == "true"

    if order.terms_accepted is None and not order.terms_version:
        if require:
            raise HTTPException(
                status_code=400,
                detail="You must accept the Terms & Conditions to place an order."
            )
        return None

    if order.terms_accepted is not True:
        raise HTTPException(
            status_code=400,
            detail="You must accept the Terms & Conditions to place an order."
        )

    if order.terms_version not in SUPPORTED_POLICY_VERSIONS:
        raise HTTPException(
            status_code=400,
            detail="The policy version is out of date. Please refresh the page and try again."
        )

    return {
        "terms_version": order.terms_version,
        # Always server-generated, never taken from the client.
        "terms_accepted_at": datetime.now(timezone.utc).isoformat()
    }



# Bazaar Retail pricing configuration
CUSTOM_PRICES = pricing.LEGACY_PRICES  # legacy defaults; live values come from product_overrides

PROFIT_MARGIN = pricing.PROFIT_MARGIN
SHIPPING_FEE = 250


# Order tracking database
ORDER_DB_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "orders.db"
)


def init_orders_db():
    with sqlite3.connect(ORDER_DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS order_attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                request_id TEXT NOT NULL UNIQUE,
                status TEXT NOT NULL,
                hhc_order_id TEXT,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.commit()


init_orders_db()


def upgrade_orders_db():
    with sqlite3.connect(ORDER_DB_PATH) as conn:
        columns = {
            row[1]
            for row in conn.execute(
                "PRAGMA table_info(order_attempts)"
            ).fetchall()
        }

        if "payload_hash" not in columns:
            conn.execute(
                "ALTER TABLE order_attempts ADD COLUMN payload_hash TEXT"
            )

        conn.commit()


upgrade_orders_db()



def register_order_attempt(order: OrderRequest):
    # Same order details produce the same fingerprint
    payload = order.model_dump(exclude=ORDER_HASH_EXCLUDE)

    payload_json = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":")
    )

    payload_hash = hashlib.sha256(
        payload_json.encode("utf-8")
    ).hexdigest()

    with sqlite3.connect(
        ORDER_DB_PATH,
        timeout=10
    ) as conn:
        try:
            conn.execute(
                """
                INSERT INTO order_attempts
                    (request_id, status, payload_hash)
                VALUES (?, ?, ?)
                """,
                (
                    order.request_id,
                    "pending",
                    payload_hash
                )
            )

            conn.commit()
            return "new"

        except sqlite3.IntegrityError:
            existing = conn.execute(
                """
                SELECT payload_hash
                FROM order_attempts
                WHERE request_id = ?
                """,
                (order.request_id,)
            ).fetchone()

            if existing is None:
                raise HTTPException(
                    status_code=409,
                    detail="Order request conflict"
                )

            if existing[0] != payload_hash:
                raise HTTPException(
                    status_code=409,
                    detail="Request ID already used for a different order"
                )

            # Allow retry only if product verification
            # failed before any HHC order submission.
            status_row = conn.execute(
                """
                SELECT status, hhc_order_id
                FROM order_attempts
                WHERE request_id = ?
                """,
                (order.request_id,)
            ).fetchone()

            if (
                status_row
                and status_row[0] == "verification_failed"
                and status_row[1] is None
            ):
                cursor = conn.execute(
                    """
                    UPDATE order_attempts
                    SET status = 'pending',
                        updated_at = CURRENT_TIMESTAMP
                    WHERE request_id = ?
                      AND status = 'verification_failed'
                      AND hhc_order_id IS NULL
                    """,
                    (order.request_id,)
                )

                conn.commit()

                if cursor.rowcount == 1:
                    return "new"

            return "duplicate"



def get_order_customer(authorization: str | None):
    if authorization is None:
        return None

    scheme, _, token = authorization.partition(" ")

    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token"
        )

    try:
        result = supabase.auth.get_user(token.strip())
    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Unable to verify customer session"
        )

    if not result.user:
        raise HTTPException(
            status_code=401,
            detail="Invalid customer session"
        )

    return result.user


def register_supabase_order(
    order: OrderRequest,
    customer=None,
    terms_record=None
):
    payload = order.model_dump(exclude=ORDER_HASH_EXCLUDE)
    if customer:
        payload["user_id"] = str(customer.id)

    payload_json = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":")
    )

    payload_hash = hashlib.sha256(
        payload_json.encode("utf-8")
    ).hexdigest()

    order_data = {
        "user_id": str(customer.id) if customer else None,
        "email": customer.email if customer else None,
        "request_id": order.request_id,
        "payload_hash": payload_hash,
        "status": "pending",
        "customer_name": order.full_name,
        "customer_phone": order.phone,
        "customer_address": order.address,
        "customer_city": order.destination_city,
        "address": order.address,
        "city": order.destination_city,
        "country": "Pakistan",
        "payment_method": "cod",
        "items": [
            {
                "product_id": item.product_id,
                "quantity": item.quantity
            }
            for item in order.products
        ]
    }

    # Columns exist only after supabase/migrations/20261210_order_terms_acceptance.sql is applied.
    if terms_record:
        order_data.update(terms_record)

    try:
        result = (
            supabase.table("orders")
            .insert(order_data)
            .execute()
        )

        if not result.data:
            raise RuntimeError("Order registration failed")

        return {
            "status": "new",
            "order": result.data[0]
        }

    except Exception as error:
        # Only handle a unique-constraint violation as a duplicate.
        if getattr(error, "code", None) != "23505":
            raise

        existing = (
            supabase.table("orders")
            .select("*")
            .eq("request_id", order.request_id)
            .limit(1)
            .execute()
        )

        if not existing.data:
            raise HTTPException(
                status_code=409,
                detail="Order registration conflict"
            )

        saved_order = existing.data[0]

        expected_owner = str(customer.id) if customer else None

        if saved_order.get("user_id") != expected_owner:
            raise HTTPException(
                status_code=409,
                detail="Order request ownership conflict"
            )


        if saved_order.get("payload_hash") != payload_hash:
            raise HTTPException(
                status_code=409,
                detail="Request ID already used for different order details"
            )

        
        if (
            saved_order.get("status") == "verification_failed"
            and saved_order.get("hhc_order_id") is None
        ):
            retry_success = retry_supabase_order_verification(
                order.request_id,
                payload_hash
            )

            if retry_success:
                return {
                    "status": "new",
                    "order": {
                        **saved_order,
                        "status": "pending"
                    }
                }


        return {
            "status": "duplicate",
            "order": saved_order
        }



def update_order_status(request_id: str, status: str):
    with sqlite3.connect(ORDER_DB_PATH, timeout=10) as conn:
        conn.execute(
            """
            UPDATE order_attempts
            SET status = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE request_id = ?
            """,
            (status, request_id)
        )


def save_hhc_order_id(request_id: str, hhc_order_id: str):
    if not hhc_order_id:
        raise ValueError("HHC Order ID cannot be empty")

    with sqlite3.connect(ORDER_DB_PATH, timeout=10) as conn:
        cursor = conn.execute(
            """
            UPDATE order_attempts
            SET status = 'submitted',
                hhc_order_id = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE request_id = ?
              AND status = 'submitting'
              AND hhc_order_id IS NULL
            """,
            (str(hhc_order_id), request_id)
        )

        if cursor.rowcount != 1:
            raise ValueError(
                "Order is not in submitting state or was already saved"
            )

        conn.commit()



def mark_order_validation_failed(request_id: str):
    with sqlite3.connect(ORDER_DB_PATH, timeout=10) as conn:
        conn.execute(
            """
            UPDATE order_attempts
            SET status = 'validation_failed',
                updated_at = CURRENT_TIMESTAMP
            WHERE request_id = ?
              AND status = 'pending'
            """,
            (request_id,)
        )
        conn.commit()



def calculate_product_price(product):
    """Authoritative customer price (admin override > legacy custom price > cost + margin)."""
    return pricing.selling_price(product, override_cache.load())


def validate_hhc_checkout_preview(preview, customer_total):
    if not isinstance(preview, dict):
        raise ValueError("Invalid HHC checkout preview")

    totals = preview.get("total")

    if not isinstance(totals, dict):
        raise ValueError("HHC checkout total is missing")

    top_level_total = totals.get("total")

    if top_level_total is None:
        raise ValueError("HHC checkout amount is missing")

    store_totals = []

    for store in preview.get("items", []):
        store_total = store.get("total", {})

        if not isinstance(store_total, dict):
            raise ValueError("Invalid HHC store total")

        amount = store_total.get("total")

        if amount is None:
            raise ValueError("HHC store amount is missing")

        store_totals.append(Decimal(str(amount)))

    if not store_totals:
        raise ValueError("HHC checkout contains no store totals")

    hhc_top_total = Decimal(str(top_level_total))
    hhc_store_total = sum(store_totals)
    selling_total = Decimal(str(customer_total))

    if any(
        not amount.is_finite() or amount < 0
        for amount in [
            hhc_top_total,
            hhc_store_total,
            selling_total
        ]
    ):
        raise ValueError("Invalid HHC checkout amount")

    required_amount = max(hhc_top_total, hhc_store_total)

    if selling_total < required_amount:
        raise ValueError(
            "Customer selling price does not cover HHC checkout charges"
        )

    return {
        "hhc_top_total": float(hhc_top_total),
        "hhc_store_total": float(hhc_store_total),
        "required_amount": float(required_amount),
        "customer_total": float(selling_total)
    }


def build_hhc_order_payload(order: OrderRequest, grand_total):
    return {
        "products": [
            {
                "product_id": item.product_id,
                "quantity": item.quantity
            }
            for item in order.products
        ],
        "full_name": order.full_name,
        "phone": order.phone,
        "address": order.address,
        "destination_city": order.destination_city,
        "bp_id": int(os.getenv("HHC_BP_ID")),
        "shp_type": 1,
        "payment_method": "cod",
        "sell_price": float(
            Decimal(str(grand_total)).quantize(Decimal("0.01"))
        )
    }



def parse_hhc_order_response(response_data: dict):
    """Return the HHC order id (str). Raises ValueError when absent, ambiguous or rejected.

    Handles the order object at top level or nested (data/order/result/orders); see order_lifecycle.
    """
    return lifecycle.extract_hhc_order_id(response_data)


def is_hhc_live_submission_enabled() -> bool:
    """
    Real HHC order placement is disabled by default.
    Requires explicit activation after all safety tests.
    """
    return os.getenv(
        "HHC_LIVE_ORDERS_ENABLED",
        "false"
    ).strip().lower() == "true"


async def submit_hhc_order(order_payload: dict):
    """
    Submit an order to HHC.

    IMPORTANT:
    This function performs REAL order placement when called.
    Do not call it during local testing.
    """

    if not is_hhc_live_submission_enabled():
        raise RuntimeError(
            "Real HHC order submission is disabled"
        )

    if not HHC_API_KEY:
        raise RuntimeError("HHC API key is missing")

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/orders"

    headers = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            url,
            headers=headers,
            json=order_payload
        )

        response.raise_for_status()
        return response.json()



async def submit_hhc_order_safely(order_payload: dict):
    """
    Submit to HHC only when live orders are explicitly enabled.

    IMPORTANT:
    Calling this function with live mode enabled
    can create a REAL HHC order.
    """

    if not is_hhc_live_submission_enabled():
        raise RuntimeError(
            "HHC live orders are disabled"
        )

    return await submit_hhc_order(order_payload)


async def execute_hhc_submission(order_payload: dict):
    """
    Execute one HHC submission attempt.

    IMPORTANT:
    This function can create a REAL HHC order when
    live submission is enabled.

    It does not retry failed or timed-out requests.
    """

    if not is_hhc_live_submission_enabled():
        raise RuntimeError("HHC live orders are disabled")

    return await submit_hhc_order_safely(order_payload)


async def execute_hhc_submission_with_tracking(
    order_payload: dict,
    request_id: str,
    payload_hash: str
):
    """
    Submit once and track the outcome in Supabase.

    PRECONDITION: the order is already atomically claimed ('submitting').
    NEVER retries: any unclear outcome marks the order uncertain for verification.
    Logs contain only the request id, the supplier id and response SHAPE (no values / PII).
    """

    if not is_hhc_live_submission_enabled():
        raise RuntimeError("HHC live orders are disabled")

    def mark_uncertain(reason: str):
        logger.error("HHC submission uncertain request=%s reason=%s", request_id, reason)
        if not mark_supabase_submission_unknown(request_id, payload_hash):
            logger.critical("Could not mark order uncertain request=%s", request_id)
            raise RuntimeError(
                "HHC outcome uncertain and Supabase status update failed"
            )

    try:
        response_data = await execute_hhc_submission(order_payload)
    except (httpx.RequestError, httpx.HTTPStatusError, ValueError) as error:
        # Timeouts, network errors, non-2xx and invalid JSON: the order may or may not exist.
        mark_uncertain(type(error).__name__)
        raise HTTPException(
            status_code=503,
            detail=(
                "HHC submission outcome is uncertain. "
                "Order will not be automatically retried."
            )
        )

    try:
        hhc_order_id = parse_hhc_order_response(response_data)
    except (ValueError, TypeError) as error:
        mark_uncertain(
            f"unparsed_response:{error} shape="
            f"{json.dumps(lifecycle.shape_of(response_data))[:600]}"
        )
        raise HTTPException(
            status_code=503,
            detail="HHC response unclear. Order requires manual verification."
        )

    try:
        saved = save_supabase_hhc_order_id(request_id, payload_hash, hhc_order_id)
    except Exception as error:
        logger.error("Saving supplier id failed request=%s err=%s", request_id, type(error).__name__)
        saved = False

    if not saved:
        # The supplier order exists. Keep its id in the log so it can be linked manually.
        logger.critical(
            "HHC order created id=%s request=%s but confirmation was not saved",
            hhc_order_id, request_id
        )
        try:
            mark_supabase_submission_unknown(request_id, payload_hash)
        except Exception:
            pass
        raise HTTPException(
            status_code=503,
            detail="Your order was received and is being verified. Please do not place it again."
        )

    logger.info("HHC order confirmed id=%s request=%s", hhc_order_id, request_id)
    return {
        "success": True,
        "hhc_order_id": hhc_order_id
    }


async def process_live_hhc_order(
    order_payload: dict,
    request_id: str,
    payload_hash: str
):
    """
    Claim the Supabase order atomically before
    making exactly one HHC submission attempt.

    WARNING:
    This function can place a REAL HHC order
    when live submission is enabled.
    """

    if not is_hhc_live_submission_enabled():
        raise RuntimeError("HHC live orders are disabled")

    claimed = prepare_hhc_order_submission(
        request_id,
        payload_hash
    )

    if not claimed:
        raise HTTPException(
            status_code=409,
            detail=(
                "Order cannot be claimed for submission. "
                "It may already be processing or submitted."
            )
        )

    return await execute_hhc_submission_with_tracking(
        order_payload,
        request_id,
        payload_hash
    )


async def simulate_live_hhc_order(
    order_payload: dict,
    request_id: str,
    payload_hash: str
):
    """
    Simulate live order processing without
    submitting anything to HHC or Supabase.
    """

    return {
        "success": True,
        "simulation": True,
        "request_id": request_id,
        "message": "Live order simulation completed. No supplier order placed."
    }




async def get_hhc_existing_orders():
    """
    Read existing HHC orders for reconciliation.

    This function does NOT create or submit orders.
    """

    if not HHC_API_KEY:
        raise RuntimeError("HHC API key is missing")

    url = (
        "https://api.hhcdropshipping.com"
        "/api/dropshipper/open/orders"
    )

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(
            url,
            headers=headers
        )
        response.raise_for_status()
        return response.json()


async def get_all_hhc_existing_orders():
    """
    Fetch all pages of existing HHC orders.

    READ ONLY:
    Never creates or submits an HHC order.
    """

    if not HHC_API_KEY:
        raise RuntimeError("HHC API key is missing")

    url = (
        "https://api.hhcdropshipping.com"
        "/api/dropshipper/open/orders"
    )

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    all_orders = []
    page = 1

    async with httpx.AsyncClient(timeout=30) as client:
        while True:
            response = await client.get(
                url,
                headers=headers,
                params={"page": page}
            )
            response.raise_for_status()

            result = response.json()

            if not isinstance(result, dict):
                raise ValueError("Invalid HHC orders response")

            orders = result.get("data")

            if not isinstance(orders, list):
                raise ValueError("Invalid HHC orders list")

            returned_page = int(result.get("current_page", 0))
            per_page = int(result.get("per_page", 0))
            total = int(result.get("total", -1))

            if returned_page != page or per_page <= 0 or total < 0:
                raise ValueError("Invalid HHC pagination metadata")

            all_orders.extend(orders)

            if len(all_orders) >= total:
                break

            if not orders:
                raise ValueError(
                    "HHC pagination ended before all orders were fetched"
                )

            page += 1

            if page > 100:
                raise ValueError(
                    "HHC order pagination exceeded safety limit"
                )

    return all_orders


def find_hhc_reconciliation_candidates(
    hhc_orders: list,
    customer_phone: str,
    customer_total: float
):
    """
    Find possible HHC orders for manual reconciliation.

    Matches are NOT proof that an HHC order belongs
    to a particular Bazaar Retail request.

    This function does not modify Supabase
    or submit HHC orders.
    """

    candidates = []

    for hhc_order in hhc_orders:
        if not isinstance(hhc_order, dict):
            continue

        phone_matches = (
            str(hhc_order.get("consignee_phone", "")).strip()
            == str(customer_phone).strip()
        )

        try:
            hhc_sell_price = Decimal(
                str(hhc_order.get("sellPrice"))
            )
            expected_total = Decimal(
                str(customer_total)
            )

            price_matches = (
                hhc_sell_price == expected_total
            )
        except (InvalidOperation, TypeError, ValueError):
            continue

        if phone_matches and price_matches:
            candidates.append({
                "hhc_order_id": hhc_order.get("id"),
                "invoice_id": hhc_order.get("invID"),
                "order_status": hhc_order.get(
                    "order_status_name"
                )
            })

    return candidates


def assess_hhc_reconciliation_candidates(candidates: list):
    """
    Assess possible HHC order matches.

    IMPORTANT:
    Even a single candidate is NOT sufficient
    evidence for automatic confirmation.
    """

    if not candidates:
        return {
            "status": "no_match",
            "requires_manual_review": True,
            "candidate_count": 0
        }

    if len(candidates) == 1:
        return {
            "status": "possible_match",
            "requires_manual_review": True,
            "candidate_count": 1
        }

    return {
        "status": "multiple_matches",
        "requires_manual_review": True,
        "candidate_count": len(candidates)
    }





@app.get("/api/test-business-profile")
async def test_business_profile():
    if not HHC_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="HHC API key not configured"
        )

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/businessProfiles"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()

        data = response.json()

        profiles = data.get("data", [])

        return {
            "success": True,
            "profiles": [
                {
                    "id": profile.get("id"),
                    "isVerified": profile.get("isVerified")
                }
                for profile in profiles
            ]
        }

    except (httpx.HTTPStatusError, httpx.RequestError):
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch HHC business profiles"
        )



@app.post("/api/orders")
async def create_order(
    order: OrderRequest,
    authorization: str | None = Header(default=None)
):
    customer = get_order_customer(authorization)

    if not HHC_API_KEY or not os.getenv("HHC_BP_ID"):
        raise HTTPException(
            status_code=500,
            detail="HHC configuration missing"
        )

    if not order.products:
        raise HTTPException(
            status_code=400,
            detail="Cart cannot be empty"
        )

    
    # Register checkout in Supabase before local validation.
    # Real HHC submission remains disabled.
    terms_record = enforce_terms_acceptance(order)

    supabase_registration = register_supabase_order(order, customer, terms_record)

    if supabase_registration["status"] == "duplicate":
        raise HTTPException(
            status_code=409,
            detail="This order request already exists in Supabase. No new order was created."
        )

    
    # Retrieve the hash stored with this order in Supabase.
    # It is required for the atomic submission claim.
    registered_order = supabase_registration.get("order") or {}

    payload_hash = registered_order.get("payload_hash")

    if not isinstance(payload_hash, str) or not payload_hash:
        raise HTTPException(
            status_code=500,
            detail="Supabase order payload hash is missing"
        )

    # Register this checkout attempt atomically


    # Fetch products directly from HHC
    url = "https://api.hhcdropshipping.com/api/dropshipper/open/products?paginate=100"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()
    
   
    except (httpx.HTTPStatusError, httpx.RequestError):
        # HHC product verification failed before order submission.
        supabase_updated = update_supabase_order_status(
            order.request_id,
            "verification_failed"
        )

        if not supabase_updated:
            raise HTTPException(
                status_code=500,
                detail="Unable to record product verification failure"
            )



        raise HTTPException(
            status_code=502,
            detail="Unable to verify HHC products"
        )


    products = data.get("data", [])

    # Lookup products by ID
    
    product_map = {
        int(p["id"]): p
        for p in products
    }

    subtotal = 0
    snapshot_items = []
    # Always read fresh overrides for checkout so admin price/visibility changes apply immediately.
    try:
        override_rows = override_cache.load(strict=True)
        promo_set = promo_cache.current(strict=True)
    except (pricing.OverridesUnavailable, pricing.PromotionsUnavailable):
        # Fail closed: never price or sell from fallback data when overrides cannot be verified.
        # verification_failed is the existing retryable state (same request id can be retried).
        update_supabase_order_status(order.request_id, "verification_failed")
        raise HTTPException(
            status_code=503,
            detail="Prices could not be verified right now. Please try again in a moment."
        )

    for item in order.products:
        product = product_map.get(item.product_id)

        if not product:
            product = await find_hhc_product(item.product_id)

        
        if not product:
            
            # Record validation failure in Supabase first.
            supabase_updated = update_supabase_order_status(
                order.request_id,
                "validation_failed"
            )

            if not supabase_updated:
                raise HTTPException(
                    status_code=500,
                    detail="Unable to record order validation failure"
                )

            


            raise HTTPException(
                status_code=400,
                detail=f"Product {item.product_id} not found in fetched catalog"
            )


        if (
            int(product.get("quantity") or 0) < item.quantity
            or int(product.get("stockStatus") or 0) != 1
            or str(product.get("product_status", "")).lower() != "publish"
            or pricing.is_hidden(item.product_id, override_rows)
        ):
            
            # Record validation failure in Supabase first.
            supabase_updated = update_supabase_order_status(
                order.request_id,
                "validation_failed"
            )

            if not supabase_updated:
                raise HTTPException(
                    status_code=500,
                    detail="Unable to record order validation failure"
                )

            

            raise HTTPException(
                status_code=400,
                detail=f"Product {item.product_id} is unavailable"
            )

        # Revalidated against the live supplier cost: a sale that would now fall below the profit floor
        # is not applied, and an expired promotion no longer resolves.
        resolved = pricing.resolve_price(product, override_rows, promo_set)
        price = resolved["price"]
        subtotal += price * item.quantity
        snapshot_items.append({
            "regular_price": resolved["regular"],
            "promotion_id": resolved["deal"]["promo_id"] if resolved["deal"] else None,
            "product_id": item.product_id,
            "name": str(product.get("name") or product.get("title") or "")[:200],
            "quantity": item.quantity,
            "unit_price": price,
            "supplier_unit_cost": pricing.supplier_cost(product) or None,
        })

   
    grand_total = subtotal + SHIPPING_FEE

    # Price changed since the customer last saw it? Do not submit: ask them to confirm the new total.
    # verification_failed is the existing retryable state (same request id and payload hash).
    if order.expected_total is not None and abs(float(order.expected_total) - float(grand_total)) > 0.5:
        if not update_supabase_order_status(order.request_id, "verification_failed"):
            raise HTTPException(status_code=500, detail="Unable to record price verification")
        raise HTTPException(status_code=409, detail={
            "code": "price_changed",
            "message": "Prices changed since you last viewed your cart. Please review the new total.",
            "expected_total": order.expected_total, "actual_total": grand_total,
            "subtotal": subtotal, "shipping_fee": SHIPPING_FEE,
            "items": [{"product_id": i["product_id"], "name": i["name"], "quantity": i["quantity"],
                       "unit_price": i["unit_price"], "regular_price": i["regular_price"]} for i in snapshot_items],
        })

    # Verify HHC checkout charges before accepting the order.
    # This endpoint only previews charges; it does not place an order.
    try:
        hhc_preview = await get_hhc_checkout_preview(
            products=order.products,
            destination_city=order.destination_city
        )

        hhc_cost_check = validate_hhc_checkout_preview(
            hhc_preview,
            grand_total
        )

        # Promotional orders must still earn the configured minimum profit per promoted unit after the
        # ACTUAL HHC charges (cost + shipping) and configured fees, not merely break even. Unverifiable
        # or insufficient margin raises ValueError, which blocks the order in the retryable state.
        promo_units = sum(i["quantity"] for i in snapshot_items if i["promotion_id"])
        if promo_units:
            pricing.require_promo_margin(grand_total, hhc_cost_check["required_amount"], promo_units, promo_set)

    except (httpx.HTTPStatusError, httpx.RequestError, ValueError) as error:
        # Keep the order in verification_failed status so that
        # the same request can be retried safely.
        supabase_updated = update_supabase_order_status(
            order.request_id,
            "verification_failed"
        )

        if not supabase_updated:
            raise HTTPException(
                status_code=500,
                detail="Unable to record HHC checkout verification failure"
            )

        raise HTTPException(
            status_code=502,
            detail="Unable to verify HHC checkout charges"
        )

    # Save the backend-calculated total in Supabase.
    total_saved = save_supabase_order_total(
        order.request_id,
        grand_total
    )

    if not total_saved:
        raise HTTPException(
            status_code=500,
            detail="Unable to save validated order total"
        )

    # Immutable order-time cost snapshot (best effort: never blocks an order).
    save_cost_snapshot(
        order.request_id, snapshot_items, subtotal, grand_total, hhc_cost_check
    )

 
    # Live submission branch.
    # SAFETY LOCK: Real HHC orders remain blocked.
    if is_hhc_live_submission_enabled():

        hhc_order_payload = build_hhc_order_payload(
            order,
            grand_total
        )

        # Do not remove this lock until reconciliation,
        # production checks, and controlled activation
        # are complete.
       
        # PRODUCTION SAFETY LOCK
        # Keep this enabled until final reconciliation
        # and end-to-end testing are complete.
        if os.getenv("HHC_PRODUCTION_APPROVED", "false").lower() != "true":
            raise HTTPException(
                status_code=503,
                detail=(
                    "Live HHC submission is awaiting production approval. "
                    "No supplier order was placed."
                )
            )

        return await process_live_hhc_order(
            hhc_order_payload,
            order.request_id,
            payload_hash
        )
 

        # Future live execution (NOT ACTIVE):
        # return await process_live_hhc_order(
        #     hhc_order_payload,
        #     order.request_id,
        #     payload_hash
        # )


    # Atomic claim will be used only after the
    # complete live submission flow is connected.
    # Do not claim an order during test mode.


    # Mark Supabase order as validated in test mode.
    status_saved = update_supabase_order_status(
        order.request_id,
        "validated_test"
    )

    if not status_saved:
        raise HTTPException(
            status_code=500,
            detail="Unable to update Supabase order status"
        )

    
    


    # TEST MODE: no real HHC order submission
    return {
        "success": False,
        "test_mode": True,
        "status": "validated_test",
        "message": "Order validated. No real order placed.",
        "subtotal": subtotal,
        "shipping_fee": SHIPPING_FEE,
        "grand_total": grand_total,
        "sell_price": grand_total,
        "business_profile_configured": True
    }


@app.get("/api/debug-products")
async def debug_products():
    if not HHC_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="HHC API key not configured"
        )

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/products?paginate=100"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()

        products = data.get("data", [])

        return {
            "success": True,
            "total_fetched": len(products),
            "sample_products": [
                {
                    "id": product.get("id"),
                    "name": product.get("name"),
                    "quantity": product.get("quantity"),
                    "stockStatus": product.get("stockStatus")
                }
                for product in products[:10]
            ],
            "pagination": {
                key: data.get(key)
                for key in [
                    "current_page",
                    "last_page",
                    "total",
                    "next_page_url"
                ]
                if key in data
            }
        }

    except (httpx.HTTPStatusError, httpx.RequestError):
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch HHC products"
        )


@app.get("/api/products/page/{page_number}")
async def get_public_products_page(page_number: int):
    data = await get_products_by_page(page_number)
    if isinstance(data, dict) and isinstance(data.get("data"), list):
        data = {**data, "data": apply_public_overrides(data["data"])}
    return data


async def get_products_by_page(page_number: int):
    """RAW supplier page. Internal use only: never return this directly to the public."""
    if page_number < 1 or page_number > 200:
        raise HTTPException(
            status_code=400,
            detail="Invalid page number"
        )

    if not HHC_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="HHC API key not configured"
        )

    url = "https://api.hhcdropshipping.com/api/dropshipper/open/products"

    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(
                url,
                headers=headers,
                params={
                    "paginate": 100,
                    "page": page_number
                }
            )
            response.raise_for_status()

        payload = response.json()

    except (httpx.HTTPStatusError, httpx.RequestError):
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch HHC product page"
        )

    return payload


async def find_hhc_product(product_id: int, max_pages: int = 30):
    """
    Search HHC catalog pages for a specific product.
    Read-only: does not create any order.
    """
    for page in range(1, max_pages + 1):
        data = await get_products_by_page(page)
        products = data.get("data", [])

        for product in products:
            if int(product.get("id", 0)) == product_id:
                return product

        if not products:
            break

        current_page = int(data.get("current_page") or page)
        total = data.get("total")
        per_page = data.get("per_page")

        if total is not None and per_page:
            if current_page * int(per_page) >= int(total):
                break

    return None


def prepare_hhc_order_submission(
    request_id: str,
    payload_hash: str
) -> bool:
    """
    Atomically reserve an order for HHC submission.

    Does NOT call HHC or place an order.
    """

    if not request_id or not payload_hash:
        raise ValueError("Missing order submission identifiers")

    claimed = claim_supabase_order(
        request_id,
        payload_hash
    )

    if not claimed:
        return False

    return True



def claim_supabase_order(request_id: str, payload_hash: str) -> bool:
    """
    Atomically claim a pending Supabase order.

    Returns True only when the order successfully
    changes from pending to submitting.
    """

    response = supabase.rpc(
        "claim_order_for_submission",
        {
            "p_request_id": request_id,
            "p_payload_hash": payload_hash
        }
    ).execute()

    if not isinstance(response.data, bool):
        raise RuntimeError(
            "Unexpected Supabase order claim response"
        )

    return response.data


def save_supabase_hhc_order_id(
    request_id: str,
    payload_hash: str,
    hhc_order_id: str
) -> bool:
    """
    Atomically save a confirmed HHC Order ID in Supabase.
    Only a submitting order without an HHC ID can be updated.
    """

    if not str(hhc_order_id).strip():
        raise ValueError("HHC Order ID cannot be empty")

    response = supabase.rpc(
        "save_hhc_order_confirmation",
        {
            "p_request_id": request_id,
            "p_payload_hash": payload_hash,
            "p_hhc_order_id": str(hhc_order_id)
        }
    ).execute()

    if not isinstance(response.data, bool):
        raise RuntimeError(
            "Unexpected Supabase HHC confirmation response"
        )

    return response.data


def mark_supabase_submission_unknown(
    request_id: str,
    payload_hash: str
) -> bool:
    """
    Mark an uncertain HHC submission in Supabase.

    Used when an HHC submission times out or its
    outcome cannot be safely determined.

    Does not retry or submit any HHC order.
    """

    response = supabase.rpc(
        "mark_hhc_submission_unknown",
        {
            "p_request_id": request_id,
            "p_payload_hash": payload_hash
        }
    ).execute()

    if not isinstance(response.data, bool):
        raise RuntimeError(
            "Unexpected Supabase submission status response"
        )

    return response.data


def get_supabase_uncertain_orders():
    """
    Retrieve orders requiring manual reconciliation.

    READ ONLY:
    Does not update order statuses or submit HHC orders.
    """

    response = (
        supabase.table("orders")
        .select(
            "id,request_id,status,payload_hash,"
            "hhc_order_id,total_amount,created_at,updated_at"
        )
        .in_("status", ["submission_unknown", "submitting"])
        .order("created_at", desc=True)
        .limit(100)
        .execute()
    )

    return response.data or []





def save_cost_snapshot(request_id, items, subtotal, grand_total, hhc_cost_check):
    """Write the supplier cost/fee snapshot once. Needs the admin migration; failures are only logged."""
    try:
        snapshot = {
            "items": items,
            "subtotal": subtotal,
            "shipping_fee_charged": SHIPPING_FEE,
            "customer_total": grand_total,
            "hhc_required_amount": hhc_cost_check["required_amount"],
            "source": "hhc_checkout_preview",
        }
        supabase.table("orders").update({
            "cost_snapshot": snapshot,
            "supplier_charge_total": hhc_cost_check["required_amount"],
            "cost_snapshot_at": datetime.now(timezone.utc).isoformat(),
        }).eq("request_id", request_id).is_("cost_snapshot", "null").execute()
    except Exception as error:
        logger.error("cost snapshot not saved err=%s", type(error).__name__)


def save_supabase_order_total(
    request_id: str,
    grand_total: int
) -> bool:
    """
    Save the backend-validated order total in Supabase.
    Only updates a pending order with no HHC order ID.
    """

    if grand_total < 0:
        raise ValueError("Order total cannot be negative")

    response = (
        supabase.table("orders")
        .update({
            "total_amount": grand_total,
            "updated_at": datetime.now(timezone.utc).isoformat()
        })
        .eq("request_id", request_id)
        .eq("status", "pending")
        .is_("hhc_order_id", "null")
        .execute()
    )

    return len(response.data or []) == 1


def retry_supabase_order_verification(
    request_id: str,
    payload_hash: str
) -> bool:
    """
    Retry only an order whose product verification failed
    before any HHC submission attempt.

    Returns True if the order was reset to pending.
    """

    response = supabase.rpc(
        "retry_order_verification",
        {
            "p_request_id": request_id,
            "p_payload_hash": payload_hash
        }
    ).execute()

    if not isinstance(response.data, bool):
        raise RuntimeError(
            "Unexpected Supabase retry response"
        )

    return response.data


def update_supabase_order_status(
    request_id: str,
    new_status: str,
    expected_status: str = "pending"
) -> bool:
    """
    Update an order status only when its current
    status matches the expected status.
    """

    allowed_statuses = {
        "validated_test",
        "validation_failed",
        "verification_failed"
    }

    if new_status not in allowed_statuses:
        raise ValueError("Invalid order status")

    response = (
        supabase.table("orders")
        .update({
            "status": new_status
        })
        .eq("request_id", request_id)
        .eq("status", expected_status)
        .is_("hhc_order_id", "null")
        .execute()
    )

    return len(response.data or []) == 1





# ---------------------------------------------------------------------------
# Order lifecycle: cancellation requests, status refresh, bounded supplier sync.
# Feature flags (all default OFF): ORDER_CANCEL_REQUESTS_ENABLED, ORDER_SYNC_ENABLED,
# ORDER_AUTO_RECONCILE_ENABLED. None of this ever creates or mutates a supplier order:
# HHC exposes no documented cancel endpoint, so supplier cancellations stay REQUESTS.
# ---------------------------------------------------------------------------

def env_flag(name: str) -> bool:
    return os.getenv(name, "false").strip().lower() == "true"


HHC_ORDERS_URL = "https://api.hhcdropshipping.com/api/dropshipper/open/orders"
SYNC_MAX_PAGES = int(os.getenv("ORDER_SYNC_MAX_PAGES", "5"))
REFRESH_COOLDOWN_SECONDS = 30

_rate_hits = defaultdict(deque)
_sync_lock = asyncio.Lock()


def rate_limited(key: str, limit: int, window_seconds: int) -> bool:
    """In-memory sliding window. Enough for a single 512 MB worker; resets on restart."""
    now = time.monotonic()
    hits = _rate_hits[key]
    while hits and now - hits[0] > window_seconds:
        hits.popleft()
    if len(hits) >= limit:
        return True
    hits.append(now)
    return False


def require_customer(authorization: str | None):
    customer = get_order_customer(authorization)
    if customer is None:
        raise HTTPException(status_code=401, detail="Please sign in.")
    return customer


def load_owned_order(order_id: str, user_id: str):
    """Ownership is enforced in the query itself; other customers' orders look like 404."""
    result = (
        supabase.table("orders")
        .select("*")
        .eq("id", order_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    return result.data[0] if result.data else None


def add_status_history(order_id, source, from_status, to_status, supplier_text=None, note=None):
    try:
        supabase.table("order_status_history").insert({
            "order_id": order_id, "source": source,
            "from_status": from_status, "to_status": to_status,
            "supplier_status_text": supplier_text, "note": note,
        }).execute()
    except Exception as error:
        logger.error("status history insert failed order=%s err=%s", order_id, type(error).__name__)


@app.get("/api/order-features")
def order_features():
    return {
        "cancel_requests": env_flag("ORDER_CANCEL_REQUESTS_ENABLED"),
        "status_refresh": env_flag("ORDER_SYNC_ENABLED"),
    }


class CancelRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@app.post("/api/orders/{order_id}/cancel-request")
def request_order_cancellation(
    order_id: str,
    body: CancelRequest,
    authorization: str | None = Header(default=None)
):
    customer = require_customer(authorization)

    if not env_flag("ORDER_CANCEL_REQUESTS_ENABLED"):
        raise HTTPException(status_code=503, detail="Order cancellation is not available yet.")

    if rate_limited(f"cancel:{customer.id}", 5, 3600):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")

    order = load_owned_order(order_id, str(customer.id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    allowed, mode, reason = lifecycle.cancel_eligibility(order)
    if not allowed:
        raise HTTPException(status_code=409, detail=reason)

    now_iso = datetime.now(timezone.utc).isoformat()
    cleaned_reason = body.reason.strip()

    if mode == "local":
        # Never reached the supplier: cancel locally. Atomic against the submission claim
        # (which flips pending -> submitting), so only one of the two can win.
        result = (
            supabase.table("orders")
            .update({
                "status": "cancelled", "fulfillment_status": "cancelled",
                "cancellation_reason": cleaned_reason, "cancellation_requested_at": now_iso,
            })
            .eq("id", order_id).eq("user_id", str(customer.id))
            .eq("status", "pending").is_("hhc_order_id", "null")
            .execute()
        )
        if not result.data:
            raise HTTPException(status_code=409, detail="This order can no longer be cancelled.")
        add_status_history(order_id, "customer", order.get("fulfillment_status"), "cancelled", note="Cancelled by customer before supplier submission")
        return {"success": True, "mode": "cancelled"}

    # Supplier order exists: record a REQUEST only. Duplicate requests are blocked atomically.
    result = (
        supabase.table("orders")
        .update({
            "cancellation_status": "requested",
            "cancellation_reason": cleaned_reason,
            "cancellation_requested_at": now_iso,
        })
        .eq("id", order_id).eq("user_id", str(customer.id))
        .is_("cancellation_status", "null")
        .execute()
    )
    if not result.data:
        raise HTTPException(status_code=409, detail="A cancellation request is already pending.")
    add_status_history(order_id, "customer", order.get("fulfillment_status"), "cancellation_requested", note="Customer requested cancellation")
    return {"success": True, "mode": "requested"}


async def fetch_hhc_orders_by_id(wanted: set, max_pages: int = SYNC_MAX_PAGES) -> dict:
    """READ ONLY. Walks the newest HHC order pages until every wanted id is found or pages run out."""
    if not HHC_API_KEY:
        raise RuntimeError("HHC API key is missing")
    headers = {
        "Accept": "application/json",
        "app-key": HHC_API_KEY,
        "User-Agent": "BazaarRetail-Backend/1.0",
    }
    found = {}
    async with httpx.AsyncClient(timeout=20) as client:
        for page in range(1, max_pages + 1):
            response = await client.get(HHC_ORDERS_URL, headers=headers, params={"page": page})
            response.raise_for_status()
            data = response.json()
            rows = data.get("data") if isinstance(data, dict) else None
            if not isinstance(rows, list) or not rows:
                break
            for row in rows:
                if isinstance(row, dict) and row.get("id") in wanted:
                    found[row["id"]] = row
            per_page = int(data.get("per_page") or 0)
            total = int(data.get("total") or 0)
            if wanted <= set(found) or (per_page and page * per_page >= total):
                break
    return found


def apply_supplier_row(order: dict, hhc_row: dict):
    """Write one order's supplier status, tracking and history. Service-role only."""
    updates, note, shipments = lifecycle.sync_changes(order, hhc_row)
    changed = updates["fulfillment_status"] != order.get("fulfillment_status")
    now = datetime.now(timezone.utc)
    delay = lifecycle.next_sync_delay_seconds(int(order.get("sync_attempts") or 0), changed)
    updates.update({
        "last_synced_at": now.isoformat(),
        "sync_attempts": 0 if changed else int(order.get("sync_attempts") or 0) + 1,
        "next_sync_at": (now + timedelta(seconds=delay)).isoformat(),
    })
    if order.get("cancellation_status") == "requested":
        if updates["fulfillment_status"] == "cancelled":
            updates["cancellation_status"] = "completed"
        elif updates["fulfillment_status"] in ("shipped", "out_for_delivery", "delivered"):
            updates["cancellation_status"] = "rejected"
    supabase.table("orders").update(updates).eq("id", order["id"]).execute()
    if changed or note:
        add_status_history(order["id"], "supplier_sync", order.get("fulfillment_status"), updates["fulfillment_status"], updates["supplier_status_text"], note)
    if shipments:
        supabase.table("order_shipments").delete().eq("order_id", order["id"]).execute()
        supabase.table("order_shipments").insert([{**s, "order_id": order["id"]} for s in shipments]).execute()
    return updates


def mark_not_found(order: dict):
    """Supplier row not seen in the bounded page window: back off, never change the status."""
    attempts = int(order.get("sync_attempts") or 0) + 1
    delay = lifecycle.next_sync_delay_seconds(attempts, False)
    supabase.table("orders").update({
        "sync_attempts": attempts,
        "next_sync_at": (datetime.now(timezone.utc) + timedelta(seconds=delay)).isoformat(),
    }).eq("id", order["id"]).execute()


async def sync_orders(orders: list) -> int:
    """Sync the given local orders. Returns how many were matched. Caller holds the sync lock."""
    wanted = {int(o["hhc_order_id"]) for o in orders if str(o.get("hhc_order_id") or "").isdigit()}
    if not wanted:
        return 0
    found = await fetch_hhc_orders_by_id(wanted)
    matched = 0
    for order in orders:
        key = int(order["hhc_order_id"]) if str(order.get("hhc_order_id") or "").isdigit() else None
        if key in found:
            await asyncio.to_thread(apply_supplier_row, order, found[key])
            matched += 1
        elif key is not None:
            await asyncio.to_thread(mark_not_found, order)
    return matched


@app.post("/api/orders/{order_id}/refresh")
async def refresh_order_status(order_id: str, authorization: str | None = Header(default=None)):
    customer = require_customer(authorization)

    if not env_flag("ORDER_SYNC_ENABLED"):
        raise HTTPException(status_code=503, detail="Status refresh is not available yet.")

    if rate_limited(f"refresh:{customer.id}", 6, 60):
        raise HTTPException(status_code=429, detail="Please wait a moment before refreshing again.")

    order = load_owned_order(order_id, str(customer.id))
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    if not order.get("hhc_order_id"):
        return {"refreshed": False, "reason": "not_submitted"}

    last = order.get("last_synced_at")
    if last:
        try:
            age = (datetime.now(timezone.utc) - datetime.fromisoformat(str(last).replace("Z", "+00:00"))).total_seconds()
            if age < REFRESH_COOLDOWN_SECONDS:
                return {"refreshed": False, "reason": "recently_updated"}
        except ValueError:
            pass

    if _sync_lock.locked():
        return {"refreshed": False, "reason": "sync_in_progress"}

    async with _sync_lock:
        try:
            matched = await sync_orders([order])
        except (httpx.HTTPError, ValueError, RuntimeError) as error:
            logger.error("manual refresh failed order=%s err=%s", order_id, type(error).__name__)
            raise HTTPException(status_code=502, detail="Could not reach the supplier. Please try again later.")
    return {"refreshed": bool(matched), "reason": None if matched else "not_found_at_supplier"}


TERMINAL_LIST = "(" + ",".join(sorted(lifecycle.TERMINAL)) + ")"


async def run_sync_job() -> int:
    """One bounded pass over active orders. Never overlaps (process lock + database lease)."""
    if _sync_lock.locked():
        return 0
    async with _sync_lock:
        lease = await asyncio.to_thread(
            lambda: supabase.rpc("acquire_job_lease", {"p_name": "order_sync", "p_seconds": 600}).execute().data
        )
        if lease is not True:
            return 0
        now_iso = datetime.now(timezone.utc).isoformat()
        rows = await asyncio.to_thread(lambda: (
            supabase.table("orders").select("*")
            .eq("status", "submitted").not_.is_("hhc_order_id", "null")
            .or_(f"fulfillment_status.is.null,fulfillment_status.not.in.{TERMINAL_LIST}")
            .order("created_at", desc=True).limit(200).execute().data
        ))
        due = [r for r in rows if not r.get("next_sync_at") or r["next_sync_at"] <= now_iso][:100]
        try:
            return await sync_orders(due) if due else 0
        finally:
            await asyncio.to_thread(lambda: supabase.rpc("release_job_lease", {"p_name": "order_sync"}).execute())


async def order_sync_loop():
    interval = max(300, int(os.getenv("ORDER_SYNC_INTERVAL_SECONDS", "900")))
    await asyncio.sleep(30)
    while True:
        try:
            matched = await run_sync_job()
            logger.info("order sync pass complete matched=%s", matched)
        except Exception as error:  # keep the loop alive; log the type only
            logger.error("order sync pass failed err=%s", type(error).__name__)
        await asyncio.sleep(interval)


# ---- Shared public catalog (server-side category filtering + paging) ----
catalog_index = catalog.CatalogIndex(fetch_page=lambda n: catalog.hhc_page(HHC_API_KEY, n))


def catalog_rows():
    try:
        return override_cache.load()
    except Exception:
        raise HTTPException(status_code=503, detail="Catalog is temporarily unavailable.")


def require_catalog():
    if not catalog_index.ready:
        # Cold start: the frontend falls back to the supplier-paged list until this is ready.
        raise HTTPException(status_code=503, detail="Catalog is warming up.", headers={"Retry-After": "10"})


@app.get("/api/catalog")
def get_catalog(category: str = "", sort: str = "featured", page: int = 1, q: str = ""):
    require_catalog()
    if page < 1 or page > 1000 or len(category) > 120 or len(q) > 100:
        raise HTTPException(status_code=400, detail="Invalid request")
    if sort not in catalog.SORTS:
        sort = "featured"
    return catalog_index.page(catalog_rows(), category.strip().lower() or None, sort, page, query=q, promos=promo_cache.current())


@app.get("/api/sale/summary")
def get_sale_summary():
    """Banner / nav data: only real, currently safe deals (never supplier cost)."""
    require_catalog()
    return {**catalog_index.sale_summary(catalog_rows(), promo_cache.current()), "server_time": datetime.now(timezone.utc).isoformat()}


@app.get("/api/sale")
def get_sale(category: str = "", sort: str = "discount", page: int = 1, q: str = ""):
    require_catalog()
    if page < 1 or page > 1000 or len(category) > 120 or len(q) > 100:
        raise HTTPException(status_code=400, detail="Invalid request")
    if sort not in catalog.SORTS:
        sort = "discount"
    promos = promo_cache.current()
    rows = catalog_rows()
    result = catalog_index.page(rows, category.strip().lower() or None, sort, page, query=q, promos=promos, sale_only=True)
    result["summary"] = catalog_index.sale_summary(rows, promos)
    result["server_time"] = datetime.now(timezone.utc).isoformat()
    return result


@app.get("/api/catalog/categories")
def get_catalog_categories():
    require_catalog()
    return {"categories": catalog_index.categories(catalog_rows())}


@app.on_event("startup")
async def start_catalog():
    if HHC_API_KEY and os.getenv("CATALOG_INDEX_ENABLED", "true").strip().lower() != "false":
        asyncio.create_task(catalog_index.run_forever())


@app.on_event("startup")
async def start_order_sync():
    if env_flag("ORDER_SYNC_ENABLED"):
        asyncio.create_task(order_sync_loop())


# Admin API: every route authorizes server-side (see admin.require_admin). Imported last because
# admin.py reuses helpers defined above.
import admin  # noqa: E402

app.include_router(admin.router)

import admin_promos  # noqa: E402

app.include_router(admin_promos.router)

import admin_smart  # noqa: E402

app.include_router(admin_smart.router)


@app.on_event("startup")
async def start_smart_pricing_schedule():
    # Off unless explicitly enabled; even then it only refreshes admin-"watched" products within the daily budget.
    if env_flag("SMART_PRICING_SCHEDULE"):
        asyncio.create_task(admin_smart.scheduled_loop())


@app.middleware("http")
async def admin_no_store(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/admin"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return response
