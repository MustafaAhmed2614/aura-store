"""Pure Smart Pricing logic (no I/O): product/listing matching, robust market statistics, price recommendation.
Nothing here fabricates data: every number comes from listings passed in, every recommendation is traceable."""
import math
import re
import statistics

SHIPPING_FEE = 250  # what the customer pays on top of the item price (matches main.SHIPPING_FEE)
STOP = {"the", "a", "an", "and", "or", "of", "for", "with", "in", "to", "by", "new", "original", "best", "free", "buy", "online",
        "price", "pakistan", "pk", "sale", "offer", "brand", "high", "quality", "premium", "best", "pcs", "pc", "set"}
COLORS = {"black", "white", "red", "blue", "green", "yellow", "pink", "purple", "orange", "grey", "gray", "silver", "gold", "golden",
          "brown", "beige", "navy", "maroon", "rose", "cyan", "multicolor", "transparent"}
# A listing that is one of these while our product is not is a different product (accessory, part, used...).
NEGATIVE = {"case", "cover", "refill", "refills", "replacement", "spare", "spares", "used", "refurbished", "secondhand", "damaged", "broken",
            "sticker", "skin", "protector", "strap", "charger", "cable", "adapter", "bundle", "combo", "lot", "wholesale", "dummy", "toy"}
UNIT = r"(ml|l|ltr|litre|liter|g|gm|gram|kg|mg|oz|lb|mah|gb|tb|mb|w|watt|v|hz|mm|cm|m|inch|in|ft|pack|packs|pcs|pieces|piece|pc|count|ct|yard)"
UNIT_ALIAS = {"ltr": "l", "litre": "l", "liter": "l", "gm": "g", "gram": "g", "watt": "w", "inch": "in", "pieces": "pcs", "piece": "pcs",
              "pc": "pcs", "pack": "pcs", "packs": "pcs", "count": "pcs", "ct": "pcs"}
QTY = re.compile(rf"(\d+(?:\.\d+)?)\s*[-]?\s*{UNIT}\b", re.I)
PACK = [re.compile(p, re.I) for p in (r"pack\s*of\s*(\d+)", r"\b(\d+)\s*[-]?\s*(?:pack|packs|pcs|pieces|piece|pc)\b", r"\bset\s*of\s*(\d+)", r"\b(\d{1,2})\s*x\b", r"\bx\s*(\d{1,2})\b")]
WORD = re.compile(r"[a-z0-9]+(?:\.[0-9]+)?", re.I)


def tokens(text):
    return [t for t in WORD.findall(str(text or "").lower())]


def quantities(text):
    """{(value, unit)} sizes/capacities. Pack/count units are handled separately as the pack size."""
    out = set()
    for m in QTY.finditer(str(text or "").lower()):
        unit = UNIT_ALIAS.get(m.group(2).lower(), m.group(2).lower())
        if unit != "pcs":
            out.add((float(m.group(1)), unit))
    return out


def pack_size(text):
    for rx in PACK:
        m = rx.search(str(text or ""))
        if m:
            n = int(m.group(1))
            if 1 <= n <= 100:
                return n
    return 1


def model_tokens(text):
    """Alphanumeric tokens that contain digits (model numbers like x15, a52s, 10000mah are matched as quantities)."""
    return {t for t in tokens(text) if re.search(r"\d", t) and re.search(r"[a-z]", t) and not QTY.fullmatch(t)}


def significant(text):
    return [t for t in tokens(text) if t not in STOP and len(t) > 1 and not t.isdigit()]


