"""
Smart Coupon & Promo Engine for Twiggy Genie (100% backend-validated, free-tier).
"""

from typing import Dict, List, Optional, Tuple


COUPONS: List[Dict] = [
    {
        "code": "TWIGGY50",
        "title": "Flat ₹50 OFF",
        "description": "Save ₹50 on orders of ₹199 or above.",
        "min_subtotal": 199,
        "type": "flat",
        "value": 50,
        "max_discount": 50,
    },
    {
        "code": "GENIE100",
        "title": "Flat ₹100 OFF",
        "description": "Save ₹100 on orders of ₹399 or above.",
        "min_subtotal": 399,
        "type": "flat",
        "value": 100,
        "max_discount": 100,
    },
    {
        "code": "FREEDEL",
        "title": "Free Delivery",
        "description": "Zero delivery fee on orders of ₹149 or above.",
        "min_subtotal": 149,
        "type": "free_delivery",
        "value": 0,
        "max_discount": 120,
    },
    {
        "code": "WELCOME20",
        "title": "20% OFF up to ₹80",
        "description": "Get 20% off (max ₹80) on orders of ₹149 or above.",
        "min_subtotal": 149,
        "type": "percent",
        "value": 20,
        "max_discount": 80,
    },
]

COUPON_MAP: Dict[str, Dict] = {c["code"]: c for c in COUPONS}


def evaluate_coupon(
    coupon_code: Optional[str], subtotal: int, delivery_fee: int
) -> Tuple[Optional[str], int, Optional[str]]:
    """
    Returns (normalized_code, discount_inr, error_message).
    If coupon_code is empty/None, returns (None, 0, None).
    """
    if not coupon_code or not coupon_code.strip():
        return None, 0, None
    code = coupon_code.strip().upper()
    rule = COUPON_MAP.get(code)
    if not rule:
        return None, 0, f"Invalid coupon code '{code}'. Try TWIGGY50, GENIE100, FREEDEL, or WELCOME20."
    if subtotal < rule["min_subtotal"]:
        return (
            None,
            0,
            f"Coupon '{code}' requires a minimum subtotal of ₹{rule['min_subtotal']} (add ₹{rule['min_subtotal'] - subtotal} more).",
        )
    if rule["type"] == "flat":
        disc = min(rule["value"], subtotal)
    elif rule["type"] == "percent":
        disc = min(rule["max_discount"], round(subtotal * rule["value"] / 100))
    elif rule["type"] == "free_delivery":
        disc = min(rule["max_discount"], int(delivery_fee))
    else:
        disc = 0
    return code, max(0, int(disc)), None


def list_coupons_with_eligibility(subtotal: int, delivery_fee: int) -> List[Dict]:
    out = []
    for c in COUPONS:
        _, disc, err = evaluate_coupon(c["code"], subtotal, delivery_fee)
        out.append(
            {
                "code": c["code"],
                "title": c["title"],
                "description": c["description"],
                "min_subtotal": c["min_subtotal"],
                "eligible": err is None and subtotal > 0,
                "estimated_savings": disc if err is None else 0,
                "reason": err if subtotal > 0 else f"Min order ₹{c['min_subtotal']}",
            }
        )
    return out
