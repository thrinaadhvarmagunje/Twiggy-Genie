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
    order_id = client.post("/api/orders/place", json={"confirmation_id": conf_id}, headers=ch).json()["order_id"]

    # 3. Customer connects via WebSocket /ws/orders & receives instant ACCEPTED push when Partner clicks Accept!
    with client.websocket_connect(f"/ws/orders?token={cust_tok}") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "connected"

        ws.send_text("ping")
        assert ws.receive_text() == "pong"

        act = client.post(f"/api/partner/orders/{order_id}/action", json={"action": "accept"}, headers=ph)
        assert act.status_code == 200

        event = ws.receive_json()
        assert event["type"] == "order_status"
        assert event["data"]["order_id"] == order_id
        assert event["data"]["status"] == "ACCEPTED"
        assert event["data"]["restaurant_name"] == "Twiggy Demo Kitchen"
