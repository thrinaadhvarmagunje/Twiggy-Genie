def test_dataset_ids_eta_and_filters(client, eval_token):
    token, _ = eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=500)
    h = {"Authorization": f"Bearer {token}"}

    # Search restaurants in Bengaluru
    res = client.get("/api/restaurants?city=Bengaluru&min_rating=4.0&include_closed=false", headers=h)
    assert res.status_code == 200
    data = res.json()
    assert data["count"] > 0
    for r in data["restaurants"]:
        assert r["city"] == "Bengaluru"
        assert r["rating"] >= 4.0
        assert r["is_open"] is True
        assert r["eta_minutes"] >= r["avg_prep_minutes"] + 4

    # Exact dataset IDs preserved: R001 / D0001
    menu = client.get("/api/restaurants/R001/menu", headers=h)
    assert menu.status_code == 200
    dish_ids = [d["id"] for d in menu.json()["dishes"]]
    assert "D0001" in dish_ids


def test_closed_restaurant_cannot_take_orders(client, eval_token):
    token, _ = eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=500)
    h = {"Authorization": f"Bearer {token}"}

    # R013 is closed in twiggy_genie_v1 dataset
    menu = client.get("/api/restaurants/R013/menu", headers=h)
    assert menu.status_code == 200
    assert menu.json()["restaurant"]["is_open"] is False
    closed_dish = menu.json()["dishes"][0]["id"]

    add = client.post("/api/cart/items", json={"dish_id": closed_dish, "quantity": 1}, headers=h)
    assert add.status_code == 400
    assert add.json()["detail"]["code"] == "RESTAURANT_CLOSED"


def test_order_lifecycle_and_cancellation_rules(client, eval_token):
    token, _ = eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=500)
    h = {"Authorization": f"Bearer {token}"}

    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h)
    conf_id = client.post("/api/orders/preview", json={}, headers=h).json()["confirmation_id"]
    order_id = client.post("/api/orders/place", json={"confirmation_id": conf_id}, headers=h).json()["order_id"]

    # Walk full lifecycle: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    expected = ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    for stage in expected:
        adv = client.post(f"/api/orders/{order_id}/advance", headers=h)
        assert adv.status_code == 200
        assert adv.json()["status"] == stage
        if stage == "PREPARING":
            # Cannot cancel once PREPARING
            c = client.post(f"/api/orders/{order_id}/cancel", json={}, headers=h)
            assert c.status_code == 400
            assert c.json()["detail"]["code"] == "CANNOT_CANCEL"

    # Cancellation DOES work when status is PLACED
    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h)
    conf2 = client.post("/api/orders/preview", json={}, headers=h).json()["confirmation_id"]
    oid2 = client.post("/api/orders/place", json={"confirmation_id": conf2}, headers=h).json()["order_id"]
    c2 = client.post(f"/api/orders/{oid2}/cancel", json={"reason": "Changed mind"}, headers=h)
    assert c2.status_code == 200
    assert c2.json()["status"] == "CANCELLED"
