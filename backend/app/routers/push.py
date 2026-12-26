"""Web Push API subscription endpoints (/api/push/*)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import PushSubscription, User
from ..push_service import is_web_push_configured
from ..security import get_current_user


router = APIRouter(prefix="/api/push", tags=["push"])


class PushKeys(BaseModel):
    p256dh: str
    auth: str


class SubscribeRequest(BaseModel):
    endpoint: str
    keys: PushKeys


class UnsubscribeRequest(BaseModel):
    endpoint: str


@router.get("/vapid-public-key")
def get_vapid_public_key():
    s = get_settings()
    return {
        "configured": is_web_push_configured(),
        "public_key": s.vapid_public_key.strip() if is_web_push_configured() else None,
    }


@router.post("/subscribe")
def subscribe_push(
    payload: SubscribeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == payload.endpoint).first()
    if existing:
        existing.user_id = user.id
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        db.commit()
        return {"subscribed": True, "id": existing.id, "web_push_configured": is_web_push_configured()}

    sub = PushSubscription(
        id=f"psub_{uuid.uuid4().hex[:14]}",
        user_id=user.id,
        endpoint=payload.endpoint,
        p256dh=payload.keys.p256dh,
        auth=payload.keys.auth,
    )
    db.add(sub)
    db.commit()
    return {"subscribed": True, "id": sub.id, "web_push_configured": is_web_push_configured()}


@router.delete("/unsubscribe")
def unsubscribe_push(
    payload: UnsubscribeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = (
        db.query(PushSubscription)
        .filter(PushSubscription.endpoint == payload.endpoint, PushSubscription.user_id == user.id)
        .first()
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found.")
    db.delete(sub)
    db.commit()
    return {"unsubscribed": True}