def match_listing(own_name, listing_title):
    """-> dict(accepted, confidence 0..1, reasons[list], reject str|None). Exact product only: model, size/capacity,
    pack size, colour and accessory-vs-product must agree."""
    own, theirs = str(own_name or ""), str(listing_title or "")
    if not own.strip() or not theirs.strip():
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": "empty title"}
    own_t, their_t = set(significant(own)), set(significant(theirs))
    if not own_t:
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": "product name too generic to match"}
    reasons = []
    # accessory / part / used listing of a different thing
    bad = (their_t & NEGATIVE) - own_t
    if bad:
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": f"different item type ({', '.join(sorted(bad))})"}
    # pack size must be identical
    if pack_size(own) != pack_size(theirs):
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": f"pack size differs ({pack_size(own)} vs {pack_size(theirs)})"}
    # model numbers must all appear
    own_models = model_tokens(own)
    missing = {m for m in own_models if m not in set(tokens(theirs))}
    if missing:
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": f"model differs ({', '.join(sorted(missing))})"}
    # sizes / capacities must agree where both state them; ours stated but theirs missing lowers confidence
    oq, tq = quantities(own), quantities(theirs)
    if oq and tq and oq != tq:
        # a listing may state extra measurements, but any shared unit must agree
        units_o = {u for _, u in oq}
        clash = {u for u in units_o if {v for v, x in oq if x == u} != {v for v, x in tq if x == u} and any(x == u for _, x in tq)}
        if clash:
            return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": f"size/capacity differs ({', '.join(sorted(clash))})"}
    # colour: if both name colours they must overlap
    oc, tc = own_t & COLORS, their_t & COLORS
    if oc and tc and not (oc & tc):
        return {"accepted": False, "confidence": 0.0, "reasons": [], "reject": f"colour differs ({'/'.join(sorted(tc))})"}
    coverage = len(own_t & their_t) / len(own_t)
    extra = len(their_t - own_t - STOP) / max(len(their_t), 1)
    conf = 0.15 + 0.6 * coverage + 0.1 * (1 - extra)
    if own_models:
        conf += 0.1
        reasons.append("model matches")
    if oq and oq <= tq:
        conf += 0.1
        reasons.append("size matches")
    elif oq and not tq:
        conf -= 0.1
        reasons.append("size not stated by seller")
    if oc and tc & oc:
        reasons.append("colour matches")
    if coverage < 0.6:
        return {"accepted": False, "confidence": round(max(conf, 0), 2), "reasons": reasons, "reject": f"only {int(coverage * 100)}% of the product name matches"}
    reasons.append(f"{int(coverage * 100)}% of name words match")
    return {"accepted": True, "confidence": round(min(max(conf, 0.0), 1.0), 2), "reasons": reasons, "reject": None}


