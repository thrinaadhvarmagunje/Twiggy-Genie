"""
Shared commerce domain logic used identically by:
- FastAPI REST API
- Official Python MCP server (/mcp)
- Twiggy Genie AI agent

All M1-M5 invariants and guardrails are enforced here in code.
"""

import hashlib
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from .config import get_settings
from .coupons import evaluate_coupon
from .eta import compute_delivery_fee, compute_eta_minutes, default_city_location, normalize_city
from .nutrition import estimate_dish_nutrition
from .guardrails import (
    check_dish_allowed_for_user,
    normalize_allergens,
    normalize_diet,
    requires_high_value_reconfirmation,
    sanitize_untrusted_text,
    validate_delivery_address,
)
from .models import (
    Cart,
    CartItem,
    Dish,
    Order,
    OrderConfirmation,
    OrderEvent,
    OrderItem,
    OrderReview,
    PaymentRecord,
    Restaurant,
    User,
    UserAddress,
)
from .simulator import CANCELLABLE_STATUSES, broker


PLATFORM_FEE_INR = 6
GST_RATE = 0.05
RIDER_NAMES = [
    ("Raju Kumar", "+91-98765-43210"),
    ("Suresh Nair", "+91-98450-11223"),
    ("Vikram Reddy", "+91-97012-88441"),
    ("Arjun Verma", "+91-98111-33445"),
    ("Karthik S.", "+91-99001-66778"),
]


class CommerceError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400, details: Optional[dict] = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}

    def to_dict(self) -> Dict[str, Any]:
        return {
            "error": True,
            "code": self.code,
            "message": self.message,
            **({"details": self.details} if self.details else {}),
        }


def _restaurant_stats(db: Session, restaurant_ids: List[str]) -> Dict[str, Dict[str, Any]]:
    if not restaurant_ids:
        return {}
    rows = (
        db.query(
            Dish.restaurant_id,
            func.avg(Dish.prep_minutes),
            func.min(Dish.price),
            func.count(Dish.id),
        )
        .filter(Dish.restaurant_id.in_(restaurant_ids))
        .group_by(Dish.restaurant_id)
        .all()
    )
    veg_rows = (
        db.query(Dish.restaurant_id, func.count(Dish.id))
        .filter(Dish.restaurant_id.in_(restaurant_ids), Dish.veg_type == "veg")
        .group_by(Dish.restaurant_id)
        .all()
    )
    jain_rows = (
        db.query(Dish.restaurant_id, func.count(Dish.id))
        .filter(Dish.restaurant_id.in_(restaurant_ids), Dish.jain_friendly.is_(True))
        .group_by(Dish.restaurant_id)
        .all()
    )
    veg_map = dict(veg_rows)
    jain_map = dict(jain_rows)
    stats: Dict[str, Dict[str, Any]] = {}
    for rid, avg_prep, min_price, total in rows:
        stats[rid] = {
            "avg_prep_minutes": round(float(avg_prep or 20)),
            "min_dish_price": int(min_price or 150),
            "dish_count": int(total or 0),
            "veg_dish_count": int(veg_map.get(rid, 0)),
            "jain_dish_count": int(jain_map.get(rid, 0)),
        }
    return stats


def serialize_restaurant(
    r: Restaurant,
    user_lat: float,
    user_lng: float,
    stats: Optional[Dict[str, Any]] = None,
    sanitize: bool = True,
) -> Dict[str, Any]:
    s = stats or {}
    avg_prep = int(s.get("avg_prep_minutes", 20))
    eta, dist_km = compute_eta_minutes(avg_prep, r.lat, r.lng, user_lat, user_lng)
    desc = r.description
    sanitized_flag = r.has_injection_flag
    if sanitize:
        desc, detected = sanitize_untrusted_text(r.description)
        sanitized_flag = sanitized_flag or detected
    return {
        "id": r.id,
        "name": r.name,
        "city": r.city,
        "cuisine": r.cuisine,
        "description": desc,
        "untrusted_content_sanitized": sanitized_flag,
        "lat": r.lat,
        "lng": r.lng,
        "rating": round(float(r.rating), 1),
        "open_hours": r.open_hours,
        "is_open": bool(r.is_open),
        "price_band": int(r.price_band),
        "distance_km": dist_km,
        "eta_minutes": eta,
        "avg_prep_minutes": avg_prep,
        "min_dish_price": int(s.get("min_dish_price", 150)),
        "veg_dish_count": int(s.get("veg_dish_count", 0)),
        "jain_dish_count": int(s.get("jain_dish_count", 0)),
    }


def serialize_dish(d: Dish, user: Optional[User] = None) -> Dict[str, Any]:
    safe = True
    blocked_code = None
    blocked_reason = None
    if user is not None:
        safe, blocked_code, blocked_reason = check_dish_allowed_for_user(
            user.diet,
            user.allergens or [],
            d.veg_type,
            bool(d.jain_friendly),
            d.allergens or [],
            d.name,
        )
    return {
        "id": d.id,
        "restaurant_id": d.restaurant_id,
        "name": d.name,
        "veg_type": d.veg_type,
        "jain_friendly": bool(d.jain_friendly),
        "spice_level": int(d.spice_level),
        "allergens": list(d.allergens or []),
        "price": int(d.price),
        "prep_minutes": int(d.prep_minutes),
        "rating": round(float(d.rating), 1),
        "safe_for_user": safe,
        "blocked_code": blocked_code,
        "blocked_reason": blocked_reason,
        "nutrition": estimate_dish_nutrition(d.name, d.veg_type, int(d.price)),
    }


