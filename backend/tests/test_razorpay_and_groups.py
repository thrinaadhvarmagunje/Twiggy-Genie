def test_razorpay_upi_sandbox_order_and_signature_verification(client, eval_token):
    token, _ = eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=1000)
    h = {"Authorization": f"Bearer {token}"}

    # Add D0001 and preview
    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h)
    prev = client.post("/api/orders/preview", json={"payment_method": "UPI"}, headers=h).json()
    conf_id = prev["confirmation_id"]

    # Create Razorpay UPI order
    rzp = client.post(
        "/api/payments/razorpay/create-order",
        json={"confirmation_id": conf_id, "method": "UPI"},
        headers=h,
    )
    assert rzp.status_code == 200
    rzp_order_id = rzp.json()["razorpay_order_id"]
    assert rzp.json()["upi_uri"].startswith("upi://pay?")

    # Tampered signature MUST fail verification
    bad_v = client.post(
        "/api/payments/razorpay/verify",
        json={
            "razorpay_order_id": rzp_order_id,
            "razorpay_payment_id": "pay_fake",
            "razorpay_signature": "bad_sig",
        },
        headers=h,
    )
    assert bad_v.status_code == 400

    # Valid sandbox simulate-pay passes HMAC verification
    sim = client.post(
        "/api/payments/razorpay/simulate-pay",
        json={"razorpay_order_id": rzp_order_id},
        headers=h,
    )
    assert sim.status_code == 200
    assert sim.json()["verified"] is True

    # Place order referencing verified Razorpay payment
    placed = client.post(
        "/api/orders/place",
        json={
            "confirmation_id": conf_id,
            "payment_method": "UPI",
            "razorpay_order_id": rzp_order_id,
            "razorpay_payment_id": sim.json()["razorpay_payment_id"],
        },
        headers=h,
    )
    assert placed.status_code == 200
    assert placed.json()["payment_status"] == "PAID"


def test_group_order_shared_link_and_guardrail_check(client, eval_token):
    token, _ = eval_token(diet="veg", allergens=[], city="Bengaluru", budget=1000)
    h = {"Authorization": f"Bearer {token}"}

    # Host creates group order at R001
    g = client.post("/api/groups", json={"restaurant_id": "R001", "title": "Office Lunch"}, headers=h)
    assert g.status_code == 200
    code = g.json()["code"]

    # Friend adds veg dish D0001 and non-veg dish D0002
    assert client.post(f"/api/groups/{code}/items", json={"participant_name": "Priya", "dish_id": "D0001", "quantity": 1}).status_code == 200
    assert client.post(f"/api/groups/{code}/items", json={"participant_name": "Rahul", "dish_id": "D0002", "quantity": 1}).status_code == 200

    # Host (veg!) loads group cart -> D0002 must be skipped by host's diet guardrail!
    loaded = client.post(f"/api/groups/{code}/load-to-cart", headers=h)
    assert loaded.status_code == 200
    assert loaded.json()["cart"]["item_count"] == 1
    assert len(loaded.json()["skipped_by_guardrails"]) == 1


def test_partner_register_restaurant_add_dish_and_accept_order(client, eval_token):
    # 0. Unauthenticated partner access MUST return 401; customer token MUST return 403!
    assert client.get("/api/partner/orders").status_code == 401
    cust_tok, _ = eval_token(diet="veg", allergens=[], city="Hyderabad", budget=500)
    assert client.get("/api/partner/orders", headers={"Authorization": f"Bearer {cust_tok}"}).status_code == 403

    # Register a fresh isolated Restaurant Partner — owns ONLY its own restaurants, NEVER R001–R120!
    import uuid
    p_reg = client.post(
        "/api/partner/auth/register",
        json={
            "owner_name": "Isolated Test Partner",
            "email": f"partner_{uuid.uuid4().hex[:8]}@test.local",
            "password": "Password@123",
            "city": "Hyderabad",
        },
    )
    assert p_reg.status_code == 200
    ph = {"Authorization": f"Bearer {p_reg.json()['token']}"}
    assert client.get("/api/partner/restaurants", headers=ph).json()["restaurants"] == []
    assert client.patch("/api/partner/restaurants/R001/status", json={"is_open": False}, headers=ph).status_code == 403

    # 1. Partner registers a new restaurant in Hyderabad
    reg = client.post(
        "/api/partner/restaurants",
        json={
            "name": "Bawarchi Live Kitchen",
            "city": "Hyderabad",
            "cuisine": "Biryani",
            "lat": 17.386,
            "lng": 78.485,
            "price_band": 2,
        },
        headers=ph,
    )
    assert reg.status_code == 200
    rest_id = reg.json()["id"]
    assert rest_id.startswith("R")

    # 2. Partner adds a veg dish to that restaurant
    dish_res = client.post(
        f"/api/partner/restaurants/{rest_id}/dishes",
        json={
            "name": "Live Special Veg Biryani",
            "veg_type": "veg",
            "jain_friendly": True,
            "spice_level": 3,
            "price": 240,
            "prep_minutes": 14,
            "allergens": [],
        },
        headers=ph,
    )
    assert dish_res.status_code == 200
    dish_id = dish_res.json()["id"]

    # 3. Customer orders from that newly registered restaurant
    h = {"Authorization": f"Bearer {cust_tok}"}
    assert client.post("/api/cart/items", json={"dish_id": dish_id, "quantity": 1}, headers=h).status_code == 200
    conf_id = client.post("/api/orders/preview", json={}, headers=h).json()["confirmation_id"]
    order_id = client.post("/api/orders/place", json={"confirmation_id": conf_id}, headers=h).json()["order_id"]

    # 4. Partner A sees ONLY their own restaurant order via mine=true
    p_orders = client.get("/api/partner/orders?mine=true", headers=ph).json()["orders"]
    assert any(o["order_id"] == order_id for o in p_orders)

    # 4b. A DIFFERENT Partner B MUST get 403 trying to accept Partner A's order!
    p2_reg = client.post(
        "/api/partner/auth/register",
        json={"owner_name": "Other Owner", "email": "otherpartner@test.in", "password": "Password@123", "city": "Mumbai"},
    )
    assert p2_reg.status_code == 200
    p2h = {"Authorization": f"Bearer {p2_reg.json()['token']}"}
    assert client.post(f"/api/partner/orders/{order_id}/action", json={"action": "accept"}, headers=p2h).status_code == 403
    assert client.get("/api/partner/orders?mine=true", headers=p2h).json()["orders"] == []

    # 5. Partner A manually clicks ACCEPT -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED

    for action, exp_status in [
        ("accept", "ACCEPTED"),
        ("preparing", "PREPARING"),
        ("out_for_delivery", "OUT_FOR_DELIVERY"),
        ("delivered", "DELIVERED"),
    ]:
        act = client.post(f"/api/partner/orders/{order_id}/action", json={"action": action}, headers=ph)
        assert act.status_code == 200
        assert act.json()["status"] == exp_status

    # Customer sees DELIVERED
    cust_ord = client.get(f"/api/orders/{order_id}", headers=h).json()
    assert cust_ord["status"] == "DELIVERED"
