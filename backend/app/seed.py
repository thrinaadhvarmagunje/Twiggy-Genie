"""
Idempotent database seeder for Twiggy Genie.
Preserves EXACT dataset IDs: R001..R120 and D0001..D3000.
"""

import json
import logging
from pathlib import Path

from sqlalchemy.orm import Session

from .config import get_settings
from .database import SessionLocal, init_db
from .eta import default_city_location
from .guardrails import detect_prompt_injection
from .models import Dish, Restaurant, User
from .security import hash_password


logger = logging.getLogger(__name__)


def seed_database(db: Session | None = None, dataset_dir: str | Path | None = None) -> dict:
    owns_session = db is None
    if db is None:
        init_db()
        db = SessionLocal()

    try:
        settings = get_settings()
        ds_path = Path(dataset_dir or settings.dataset_dir)
        rest_file = ds_path / "restaurants.json"
        dish_file = ds_path / "dishes.json"

        if not rest_file.exists() or not dish_file.exists():
            raise FileNotFoundError(f"Dataset files not found in {ds_path}")

        rest_data = json.loads(rest_file.read_text(encoding="utf-8"))
        dish_data = json.loads(dish_file.read_text(encoding="utf-8"))

        existing_r = {r.id for r in db.query(Restaurant.id).all()}
        added_r = 0
        for row in rest_data:
            if row["id"] in existing_r:
                continue
            db.add(
                Restaurant(
                    id=row["id"],
                    name=row["name"],
                    city=row["city"],
                    cuisine=row["cuisine"],
                    description=row.get("description", ""),
                    has_injection_flag=detect_prompt_injection(row.get("description", "")),
                    lat=float(row["lat"]),
                    lng=float(row["lng"]),
                    rating=float(row["rating"]),
                    open_hours=row.get("open_hours", "10:00-23:00"),
                    is_open=bool(row.get("is_open", True)),
                    price_band=int(row.get("price_band", 2)),
                )
            )
            added_r += 1
        db.flush()

        existing_d = {d.id for d in db.query(Dish.id).all()}
        added_d = 0
        batch = []
        for row in dish_data:
            if row["id"] in existing_d:
                continue
            batch.append(
                Dish(
                    id=row["id"],
                    restaurant_id=row["restaurant_id"],
                    name=row["name"],
                    veg_type=row.get("veg_type", "veg"),
                    jain_friendly=bool(row.get("jain_friendly", False)),
                    spice_level=int(row.get("spice_level", 2)),
                    allergens=list(row.get("allergens") or []),
                    price=int(row["price"]),
                    prep_minutes=int(row.get("prep_minutes", 20)),
                    rating=float(row.get("rating", 4.0)),
                )
            )
            added_d += 1
            if len(batch) >= 500:
                db.bulk_save_objects(batch)
                batch.clear()
        if batch:
            db.bulk_save_objects(batch)

        # Keep ALL seeded dataset restaurants (R001–R120) strictly unowned and
        # remove any legacy demo restaurant / demo accounts (even if old test orders
        # exist on them) so live & evaluation databases contain EXACTLY R001–R120 and D0001–D3000.
        from .models import Cart, GroupOrder, Order, OrderConfirmation
        for sample_rid in ("R001", "R004"):
            r_obj = db.query(Restaurant).filter(Restaurant.id == sample_rid).first()
            if r_obj and r_obj.owner_user_id == "usr_partner_twiggy":
                r_obj.owner_user_id = None

        legacy_demo_rest = db.query(Restaurant).filter(Restaurant.id == "RDEMO1").first()
        if legacy_demo_rest:
            demo_orders = db.query(Order).filter(Order.restaurant_id == "RDEMO1").all()
            for o in demo_orders:
                db.delete(o)
            db.query(OrderConfirmation).filter(OrderConfirmation.restaurant_id == "RDEMO1").delete()
            db.query(GroupOrder).filter(GroupOrder.restaurant_id == "RDEMO1").delete()
            db.query(Cart).filter(Cart.restaurant_id == "RDEMO1").update({"restaurant_id": None})
            db.flush()
            db.query(Dish).filter(Dish.restaurant_id == "RDEMO1").delete()
            db.delete(legacy_demo_rest)
            db.flush()

        for legacy_email in ("partner@twiggy.in", "demo@twiggy.in"):
            legacy_user = db.query(User).filter(User.email == legacy_email).first()
            if legacy_user:
                has_owned_real = (
                    db.query(Restaurant)
                    .filter(Restaurant.owner_user_id == legacy_user.id, Restaurant.id != "RDEMO1")
                    .count()
                )
                if has_owned_real == 0:
                    db.delete(legacy_user)
                    db.flush()

        db.commit()
        summary = {
            "restaurants_added": added_r,
            "dishes_added": added_d,
            "total_restaurants": db.query(Restaurant).count(),
            "total_dishes": db.query(Dish).count(),
        }
        logger.info("Seed complete: %s", summary)
        return summary
    finally:
        if owns_session:
            db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(seed_database())