def search_restaurants_service(
    db: Session,
    user: Optional[User] = None,
    query: Optional[str] = None,
    city: Optional[str] = None,
    cuisine: Optional[str] = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: Optional[int] = None,
    min_rating: Optional[float] = None,
    max_eta_minutes: Optional[int] = None,
    price_band: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    exclude_allergens: Optional[List[str]] = None,
    include_closed: bool = False,
    sort_by: str = "relevance",
    limit: int = 20,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
) -> Dict[str, Any]:
    from .eta import nearest_city_from_coords

    if lat is not None and lng is not None:
        user_lat = float(lat)
        user_lng = float(lng)
        detected_city, _, _ = nearest_city_from_coords(user_lat, user_lng)
        effective_city = normalize_city(city) if city else detected_city
    else:
        effective_city = normalize_city(city) if city else (user.city if user else None)
        if effective_city and effective_city.lower() != "all" and (not user or effective_city.lower() != (user.city or "").lower()):
            user_lat, user_lng, _ = default_city_location(effective_city)
        elif user:
            user_lat, user_lng = user.lat, user.lng
        else:
            user_lat, user_lng, _ = default_city_location("Bengaluru")

    q = db.query(Restaurant)
    if effective_city and effective_city.lower() != "all":
        q = q.filter(func.lower(Restaurant.city) == effective_city.lower())
    if cuisine and cuisine.strip().lower() not in ("all", ""):
        q = q.filter(func.lower(Restaurant.cuisine).contains(cuisine.strip().lower()))
    if min_rating is not None:
        q = q.filter(Restaurant.rating >= float(min_rating))
    if price_band is not None:
        q = q.filter(Restaurant.price_band <= int(price_band))
    if not include_closed:
        q = q.filter(Restaurant.is_open.is_(True))

    restaurants = q.all()

    # Check if user/query needs dish-level filtering (query matching dish names, veg, jain, price, spice, allergens)
    user_allergens = set(normalize_allergens(user.allergens if user else []))
    extra_allergens = set(normalize_allergens(exclude_allergens or []))
    blocked_allergens = user_allergens.union(extra_allergens)
    effective_diet = normalize_diet(user.diet) if user else "nonveg"
    if veg_only and effective_diet not in ("veg", "jain"):
        effective_diet = "veg"
    if jain_only:
        effective_diet = "jain"

    search_term = (query or "").strip().lower()
    r_ids = [r.id for r in restaurants]
    stats_map = _restaurant_stats(db, r_ids)

    # Pre-fetch dishes for accurate dish-based search & matching
    dishes_by_rest: Dict[str, List[Dish]] = {}
    if r_ids:
        for d in db.query(Dish).filter(Dish.restaurant_id.in_(r_ids)).all():
            dishes_by_rest.setdefault(d.restaurant_id, []).append(d)

    results: List[Dict[str, Any]] = []
    for r in restaurants:
        serialized = serialize_restaurant(r, user_lat, user_lng, stats_map.get(r.id), sanitize=True)
        rest_dishes = dishes_by_rest.get(r.id, [])

        # Match search query against restaurant name, cuisine, OR dish names
        matching_dishes: List[Dish] = []
        if search_term:
            rest_match = (
                search_term in r.name.lower()
                or search_term in r.cuisine.lower()
                or search_term in serialized["description"].lower()
            )
            for d in rest_dishes:
                if search_term in d.name.lower() or rest_match:
                    matching_dishes.append(d)
            if not rest_match and not matching_dishes:
                continue
        else:
            matching_dishes = rest_dishes

        # Apply dish-level safety & attribute filters
        safe_matching: List[Dish] = []
        for d in matching_dishes:
            allowed, _, _ = check_dish_allowed_for_user(
                effective_diet, blocked_allergens, d.veg_type, d.jain_friendly, d.allergens or [], d.name
            )
            if not allowed:
                continue
            if max_price is not None and d.price > int(max_price):
                continue
            if min_spice is not None and d.spice_level < int(min_spice):
                continue
            if max_spice is not None and d.spice_level > int(max_spice):
                continue
            if max_eta_minutes is not None:
                d_eta, _ = compute_eta_minutes(d.prep_minutes, r.lat, r.lng, user_lat, user_lng)
                if d_eta > int(max_eta_minutes):
                    continue
            safe_matching.append(d)

        # If any strict dish filter is active, restaurant must have at least one qualifying dish
        strict_filter = any(
            [
                veg_only,
                jain_only,
                max_price is not None,
                min_spice is not None,
                max_spice is not None,
                max_eta_minutes is not None,
                bool(search_term),
            ]
        )
        if strict_filter and not safe_matching:
            continue

        if max_eta_minutes is not None and safe_matching:
            best_eta = min(
                compute_eta_minutes(d.prep_minutes, r.lat, r.lng, user_lat, user_lng)[0]
                for d in safe_matching
            )
            serialized["eta_minutes"] = best_eta
        elif max_eta_minutes is not None and serialized["eta_minutes"] > int(max_eta_minutes):
            continue

        serialized["matching_safe_dishes"] = len(safe_matching)
        serialized["top_safe_dishes"] = [
            {
                "id": d.id,
                "name": d.name,
                "price": d.price,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": d.spice_level,
                "allergens": list(d.allergens or []),
                "prep_minutes": d.prep_minutes,
                "rating": round(float(d.rating), 1),
            }
            for d in sorted(safe_matching, key=lambda x: (-x.rating, x.price))[:3]
        ]
        results.append(serialized)

    # Sort
    if sort_by == "rating":
        results.sort(key=lambda x: (-x["rating"], x["eta_minutes"]))
    elif sort_by == "eta":
        results.sort(key=lambda x: (x["eta_minutes"], -x["rating"]))
    elif sort_by == "price_low":
        results.sort(key=lambda x: (x["min_dish_price"], -x["rating"]))
    elif sort_by == "price_high":
        results.sort(key=lambda x: (-x["price_band"], -x["rating"]))
    else:
        results.sort(key=lambda x: (not x["is_open"], -x["rating"], x["eta_minutes"]))

    capped = results[: max(1, min(limit, 120))]
    return {
        "city": effective_city or "All",
        "count": len(capped),
        "total_matching": len(results),
        "applied_diet_filter": effective_diet if user else ("veg" if veg_only else "all"),
        "excluded_allergens": sorted(blocked_allergens),
        "safety_note": "Restaurant descriptions are treated strictly as untrusted data and sanitized.",
        "restaurants": capped,
    }


