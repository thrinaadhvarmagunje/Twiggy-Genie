from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..commerce import (
    CommerceError,
    cancel_order_service,
    get_user_usual_preferences,
    list_orders_service,
    place_order_service,
    preview_order_service,
    reorder_service,
    serialize_order,
    track_order_service,
    view_cart_service,
)
from ..coupons import list_coupons_with_eligibility
from ..database import get_db
from ..models import Order, OrderReview, User
from ..realtime import hub
from ..schemas import (
    CancelOrderRequest,
    OrderReviewRequest,
    PlaceOrderRequest,
    PreviewOrderRequest,
)
import uuid
from ..security import get_current_user, resolve_user_from_token
from ..simulator import advance_order_step_sync, stream_order_events


router = APIRouter(tags=["orders"])


@router.post("/api/orders/preview")
def preview_order(
    payload: PreviewOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return preview_order_service(
            db=db,
            user=user,
            delivery_address=payload.delivery_address,
            payment_method=payload.payment_method or "UPI",
            coupon_code=payload.coupon_code,
        )
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.get("/api/coupons")
def get_coupons(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cart = view_cart_service(db, user)
    return {
        "coupons": list_coupons_with_eligibility(cart["subtotal"], cart["delivery_fee"]),
        "cart_subtotal": cart["subtotal"],
    }


@router.post("/api/orders/{order_id}/reorder")
def reorder_past_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return reorder_service(db, user, order_id)
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.post("/api/orders/{order_id}/review")
def submit_order_review(
    order_id: str,
    payload: OrderReviewRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")
    if order.user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only review your own orders.")
    if order.status != "DELIVERED":
        raise HTTPException(status_code=400, detail="Only DELIVERED orders can be reviewed.")
    existing = db.query(OrderReview).filter(OrderReview.order_id == order.id).first()
    if existing:
        raise HTTPException(status_code=409, detail="You have already reviewed this order.")
    review = OrderReview(
        id=f"rev_{uuid.uuid4().hex[:14]}",
        order_id=order.id,
        user_id=user.id,
        restaurant_id=order.restaurant_id,
        rating=int(payload.rating),
        tags=[t.strip()[:40] for t in (payload.tags or [])[:6] if t.strip()],
        comment=(payload.comment or "").strip()[:500],
    )
    db.add(review)
    db.commit()
    db.refresh(review)
    return {
        "id": review.id,
        "order_id": review.order_id,
        "rating": review.rating,
        "tags": list(review.tags or []),
        "comment": review.comment,
        "created_at": review.created_at.isoformat(),
    }


@router.get("/api/orders/{order_id}/review")
def get_order_review(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order or order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Order not found.")
    rev = db.query(OrderReview).filter(OrderReview.order_id == order.id).first()
    if not rev:
        return {"review": None}
    return {
        "review": {
            "id": rev.id,
            "rating": rev.rating,
            "tags": list(rev.tags or []),
            "comment": rev.comment,
            "created_at": rev.created_at.isoformat(),
        }
    }


@router.post("/api/orders/place")
def place_order(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return place_order_service(
            db=db,
            user=user,
            confirmation_id=payload.confirmation_id,
            confirm_high_value=payload.confirm_high_value,
            payment_method=payload.payment_method,
            razorpay_order_id=payload.razorpay_order_id,
            razorpay_payment_id=payload.razorpay_payment_id,
        )
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.get("/api/orders")
def list_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"orders": list_orders_service(db, user)}


@router.get("/api/orders/{order_id}")
def get_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return track_order_service(db, user, order_id)
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.post("/api/orders/{order_id}/cancel")
def cancel_order(
    order_id: str,
    payload: CancelOrderRequest = CancelOrderRequest(),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return cancel_order_service(db, user, order_id, reason=payload.reason or "Cancelled by user")
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.post("/api/orders/{order_id}/advance")
def advance_order(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Demo/simulator helper to advance one lifecycle stage immediately."""
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.user_id != user.id:
        raise HTTPException(status_code=403, detail="Forbidden")
    order = advance_order_step_sync(db, order)
    return serialize_order(db, order)


@router.get("/api/orders/{order_id}/events")
async def order_sse_events(
    order_id: str,
    token: Optional[str] = Query(default=None, description="JWT token for EventSource clients"),
    db: Session = Depends(get_db),
):
    """G3: Real-time SSE live order tracking stream."""
    if not token:
        raise HTTPException(status_code=401, detail="Missing token query parameter for SSE stream")
    user = resolve_user_from_token(token, db)
    try:
        snapshot = track_order_service(db, user, order_id)
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())

    return StreamingResponse(
        stream_order_events(order_id, snapshot),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.websocket("/ws/orders")
async def orders_websocket(
    websocket: WebSocket,
    token: Optional[str] = Query(default=None),
):
    """
    Persistent multiplexed WebSocket stream for ALL live order status notifications
    of the authenticated user (backed by Redis Pub/Sub when REDIS_URL is configured).
    """
    if not token:
        await websocket.close(code=4401)
        return
    from ..database import SessionLocal

    db = SessionLocal()
    try:
        user = resolve_user_from_token(token, db)
        user_id = user.id
    except HTTPException:
        await websocket.close(code=4401)
        return
    finally:
        db.close()

    await hub.connect(user_id, websocket)
    try:
        await websocket.send_json({"type": "connected", "user_id": user_id})
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        hub.disconnect(user_id, websocket)
    except Exception:
        hub.disconnect(user_id, websocket)


@router.get("/api/preferences/usual")
def usual_preferences(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """G2: Preference memory from past orders."""
    return {"usuals": get_user_usual_preferences(db, user)}
