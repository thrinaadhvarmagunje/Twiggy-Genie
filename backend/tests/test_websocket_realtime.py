def test_websocket_live_order_notification_on_partner_accept(client, eval_token):
    # 1. Partner logs in & owns RDEMO1 (Twiggy Demo Kitchen)
    p_login = client.post(
        "/api/partner/auth/login",
        json={"email": "partner@twiggy.in", "password": "Partner@123"},
    )
    assert p_login.status_code == 200
    ph = {"Authorization": f"Bearer {p_login.json()['token']}"}

    # 2. Customer orders veg biryani DDEMO01 from Twiggy Demo Kitchen (RDEMO1)
    cust_tok, _ = eval_token(diet="veg", allergens=[], city="Hyderabad", budget=500)
    ch = {"Authorization": f"Bearer {cust_tok}"}
    assert client.post("/api/cart/items", json={"dish_id": "DDEMO01", "quantity": 1}, headers=ch).status_code == 200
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
        assert event["data"]["restaurant_name"] == "Twiggy Demo Kitchen"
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