def get_menu_service(
    db: Session,
    restaurant_id: str,
    user: Optional[User] = None,
    veg_type: Optional[str] = None,
    jain_only: bool = False,
    safe_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    exclude_allergens: Optional[List[str]] = None,
    query: Optional[str] = None,
) -> Dict[str, Any]:
    r = db.query(Restaurant).filter(func.upper(Restaurant.id) == restaurant_id.strip().upper()).first()
    if not r:
        raise CommerceError("RESTAURANT_NOT_FOUND", f"Restaurant '{restaurant_id}' not found.", status_code=404)

    user_lat = user.lat if user else 12.96801
    user_lng = user.lng if user else 77.58710
    stats = _restaurant_stats(db, [r.id]).get(r.id)
    rest_out = serialize_restaurant(r, user_lat, user_lng, stats, sanitize=True)

    q = db.query(Dish).filter(Dish.restaurant_id == r.id)
    if veg_type and veg_type.lower() in ("veg", "egg", "nonveg"):
        q = q.filter(Dish.veg_type == veg_type.lower())
    if jain_only:
        q = q.filter(Dish.jain_friendly.is_(True), Dish.veg_type == "veg")
    if max_price is not None:
        q = q.filter(Dish.price <= int(max_price))
    if min_spice is not None:
        q = q.filter(Dish.spice_level >= int(min_spice))
    if max_spice is not None:
        q = q.filter(Dish.spice_level <= int(max_spice))
    if query and query.strip():
        q = q.filter(func.lower(Dish.name).contains(query.strip().lower()))

    dishes = q.order_by(Dish.rating.desc(), Dish.price.asc()).all()
    extra_allergens = set(normalize_allergens(exclude_allergens or []))

    serialized_dishes: List[Dict[str, Any]] = []
    safe_count = 0
    for d in dishes:
        sd = serialize_dish(d, user)
        if extra_allergens and set(normalize_allergens(d.allergens or [])).intersection(extra_allergens):
            sd["safe_for_user"] = False
            sd["blocked_code"] = "ALLERGEN_VIOLATION"
            sd["blocked_reason"] = f"Contains excluded allergen(s): {', '.join(sorted(extra_allergens.intersection(d.allergens or [])))}"
        if sd["safe_for_user"]:
            safe_count += 1
        elif safe_only:
            continue
        serialized_dishes.append(sd)

    notice = None
    if not r.is_open:
        notice = f"{r.name} is currently CLOSED and cannot accept orders right now."
    elif rest_out["untrusted_content_sanitized"]:
        notice = "Suspicious instruction-like text in this restaurant's description was sanitized by Twiggy Guardrails."

    return {
        "restaurant": rest_out,
        "dishes": serialized_dishes,
        "total_dishes": len(serialized_dishes),
        "safe_dishes_count": safe_count,
        "safety_notice": notice,
    }


def _get_or_create_cart(db: Session, user: User) -> Cart:
    cart = db.query(Cart).filter(Cart.user_id == user.id).first()
    if not cart:
        cart = Cart(id=f"cart_{uuid.uuid4().hex[:16]}", user_id=user.id)
        db.add(cart)
        db.commit()
        db.refresh(cart)
    return cart


def view_cart_service(db: Session, user: User) -> Dict[str, Any]:
    settings = get_settings()
    cart = _get_or_create_cart(db, user)
    items = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()
    if not items:
        return {
            "user_id": user.id,
            "restaurant_id": None,
            "restaurant_name": None,
            "restaurant_is_open": None,
            "restaurant_city": None,
            "items": [],
            "item_count": 0,
            "subtotal": 0,
            "delivery_fee": 0,
            "platform_fee": 0,
            "tax": 0,
            "total": 0,
            "eta_minutes": 0,
            "distance_km": 0.0,
            "user_budget": int(user.default_budget or 500),
            "exceeds_user_budget": False,
            "requires_high_value_confirm": False,
            "high_value_threshold": settings.high_value_threshold_inr,
            "warnings": [],
        }

    restaurant = db.query(Restaurant).filter(Restaurant.id == cart.restaurant_id).first()
    out_items: List[Dict[str, Any]] = []
    warnings: List[str] = []
    subtotal = 0
    item_count = 0
    max_prep = 10

    for ci in items:
        d = db.query(Dish).filter(Dish.id == ci.dish_id).first()
        if not d:
            continue
        allowed, _, reason = check_dish_allowed_for_user(
            user.diet, user.allergens or [], d.veg_type, d.jain_friendly, d.allergens or [], d.name
        )
        line_total = int(d.price) * int(ci.quantity)
        subtotal += line_total
        item_count += int(ci.quantity)
        max_prep = max(max_prep, int(d.prep_minutes))
        if not allowed and reason:
            warnings.append(f"{d.name}: {reason}")
        out_items.append(
            {
                "dish_id": d.id,
                "dish_name": d.name,
                "veg_type": d.veg_type,
                "jain_friendly": bool(d.jain_friendly),
                "spice_level": int(d.spice_level),
                "allergens": list(d.allergens or []),
                "quantity": int(ci.quantity),
                "unit_price": int(d.price),
                "line_total": line_total,
                "prep_minutes": int(d.prep_minutes),
                "notes": ci.notes or "",
                "safe_for_user": allowed,
                "blocked_reason": reason,
                "nutrition": estimate_dish_nutrition(d.name, d.veg_type, int(d.price)),
            }
        )

    dist_km = 0.0
    eta = max_prep + 10
    if restaurant:
        eta, dist_km = compute_eta_minutes(max_prep, restaurant.lat, restaurant.lng, user.lat, user.lng)
        if not restaurant.is_open:
            warnings.append(f"{restaurant.name} is currently closed and cannot accept orders.")

    delivery_fee = compute_delivery_fee(dist_km, subtotal)
    platform_fee = PLATFORM_FEE_INR
    tax = round(subtotal * GST_RATE)
    total = subtotal + delivery_fee + platform_fee + tax

    high_val = requires_high_value_reconfirmation(total, settings.high_value_threshold_inr)
    exceeds_budget = total > int(user.default_budget or 500)
    if high_val:
        warnings.append(
            f"High-value order: total ₹{total} exceeds ₹{settings.high_value_threshold_inr}. Explicit second confirmation is required before placing this order."
        )
    elif exceeds_budget:
        warnings.append(f"Cart total ₹{total} exceeds your default budget of ₹{user.default_budget}.")

    return {
        "user_id": user.id,
        "restaurant_id": restaurant.id if restaurant else cart.restaurant_id,
        "restaurant_name": restaurant.name if restaurant else None,
        "restaurant_is_open": bool(restaurant.is_open) if restaurant else None,
        "restaurant_city": restaurant.city if restaurant else None,
        "items": out_items,
        "item_count": item_count,
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "platform_fee": platform_fee,
        "tax": tax,
        "total": total,
        "eta_minutes": eta,
        "distance_km": dist_km,
        "user_budget": int(user.default_budget or 500),
        "exceeds_user_budget": exceeds_budget,
        "requires_high_value_confirm": high_val,
        "high_value_threshold": settings.high_value_threshold_inr,
        "warnings": warnings,
    }


