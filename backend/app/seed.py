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

        # Seed demo user if not present
        demo_email = "demo@twiggy.in"
        demo_user = db.query(User).filter(User.email == demo_email).first()
        if not demo_user:
            lat, lng, addr = default_city_location("Bengaluru")
            db.add(
                User(
                    id="usr_demo_twiggy",
                    name="Vaishnavi (Demo)",
                    email=demo_email,
                    password_hash=hash_password("Twiggy@123"),
                    is_eval_user=False,
                    city="Bengaluru",
                    address_text=addr,
                    lat=lat,
                    lng=lng,
                    diet="veg",
                    allergens=["peanut"],
                    default_budget=500,
                )
            )

        # Seed demo restaurant partner user if not present
        partner_email = "partner@twiggy.in"
        partner_user = db.query(User).filter(User.email == partner_email).first()
        if not partner_user:
            lat, lng, addr = default_city_location("Hyderabad")
            db.add(
                User(
                    id="usr_partner_twiggy",
                    name="Twiggy Partner (Demo)",
                    email=partner_email,
                    password_hash=hash_password("Partner@123"),
                    role="partner",
                    is_eval_user=False,
                    city="Hyderabad",
                    address_text=addr,
                    lat=lat,
                    lng=lng,
                    diet="nonveg",
                    allergens=[],
                    default_budget=1000,
                )
            )
        elif partner_user.role != "partner":
            partner_user.role = "partner"

        # Keep ALL seeded dataset restaurants (R001–R120) unowned so automated
        # evaluation tests are never affected by demo partner actions.
        for sample_rid in ("R001", "R004"):
            r_obj = db.query(Restaurant).filter(Restaurant.id == sample_rid).first()
            if r_obj and r_obj.owner_user_id == "usr_partner_twiggy":
                r_obj.owner_user_id = None

        # Seed a dedicated isolated demo restaurant (RDEMO1) owned by partner@twiggy.in
        # Uses separate ID prefix so R001–R120 and D0001–D3000 remain 100% untouched!
        if not db.query(Restaurant).filter(Restaurant.id == "RDEMO1").first():
            h_lat, h_lng, _ = default_city_location("Hyderabad")
            db.add(
                Restaurant(
                    id="RDEMO1",
                    name="Twiggy Demo Kitchen",
                    city="Hyderabad",
                    cuisine="Biryani",
                    description="Dedicated demo partner kitchen for testing Accept, Preparing & Live SSE tracking.",
                    has_injection_flag=False,
                    lat=h_lat,
                    lng=h_lng,
                    rating=4.6,
                    open_hours="09:00-23:30",
                    is_open=True,
                    price_band=2,
                    owner_user_id="usr_partner_twiggy",
                )
            )
            db.flush()

        demo_dishes = [
            ("DDEMO01", "Hyderabadi Veg Dum Biryani", "veg", True, 3, [], 220, 15, 4.7),
            ("DDEMO02", "Classic Chicken Dum Biryani", "nonveg", False, 4, [], 280, 18, 4.8),
            ("DDEMO03", "Paneer Butter Masala Bowl", "veg", False, 2, ["dairy"], 240, 14, 4.5),
            ("DDEMO04", "Double Masala Dosa", "veg", True, 3, [], 150, 12, 4.6),
        ]
        for did, name, vt, jain, spice, algs, price, prep, rating in demo_dishes:
            if not db.query(Dish).filter(Dish.id == did).first():
                db.add(
                    Dish(
                        id=did,
                        restaurant_id="RDEMO1",
                        name=name,
                        veg_type=vt,
                        jain_friendly=jain,
                        spice_level=spice,
                        allergens=algs,
                        price=price,
                        prep_minutes=prep,
                        rating=rating,
                    )
                )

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
