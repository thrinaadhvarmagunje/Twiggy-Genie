"""
Swiggy Restaurant Partner Dashboard API (/api/partner/*).

Allows restaurant owners to:
- Register new restaurants into PostgreSQL (using live GPS or city coords)
- Add new menu dishes (with veg/egg/nonveg, Jain, spice & allergen tags)
- Toggle Open / Closed status live
- View incoming orders & click Accept / Reject / Preparing / Out for Delivery / Delivered
  with real-time SSE broadcasts directly to the customer's phone!
"""

import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..commerce import serialize_order
from ..config import get_settings
from ..database import get_db
from ..eta import default_city_location, normalize_city
from ..guardrails import detect_prompt_injection, normalize_allergens
from ..models import Dish, Order, OrderEvent, Restaurant, User
from ..security import create_access_token, hash_password, resolve_user_from_token, verify_password
from ..simulator import broker


def verify_partner_auth(
    authorization: Optional[str] = Header(default=None),
    x_partner_key: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """
    Requires either:
    - A valid Partner JWT Bearer token (`role == 'partner'`), OR
    - Valid `X-Partner-Key` matching `PARTNER_ADMIN_KEY` (when configured).
    """
    expected = get_settings().partner_admin_key.strip()
    if expected and x_partner_key == expected:
        return None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        user = resolve_user_from_token(token, db)
        if user.role != "partner":
            raise HTTPException(
                status_code=403,
                detail="Partner role required. Please sign in on the Partner Login page.",
            )
        return user
    raise HTTPException(
        status_code=401,
        detail="Partner authentication required. Sign in at /partner (demo: partner@twiggy.in / Partner@123).",
    )


router = APIRouter(prefix="/api/partner", tags=["partner"])


class PartnerLoginRequest(BaseModel):
    email: str
    password: str


class PartnerRegisterRequest(BaseModel):
    owner_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    city: str = "Hyderabad"


@router.post("/auth/register")
def partner_register(payload: PartnerRegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered.")
    city = normalize_city(payload.city)
    lat, lng, addr = default_city_location(city)
    user = User(
        id=f"ptr_{uuid.uuid4().hex[:12]}",
        name=payload.owner_name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        role="partner",
        is_eval_user=False,
        city=city,
        address_text=addr,
        lat=lat,
        lng=lng,
        diet="nonveg",
        allergens=[],
        default_budget=1000,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email, is_eval=False)
    return {
        "token": token,
        "partner": {"id": user.id, "name": user.name, "email": user.email, "city": user.city, "role": user.role},
    }


@router.post("/auth/login")
def partner_login(payload: PartnerLoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid partner email or password.")
    if user.role != "partner":
        raise HTTPException(status_code=403, detail="This account is not a restaurant partner account.")
    token = create_access_token(user.id, user.email, is_eval=False)
    return {
        "token": token,
        "partner": {"id": user.id, "name": user.name, "email": user.email, "city": user.city, "role": user.role},
    }


@router.get("/auth/me")
def partner_me(partner: Optional[User] = Depends(verify_partner_auth)):
    if not partner:
        return {"id": "admin", "name": "Partner Admin", "email": "admin@twiggy.in", "role": "partner"}
    return {"id": partner.id, "name": partner.name, "email": partner.email, "city": partner.city, "role": partner.role}


STAGE_ORDER = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]

ACTION_TO_STATUS = {
    "accept": ("ACCEPTED", "Restaurant accepted your order and started checking ingredients."),
    "preparing": ("PREPARING", "Chef is freshly preparing your order!"),
    "out_for_delivery": ("OUT_FOR_DELIVERY", "Delivery partner picked up your order and is on the way!"),
    "delivered": ("DELIVERED", "Order delivered! Enjoy your meal from Twiggy Genie."),
    "reject": ("CANCELLED", "Order was rejected by the restaurant."),
}


class RegisterRestaurantRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    city: str = "Hyderabad"
    cuisine: str = "Biryani"
    description: str = Field(default="Freshly cooked dishes prepared to order.", max_length=500)
    open_hours: str = "10:00-23:00"
    price_band: int = Field(default=2, ge=1, le=4)
    rating: float = Field(default=4.5, ge=1.0, le=5.0)
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_open: bool = True


class ToggleStatusRequest(BaseModel):
    is_open: bool


class AddDishRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    veg_type: str = "veg"  # veg | egg | nonveg
    jain_friendly: bool = False
    spice_level: int = Field(default=2, ge=0, le=5)
    allergens: List[str] = Field(default_factory=list)
    price: int = Field(..., ge=10, le=10000)
    prep_minutes: int = Field(default=15, ge=5, le=90)
    rating: float = Field(default=4.4, ge=1.0, le=5.0)


class PartnerOrderActionRequest(BaseModel):
    action: str  # accept | preparing | out_for_delivery | delivered | reject
    reason: Optional[str] = None


def _next_restaurant_id(db: Session) -> str:
    ids = [r[0] for r in db.query(Restaurant.id).all()]
    max_num = 120
    for rid in ids:
        m = re.match(r"^R(\d+)$", rid)
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"R{max_num + 1:03d}"


def _next_dish_id(db: Session) -> str:
    ids = [d[0] for d in db.query(Dish.id).all()]
    max_num = 3000
    for did in ids:
        m = re.match(r"^D(\d+)$", did)
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"D{max_num + 1:04d}"


@router.get("/restaurants")
def list_partner_restaurants(
    city: Optional[str] = None,
    mine: bool = Query(default=False, description="Only return restaurants owned by logged-in partner"),
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    q = db.query(Restaurant)
    if partner:
        q = q.filter(Restaurant.owner_user_id == partner.id)
    elif mine:
        return {"restaurants": []}
    if city and city.lower() != "all":
        q = q.filter(func.lower(Restaurant.city) == city.strip().lower())
    rests = q.order_by(Restaurant.id.desc()).all()

    active_counts = dict(
        db.query(Order.restaurant_id, func.count(Order.id))
        .filter(Order.status.in_(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]))
        .group_by(Order.restaurant_id)
        .all()
    )
    dish_counts = dict(
        db.query(Dish.restaurant_id, func.count(Dish.id))
        .group_by(Dish.restaurant_id)
        .all()
    )
    return {
        "restaurants": [
            {
                "id": r.id,
                "name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "description": r.description,
                "is_open": bool(r.is_open),
                "open_hours": r.open_hours,
                "rating": round(float(r.rating), 1),
                "price_band": r.price_band,
                "lat": r.lat,
                "lng": r.lng,
                "owner_user_id": r.owner_user_id,
                "is_mine": bool(partner and r.owner_user_id == partner.id),
                "dish_count": int(dish_counts.get(r.id, 0)),
                "active_orders": int(active_counts.get(r.id, 0)),
            }
            for r in rests
        ]
    }


@router.post("/restaurants")
def register_restaurant(
    payload: RegisterRestaurantRequest,
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    city = normalize_city(payload.city)
    c_lat, c_lng, _ = default_city_location(city)
    lat = float(payload.lat) if payload.lat is not None else c_lat
    lng = float(payload.lng) if payload.lng is not None else c_lng

    rid = _next_restaurant_id(db)
    rest = Restaurant(
        id=rid,
        name=payload.name.strip(),
        city=city,
        cuisine=payload.cuisine.strip(),
        description=payload.description.strip(),
        has_injection_flag=detect_prompt_injection(payload.description),
        lat=lat,
        lng=lng,
        rating=float(payload.rating),
        open_hours=payload.open_hours.strip() or "10:00-23:00",
        is_open=bool(payload.is_open),
        price_band=int(payload.price_band),
        owner_user_id=partner.id if partner else None,
    )
    db.add(rest)
    db.commit()
    db.refresh(rest)
    return {
        "id": rest.id,
        "name": rest.name,
        "city": rest.city,
        "cuisine": rest.cuisine,
        "description": rest.description,
        "is_open": bool(rest.is_open),
        "open_hours": rest.open_hours,
        "rating": round(float(rest.rating), 1),
        "price_band": rest.price_band,
        "lat": rest.lat,
        "lng": rest.lng,
        "owner_user_id": rest.owner_user_id,
        "is_mine": True,
        "dish_count": 0,
        "active_orders": 0,
    }


def _check_restaurant_ownership(rest: Restaurant, partner: Optional[User]):
    """Strict isolation: partners can ONLY manage restaurants they personally registered (never seeded R001–R120!)."""
    if partner and rest.owner_user_id != partner.id:
        raise HTTPException(
            status_code=403,
            detail="You can only manage restaurants registered under your own partner account.",
        )


@router.patch("/restaurants/{restaurant_id}/status")
def toggle_restaurant_status(
    restaurant_id: str,
    payload: ToggleStatusRequest,
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    rest = db.query(Restaurant).filter(func.upper(Restaurant.id) == restaurant_id.upper()).first()
    if not rest:
        raise HTTPException(status_code=404, detail="Restaurant not found.")
    _check_restaurant_ownership(rest, partner)
    rest.is_open = bool(payload.is_open)
    db.commit()
    return {"id": rest.id, "name": rest.name, "is_open": rest.is_open}


@router.post("/restaurants/{restaurant_id}/dishes")
def add_partner_dish(
    restaurant_id: str,
    payload: AddDishRequest,
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    rest = db.query(Restaurant).filter(func.upper(Restaurant.id) == restaurant_id.upper()).first()
    if not rest:
        raise HTTPException(status_code=404, detail="Restaurant not found.")
    _check_restaurant_ownership(rest, partner)
    vt = payload.veg_type.strip().lower()
    if vt not in ("veg", "egg", "nonveg"):
        raise HTTPException(status_code=400, detail="veg_type must be veg, egg, or nonveg.")

    did = _next_dish_id(db)
    dish = Dish(
        id=did,
        restaurant_id=rest.id,
        name=payload.name.strip(),
        veg_type=vt,
        jain_friendly=bool(payload.jain_friendly) if vt == "veg" else False,
        spice_level=int(payload.spice_level),
        allergens=normalize_allergens(payload.allergens),
        price=int(payload.price),
        prep_minutes=int(payload.prep_minutes),
        rating=float(payload.rating),
    )
    db.add(dish)
    db.commit()
    db.refresh(dish)
    return {
        "id": dish.id,
        "restaurant_id": dish.restaurant_id,
        "name": dish.name,
        "veg_type": dish.veg_type,
        "jain_friendly": bool(dish.jain_friendly),
        "spice_level": dish.spice_level,
        "allergens": list(dish.allergens or []),
        "price": dish.price,
        "prep_minutes": dish.prep_minutes,
        "rating": round(float(dish.rating), 1),
    }


@router.get("/orders")
def list_partner_orders(
    restaurant_id: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    mine: bool = Query(default=False, description="Only return orders for logged-in partner's restaurants"),
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    q = db.query(Order)
    if partner:
        owned_ids = [
            r[0] for r in db.query(Restaurant.id).filter(Restaurant.owner_user_id == partner.id).all()
        ]
        if not owned_ids:
            return {"orders": [], "owned_restaurants_count": 0}
        q = q.filter(Order.restaurant_id.in_(owned_ids))
    if restaurant_id and restaurant_id.upper() != "ALL":
        q = q.filter(func.upper(Order.restaurant_id) == restaurant_id.strip().upper())
    if status and status.upper() != "ALL":
        q = q.filter(Order.status == status.strip().upper())
    orders = q.order_by(Order.placed_at.desc()).limit(60).all()
    return {"orders": [serialize_order(db, o) for o in orders]}


@router.post("/orders/{order_id}/action")
async def partner_order_action(
    order_id: str,
    payload: PartnerOrderActionRequest,
    partner: Optional[User] = Depends(verify_partner_auth),
    db: Session = Depends(get_db),
):
    action = payload.action.strip().lower()
    if action not in ACTION_TO_STATUS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid action '{action}'. Use: accept, preparing, out_for_delivery, delivered, reject.",
        )
    order = db.query(Order).filter(func.upper(Order.id) == order_id.strip().upper()).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
    if rest:
        _check_restaurant_ownership(rest, partner)
    if order.status in ("CANCELLED", "DELIVERED"):
        raise HTTPException(status_code=400, detail=f"Order is already {order.status}.")

    next_status, default_msg = ACTION_TO_STATUS[action]
    if action == "reject" and order.status not in ("PLACED", "ACCEPTED"):
        raise HTTPException(status_code=400, detail="Can only reject orders in PLACED or ACCEPTED stage.")

    msg = payload.reason.strip() if (action == "reject" and payload.reason) else default_msg
    now = datetime.now(timezone.utc)
    order.status = next_status
    order.updated_at = now
    if action == "reject":
        order.cancel_reason = msg
        if order.payment_status == "PAID":
            order.payment_status = "REFUNDED"
            msg += " Razorpay UPI refund initiated."

    db.add(
        OrderEvent(
            id=f"ev_{uuid.uuid4().hex[:16]}",
            order_id=order.id,
            status=next_status,
            message=msg,
            created_at=now,
        )
    )
    db.commit()
    db.refresh(order)

    # Push REAL-TIME update straight to customer's phone via WebSocket + Redis Pub/Sub + SSE!
    from ..realtime import hub

    event_payload = {
        "order_id": order.id,
        "user_id": order.user_id,
        "restaurant_name": rest.name if rest else order.restaurant_id,
        "status": next_status,
        "message": msg,
        "eta_minutes": 0 if next_status in ("DELIVERED", "CANCELLED") else max(3, order.eta_minutes - 5),
        "rider_name": order.rider_name if next_status in ("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED") else None,
        "rider_phone": order.rider_phone if next_status in ("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED") else None,
        "created_at": now.isoformat(),
    }
    await hub.publish_order_event(order.user_id, event_payload)
    await broker.publish(order.id, event_payload)
    return serialize_order(db, order)