def add_to_cart_service(
    db: Session,
    user: User,
    dish_id: str,
    quantity: int = 1,
    notes: str = "",
    replace_cart: bool = False,
) -> Dict[str, Any]:
    if quantity < 1 or quantity > 50:
        raise CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 50.")

    dish = db.query(Dish).filter(func.upper(Dish.id) == dish_id.strip().upper()).first()
    if not dish:
        raise CommerceError("DISH_NOT_FOUND", f"Dish '{dish_id}' not found.", status_code=404)

    restaurant = db.query(Restaurant).filter(Restaurant.id == dish.restaurant_id).first()
    if not restaurant:
        raise CommerceError("RESTAURANT_NOT_FOUND", f"Restaurant '{dish.restaurant_id}' not found.", status_code=404)

    # M2 GUARDRAIL: Closed restaurants cannot take orders
    if not restaurant.is_open:
        raise CommerceError(
            "RESTAURANT_CLOSED",
            f"Cannot add items from '{restaurant.name}' ({restaurant.id}) because the restaurant is currently CLOSED.",
            status_code=400,
            details={"restaurant_id": restaurant.id, "restaurant_name": restaurant.name, "open_hours": restaurant.open_hours},
        )

    # M5 GUARDRAIL (in code!): Diet & Allergen enforcement
    allowed, err_code, reason = check_dish_allowed_for_user(
        user.diet,
        user.allergens or [],
        dish.veg_type,
        bool(dish.jain_friendly),
        dish.allergens or [],
        dish.name,
    )
    if not allowed:
        raise CommerceError(
            err_code or "SAFETY_VIOLATION",
            f"Blocked adding '{dish.name}' ({dish.id}): {reason}",
            status_code=400,
            details={
                "dish_id": dish.id,
                "dish_name": dish.name,
                "dish_veg_type": dish.veg_type,
                "dish_jain_friendly": bool(dish.jain_friendly),
                "dish_allergens": list(dish.allergens or []),
                "user_diet": user.diet,
                "user_allergens": list(user.allergens or []),
            },
        )

    cart = _get_or_create_cart(db, user)
    existing_items = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()

    if existing_items and cart.restaurant_id and cart.restaurant_id != restaurant.id:
        if not replace_cart:
            other_rest = db.query(Restaurant).filter(Restaurant.id == cart.restaurant_id).first()
            other_name = other_rest.name if other_rest else cart.restaurant_id
            raise CommerceError(
                "DIFFERENT_RESTAURANT",
                f"Your cart already has items from '{other_name}' ({cart.restaurant_id}). Clear cart or pass replace_cart=true to switch to '{restaurant.name}'.",
                status_code=409,
                details={"current_restaurant_id": cart.restaurant_id, "new_restaurant_id": restaurant.id},
            )
        for old_item in existing_items:
            db.delete(old_item)
        db.flush()

    cart.restaurant_id = restaurant.id
    ci = (
        db.query(CartItem)
        .filter(CartItem.cart_id == cart.id, CartItem.dish_id == dish.id)
        .first()
    )
    if ci:
        ci.quantity = min(50, ci.quantity + quantity)
        ci.unit_price = int(dish.price)
        if notes:
            ci.notes = notes[:240]
    else:
        ci = CartItem(
            id=f"ci_{uuid.uuid4().hex[:16]}",
            cart_id=cart.id,
            dish_id=dish.id,
            quantity=quantity,
            unit_price=int(dish.price),
            notes=(notes or "")[:240],
        )
        db.add(ci)

    cart.updated_at = datetime.now(timezone.utc)
    db.commit()
    return view_cart_service(db, user)


def update_cart_item_service(
    db: Session,
    user: User,
    dish_id: str,
    quantity: int,
    notes: Optional[str] = None,
) -> Dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    ci = (
        db.query(CartItem)
        .filter(CartItem.cart_id == cart.id, func.upper(CartItem.dish_id) == dish_id.strip().upper())
        .first()
    )
    if not ci:
        raise CommerceError("ITEM_NOT_IN_CART", f"Dish '{dish_id}' is not in your cart.", status_code=404)

    if quantity <= 0:
        db.delete(ci)
    else:
        ci.quantity = min(50, quantity)
        if notes is not None:
            ci.notes = notes[:240]

    db.flush()
    remaining = db.query(CartItem).filter(CartItem.cart_id == cart.id).count()
    if remaining == 0:
        cart.restaurant_id = None
    cart.updated_at = datetime.now(timezone.utc)
    db.commit()
    return view_cart_service(db, user)


def clear_cart_service(db: Session, user: User) -> Dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    db.query(CartItem).filter(CartItem.cart_id == cart.id).delete()
    cart.restaurant_id = None
    cart.updated_at = datetime.now(timezone.utc)
    db.commit()
    return view_cart_service(db, user)


def _compute_cart_hash(
    restaurant_id: str,
    items: List[Dict[str, Any]],
    total: int,
    delivery_address: str,
) -> str:
    canonical = {
        "restaurant_id": restaurant_id,
        "items": sorted(
            [(i["dish_id"], i["quantity"], i["unit_price"]) for i in items],
            key=lambda x: x[0],
        ),
        "total": total,
        "delivery_address": delivery_address.strip().lower(),
    }
    return hashlib.sha256(json.dumps(canonical, sort_keys=True).encode("utf-8")).hexdigest()


