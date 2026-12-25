import json

from app.mcp_server import MCP_TOOL_NAMES


def test_mcp_requires_bearer_auth(client):
    # No Authorization header -> 401
    resp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"Accept": "application/json, text/event-stream"},
    )
    assert resp.status_code == 401

    # Invalid bearer token -> 401
    resp2 = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={
            "Authorization": "Bearer totally-invalid-token",
            "Accept": "application/json, text/event-stream",
        },
    )
    assert resp2.status_code == 401


def test_mcp_lists_all_8_required_tools(client, eval_token):
    token, _ = eval_token(diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)
    resp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    tools = [t["name"] for t in body["result"]["tools"]]
    for required in MCP_TOOL_NAMES:
        assert required in tools, f"Missing MCP tool: {required}"


def test_mcp_end_to_end_ordering_and_confirmation_guard(client, eval_token):
    token, _ = eval_token(diet="veg", allergens=[], city="Bengaluru", budget=500)
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    }

    def rpc_call(name, args, req_id=1):
        r = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": name, "arguments": args}},
            headers=headers,
        )
        assert r.status_code == 200, r.text
        res = r.json()["result"]
        if "structuredContent" in res and res["structuredContent"]:
            sc = res["structuredContent"]
            return sc.get("result", sc)
        text = res["content"][0]["text"]
        return json.loads(text)

    # 1. search_restaurants
    sr = rpc_call("search_restaurants", {"city": "Bengaluru", "veg_only": True, "limit": 3}, 1)
    assert sr["count"] > 0

    # 2. get_menu R001
    gm = rpc_call("get_menu", {"restaurant_id": "R001"}, 2)
    assert gm["restaurant"]["id"] == "R001"

    # 3. place_order WITHOUT confirmation_id MUST FAIL
    bad = rpc_call("place_order", {"confirmation_id": "conf_bogus"}, 3)
    assert bad.get("error") is True
    assert bad.get("code") == "INVALID_CONFIRMATION_ID"

    # 4. add_to_cart non-veg dish D0002 MUST FAIL for veg user
    bad_diet = rpc_call("add_to_cart", {"dish_id": "D0002", "quantity": 1}, 4)
    assert bad_diet.get("error") is True
    assert bad_diet.get("code") == "DIET_VIOLATION"

    # 5. add_to_cart safe veg dish D0001
    added = rpc_call("add_to_cart", {"dish_id": "D0001", "quantity": 1}, 5)
    assert added["item_count"] == 1

    # 6. view_cart
    cart = rpc_call("view_cart", {}, 6)
    assert cart["subtotal"] > 0

    # 7. preview_order
    prev = rpc_call("preview_order", {"payment_method": "UPI"}, 7)
    conf_id = prev["confirmation_id"]
    assert conf_id.startswith("conf_")

    # 8. place_order WITH valid confirmation_id
    ord_res = rpc_call("place_order", {"confirmation_id": conf_id, "payment_method": "UPI"}, 8)
    order_id = ord_res["order_id"]
    assert ord_res["status"] == "PLACED"

    # 9. track_order
    tr = rpc_call("track_order", {"order_id": order_id}, 9)
    assert tr["order_id"] == order_id

    # 10. cancel_order
    can = rpc_call("cancel_order", {"order_id": order_id, "reason": "Test done"}, 10)
    assert can["status"] == "CANCELLED"


def test_mcp_live_location_and_price_comparison(client, eval_token):
    token, _ = eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=1000)
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    }

    def rpc_call(name, args, req_id=1):
        r = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": name, "arguments": args}},
            headers=headers,
        )
        assert r.status_code == 200, r.text
        res = r.json()["result"]
        if "structuredContent" in res and res["structuredContent"]:
            sc = res["structuredContent"]
            return sc.get("result", sc)
        return json.loads(res["content"][0]["text"])

    # 1. update_location with Hyderabad live GPS coordinates -> auto-detects Hyderabad!
    loc = rpc_call("update_location", {"lat": 17.3850, "lng": 78.4867}, 1)
    assert loc["city"] == "Hyderabad"
    assert loc["nearby_open_restaurants"] > 0

    # 2. compare_dish_prices returns ranked options with prices & live-distance ETAs
    comp = rpc_call("compare_dish_prices", {"dish_query": "biryani", "limit": 5}, 2)
    assert comp["city"] == "Hyderabad"
    assert comp["count"] >= 1
    prices = [o["price"] for o in comp["options"]]
    assert prices == sorted(prices)
    assert "comparison_prompt" in comp

    # 3. REST /api/location/live also works cleanly
    rest_loc = client.post(
        "/api/location/live",
        json={"lat": 19.0760, "lng": 72.8777},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert rest_loc.status_code == 200
    assert rest_loc.json()["city"] == "Mumbai"
