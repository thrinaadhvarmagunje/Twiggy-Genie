from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..commerce import (
    CommerceError,
    compare_dish_prices_service,
    get_menu_service,
    search_restaurants_service,
)
from ..database import get_db
from ..eta import normalize_city
from ..models import OrderReview, Restaurant, User
from ..security import get_optional_user


router = APIRouter(tags=["restaurants"])


WEATHER_BY_CITY = {
    "Bengaluru": {"temp_c": 24, "condition": "Pleasant Breeze", "emoji": "🌤️"},
    "Mumbai": {"temp_c": 30, "condition": "Humid Coastal", "emoji": "🌦️"},
    "Delhi": {"temp_c": 19, "condition": "Crisp Evening", "emoji": "🌫️"},
    "Hyderabad": {"temp_c": 29, "condition": "Warm & Sunny", "emoji": "☀️"},
    "Chennai": {"temp_c": 31, "condition": "Warm Sea Breeze", "emoji": "🌴"},
    "Pune": {"temp_c": 25, "condition": "Mild & Clear", "emoji": "⛅"},
}


@router.get("/api/cities")
def list_cities(db: Session = Depends(get_db)):
    rows = db.query(Restaurant.city, func.count(Restaurant.id)).group_by(Restaurant.city).order_by(Restaurant.city).all()
    return {"cities": [{"name": c, "count": cnt} for c, cnt in rows]}


@router.get("/api/cuisines")
def list_cuisines(db: Session = Depends(get_db)):
    rows = db.query(Restaurant.cuisine, func.count(Restaurant.id)).group_by(Restaurant.cuisine).order_by(Restaurant.cuisine).all()
    return {"cuisines": [{"name": c, "count": cnt} for c, cnt in rows]}


@router.get("/api/restaurants")
def list_restaurants(
    query: Optional[str] = None,
    city: Optional[str] = None,
    cuisine: Optional[str] = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: Optional[int] = None,
    min_rating: Optional[float] = None,
    max_eta_minutes: Optional[int] = None,
    price_band: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    exclude_allergens: Optional[str] = Query(default=None, description="Comma-separated allergens"),
    include_closed: bool = True,
    sort_by: str = "relevance",
    limit: int = 40,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    allergens_list: List[str] = (
        [x.strip() for x in exclude_allergens.split(",") if x.strip()]
        if exclude_allergens
        else []
    )
    return search_restaurants_service(
        db=db,
        user=user,
        query=query,
        city=city,
        cuisine=cuisine,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        price_band=price_band,
        min_spice=min_spice,
        max_spice=max_spice,
        exclude_allergens=allergens_list,
        include_closed=include_closed,
        sort_by=sort_by,
        limit=limit,
        lat=lat,
        lng=lng,
    )


@router.get("/api/dishes/compare")
def compare_dish_prices(
    query: str = Query(..., min_length=1, description="Dish name to compare across restaurants"),
    city: Optional[str] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    max_eta_minutes: Optional[int] = None,
    limit: int = 5,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    """Compare dish prices & live-distance ETAs across open restaurants."""
    return compare_dish_prices_service(
        db=db,
        user=user,
        dish_query=query,
        city=city,
        lat=lat,
        lng=lng,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
        max_eta_minutes=max_eta_minutes,
        limit=limit,
    )


@router.get("/api/restaurants/{restaurant_id}/menu")
def get_restaurant_menu(
    restaurant_id: str,
    veg_type: Optional[str] = None,
    jain_only: bool = False,
    safe_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    query: Optional[str] = None,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    try:
        return get_menu_service(
            db=db,
            restaurant_id=restaurant_id,
            user=user,
            veg_type=veg_type,
            jain_only=jain_only,
            safe_only=safe_only,
            max_price=max_price,
            min_spice=min_spice,
            max_spice=max_spice,
            query=query,
        )
    except CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


@router.get("/api/restaurants/{restaurant_id}/reviews")
def get_restaurant_reviews(restaurant_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(OrderReview)
        .filter(OrderReview.restaurant_id == restaurant_id)
        .order_by(OrderReview.created_at.desc())
        .limit(30)
        .all()
    )
    avg_rating = round(sum(r.rating for r in rows) / len(rows), 1) if rows else None
    out = []
    for r in rows:
        u = db.query(User).filter(User.id == r.user_id).first()
        out.append(
            {
                "id": r.id,
                "author": (u.name.split(" ")[0] if u and u.name else "Customer"),
                "rating": r.rating,
                "tags": list(r.tags or []),
                "comment": r.comment,
                "created_at": r.created_at.isoformat(),
            }
        )
    return {"restaurant_id": restaurant_id, "count": len(out), "avg_rating": avg_rating, "reviews": out}


@router.get("/api/suggestions")
def contextual_suggestions(
    city: Optional[str] = None,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    """Bonus feature: Time-of-day (IST) & weather-aware meal suggestions."""
    effective_city = normalize_city(city or (user.city if user else "Bengaluru"))
    ist_now = datetime.now(timezone(timedelta(hours=5, minutes=30)))
    hour = ist_now.hour

    if 5 <= hour < 11:
        slot = "Breakfast"
        headline = "Good Morning! Crispy Dosas & Idli Sambar"
        cuisine_hint = "South Indian"
        prompt = "Order a light South Indian breakfast under ₹250"
    elif 11 <= hour < 16:
        slot = "Lunch"
        headline = "Afternoon Fuel: Biryani & Wholesome Bowls"
        cuisine_hint = "Biryani"
        prompt = "Spicy biryani lunch under ₹350"
    elif 16 <= hour < 19:
        slot = "Evening Snacks"
        headline = "Chai-Time Cravings: Chaat, Samosas & Sweets"
        cuisine_hint = "Street Food"
        prompt = "Quick street food snacks arriving in 30 minutes"
    elif 19 <= hour < 23:
        slot = "Dinner"
        headline = "Dinner Time: North Indian Classics & Chinese"
        cuisine_hint = "North Indian"
        prompt = "Comforting dinner under ₹400"
    else:
        slot = "Late Night"
        headline = "Late-Night Bites & Sweet Treats"
        cuisine_hint = "Desserts"
        prompt = "Something quick and light under ₹250"

    weather = WEATHER_BY_CITY.get(effective_city, {"temp_c": 26, "condition": "Pleasant", "emoji": "🌤️"})
    recs = search_restaurants_service(
        db=db,
        user=user,
        city=effective_city,
        cuisine=cuisine_hint,
        limit=4,
        sort_by="rating",
    )
    return {
        "slot": slot,
        "ist_time": ist_now.strftime("%I:%M %p IST"),
        "city": effective_city,
        "weather": weather,
        "headline": headline,
        "cuisine_hint": cuisine_hint,
        "quick_genie_prompt": prompt,
        "recommended_restaurants": recs["restaurants"],
    }