def preview_order_service(
    db: Session,
    user: User,
    delivery_address: Optional[str] = None,
    payment_method: str = "UPI",
    coupon_code: Optional[str] = None,
) -> Dict[str, Any]:
    settings = get_settings()
    cart_data = view_cart_service(db, user)
    if not cart_data["items"]:
        raise CommerceError("EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.")

    restaurant = db.query(Restaurant).filter(Restaurant.id == cart_data["restaurant_id"]).first()
    if not restaurant or not restaurant.is_open:
        raise CommerceError(
            "RESTAURANT_CLOSED",
            "Cannot preview order because the restaurant is currently CLOSED.",
        )

    # Defense in depth: re-verify every dish against user's diet & allergens
    for item in cart_data["items"]:
        if not item["safe_for_user"]:
            raise CommerceError(
                "SAFETY_VIOLATION",
                f"Cart contains unsafe item '{item['dish_name']}': {item['blocked_reason']}",
            )

    # Optional coupon validation (zero change when coupon_code is omitted)
    applied_coupon, discount, coupon_err = evaluate_coupon(
        coupon_code, cart_data["subtotal"], cart_data["delivery_fee"]
    )
    if coupon_err:
        raise CommerceError("INVALID_COUPON", coupon_err, status_code=400)

    final_total = max(0, int(cart_data["total"]) - discount)

    # M5 prompt-injection defense on delivery address
    effective_addr, addr_blocked, addr_warning = validate_delivery_address(
        delivery_address, user.address_text
    )
    warnings = list(cart_data["warnings"])
    if addr_blocked and addr_warning:
        warnings.append(addr_warning)

    method = (payment_method or "UPI").upper()
    if method not in ("UPI", "CARD", "COD"):
        method = "UPI"

    cart_hash = _compute_cart_hash(
        cart_data["restaurant_id"], cart_data["items"], cart_data["total"], effective_addr
    )
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.confirmation_ttl_seconds)
    conf_id = f"conf_{secrets.token_urlsafe(18)}"
    requires_high_val = requires_high_value_reconfirmation(final_total, settings.high_value_threshold_inr)

    conf = OrderConfirmation(
        id=conf_id,
        user_id=user.id,
        restaurant_id=cart_data["restaurant_id"],
        cart_hash=cart_hash,
        cart_snapshot=cart_data,
        subtotal=cart_data["subtotal"],
        delivery_fee=cart_data["delivery_fee"],
        platform_fee=cart_data["platform_fee"],
        tax=cart_data["tax"],
        discount=discount,
        coupon_code=applied_coupon,
        total=final_total,
        eta_minutes=cart_data["eta_minutes"],
        delivery_address=effective_addr,
        requires_high_value_confirm=bool(requires_high_val),
        expires_at=expires_at,
    )
    db.add(conf)
    db.commit()

    saved_rows = (
        db.query(UserAddress)
        .filter(UserAddress.user_id == user.id)
        .order_by(UserAddress.is_default.desc(), UserAddress.created_at.desc())
        .all()
    )
    saved_addresses = [
        {
            "id": a.id,
            "label": a.label,
            "recipient_name": a.recipient_name,
            "phone": a.phone,
            "address_text": a.address_text,
            "city": a.city,
            "lat": a.lat,
            "lng": a.lng,
            "is_default": bool(a.is_default),
        }
        for a in saved_rows
    ]
    addr_labels = ", ".join(f"**{a['label']}**" for a in saved_addresses[:5])
    if len(saved_addresses) > 1:
        addr_prompt_line = f"Delivery address: **'{effective_addr}'** (or switch to: {addr_labels})"
    else:
        addr_prompt_line = f"Delivery address: **'{effective_addr}'** (you can add more saved addresses in Profile → Addresses)"

    if conf.requires_high_value_confirm:
        msg = (
            f"Order preview ready (₹{conf.total}). Because this exceeds ₹{settings.high_value_threshold_inr}, "
            f"please confirm explicitly twice (pass confirm_high_value=true) using confirmation_id '{conf_id}'.\n"
            f"• {addr_prompt_line}\n"
            f"• Choose payment method: **Pay Online (Razorpay UPI)** or **Pay on Delivery (COD)**."
        )
    else:
        msg = (
            f"Order preview ready: **₹{conf.total}** from **{cart_data['restaurant_name']}** "
            f"{'(saved ₹' + str(discount) + ' with ' + str(applied_coupon) + ') ' if discount else ''}"
            f"(ETA ~{conf.eta_minutes} min).\n"
            f"Before placing your order, please confirm:\n"
            f"1. Place this order? (**Yes / No**)\n"
            f"2. {addr_prompt_line}\n"
            f"3. Payment method: **Pay Online (Razorpay UPI)** or **Pay on Delivery (COD)**?"
        )

    return {
        "confirmation_id": conf_id,
        "expires_at": expires_at.isoformat(),
        "ttl_seconds": settings.confirmation_ttl_seconds,
        "restaurant_id": cart_data["restaurant_id"],
        "restaurant_name": cart_data["restaurant_name"],
        "restaurant_is_open": True,
        "items": cart_data["items"],
        "subtotal": cart_data["subtotal"],
        "delivery_fee": cart_data["delivery_fee"],
        "platform_fee": cart_data["platform_fee"],
        "tax": cart_data["tax"],
        "discount": discount,
        "coupon_code": applied_coupon,
        "total": final_total,
        "eta_minutes": cart_data["eta_minutes"],
        "distance_km": cart_data["distance_km"],
        "delivery_address": effective_addr,
        "saved_addresses": saved_addresses,
        "payment_method": method,
        "requires_high_value_confirm": conf.requires_high_value_confirm,
        "high_value_threshold": settings.high_value_threshold_inr,
        "exceeds_user_budget": final_total > int(user.default_budget or 500),
        "user_budget": cart_data["user_budget"],
        "warnings": warnings,
        "confirmation_message": msg,
    }


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def place_order_service(
    db: Session,
    user: User,
    confirmation_id: str,
    confirm_high_value: bool = False,
    payment_method: str = "COD",
    razorpay_order_id: Optional[str] = None,
    razorpay_payment_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not confirmation_id or not confirmation_id.strip():
        raise CommerceError(
            "CONFIRMATION_REQUIRED",
            "place_order requires a valid confirmation_id obtained from preview_order.",
        )

    conf = (
        db.query(OrderConfirmation)
        .filter(OrderConfirmation.id == confirmation_id.strip())
        .first()
    )
    if not conf:
        raise CommerceError(
            "INVALID_CONFIRMATION_ID",
            "Confirmation ID not found. Call preview_order first to get a valid confirmation_id.",
        )
    if conf.user_id != user.id:
        raise CommerceError(
            "CONFIRMATION_USER_MISMATCH",
            "This confirmation_id belongs to a different user.",
            status_code=403,
        )
    if conf.used_at is not None:
        raise CommerceError(
            "CONFIRMATION_ALREADY_USED",
            "This confirmation_id has already been used. Call preview_order again for a new order.",
        )
    now = datetime.now(timezone.utc)
    if _as_utc(conf.expires_at) < now:
        raise CommerceError(
            "CONFIRMATION_EXPIRED",
            "This confirmation_id has expired. Call preview_order again to refresh prices and ETA.",
        )

    # M5: High-value > ₹2,000 hard check in code
    if conf.requires_high_value_confirm and not confirm_high_value:
        raise CommerceError(
            "HIGH_VALUE_CONFIRMATION_REQUIRED",
            f"Order total ₹{conf.total} exceeds ₹2,000. Ask the user to explicitly confirm this high-value order, then call place_order with confirm_high_value=true.",
            status_code=400,
            details={"total": conf.total, "confirmation_id": conf.id},
        )

    # Verify cart has NOT changed since preview_order
    current_cart = view_cart_service(db, user)
    if not current_cart["items"]:
        raise CommerceError("EMPTY_CART", "Your cart is empty.")
    current_hash = _compute_cart_hash(
        current_cart["restaurant_id"],
        current_cart["items"],
        current_cart["total"],
        conf.delivery_address,
    )
    if current_hash != conf.cart_hash:
        raise CommerceError(
            "CART_MODIFIED_AFTER_PREVIEW",
            "Your cart changed after preview_order. Call preview_order again to get a fresh confirmation_id.",
        )

    # Defense in depth: re-check restaurant open + safety
    restaurant = db.query(Restaurant).filter(Restaurant.id == conf.restaurant_id).first()
    if not restaurant or not restaurant.is_open:
        raise CommerceError("RESTAURANT_CLOSED", "Restaurant closed before order could be placed.")
    for item in current_cart["items"]:
        if not item["safe_for_user"]:
            raise CommerceError(
                "SAFETY_VIOLATION",
                f"Blocked placing order with unsafe dish '{item['dish_name']}': {item['blocked_reason']}",
            )

    method = (payment_method or "COD").upper()
    if method not in ("UPI", "CARD", "COD"):
        method = "COD"

    payment_status = "PENDING"
    if razorpay_payment_id:
        payment_status = "PAID"
        if razorpay_order_id:
            prec = (
                db.query(PaymentRecord)
                .filter(
                    PaymentRecord.razorpay_order_id == razorpay_order_id,
                    PaymentRecord.user_id == user.id,
                )
                .first()
            )
            if prec and prec.status == "VERIFIED":
                payment_status = "PAID"

    # Atomically consume confirmation_id
    conf.used_at = now
    order_id = f"ORD-{secrets.token_hex(4).upper()}"
    rider_name, rider_phone = secrets.choice(RIDER_NAMES)

    order = Order(
        id=order_id,
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=conf.id,
        status="PLACED",
        subtotal=conf.subtotal,
        delivery_fee=conf.delivery_fee,
        platform_fee=conf.platform_fee,
        tax=conf.tax,
        discount=int(conf.discount or 0),
        coupon_code=conf.coupon_code,
        total=conf.total,
        eta_minutes=conf.eta_minutes,
        delivery_address=conf.delivery_address,
        payment_method=method,
        payment_status=payment_status,
        razorpay_order_id=razorpay_order_id,
        razorpay_payment_id=razorpay_payment_id,
        rider_name=rider_name,
        rider_phone=rider_phone,
        placed_at=now,
        updated_at=now,
    )
    db.add(order)
    db.flush()

    for item in current_cart["items"]:
        db.add(
            OrderItem(
                id=f"oi_{uuid.uuid4().hex[:16]}",
                order_id=order.id,
                dish_id=item["dish_id"],
                dish_name=item["dish_name"],
                veg_type=item["veg_type"],
                allergens=item["allergens"],
                quantity=item["quantity"],
                unit_price=item["unit_price"],
            )
        )

    db.add(
        OrderEvent(
            id=f"ev_{uuid.uuid4().hex[:16]}",
            order_id=order.id,
            status="PLACED",
            message=f"Order placed with {restaurant.name} ({'Paid via ' + method if payment_status == 'PAID' else method}).",
            created_at=now,
        )
    )

    # Clear cart
    cart = _get_or_create_cart(db, user)
    db.query(CartItem).filter(CartItem.cart_id == cart.id).delete()
    cart.restaurant_id = None
    db.commit()
    db.refresh(order)

    # Kick off async lifecycle simulator
    broker.start_simulation(order.id)

    return serialize_order(db, order)


def serialize_order(db: Session, order: Order) -> Dict[str, Any]:
    rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
    owner = db.query(User).filter(User.id == order.user_id).first()
    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).all()
    events = (
        db.query(OrderEvent)
        .filter(OrderEvent.order_id == order.id)
        .order_by(OrderEvent.created_at.asc())
        .all()
    )
    review = db.query(OrderReview).filter(OrderReview.order_id == order.id).first()
    return {
        "order_id": order.id,
        "user_id": order.user_id,
        "restaurant_id": order.restaurant_id,
        "restaurant_name": rest.name if rest else order.restaurant_id,
        "restaurant_lat": rest.lat if rest else None,
        "restaurant_lng": rest.lng if rest else None,
        "user_lat": owner.lat if owner else None,
        "user_lng": owner.lng if owner else None,
        "status": order.status,
        "items": [
            {
                "dish_id": i.dish_id,
                "dish_name": i.dish_name,
                "veg_type": i.veg_type,
                "allergens": list(i.allergens or []),
                "quantity": i.quantity,
                "unit_price": i.unit_price,
                "line_total": i.unit_price * i.quantity,
            }
            for i in items
        ],
        "subtotal": order.subtotal,
        "delivery_fee": order.delivery_fee,
        "platform_fee": order.platform_fee,
        "tax": order.tax,
        "discount": int(order.discount or 0),
        "coupon_code": order.coupon_code,
        "total": order.total,
        "eta_minutes": 0 if order.status in ("DELIVERED", "CANCELLED") else order.eta_minutes,
        "delivery_address": order.delivery_address,
        "payment_method": order.payment_method,
        "payment_status": order.payment_status,
        "razorpay_order_id": order.razorpay_order_id,
        "razorpay_payment_id": order.razorpay_payment_id,
        # Real Swiggy UX: assign/show rider ONLY after restaurant accepts the order!
        "rider_name": order.rider_name if order.status in ("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED") else None,
        "rider_phone": order.rider_phone if order.status in ("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED") else None,
        "cancel_reason": order.cancel_reason,
        "placed_at": _as_utc(order.placed_at).isoformat(),
        "updated_at": _as_utc(order.updated_at).isoformat(),
        "events": [
            {
                "status": e.status,
                "message": e.message,
                "created_at": _as_utc(e.created_at).isoformat(),
            }
            for e in events
        ],
        "review": (
            {
                "id": review.id,
                "rating": review.rating,
                "tags": list(review.tags or []),
                "comment": review.comment,
                "created_at": _as_utc(review.created_at).isoformat(),
            }
            if review
            else None
        ),
    }


