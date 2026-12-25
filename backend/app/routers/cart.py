from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..commerce import (
    CommerceError,
    add_to_cart_service,
    clear_cart_service,
    update_cart_item_service,
    view_cart_service,
)
from ..database import get_db
from ..models import User
from ..schemas import AddToCartRequest, UpdateCartItemRequest
from ..security import get_current_user


router = APIRouter(prefix="/api/cart", tags=["cart"])


@router.get("")
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return view_cart_service(db, user)


@router.post("/items")
def add_item(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return add_to_cart_service(
            db=db,
            user=user,
            dish_id=payload.dish_id,
            quantity=payload.quantity,
            notes=payload.notes,
            replace_cart=payload.replace_cart,
        )
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.put("/items/{dish_id}")
def update_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return update_cart_item_service(
            db=db,
            user=user,
            dish_id=dish_id,
            quantity=payload.quantity,
            notes=payload.notes,
        )
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.delete("/items/{dish_id}")
def remove_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return update_cart_item_service(db=db, user=user, dish_id=dish_id, quantity=0)
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.delete("")
@router.post("/clear")
def clear_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return clear_cart_service(db, user)