def parse_price(value):
    """'Rs. 1,299.00' / 'PKR 1299' / 1299 -> float or None. Rejects anything not clearly a PKR amount."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        v = float(value)
    else:
        s = str(value or "")
        if re.search(r"\$|usd|eur|€|£|aed|sar", s, re.I):
            return None
        m = re.search(r"(\d[\d,]*(?:\.\d+)?)", s)
        if not m:
            return None
        v = float(m.group(1).replace(",", ""))
    return v if math.isfinite(v) and 0 < v < 100_000_000 else None


def sanitize(listings, own_name, cost, min_confidence=0.75, now_epoch=None):
    """Annotate listings with accepted/reject_reason. Rejects unrelated products, unreliable matches, out-of-stock and
    suspicious prices (far below supplier cost or far from the robust market centre)."""
    out = []
    for raw in listings:
        price = parse_price(raw.get("price"))
        ship = parse_price(raw.get("shipping")) if raw.get("shipping") not in (None, "") else None
        m = match_listing(own_name, raw.get("title"))
        row = {**raw, "price": price, "shipping": ship, "shipping_known": ship is not None or raw.get("shipping_free") is True,
               "confidence": m["confidence"], "match_reasons": m["reasons"], "accepted": m["accepted"], "reject_reason": m["reject"]}
        if row["shipping"] is None and raw.get("shipping_free") is True:
            row["shipping"] = 0.0
        if raw.get("pre_reject"):  # provider already refused it (category/tag page, robots, no structured price...)
            row.update(accepted=False, reject_reason=raw["pre_reject"])
        elif raw.get("verified") is False:
            row.update(accepted=False, reject_reason="price could not be verified")
        elif price is None:
            row.update(accepted=False, reject_reason="price missing or not in PKR")
        elif row["accepted"] and row["confidence"] < min_confidence:
            row.update(accepted=False, reject_reason=f"match confidence {row['confidence']} below {min_confidence}")
        elif row["accepted"] and raw.get("in_stock") is False:
            row.update(accepted=False, reject_reason="out of stock")
        elif row["accepted"] and cost and price < cost * 0.6:
            row.update(accepted=False, reject_reason="suspiciously low price (far below supplier cost)")
        # `delivered` exists only when shipping is KNOWN. For comparison, unknown shipping is treated as equal to ours
        # (item price + our flat fee) instead of pretending the seller ships for free; the UI still shows "item price only".
        row["delivered"] = (price + row["shipping"]) if price is not None and row["shipping"] is not None else None
        row["comparable"] = (row["delivered"] if row["delivered"] is not None else price + SHIPPING_FEE) if price is not None else None
        out.append(row)
    ok = [r for r in out if r["accepted"]]
    if len(ok) >= 4:  # robust outlier rejection against the median (MAD), never against the cheapest listing
        med = statistics.median(r["comparable"] for r in ok)
        mad = statistics.median(abs(r["comparable"] - med) for r in ok) or med * 0.05
        for r in ok:
            if abs(r["comparable"] - med) > max(4 * 1.4826 * mad, med * 0.35):
                r.update(accepted=False, reject_reason="price is an outlier versus other sellers")
    return out


def market_stats(listings, min_matches=3, min_stores=2):
    """Robust statistics over accepted listings (delivered price). 'enough' needs both volume and seller diversity."""
    ok = sorted((r for r in listings if r["accepted"]), key=lambda r: r["comparable"])
    vals = [r["comparable"] for r in ok]
    stores = {str(r.get("store") or r.get("provider") or "?").lower() for r in ok}
    stats = {"matches": len(ok), "stores": len(stores), "enough": len(ok) >= min_matches and len(stores) >= min_stores,
             "median": None, "low": None, "high": None, "p25": None, "shipping_known": sum(1 for r in ok if r["shipping_known"])}
    if vals:
        stats.update(median=statistics.median(vals), low=vals[0], high=vals[-1], p25=statistics.quantiles(vals, n=4)[0] if len(vals) >= 2 else vals[0])
    return stats


def profit_floor(cost, fee_percent, shipping_cost, min_profit, min_margin_percent):
    """Lowest regular price meeting BOTH the minimum net profit (PKR) and minimum margin (%) after fees and shipping.
    None when a required input is missing: callers must flag it, never assume zero."""
    if cost is None or cost <= 0 or fee_percent is None or shipping_cost is None or min_profit is None or min_margin_percent is None:
        return None
    f, m = fee_percent / 100.0, min_margin_percent / 100.0
    if f + m >= 1:
        return None
    by_profit = (cost + shipping_cost + min_profit) / (1 - f)
    by_margin = (cost + shipping_cost) / (1 - f - m)
    return max(by_profit, by_margin)


def net_profit(price, cost, fee_percent, shipping_cost):
    if None in (price, cost, fee_percent, shipping_cost):
        return None
    return price * (1 - fee_percent / 100.0) - cost - shipping_cost


def recommend(cost, current, stats, cfg, customer_shipping=SHIPPING_FEE):
    """-> dict(classification, recommended, floor, flags[list], at_floor, basis). `cfg` carries the admin settings.
    Never returns a price below the profit floor; flags missing configuration instead of guessing."""
    flags = []
    out = {"classification": None, "recommended": None, "floor": None, "flags": flags, "at_floor": False, "basis": None}
    needed = ("sp_fee_percent", "sp_shipping_cost", "sp_min_profit", "sp_min_margin_percent")
    missing = [k for k in needed if cfg.get(k) is None]
    if cost is None or cost <= 0:
        flags.append("supplier_cost_missing")
    if missing:
        flags.append("pricing_config_missing:" + ",".join(missing))
    floor = profit_floor(cost, cfg.get("sp_fee_percent"), cfg.get("sp_shipping_cost"), cfg.get("sp_min_profit"), cfg.get("sp_min_margin_percent"))
    out["floor"] = math.ceil(floor) if floor else None
    if stats["matches"] == 0:
        out["classification"] = "no_match"
        return out
    if not stats["enough"]:
        out["classification"] = "insufficient_data"
        return out
    mid = stats["median"] - customer_shipping  # market delivered price expressed as our item price
    tol = (cfg.get("sp_tolerance_percent") or 5) / 100.0
    if current:
        out["classification"] = "overpriced" if current > mid * (1 + tol) else "underpriced" if current < mid * (1 - tol) else "competitive"
    else:
        out["classification"] = "competitive"
    strategy = cfg.get("sp_strategy") or "competitive"
    pct, amt = (cfg.get("sp_offset_percent") or 0) / 100.0, cfg.get("sp_offset_amount") or 0
    target = mid * (1 - pct) - amt if strategy == "competitive" else mid * (1 + pct) + amt if strategy == "premium" else mid
    out["basis"] = {"strategy": strategy, "market_median_delivered": round(stats["median"], 2), "market_price_equivalent": round(mid, 2), "target": round(target, 2)}
    if out["floor"] is None or flags:
        return out  # cannot verify profit: no recommendation
    price = target
    cap = cfg.get("sp_max_change_percent")
    if current and cap is not None:
        lo, hi = current * (1 - cap / 100.0), current * (1 + cap / 100.0)
        if price < lo or price > hi:
            flags.append("limited_by_max_change")
        price = min(max(price, lo), hi)
    if price < out["floor"]:
        price = out["floor"]
        out["at_floor"] = True
        flags.append("at_profit_floor")
        if current and cap is not None and price > current * (1 + cap / 100.0):
            flags.append("floor_exceeds_change_limit")  # profit protection wins over the change cap
    out["recommended"] = float(math.ceil(price - 1e-9))
    return out


ENDINGS = {"none": None, "99": (100, 99), "49": (100, 49), "999": (1000, 999)}
METHODS = ("fixed_profit", "markup_percent", "target_margin")


def psych_price(price, floor, ending):
    """Nearest 'charm' price (…99, …49, …999) that is NEVER below the profit floor or the unrounded price's floor. Unknown/none -> plain ceil."""
    base = math.ceil(max(price, floor or 0) - 1e-9)
    spec = ENDINGS.get(ending or "none")
    if not spec:
        return float(base)
    mod, rem = spec
    hi = base - (base % mod) + rem
    if hi < base:
        hi += mod
    lo = hi - mod
    floor_int = math.ceil((floor or 0) - 1e-9)
    if lo >= floor_int and lo > 0 and (price - lo) <= (hi - price):
        return float(lo)
    return float(hi)