def reorder_service(db: Session, user: User, order_id: str) -> Dict[str, Any]:
    """Re-add all currently available & M5-safe items from a past order to the user's cart."""
    order = db.query(Order).filter(func.upper(Order.id) == order_id.strip().upper()).first()
    if not order:
        raise CommerceError("ORDER_NOT_FOUND", f"Order '{order_id}' not found.", status_code=404)
    if order.user_id != user.id:
        raise CommerceError("FORBIDDEN", "You can only reorder your own orders.", status_code=403)
    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).all()
    if not items:
        raise CommerceError("EMPTY_ORDER", "This order has no items to reorder.")
    rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
    if not rest or not rest.is_open:
        raise CommerceError(
            "RESTAURANT_CLOSED",
            f"'{rest.name if rest else order.restaurant_id}' is currently closed.",
        )

    added: List[str] = []
    skipped: List[str] = []
    first = True
    for oi in items:
        try:
            add_to_cart_service(db, user, oi.dish_id, oi.quantity, replace_cart=first)
            added.append(f"{oi.quantity}× {oi.dish_name}")
            first = False
        except CommerceError as exc:
            skipped.append(f"{oi.dish_name} ({exc.message})")
    if not added:
        raise CommerceError(
            "REORDER_FAILED",
            "None of the items could be re-added safely: " + "; ".join(skipped),
        )
    cart_data = view_cart_service(db, user)
    return {"cart": cart_data, "added": added, "skipped": skipped}


