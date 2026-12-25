from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..commerce import view_cart_service
from ..config import get_settings
from ..database import get_db
from ..models import OrderConfirmation, PaymentRecord, User
from ..razorpay_service import (
    create_razorpay_order,
    generate_sandbox_payment_proof,
    verify_razorpay_payment,
    verify_webhook_signature,
)
from ..schemas import CreateRazorpayOrderRequest, VerifyRazorpayPaymentRequest
from ..security import get_current_user


router = APIRouter(prefix="/api/payments/razorpay", tags=["payments"])


@router.get("/status")
def razorpay_status():
    settings = get_settings()
    return {
        "configured": settings.razorpay_live_configured,
        "mode": "live" if settings.razorpay_live_configured else "sandbox",
        "supported_methods": ["UPI", "CARD", "NETBANKING", "WALLET"],
        "upi_apps": ["GPay", "PhonePe", "Paytm", "BHIM", "Any UPI ID"],
    }


@router.post("/create-order")
async def rzp_create_order(
    payload: CreateRazorpayOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    amount_inr = payload.amount_inr
    if payload.confirmation_id:
        conf = (
            db.query(OrderConfirmation)
            .filter(
                OrderConfirmation.id == payload.confirmation_id,
                OrderConfirmation.user_id == user.id,
            )
            .first()
        )
        if not conf:
            raise HTTPException(status_code=404, detail="Confirmation ID not found.")
        amount_inr = conf.total
    elif amount_inr is None:
        cart = view_cart_service(db, user)
        if cart["total"] <= 0:
            raise HTTPException(status_code=400, detail="Cart is empty.")
        amount_inr = cart["total"]

    try:
        return await create_razorpay_order(db, user, int(amount_inr), method=payload.method)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to create Razorpay order: {exc}")


@router.post("/simulate-pay")
def rzp_simulate_sandbox_payment(
    body: dict,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Completes a Razorpay UPI payment strictly in SANDBOX mode (never works for live orders)."""
    rzp_order_id = body.get("razorpay_order_id", "")
    rec = (
        db.query(PaymentRecord)
        .filter(
            PaymentRecord.razorpay_order_id == rzp_order_id,
            PaymentRecord.user_id == user.id,
        )
        .first()
    )
    if not rec:
        raise HTTPException(status_code=404, detail="Razorpay order not found.")
    if rec.mode != "sandbox":
        raise HTTPException(status_code=400, detail="Simulation is disabled for live Razorpay orders.")

    proof = generate_sandbox_payment_proof(rzp_order_id)
    verified = verify_razorpay_payment(
        db,
        user,
        proof["razorpay_order_id"],
        proof["razorpay_payment_id"],
        proof["razorpay_signature"],
    )
    return {**proof, **verified}


@router.post("/verify")
def rzp_verify(
    payload: VerifyRazorpayPaymentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = verify_razorpay_payment(
        db=db,
        user=user,
        razorpay_order_id=payload.razorpay_order_id,
        razorpay_payment_id=payload.razorpay_payment_id,
        razorpay_signature=payload.razorpay_signature,
    )
    if not res.get("verified"):
        raise HTTPException(status_code=400, detail=res.get("error", "Invalid Razorpay signature."))
    return res


@router.post("/webhook")
async def rzp_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    sig = request.headers.get("X-Razorpay-Signature", "")
    if not verify_webhook_signature(raw, sig):
        raise HTTPException(status_code=400, detail="Invalid webhook signature.")
    event = await request.json()
    entity = event.get("payload", {}).get("payment", {}).get("entity", {})
    rzp_order_id = entity.get("order_id")
    if rzp_order_id:
        rec = db.query(PaymentRecord).filter(PaymentRecord.razorpay_order_id == rzp_order_id).first()
        if rec:
            rec.status = "VERIFIED" if event.get("event") in ("payment.captured", "order.paid") else rec.status
            rec.razorpay_payment_id = entity.get("id") or rec.razorpay_payment_id
            db.commit()
    return {"ok": True}
