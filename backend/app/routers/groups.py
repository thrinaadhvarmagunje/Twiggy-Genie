"""Bonus feature: Group Orders where friends add items from a shared link."""

import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..commerce import CommerceError, add_to_cart_service, clear_cart_service, view_cart_service
from ..database import get_db
from ..models import Dish, GroupOrder, GroupOrderItem, Restaurant, User
from ..schemas import AddGroupOrderItemRequest, CreateGroupOrderRequest
from ..security import get_current_user


router = APIRouter(prefix="/api/groups", tags=["groups"])


def _serialize_group(db: Session, g: GroupOrder) -> dict:
    rest = db.query(Restaurant).filter(Restaurant.id == g.restaurant_id).first()
    items = db.query(GroupOrderItem).filter(GroupOrderItem.group_order_id == g.id).order_by(GroupOrderItem.added_at.asc()).all()
    subtotal = 0
    participants = {}
    out_items = []
    for it in items:
        d = db.query(Dish).filter(Dish.id == it.dish_id).first()
        if not d:
            continue
        line = d.price * it.quantity
        subtotal += line
        participants[it.participant_name] = participants.get(it.participant_name, 0) + line
        out_items.append(
            {
                "id": it.id,
                "participant_name": it.participant_name,
                "dish_id": d.id,
                "dish_name": d.name,
                "veg_type": d.veg_type,
                "allergens": list(d.allergens or []),
                "quantity": it.quantity,
                "unit_price": d.price,
                "line_total": line,
                "notes": it.notes,
            }
        )
    return {
        "id": g.id,
        "code": g.code,
        "share_path": f"/group/{g.code}",
        "title": g.title,
        "status": g.status,
        "host_user_id": g.host_user_id,
        "restaurant_id": g.restaurant_id,
        "restaurant_name": rest.name if rest else g.restaurant_id,
        "restaurant_is_open": bool(rest.is_open) if rest else False,
        "items": out_items,
        "participant_totals": participants,
        "subtotal": subtotal,
        "item_count": sum(i["quantity"] for i in out_items),
        "created_at": g.created_at.isoformat(),
    }


@router.post("")
def create_group_order(
    payload: CreateGroupOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rest = db.query(Restaurant).filter(func.upper(Restaurant.id) == payload.restaurant_id.upper()).first()
    if not rest:
        raise HTTPException(status_code=404, detail="Restaurant not found.")
    if not rest.is_open:
        raise HTTPException(status_code=400, detail=f"{rest.name} is currently closed.")

    code = secrets.token_urlsafe(5).replace("-", "X").replace("_", "Y").upper()[:8]
    g = GroupOrder(
        id=f"grp_{uuid.uuid4().hex[:14]}",
        code=code,
        host_user_id=user.id,
        restaurant_id=rest.id,
        title=payload.title.strip() or "Team Lunch Order",
        status="OPEN",
    )
    db.add(g)
    db.commit()
    db.refresh(g)
    return _serialize_group(db, g)


@router.get("/{code}")
def get_group_order(code: str, db: Session = Depends(get_db)):
    g = db.query(GroupOrder).filter(func.upper(GroupOrder.code) == code.strip().upper()).first()
    if not g:
        raise HTTPException(status_code=404, detail="Group order not found.")
    rest = db.query(Restaurant).filter(Restaurant.id == g.restaurant_id).first()
    dishes = db.query(Dish).filter(Dish.restaurant_id == g.restaurant_id).order_by(Dish.rating.desc()).all()
    data = _serialize_group(db, g)
    data["menu"] = [
        {
            "id": d.id,
            "name": d.name,
            "veg_type": d.veg_type,
            "jain_friendly": bool(d.jain_friendly),
            "spice_level": d.spice_level,
            "allergens": list(d.allergens or []),
            "price": d.price,
            "rating": round(float(d.rating), 1),
        }
        for d in dishes
    ]
    data["restaurant_cuisine"] = rest.cuisine if rest else ""
    return data


@router.post("/{code}/items")
def add_group_item(code: str, payload: AddGroupOrderItemRequest, db: Session = Depends(get_db)):
    g = db.query(GroupOrder).filter(func.upper(GroupOrder.code) == code.strip().upper()).first()
    if not g:
        raise HTTPException(status_code=404, detail="Group order not found.")
    if g.status != "OPEN":
        raise HTTPException(status_code=400, detail="This group order is already locked or ordered.")
    d = db.query(Dish).filter(func.upper(Dish.id) == payload.dish_id.upper(), Dish.restaurant_id == g.restaurant_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Dish not found in this restaurant.")

    db.add(
        GroupOrderItem(
            id=f"gi_{uuid.uuid4().hex[:14]}",
            group_order_id=g.id,
            participant_name=payload.participant_name.strip(),
            dish_id=d.id,
            quantity=payload.quantity,
            notes=payload.notes[:200],
        )
    )
    db.commit()
    return _serialize_group(db, g)


@router.post("/{code}/load-to-cart")
def load_group_into_host_cart(
    code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    g = db.query(GroupOrder).filter(func.upper(GroupOrder.code) == code.strip().upper()).first()
    if not g:
        raise HTTPException(status_code=404, detail="Group order not found.")
    items = db.query(GroupOrderItem).filter(GroupOrderItem.group_order_id == g.id).all()
    if not items:
        raise HTTPException(status_code=400, detail="Group order has no items yet.")

    clear_cart_service(db, user)
    skipped = []
    for it in items:
        try:
            add_to_cart_service(db, user, it.dish_id, it.quantity, notes=f"For {it.participant_name}", replace_cart=False)
        except CommerceError as exc:
            skipped.append({"dish_id": it.dish_id, "participant": it.participant_name, "reason": exc.message})

    cart = view_cart_service(db, user)
    return {"cart": cart, "skipped_by_guardrails": skipped}
