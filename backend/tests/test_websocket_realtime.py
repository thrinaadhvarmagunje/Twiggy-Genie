import uuid


def test_websocket_live_order_notification_on_partner_accept(client, eval_token):
    # 1. Register a fresh isolated partner, restaurant & dish (keeps R001–R120 untouched!)
    p_email = f"ws_partner_{uuid.uuid4().hex[:8]}@test.local"
    p_reg = client.post(
        "/api/partner/auth/register",
        json={"owner_name": "WS Test Partner", "email": p_email, "password": "Password@123", "city": "Hyderabad"},
    )
    assert p_reg.status_code == 200
    ph = {"Authorization": f"Bearer {p_reg.json()['token']}"}

    rest = client.post(
        "/api/partner/restaurants",
        json={"name": "Live WS Kitchen", "city": "Hyderabad", "cuisine": "Biryani", "lat": 17.386, "lng": 78.485, "price_band": 2},
        headers=ph,
    )
    assert rest.status_code == 200
    rest_id = rest.json()["id"]

    dish = client.post(
        f"/api/partner/restaurants/{rest_id}/dishes",
        json={"name": "Hyderabadi Veg Dum Biryani", "veg_type": "veg", "jain_friendly": True, "spice_level": 3, "price": 220, "prep_minutes": 15, "allergens": []},
        headers=ph,
    )
    assert dish.status_code == 200
    dish_id = dish.json()["id"]

    # 2. Customer orders veg biryani from that restaurant
    cust_tok, _ = eval_token(diet="veg", allergens=[], city="Hyderabad", budget=500)
    ch = {"Authorization": f"Bearer {cust_tok}"}
    assert client.post("/api/cart/items", json={"dish_id": dish_id, "quantity": 1}, headers=ch).status_code == 200
    conf_id = client.post("/api/orders/preview", json={}, headers=ch).json()["confirmation_id"]
    order = client.post("/api/orders/place", json={"confirmation_id": conf_id}, headers=ch).json()
    order_id = order["order_id"]
    # Real Swiggy UX: rider details MUST be hidden while status is PLACED!
    assert order["status"] == "PLACED"
    assert order["rider_name"] is None
    assert order["rider_phone"] is None

    # 3. Customer connects via WebSocket /ws/orders & receives instant ACCEPTED push WITH rider details!
    with client.websocket_connect(f"/ws/orders?token={cust_tok}") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "connected"

        ws.send_text("ping")
        assert ws.receive_text() == "pong"

        act = client.post(f"/api/partner/orders/{order_id}/action", json={"action": "accept"}, headers=ph)
        assert act.status_code == 200
        assert act.json()["rider_name"] is not None

        event = ws.receive_json()
        assert event["type"] == "order_status"
        assert event["data"]["order_id"] == order_id
        assert event["data"]["status"] == "ACCEPTED"
        assert event["data"]["restaurant_name"] == "Live WS Kitchen"
        assert event["data"]["rider_name"] is not None
        assert event["data"]["rider_phone"] is not None


def test_web_push_subscription_lifecycle(client, eval_token):
    tok, _ = eval_token(diet="veg", allergens=[], city="Hyderabad", budget=500)
    h = {"Authorization": f"Bearer {tok}"}

    vk = client.get("/api/push/vapid-public-key")
    assert vk.status_code == 200
    assert "configured" in vk.json()

    endpoint = "https://fcm.googleapis.com/fcm/send/test-device-endpoint-123"
    sub = client.post(
        "/api/push/subscribe",
        json={"endpoint": endpoint, "keys": {"p256dh": "test_p256dh", "auth": "test_auth"}},
        headers=h,
    )
    assert sub.status_code == 200
    assert sub.json()["subscribed"] is True

    unsub = client.request("DELETE", "/api/push/unsubscribe", json={"endpoint": endpoint}, headers=h)
    assert unsub.status_code == 200
    assert unsub.json()["unsubscribed"] is True
