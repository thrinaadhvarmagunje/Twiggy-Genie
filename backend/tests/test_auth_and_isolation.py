def test_register_login_profile_and_isolation(client):
    # Register User A
    r1 = client.post(
        "/api/auth/register",
        json={
            "name": "Alice",
            "email": "alice@test.in",
            "password": "Password@123",
            "city": "Bengaluru",
            "diet": "veg",
            "allergens": ["peanut"],
            "default_budget": 400,
        },
    )
    assert r1.status_code == 201
    token_a = r1.json()["token"]
    h_a = {"Authorization": f"Bearer {token_a}"}

    # Login User A
    rl = client.post("/api/auth/login", json={"email": "alice@test.in", "password": "Password@123"})
    assert rl.status_code == 200

    # Register User B
    r2 = client.post(
        "/api/auth/register",
        json={
            "name": "Bob",
            "email": "bob@test.in",
            "password": "Password@123",
            "city": "Hyderabad",
            "diet": "nonveg",
            "allergens": [],
            "default_budget": 800,
        },
    )
    assert r2.status_code == 201
    token_b = r2.json()["token"]
    h_b = {"Authorization": f"Bearer {token_b}"}

    # Alice adds safe veg dish D0001 (Mysore Masala Dosa from R001)
    add = client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h_a)
    assert add.status_code == 200
    assert add.json()["item_count"] == 1

    # Bob's cart must be completely empty (strict per-user isolation)
    bob_cart = client.get("/api/cart", headers=h_b)
    assert bob_cart.status_code == 200
    assert bob_cart.json()["item_count"] == 0

    # Alice previews & places an order
    prev = client.post("/api/orders/preview", json={}, headers=h_a)
    assert prev.status_code == 200
    conf_id = prev.json()["confirmation_id"]
    placed = client.post("/api/orders/place", json={"confirmation_id": conf_id}, headers=h_a)
    assert placed.status_code == 200
    order_id = placed.json()["order_id"]

    # Bob CANNOT track or cancel Alice's order
    assert client.get(f"/api/orders/{order_id}", headers=h_b).status_code == 403
    assert client.post(f"/api/orders/{order_id}/cancel", json={}, headers=h_b).status_code == 403


def test_eval_token_contract(client):
    resp = client.post(
        "/api/eval/token",
        json={"diet": "jain", "allergens": ["peanuts", "dairy"], "city": "Mumbai", "budget": 600},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["token"]
    assert data["profile"]["diet"] == "jain"
    assert "peanut" in data["profile"]["allergens"]
    assert "dairy" in data["profile"]["allergens"]
    assert data["profile"]["city"] == "Mumbai"

    # Token authenticates /api/profile
    prof = client.get("/api/profile", headers={"Authorization": f"Bearer {data['token']}"})
    assert prof.status_code == 200
    assert prof.json()["diet"] == "jain"
