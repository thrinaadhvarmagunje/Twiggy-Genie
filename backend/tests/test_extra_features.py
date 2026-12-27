def test_coupons_nutrition_reorder_and_reviews(client, eval_token):
    tok, _ = eval_token(diet="veg", allergens=[], city="Bengaluru", budget=1500)
    h = {"Authorization": f"Bearer {tok}"}

    # 1. Menu dishes include estimated nutrition macros (#4)
    menu = client.get("/api/restaurants/R001/menu", headers=h).json()
    safe_dishes = [d for d in menu["dishes"] if d["safe_for_user"]]
    assert safe_dishes
    nut = safe_dishes[0]["nutrition"]
    assert nut["kcal"] > 0 and nut["protein_g"] > 0

    # Add enough qty so subtotal >= ₹399 for GENIE100 / TWIGGY50
    dish = safe_dishes[0]
    qty = max(1, (420 + dish["price"] - 1) // dish["price"])
    cart = client.post("/api/cart/items", json={"dish_id": dish["id"], "quantity": qty}, headers=h).json()
    assert cart["items"][0]["nutrition"]["kcal"] > 0

    # 2. Coupons list & apply (#2)
    coupons = client.get("/api/coupons", headers=h).json()["coupons"]
    assert any(c["code"] == "TWIGGY50" and c["eligible"] for c in coupons)
    bad = client.post("/api/orders/preview", json={"coupon_code": "FAKECODE"}, headers=h)
    assert bad.status_code == 400

    prev = client.post("/api/orders/preview", json={"coupon_code": "TWIGGY50"}, headers=h).json()
    assert prev["coupon_code"] == "TWIGGY50"
    assert prev["discount"] == 50
    assert prev["total"] == cart["total"] - 50

    order = client.post("/api/orders/place", json={"confirmation_id": prev["confirmation_id"], "confirm_high_value": prev["requires_high_value_confirm"]}, headers=h).json()
    order_id = order["order_id"]
    assert order["discount"] == 50
    assert order["coupon_code"] == "TWIGGY50"
    # Live map coordinates (#1)
    assert order["restaurant_lat"] is not None and order["user_lat"] is not None

    # 3. Review blocked before DELIVERED (#3)
    assert client.post(f"/api/orders/{order_id}/review", json={"rating": 5}, headers=h).status_code == 400

    # Advance to DELIVERED via backend test helper
    for _ in range(4):
        client.post(f"/api/orders/{order_id}/advance", headers=h)
    tracked = client.get(f"/api/orders/{order_id}", headers=h).json()
    assert tracked["status"] == "DELIVERED"

    # Submit valid review + duplicate blocked
    rev = client.post(
        f"/api/orders/{order_id}/review",
        json={"rating": 5, "tags": ["Tasty", "Fast Delivery"], "comment": "Super fresh!"},
        headers=h,
    )
    assert rev.status_code == 200
    assert rev.json()["rating"] == 5
    assert client.post(f"/api/orders/{order_id}/review", json={"rating": 4}, headers=h).status_code == 409

    pub_revs = client.get("/api/restaurants/R001/reviews").json()
    assert pub_revs["count"] >= 1

    # 4. 1-Click Reorder (#5)
    reord = client.post(f"/api/orders/{order_id}/reorder", headers=h)
    assert reord.status_code == 200
    assert reord.json()["cart"]["item_count"] == qty


def test_multiple_addresses_and_razorpay_chat_gate(client, eval_token):
    import asyncio
    from app.agent_py import run_genie_turn
    from app.database import SessionLocal
    from app.models import User

    tok, uid = eval_token(diet="veg", allergens=[], city="Bengaluru", budget=1500)
    h = {"Authorization": f"Bearer {tok}"}

    # 1. Default address auto-seeded on GET /api/addresses
    res = client.get("/api/addresses", headers=h)
    assert res.status_code == 200
    initial_addrs = res.json()["addresses"]
    assert len(initial_addrs) >= 1

    # 2. Add a Work address
    work = client.post(
        "/api/addresses",
        json={
            "label": "Work",
            "recipient_name": "Test User",
            "phone": "+91 9876543210",
            "city": "Bengaluru",
            "address_text": "WeWork Galaxy, Residency Road, Bengaluru",
            "is_default": False,
        },
        headers=h,
    )
    assert work.status_code == 201
    work_id = work.json()["id"]

    # 3. Set Work as default & verify profile synced
    dres = client.post(f"/api/addresses/{work_id}/default", headers=h)
    assert dres.status_code == 200
    assert dres.json()["default"]["label"] == "Work"
    assert dres.json()["profile"]["address_label"] == "Work"

    # 4. Preview includes saved_addresses & mentions both labels
    menu = client.get("/api/restaurants/R001/menu", headers=h).json()
    dish = next(d for d in menu["dishes"] if d["safe_for_user"])
    client.post("/api/cart/items", json={"dish_id": dish["id"], "quantity": 1}, headers=h)
    prev = client.post("/api/orders/preview", json={"payment_method": "UPI"}, headers=h).json()
    assert len(prev["saved_addresses"]) >= 2
    assert "Work" in prev["confirmation_message"]

    # 5. Voice/chat "yes, pay via razorpay" MUST open Razorpay popup (never place unpaid UPI order!)
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == uid).first()
        turn = asyncio.run(run_genie_turn("yes, pay via razorpay", [], db, user))
        assert turn.open_razorpay_checkout is True
        assert turn.order is None
    finally:
        db.close()

    # 6. Delete the Work address cleanly
    del_res = client.delete(f"/api/addresses/{work_id}", headers=h)
    assert del_res.status_code == 200
