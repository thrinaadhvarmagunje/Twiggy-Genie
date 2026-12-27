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
        # FORCE-remove legacy demo restaurant (RDEMO1 / Twiggy Demo Kitchen), its dishes (DDEMO*),
        # any linked demo orders/carts/reviews, and legacy demo accounts using explicit bottom-up SQL
        # deletes so PostgreSQL (Neon) FK constraints NEVER silently skip cleanup!
        from sqlalchemy import text
        db.commit()  # commit newly seeded R001–R120 / D0001–D3000 first cleanly

        cleanup_sql = [
            "UPDATE restaurants SET owner_user_id = NULL WHERE id IN ('R001', 'R004') AND owner_user_id = 'usr_partner_twiggy'",
            "DELETE FROM order_reviews WHERE restaurant_id = 'RDEMO1' OR order_id IN (SELECT id FROM orders WHERE restaurant_id = 'RDEMO1')",
            "DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE restaurant_id = 'RDEMO1')",
            "DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE restaurant_id = 'RDEMO1') OR dish_id LIKE 'DDEMO%'",
            "DELETE FROM orders WHERE restaurant_id = 'RDEMO1'",
            "DELETE FROM order_confirmations WHERE restaurant_id = 'RDEMO1'",
            "DELETE FROM group_order_items WHERE dish_id LIKE 'DDEMO%' OR group_order_id IN (SELECT id FROM group_orders WHERE restaurant_id = 'RDEMO1')",
            "DELETE FROM group_orders WHERE restaurant_id = 'RDEMO1'",
            "DELETE FROM cart_items WHERE dish_id LIKE 'DDEMO%'",
            "UPDATE carts SET restaurant_id = NULL WHERE restaurant_id = 'RDEMO1'",
            "DELETE FROM dishes WHERE restaurant_id = 'RDEMO1' OR id LIKE 'DDEMO%'",
            "DELETE FROM restaurants WHERE id = 'RDEMO1'",
        ]
        for stmt in cleanup_sql:
            try:
                res = db.execute(text(stmt))
                if res.rowcount and res.rowcount > 0:
                    logger.info("Demo cleanup [%s]: deleted/updated %d row(s)", stmt[:42], res.rowcount)
            except Exception as exc:
                db.rollback()
                logger.warning("Demo cleanup step skipped (%s): %s", stmt[:42], exc)
        db.commit()

        # Also clean legacy demo accounts (partner@twiggy.in, demo@twiggy.in) if they own no real restaurants
        for legacy_email in ("partner@twiggy.in", "demo@twiggy.in"):
            legacy_user = db.query(User).filter(User.email == legacy_email).first()
            if not legacy_user:
                continue
            has_owned_real = (
                db.query(Restaurant)
                .filter(Restaurant.owner_user_id == legacy_user.id, Restaurant.id != "RDEMO1")
                .count()
            )
            if has_owned_real == 0:
                uid = legacy_user.id
                for u_stmt in (
                    "DELETE FROM order_reviews WHERE user_id = :uid",
                    "DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE user_id = :uid)",
                    "DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = :uid)",
                    "DELETE FROM orders WHERE user_id = :uid",
                    "DELETE FROM order_confirmations WHERE user_id = :uid",
                    "DELETE FROM payment_records WHERE user_id = :uid",
                    "DELETE FROM group_order_items WHERE group_order_id IN (SELECT id FROM group_orders WHERE host_user_id = :uid)",
                    "DELETE FROM group_orders WHERE host_user_id = :uid",
                    "DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id = :uid)",
                    "DELETE FROM carts WHERE user_id = :uid",
                    "DELETE FROM api_tokens WHERE user_id = :uid",
                    "DELETE FROM push_subscriptions WHERE user_id = :uid",
                    "DELETE FROM chat_messages WHERE user_id = :uid",
                    "DELETE FROM users WHERE id = :uid",
                ):
                    try:
                        db.execute(text(u_stmt), {"uid": uid})
                    except Exception as exc:
                        db.rollback()
                        logger.warning("Demo user cleanup skipped (%s): %s", u_stmt[:42], exc)
                db.commit()
                logger.info("Removed legacy demo user %s (%s)", legacy_email, uid)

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
