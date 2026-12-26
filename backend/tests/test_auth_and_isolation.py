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


def test_permanent_mcp_token_and_auto_language_detection(client, eval_token):
    from app.agent_py import detect_language
    from app.security import decode_access_token

    token, _ = eval_token(diet="veg", allergens=[], city="Hyderabad", budget=500)
    res = client.post("/api/auth/mcp-token", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    body = res.json()
    assert body["expires_in"] == "never"
    pat = body["token"]

    claims = decode_access_token(pat)
    assert claims["typ"] == "mcp_pat"
    assert "exp" not in claims
    token_id = body["token_id"]

    # Works seamlessly on /api/profile & /mcp
    prof = client.get("/api/profile", headers={"Authorization": f"Bearer {pat}"})
    assert prof.status_code == 200
    mcp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"Authorization": f"Bearer {pat}", "Accept": "application/json, text/event-stream"},
    )
    assert mcp.status_code == 200

    # List active tokens & revoke -> must immediately return 401 on BOTH REST & /mcp!
    listed = client.get("/api/auth/mcp-tokens", headers={"Authorization": f"Bearer {token}"})
    assert listed.status_code == 200
    assert any(t["id"] == token_id and not t["revoked"] for t in listed.json()["tokens"])

    rev = client.delete(f"/api/auth/mcp-tokens/{token_id}", headers={"Authorization": f"Bearer {token}"})
    assert rev.status_code == 200
    assert rev.json()["revoked"] is True

    assert client.get("/api/profile", headers={"Authorization": f"Bearer {pat}"}).status_code == 401
    assert (
        client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
            headers={"Authorization": f"Bearer {pat}", "Accept": "application/json, text/event-stream"},
        ).status_code
        == 401
    )

    # Mixed-language detection
    assert detect_language("order spicy biryani under 300") == "english"
    assert detect_language("yaar kuch teekha veg order karo 300 ke andar") == "hinglish"
    assert detect_language("naku rendu masala dosa order cheyi") == "tenglish"
    assert detect_language("నాకు బిర్యానీ కావాలి") == "telugu"
    assert detect_language("मुझे पनीर बिरयानी चाहिए") == "hindi"