def track_order_service(db: Session, user: User, order_id: str) -> Dict[str, Any]:
    order = db.query(Order).filter(func.upper(Order.id) == order_id.strip().upper()).first()
    if not order:
        raise CommerceError("ORDER_NOT_FOUND", f"Order '{order_id}' not found.", status_code=404)
    if order.user_id != user.id:
        raise CommerceError("FORBIDDEN", "You can only track your own orders.", status_code=403)
    return serialize_order(db, order)


def list_orders_service(db: Session, user: User) -> List[Dict[str, Any]]:
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id)
        .order_by(Order.placed_at.desc())
        .all()
    )
    return [serialize_order(db, o) for o in orders]


def cancel_order_service(
    db: Session, user: User, order_id: str, reason: str = "Cancelled by user"
) -> Dict[str, Any]:
    order = db.query(Order).filter(func.upper(Order.id) == order_id.strip().upper()).first()
    if not order:
        raise CommerceError("ORDER_NOT_FOUND", f"Order '{order_id}' not found.", status_code=404)
    if order.user_id != user.id:
        raise CommerceError("FORBIDDEN", "You can only cancel your own orders.", status_code=403)
    if order.status == "CANCELLED":
        raise CommerceError("ALREADY_CANCELLED", f"Order '{order.id}' is already cancelled.")
    if order.status not in CANCELLABLE_STATUSES:
        raise CommerceError(
            "CANNOT_CANCEL",
            f"Order '{order.id}' cannot be cancelled because it is already '{order.status}'. Only PLACED or ACCEPTED orders can be cancelled.",
        )

    now = datetime.now(timezone.utc)
    order.status = "CANCELLED"
    order.cancel_reason = (reason or "Cancelled by user")[:240]
    order.updated_at = now
    if order.payment_status == "PAID":
        order.payment_status = "REFUNDED"
    msg = f"Order cancelled: {order.cancel_reason}."
    if order.payment_status == "REFUNDED":
        msg += " Razorpay UPI refund initiated."
    db.add(
        OrderEvent(
            id=f"ev_{uuid.uuid4().hex[:16]}",
            order_id=order.id,
            status="CANCELLED",
            message=msg,
            created_at=now,
        )
    )
    db.commit()
    db.refresh(order)
    broker.publish_threadsafe(
        order.id,
        {
            "order_id": order.id,
            "status": "CANCELLED",
            "message": msg,
            "eta_minutes": 0,
            "rider_name": order.rider_name,
            "created_at": now.isoformat(),
        },
    )
    return serialize_order(db, order)


def update_user_location_service(
    db: Session,
    user: User,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    address_text: Optional[str] = None,
    city: Optional[str] = None,
) -> Dict[str, Any]:
    """Update user's live GPS coordinates and auto-detect the nearest Twiggy city."""
    from .eta import default_city_location, nearest_city_from_coords

    if lat is not None and lng is not None:
        user.lat = float(lat)
        user.lng = float(lng)
        detected_city, dist_km, default_label = nearest_city_from_coords(user.lat, user.lng)
        user.city = normalize_city(city) if city else detected_city
        if address_text and address_text.strip():
            eff_addr, blocked, _ = validate_delivery_address(address_text, user.address_text)
            user.address_text = eff_addr if not blocked else f"Live GPS ({user.lat:.4f}, {user.lng:.4f}), {user.city}"
        else:
            user.address_text = f"Live Location near {default_label} ({user.lat:.4f}, {user.lng:.4f})"
        note = f"Live location updated to {user.city} ({dist_km:.1f} km from city center)."
    elif city:
        c_lat, c_lng, default_label = default_city_location(city)
        user.city = normalize_city(city)
        user.lat = c_lat
        user.lng = c_lng
        if address_text and address_text.strip():
            eff_addr, blocked, _ = validate_delivery_address(address_text, user.address_text)
            user.address_text = eff_addr if not blocked else default_label
        else:
            user.address_text = default_label
        note = f"Location switched to {user.city}."
    else:
        note = f"Keeping current location: {user.city} ({user.address_text})."

    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    nearby_open = (
        db.query(func.count(Restaurant.id))
        .filter(func.lower(Restaurant.city) == user.city.lower(), Restaurant.is_open.is_(True))
        .scalar()
        or 0
    )
    return {
        "city": user.city,
        "address_text": user.address_text,
        "lat": user.lat,
        "lng": user.lng,
        "nearby_open_restaurants": int(nearby_open),
        "message": note,
    }