def cost_price(cost, current, rule, cfg):
    """Cost-based recommendation (no competitor data). `rule` = {method, value, ending}. Same output shape as recommend();
    classification is 'cost_based'. Never below the profit floor; flags missing configuration instead of assuming zero."""
    flags = []
    out = {"classification": "cost_based", "recommended": None, "floor": None, "flags": flags, "at_floor": False, "basis": None, "source": "cost"}
    needed = ("sp_fee_percent", "sp_shipping_cost", "sp_min_profit", "sp_min_margin_percent")
    missing = [k for k in needed if cfg.get(k) is None]
    if cost is None or cost <= 0:
        flags.append("supplier_cost_missing")
    if missing:
        flags.append("pricing_config_missing:" + ",".join(missing))
    floor = profit_floor(cost, cfg.get("sp_fee_percent"), cfg.get("sp_shipping_cost"), cfg.get("sp_min_profit"), cfg.get("sp_min_margin_percent"))
    out["floor"] = math.ceil(floor) if floor else None
    if not rule or rule.get("method") not in METHODS or rule.get("value") is None:
        flags.append("no_pricing_rule")
    if flags or out["floor"] is None:
        return out
    f, ship, v = cfg["sp_fee_percent"] / 100.0, cfg["sp_shipping_cost"], float(rule["value"])
    if rule["method"] == "fixed_profit":
        target = (cost + ship + v) / (1 - f)
    elif rule["method"] == "markup_percent":
        target = cost * (1 + v / 100.0)
    else:  # target_margin: net profit / price
        if f + v / 100.0 >= 1:
            flags.append("rule_margin_impossible")
            return out
        target = (cost + ship) / (1 - f - v / 100.0)
    out["basis"] = {"method": rule["method"], "value": v, "scope": rule.get("scope"), "ending": rule.get("ending") or "none", "target": round(target, 2)}
    price = target
    cap = cfg.get("sp_max_change_percent")
    if current and cap is not None:
        lo, hi = current * (1 - cap / 100.0), current * (1 + cap / 100.0)
        if price < lo or price > hi:
            flags.append("limited_by_max_change")
        price = min(max(price, lo), hi)
    if price < out["floor"]:
        price, out["at_floor"] = out["floor"], True
        flags.append("at_profit_floor")
        if current and cap is not None and price > current * (1 + cap / 100.0):
            flags.append("floor_exceeds_change_limit")
    out["recommended"] = psych_price(price, out["floor"], rule.get("ending"))
    flags.append("cost_based_unverified")
    return out


NOISE = {"wholesale", "dropshipping", "dropship", "hot", "sale", "sales", "free", "shipping", "factory", "oem", "odm", "cheap", "popular", "style", "fashion",
         "hotsale", "newest", "latest", "2023", "2024", "2025", "2026", "support", "customized", "customised"}


def build_query(title, max_words=12):
    """Precise search text from the ACTUAL supplier title: brand/product words, model numbers, sizes and colours are kept
    in order; marketing noise and symbols are dropped. Model numbers are additionally quoted to force exact matches."""
    words = []
    for raw in re.split(r"[\s/|,;:()\[\]{}]+", re.sub(r"<[^>]*>", " ", str(title or ""))):
        w = raw.strip("-_*&!?\"'")
        if not w or w.lower() in STOP or w.lower() in NOISE or (len(w) < 2 and not w.isdigit()):
            continue
        if w.lower() not in (x.lower() for x in words):
            words.append(w)
    words = words[:max_words]
    models = [w for w in words if model_tokens(w)][:2]
    return " ".join(words + [f'"{m}"' for m in models])
