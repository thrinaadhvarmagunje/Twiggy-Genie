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
