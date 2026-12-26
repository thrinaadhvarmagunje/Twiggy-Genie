"""
Celery Worker + Redis Broker for Twiggy Genie.

Handles asynchronous background jobs:
1. `dispatch_order_notification` — pushes order status updates to Redis Pub/Sub
   (consumed instantly by FastAPI WebSocket `/ws/orders` -> customer's phone!).
2. `advance_order_stage_task` — scheduled lifecycle progression
   (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) that
   respects manual Partner actions and cancellations.

Start worker:
    celery -A app.celery_app:celery_app worker --loglevel=info
"""

import logging
import uuid
from datetime import datetime, timezone

from celery import Celery

from .config import get_settings


logger = logging.getLogger("twiggy_celery")
settings = get_settings()

BROKER_URL = settings.redis_url.strip() or "redis://localhost:6379/0"

celery_app = Celery(
    "twiggy_genie",
    broker=BROKER_URL,
    backend=BROKER_URL,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="Asia/Kolkata",
    enable_utc=True,
    broker_connection_retry_on_startup=False,
)

LIFECYCLE_MESSAGES = {
    "ACCEPTED": "Restaurant accepted your order and started checking ingredients.",
    "PREPARING": "Chef is freshly preparing your dishes.",
    "OUT_FOR_DELIVERY": "Delivery partner picked up your order and is on the way!",
    "DELIVERED": "Order delivered! Enjoy your meal from Twiggy Genie.",
}

STAGE_SEQ = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]


@celery_app.task(name="twiggy.dispatch_order_notification")
def dispatch_order_notification(user_id: str, payload: dict) -> bool:
    """Publish a live order notification event over Redis Pub/Sub -> WebSocket."""
    from .realtime import hub

    event_msg = {"type": "order_status", "data": payload}
    return hub.publish_sync_redis(user_id, event_msg)


@celery_app.task(name="twiggy.advance_order_stage")
def advance_order_stage_task(order_id: str, target_status: str) -> dict:
    """
    Advance an order in PostgreSQL to `target_status` only if it hasn't already
    been manually moved past that stage by the Restaurant Partner or cancelled.
    """
    from .database import SessionLocal
    from .models import Order, OrderEvent, Restaurant
    from .realtime import hub

    db = SessionLocal()
    try:
        order = db.query(Order).filter(Order.id == order_id).first()
        if not order or order.status in ("CANCELLED", "DELIVERED"):
            return {"skipped": True, "reason": "terminal_or_missing"}
        if (
            order.status in STAGE_SEQ
            and target_status in STAGE_SEQ
            and STAGE_SEQ.index(order.status) >= STAGE_SEQ.index(target_status)
        ):
            return {"skipped": True, "reason": "already_at_or_past_stage", "current": order.status}

        now = datetime.now(timezone.utc)
        msg = LIFECYCLE_MESSAGES.get(target_status, f"Order moved to {target_status}.")
        order.status = target_status
        order.updated_at = now
        db.add(
            OrderEvent(
                id=f"ev_{uuid.uuid4().hex[:16]}",
                order_id=order.id,
                status=target_status,
                message=msg,
                created_at=now,
            )
        )
        rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
        db.commit()

        payload = {
            "order_id": order.id,
            "restaurant_name": rest.name if rest else order.restaurant_id,
            "status": target_status,
            "message": msg,
            "eta_minutes": 0 if target_status == "DELIVERED" else max(3, order.eta_minutes - 5),
            "rider_name": order.rider_name,
            "created_at": now.isoformat(),
        }
        hub.publish_sync_redis(order.user_id, {"type": "order_status", "data": payload})
        try:
            from .push_service import send_push_to_user

            send_push_to_user(order.user_id, payload)
        except Exception as exc:
            logger.warning("Celery Web Push failed: %s", exc)
        return {"updated": True, "order_id": order.id, "status": target_status}
    finally:
        db.close()


def schedule_order_lifecycle_celery(order_id: str, step_seconds: float = 12.0) -> bool:
    """Enqueue Celery countdown tasks for the order lifecycle when REDIS_URL is configured."""
    if not get_settings().redis_url.strip():
        return False
    try:
        for idx, stage in enumerate(("ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"), start=1):
            advance_order_stage_task.apply_async(
                args=[order_id, stage],
                countdown=max(1, int(step_seconds * idx)),
            )
        return True
    except Exception as exc:
        logger.warning("Celery enqueue failed, falling back to asyncio simulator: %s", exc)
        return False
