"""
Real Web Push Notifications service (Service Worker + VAPID + pywebpush).

Delivers native OS / mobile lock-screen notifications even when the customer's
Twiggy Genie app or browser tab is minimized or closed!
"""

import json
import logging
from typing import Any, Dict

from .config import get_settings
from .database import SessionLocal
from .models import PushSubscription


logger = logging.getLogger("twiggy_push")

STATUS_TITLES = {
    "PLACED": "Order Placed! 🧾",
    "ACCEPTED": "Order Accepted! 🎉",
    "PREPARING": "Chef is Preparing 🍳",
    "OUT_FOR_DELIVERY": "Out for Delivery 🛵",
    "DELIVERED": "Order Delivered! ✅",
    "CANCELLED": "Order Cancelled",
}


def is_web_push_configured() -> bool:
    s = get_settings()
    return bool(s.vapid_public_key.strip() and s.vapid_private_key.strip())


def send_push_to_user(user_id: str, payload: Dict[str, Any]) -> int:
    """
    Send a Web Push notification to all subscribed devices belonging to `user_id`.
    Automatically prunes expired/gone (404/410) subscriptions.
    Returns count of delivered notifications.
    """
    if not is_web_push_configured():
        return 0

    try:
        from pywebpush import WebPushException, webpush  # type: ignore
    except ImportError:
        logger.warning("pywebpush not installed; skipping Web Push delivery.")
        return 0

    settings = get_settings()
    status = payload.get("status", "")
    title = f"{STATUS_TITLES.get(status, 'Order Update')} ({payload.get('order_id', '')})"
    body = f"{payload.get('restaurant_name', 'Twiggy Genie')}: {payload.get('message', '')}"
    push_body = json.dumps(
        {
            "title": title,
            "body": body,
            "url": "/orders",
            "tag": f"{payload.get('order_id', 'order')}-{status}",
            "order_id": payload.get("order_id"),
            "status": status,
        }
    )

    db = SessionLocal()
    sent = 0
    try:
        subs = db.query(PushSubscription).filter(PushSubscription.user_id == user_id).all()
        for sub in subs:
            try:
                webpush(
                    subscription_info={
                        "endpoint": sub.endpoint,
                        "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
                    },
                    data=push_body,
                    vapid_private_key=settings.vapid_private_key.strip(),
                    vapid_claims={"sub": settings.vapid_subject.strip() or "mailto:admin@twiggy.in"},
                    timeout=5,
                )
                sent += 1
            except WebPushException as exc:
                resp = getattr(exc, "response", None)
                if resp is not None and resp.status_code in (404, 410):
                    db.delete(sub)
                    db.commit()
                else:
                    logger.warning("WebPush failed for sub=%s: %s", sub.id, exc)
            except Exception as exc:
                logger.warning("WebPush error for sub=%s: %s", sub.id, exc)
    finally:
        db.close()
    return sent
