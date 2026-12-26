import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..commerce import update_user_location_service
from ..database import get_db
from ..eta import default_city_location, normalize_city
from ..guardrails import normalize_allergens, normalize_diet
from ..models import ApiToken, User
from ..schemas import (
    AuthResponse,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    UserProfileOut,
)
from ..security import (
    create_access_token,
    create_permanent_mcp_token,
    get_current_user,
    hash_password,
    verify_password,
)


router = APIRouter(tags=["auth"])


def _serialize_user(user: User) -> UserProfileOut:
    return UserProfileOut(
        id=user.id,
        name=user.name,
        email=user.email,
        city=user.city,
        address_label=getattr(user, "address_label", None) or "Home",
        phone=getattr(user, "phone", None) or "",
        address_text=user.address_text,
        lat=user.lat,
        lng=user.lng,
        diet=user.diet,
        allergens=list(user.allergens or []),
        default_budget=user.default_budget,
        is_eval_user=bool(user.is_eval_user),
    )


@router.post("/api/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered.")
    try:
        diet = normalize_diet(payload.diet)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    city = normalize_city(payload.city)
    lat, lng, default_addr = default_city_location(city)
    user = User(
        id=f"usr_{uuid.uuid4().hex[:14]}",
        name=payload.name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        is_eval_user=False,
        city=city,
        address_text=(payload.address_text or default_addr).strip(),
        lat=lat,
        lng=lng,
        diet=diet,
        allergens=normalize_allergens(payload.allergens),
        default_budget=int(payload.default_budget),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email, is_eval=False)
    return AuthResponse(token=token, user=_serialize_user(user))


@router.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(user.id, user.email, is_eval=bool(user.is_eval_user))
    return AuthResponse(token=token, user=_serialize_user(user))


@router.get("/api/profile", response_model=UserProfileOut)
def get_profile(user: User = Depends(get_current_user)):
    return _serialize_user(user)


@router.put("/api/profile", response_model=UserProfileOut)
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip()[:24]
    if payload.address_label is not None:
        user.address_label = payload.address_label.strip()[:24] or "Home"
    if payload.city is not None:
        new_city = normalize_city(payload.city)
        if new_city != user.city:
            lat, lng, default_addr = default_city_location(new_city)
            user.city = new_city
            if payload.lat is None:
                user.lat = lat
            if payload.lng is None:
                user.lng = lng
            if payload.address_text is None:
                user.address_text = default_addr
    if payload.address_text is not None:
        user.address_text = payload.address_text.strip()
    if payload.lat is not None:
        user.lat = float(payload.lat)
    if payload.lng is not None:
        user.lng = float(payload.lng)
    if payload.diet is not None:
        try:
            user.diet = normalize_diet(payload.diet)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
    if payload.default_budget is not None:
        user.default_budget = int(payload.default_budget)

    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return _serialize_user(user)


@router.post("/api/eval/token", response_model=EvalTokenResponse)
def create_eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)):
    """
    EXACT REQUIRED CONTRACT FOR AUTOMATED EVALUATION:
    Accepts {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
    Creates a fresh isolated user with that profile and returns {"token": "...", ...}
    usable as the MCP Bearer token at /mcp and on all REST endpoints.
    """
    try:
        diet = normalize_diet(payload.diet)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    city = normalize_city(payload.city)
    lat, lng, default_addr = default_city_location(city)
    uid = f"eval_{uuid.uuid4().hex[:14]}"
    email = f"{uid}@eval.twiggy.local"
    allergens = normalize_allergens(payload.allergens)
    budget = max(50, int(payload.budget or 500))

    user = User(
        id=uid,
        name=payload.name or f"Eval User ({diet}, {city})",
        email=email,
        password_hash=hash_password(uuid.uuid4().hex),
        is_eval_user=True,
        city=city,
        address_text=(payload.address_text or default_addr).strip(),
        lat=lat,
        lng=lng,
        diet=diet,
        allergens=allergens,
        default_budget=budget,
    )
    db.add(user)
    db.commit()

    token = create_access_token(user.id, user.email, is_eval=True)
    return EvalTokenResponse(
        token=token,
        user_id=user.id,
        profile={
            "diet": diet,
            "allergens": allergens,
            "city": city,
            "budget": budget,
            "address_text": user.address_text,
        },
    )


@router.post("/api/location/live")
def update_live_location(
    payload: dict,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update authenticated user's live GPS coordinates & auto-detect nearest city."""
    return update_user_location_service(
        db=db,
        user=user,
        lat=payload.get("lat"),
        lng=payload.get("lng"),
        city=payload.get("city"),
        address_text=payload.get("address_text"),
    )


@router.post("/api/auth/mcp-token")
def issue_permanent_mcp_token(
    payload: dict | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Generate a non-expiring, individually revocable Personal Access Token stored
    hashed in `api_tokens` for external MCP clients (Claude Desktop, Cursor, Gemini CLI).
    """
    label = (payload or {}).get("label", "MCP Client Token")
    pat, token_id = create_permanent_mcp_token(
        user.id, user.email, is_eval=bool(user.is_eval_user), db=db, label=label
    )
    return {
        "token": pat,
        "token_id": token_id,
        "label": label,
        "type": "mcp_pat",
        "expires_in": "never",
        "revocable": True,
        "user_id": user.id,
        "email": user.email,
        "mcp_endpoint": "/mcp",
        "warning": "Keep this token private — revoke anytime via DELETE /api/auth/mcp-tokens/{token_id}.",
    }


@router.get("/api/auth/mcp-tokens")
def list_mcp_tokens(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(ApiToken)
        .filter(ApiToken.user_id == user.id)
        .order_by(ApiToken.created_at.desc())
        .all()
    )
    return {
        "tokens": [
            {
                "id": r.id,
                "label": r.label,
                "revoked": r.revoked_at is not None,
                "created_at": r.created_at.isoformat(),
                "revoked_at": r.revoked_at.isoformat() if r.revoked_at else None,
            }
            for r in rows
        ]
    }


@router.delete("/api/auth/mcp-tokens/{token_id}")
def revoke_mcp_token(
    token_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.query(ApiToken).filter(ApiToken.id == token_id, ApiToken.user_id == user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Token not found for this user.")
    rec.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return {"revoked": True, "token_id": token_id}