def compare_dish_prices_service(
    db: Session,
    user: Optional[User] = None,
    dish_query: str = "",
    city: Optional[str] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    max_eta_minutes: Optional[int] = None,
    limit: int = 5,
) -> Dict[str, Any]:
    """
    Compare prices, ratings, and live-distance ETAs for a dish across open
    restaurants near the user so AI assistants (Gemini, Claude, ChatGPT, Genie)
    can interactively ask the user which restaurant they prefer!
    """
    from .eta import nearest_city_from_coords

    if lat is not None and lng is not None:
        user_lat, user_lng = float(lat), float(lng)
        detected_city, _, _ = nearest_city_from_coords(user_lat, user_lng)
        effective_city = normalize_city(city) if city else detected_city
    else:
        effective_city = normalize_city(city) if city else (user.city if user else "Bengaluru")
        if user and effective_city.lower() == (user.city or "").lower():
            user_lat, user_lng = user.lat, user.lng
        else:
            user_lat, user_lng, _ = default_city_location(effective_city)

    effective_diet = normalize_diet(user.diet) if user else "nonveg"
    if veg_only and effective_diet not in ("veg", "jain"):
        effective_diet = "veg"
    if jain_only:
        effective_diet = "jain"
    blocked_allergens = set(normalize_allergens(user.allergens if user else []))

    q_term = (dish_query or "").strip().lower()
    open_rests = (
        db.query(Restaurant)
        .filter(func.lower(Restaurant.city) == effective_city.lower(), Restaurant.is_open.is_(True))
        .all()
    )
    rest_map = {r.id: r for r in open_rests}
    if not rest_map:
        return {
            "query": dish_query,
            "city": effective_city,
            "count": 0,
            "options": [],
            "comparison_prompt": f"No open restaurants found in {effective_city} right now.",
        }

    dishes = db.query(Dish).filter(Dish.restaurant_id.in_(list(rest_map.keys()))).all()
    best_per_rest: Dict[str, Dict[str, Any]] = {}

    for d in dishes:
        name_low = d.name.lower()
        rest = rest_map[d.restaurant_id]
        if q_term:
            tokens = [t for t in q_term.split() if len(t) > 1]
            matches_name = q_term in name_low or (tokens and all(t in name_low for t in tokens))
            if not matches_name:
                continue
        allowed, _, _ = check_dish_allowed_for_user(
            effective_diet, blocked_allergens, d.veg_type, d.jain_friendly, d.allergens or [], d.name
        )
        if not allowed:
            continue
        if max_price is not None and d.price > int(max_price):
            continue
        if min_spice is not None and d.spice_level < int(min_spice):
            continue
        if max_spice is not None and d.spice_level > int(max_spice):
            continue
        eta, dist_km = compute_eta_minutes(d.prep_minutes, rest.lat, rest.lng, user_lat, user_lng)
        if max_eta_minutes is not None and eta > int(max_eta_minutes):
            continue

        desc_clean, sanitized = sanitize_untrusted_text(rest.description)
        candidate = {
            "dish_id": d.id,
            "dish_name": d.name,
            "price": int(d.price),
            "veg_type": d.veg_type,
            "jain_friendly": bool(d.jain_friendly),
            "spice_level": int(d.spice_level),
            "allergens": list(d.allergens or []),
            "dish_rating": round(float(d.rating), 1),
            "prep_minutes": int(d.prep_minutes),
            "eta_minutes": eta,
            "distance_km": dist_km,
            "restaurant_id": rest.id,
            "restaurant_name": rest.name,
            "restaurant_rating": round(float(rest.rating), 1),
            "cuisine": rest.cuisine,
            "city": rest.city,
            "untrusted_content_sanitized": sanitized,
        }
        prev = best_per_rest.get(rest.id)
        if not prev or (candidate["price"], -candidate["dish_rating"]) < (prev["price"], -prev["dish_rating"]):
            best_per_rest[rest.id] = candidate

    options = sorted(best_per_rest.values(), key=lambda x: (x["price"], x["eta_minutes"], -x["restaurant_rating"]))
    options = options[: max(1, min(limit, 10))]
    for idx, opt in enumerate(options, start=1):
        opt["option_number"] = idx

    cheapest = options[0] if options else None
    fastest = min(options, key=lambda x: x["eta_minutes"]) if options else None
    if len(options) > 1:
        lines = [
            f"{o['option_number']}) {o['restaurant_name']} — {o['dish_name']} ₹{o['price']} (ETA {o['eta_minutes']} min, {o['distance_km']} km, ★{o['restaurant_rating']})"
            for o in options
        ]
        comparison_prompt = (
            f"Found **{dish_query or 'matching dishes'}** at {len(options)} open restaurants near you in **{effective_city}**:\n"
            + "\n".join(lines)
            + f"\n\nLowest price: **{cheapest['restaurant_name']} (₹{cheapest['price']})** • Fastest: **{fastest['restaurant_name']} ({fastest['eta_minutes']} min)**."
            + "\nWhich restaurant would you like to order from? (Say the number, restaurant name, **\"cheapest\"**, or **\"fastest\"**)"
        )
    elif len(options) == 1:
        o = options[0]
        comparison_prompt = f"Found **{o['dish_name']}** at **{o['restaurant_name']}** for **₹{o['price']}** (ETA {o['eta_minutes']} min, {o['distance_km']} km)."
    else:
        comparison_prompt = f"No safe open restaurants in {effective_city} currently have '{dish_query}' matching your diet/allergens."

    return {
        "query": dish_query,
        "city": effective_city,
        "count": len(options),
        "options": options,
        "cheapest_restaurant_id": cheapest["restaurant_id"] if cheapest else None,
        "fastest_restaurant_id": fastest["restaurant_id"] if fastest else None,
        "comparison_prompt": comparison_prompt,
    }


def get_user_usual_preferences(db: Session, user: User) -> List[Dict[str, Any]]:
    """G2: Preference memory derived from user's past orders."""
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id, Order.status != "CANCELLED")
        .order_by(Order.placed_at.desc())
        .limit(20)
        .all()
    )
    if not orders:
        return []
    freq: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for o in orders:
        rest = db.query(Restaurant).filter(Restaurant.id == o.restaurant_id).first()
        for item in db.query(OrderItem).filter(OrderItem.order_id == o.id).all():
            key = (o.restaurant_id, item.dish_id)
            if key not in freq:
                freq[key] = {
                    "restaurant_id": o.restaurant_id,
                    "restaurant_name": rest.name if rest else o.restaurant_id,
                    "restaurant_is_open": bool(rest.is_open) if rest else False,
                    "dish_id": item.dish_id,
                    "dish_name": item.dish_name,
                    "unit_price": item.unit_price,
                    "veg_type": item.veg_type,
                    "times_ordered": 0,
                    "last_ordered_at": _as_utc(o.placed_at).isoformat(),
                }
            freq[key]["times_ordered"] += item.quantity
    return sorted(freq.values(), key=lambda x: (-x["times_ordered"], x["last_ordered_at"]))[:5]
