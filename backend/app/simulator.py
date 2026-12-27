"""
Async order-status simulator + SSE event broker.

Transitions orders through the M2 lifecycle:
PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
"""

import asyncio
import json
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import AsyncGenerator, Dict, List, Set

from .config import get_settings
from .database import SessionLocal
from .models import Order, OrderEvent


LIFECYCLE_STEPS = [
    ("ACCEPTED", "Restaurant accepted your order and started checking ingredients."),
    ("PREPARING", "Chef is freshly preparing your dishes."),
    ("OUT_FOR_DELIVERY", "Delivery partner picked up your order and is on the way!"),
    ("DELIVERED", "Order delivered! Enjoy your meal from Twiggy."),
]

CANCELLABLE_STATUSES = {"PLACED", "ACCEPTED"}


class OrderEventBroker:
    """In-memory pub/sub broker for real-time SSE order updates."""

    def __init__(self) -> None:
        self._subscribers: Dict[str, Set[asyncio.Queue]] = defaultdict(set)
        self._tasks: Dict[str, asyncio.Task] = {}

    def subscribe(self, order_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers[order_id].add(q)
        return q

    def unsubscribe(self, order_id: str, q: asyncio.Queue) -> None:
        subs = self._subscribers.get(order_id)
        if subs and q in subs:
            subs.remove(q)
        if subs is not None and not subs:
            self._subscribers.pop(order_id, None)

    async def publish(self, order_id: str, payload: dict) -> None:
        for q in list(self._subscribers.get(order_id, ())):
            await q.put(payload)

    def publish_threadsafe(self, order_id: str, payload: dict) -> None:
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.publish(order_id, payload))
        except RuntimeError:
            pass

    def start_simulation(self, order_id: str) -> None:
        settings = get_settings()
        if settings.disable_simulator:
            return
        # Real partner-owned restaurants (registered at /partner) MUST wait for manual
        # Accept / Preparing / Out for Delivery / Delivered actions — NEVER auto-advance!
        # Unowned dataset restaurants (R001–R120) still use the M2 lifecycle simulator.
        from .models import Restaurant
        check_db = SessionLocal()
        try:
            ord_obj = check_db.query(Order).filter(Order.id == order_id).first()
            if ord_obj:
                rest = check_db.query(Restaurant).filter(Restaurant.id == ord_obj.restaurant_id).first()
                if rest and rest.owner_user_id:
                    return
        finally:
            check_db.close()

        # Prefer Celery + Redis worker when REDIS_URL is configured
        try:
            from .celery_app import schedule_order_lifecycle_celery

            if schedule_order_lifecycle_celery(order_id, settings.simulator_step_seconds):
                return
        except Exception:
            pass
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        if order_id in self._tasks and not self._tasks[order_id].done():
            return
        task = loop.create_task(self._run_lifecycle(order_id, settings.simulator_step_seconds))
        self._tasks[order_id] = task

    async def _run_lifecycle(self, order_id: str, step_seconds: float) -> None:
        from .realtime import hub

        try:
            for status, message in LIFECYCLE_STEPS:
                await asyncio.sleep(max(0.5, step_seconds))
                event_payload = _advance_order_in_db(order_id, status, message)
                if event_payload is None:
                    return
                await self.publish(order_id, event_payload)
                user_id = event_payload.get("user_id")
                if user_id:
                    await hub.publish_order_event(user_id, event_payload)
        except asyncio.CancelledError:
            return
        finally:
            self._tasks.pop(order_id, None)


broker = OrderEventBroker()


def _advance_order_in_db(order_id: str, next_status: str, message: str) -> dict | None:
    db = SessionLocal()
    try:
        order = db.query(Order).filter(Order.id == order_id).first()
        if not order or order.status in ("CANCELLED", "DELIVERED"):
            return None
        seq = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
        if order.status in seq and next_status in seq and seq.index(order.status) >= seq.index(next_status):
            # Partner already moved order to or past this stage manually
            return None
        now = datetime.now(timezone.utc)
        order.status = next_status
        order.updated_at = now
        ev = OrderEvent(
            id=f"ev_{uuid.uuid4().hex[:16]}",
            order_id=order.id,
            status=next_status,
            message=message,
            created_at=now,
        )
        db.add(ev)
        from .models import Restaurant

        rest = db.query(Restaurant).filter(Restaurant.id == order.restaurant_id).first()
        if rest and rest.owner_user_id:
            # Never auto-advance orders belonging to a live partner-managed restaurant
            return None
        db.commit()
        return {
            "order_id": order.id,
            "user_id": order.user_id,
            "restaurant_name": rest.name if rest else order.restaurant_id,
            "status": next_status,
            "message": message,
            "eta_minutes": 0 if next_status == "DELIVERED" else max(3, order.eta_minutes - 5),
            "rider_name": order.rider_name,
            "rider_phone": order.rider_phone,
            "created_at": now.isoformat(),
        }
    finally:
        db.close()


def advance_order_step_sync(db, order: Order) -> Order:
    """Manual/test helper to step an order one stage forward synchronously."""
    order_seq = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    if order.status not in order_seq:
        return order
    idx = order_seq.index(order.status)
    if idx >= len(order_seq) - 1:
        return order
    next_status = order_seq[idx + 1]
    msg_map = dict(LIFECYCLE_STEPS)
    now = datetime.now(timezone.utc)
    order.status = next_status
    order.updated_at = now
    db.add(
        OrderEvent(
            id=f"ev_{uuid.uuid4().hex[:16]}",
            order_id=order.id,
            status=next_status,
            message=msg_map.get(next_status, f"Order moved to {next_status}."),
            created_at=now,
        )
    )
    db.commit()
    db.refresh(order)
    return order


async def stream_order_events(order_id: str, initial_snapshot: dict) -> AsyncGenerator[str, None]:
    yield f"event: snapshot\ndata: {json.dumps(initial_snapshot)}\n\n"
    if initial_snapshot.get("status") in ("DELIVERED", "CANCELLED"):
        return

    q = broker.subscribe(order_id)
    try:
        while True:
            try:
                payload = await asyncio.wait_for(q.get(), timeout=20.0)
                yield f"event: status\ndata: {json.dumps(payload)}\n\n"
                if payload.get("status") in ("DELIVERED", "CANCELLED"):
                    break
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"
    finally:
        broker.unsubscribe(order_id, q)
