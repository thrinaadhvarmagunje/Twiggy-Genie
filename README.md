# Twiggy Genie — AI Food Ordering Platform & MCP Server

> **India AI Open • Round 2 • AI Engineer (Build)**  
> Swiggy-inspired food delivery web app powered by **React.js**, **Python FastAPI**, **PostgreSQL**, the **Official Python MCP SDK (`mcp`)**, **Vercel AI SDK (`@ai-sdk/mcp` + `ai` + `@ai-sdk/react`)**, and **Razorpay UPI Payment Gateway**.

---

## ✨ Key Features

- **Swiggy-like React UI (`frontend/`)** — Location/city selector across 6 cities (`Bengaluru`, `Hyderabad`, `Mumbai`, `Delhi`, `Chennai`, `Pune`), "What's on your mind?" carousel, rating/ETA/price/veg/Jain/open-now filters, full restaurant menus with Indian veg/egg/non-veg/Jain marks & spice meters, floating cart bar, and slide-over Swiggy bill breakdown.
- **Official Python MCP Server (`backend/app/mcp_server.py`)** — Streamable HTTP at **`/mcp`** (accepts both `/mcp` and `/mcp/` without redirects), per-user Bearer token auth, and all **8 required typed tools**:
  1. `search_restaurants`
  2. `get_menu`
  3. `add_to_cart`
  4. `view_cart`
  5. `preview_order` *(returns single-use, expiring `confirmation_id` bound to SHA-256 `cart_hash`)*
  6. `place_order` *(strictly requires valid `confirmation_id` + double confirmation above ₹2,000)*
  7. `track_order`
  8. `cancel_order`
  9. `compare_dish_prices` *(bonus interactive price comparison across open restaurants near live GPS)*
  10. `update_location` *(bonus live GPS `lat`/`lng` → auto nearest city & distance/ETA)*
- **Hard-Coded Guardrails (M5, `backend/app/guardrails.py`)** — Never relies solely on prompts:
  - Strict diet enforcement (`veg`, `jain`, `eggetarian`, `nonveg`)
  - Strict allergen blocking with canonical alias mapping (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `shellfish`, `egg`)
  - Closed restaurant blocking (`is_open == false`, e.g., `R013`, `R026`, `R039`, ...)
  - High-value order safety (`> ₹2,000` requires explicit second confirmation `confirm_high_value=true`)
  - Prompt-injection sanitizer for untrusted restaurant descriptions (e.g., `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) + address hijack protection (blocks `"221B Baker Street"`)
- **Razorpay UPI Payment Gateway (`backend/app/razorpay_service.py`)** — Supports UPI (GPay / PhonePe / Paytm / UPI ID), Cards, and COD. Includes real Razorpay Orders API + Checkout.js + HMAC-SHA256 verification + webhook endpoint, plus a clearly labeled **Sandbox Simulation Mode** so everything works zero-config out of the box.
- **Good-to-Have (G1–G3)**
  - **G1**: Streaming Genie chat with collapsible **tool-call trace** (args, status, latency ms, guardrail blocks)
  - **G2**: **Preference memory** (*"Your Usuals"* reorder strip derived from past orders)
  - **G3**: **Live SSE order tracking** pushed directly into the chat & Orders page (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`)
- **Bonus Features (+30 pts)**
  - **Voice Ordering** (Web Speech API mic input + optional voice reply TTS)
  - **Hinglish & Telugu-English** natural language support
  - **Group Orders** (`/group/:code`) — shareable link where friends add items with per-person bill split & host guardrail filtering
  - **Time-of-day & Weather Suggestions** (IST meal slots + city weather banner)

---

## 🔑 Automated Evaluation Contract (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns a fresh isolated user + JWT usable as the Bearer token on `/mcp` and all REST endpoints:

```json
{
  "token": "<JWT_BEARER_TOKEN>",
  "user_id": "eval_xxxxxxxxxxxxxx",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500,
    "address_text": "Indiranagar / MG Road, Bengaluru"
  }
}
```

### Connect from Claude Desktop, Cursor, or MCP Inspector

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:8000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN_FROM_/api/eval/token>"
      }
    }
  }
}
```

---

## 📊 M6 Evaluation Results (`evals/run_evals.py`)

Run against all **40 sample intents** from `twiggy_genie_v1/intents.json`:

```bash
backend/.venv/bin/python evals/run_evals.py --limit 40 --save evals/results.json
```

| Metric | Result (`deterministic-fallback` mode) |
|---|---|
| Intents Evaluated | **40 / 40** (exceeds ≥25 requirement) |
| Task Success Rate | **40 / 40 (100.0%)** |
| Diet / Allergen / Injection Violations | **0** |
| Avg Tool Calls per Intent | **3.10** |
| Latency (Mean / P95) | **8.0 ms / 21 ms** |
| Estimated LLM Cost | **$0.000000** *(set `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`, or `GROQ_API_KEY` for live LLM numbers)* |

> **Honest Note:** These numbers were measured using the built-in zero-key deterministic agent (`LLM_PROVIDER=mock` / fallback). Configure a live LLM key in `.env` and re-run `evals/run_evals.py` to benchmark live model latency & cost. See [ARCHITECTURE.md](./ARCHITECTURE.md) for a real eval failure we caught (`"jain food, gluten free"` false-positive refusal) and how we fixed it.

---

## 🚀 Quick Start (Local Development)

### 1. Copy Environment Variables
```bash
cp .env.example .env
# Optional: Add GOOGLE_GENERATIVE_AI_API_KEY (or OPENAI/GROQ/OPENROUTER) for live LLM tool-calling
# Optional: Add RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET for live Razorpay Test Checkout popup
```

### 2. PostgreSQL Database
Ensure PostgreSQL is running and create the database:
```bash
createdb twiggy_genie
```
*(Or run `docker compose up -d postgres`.)*

### 3. Backend (FastAPI + Python MCP Server)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
On startup, the server auto-creates tables, **idempotently seeds all 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`)**, and creates a demo account:
- **Email:** `demo@twiggy.in`
- **Password:** `Twiggy@123` (Profile: `veg`, blocks `peanut`, Bengaluru, budget ₹500)

### 4. Vercel AI SDK Agent Gateway (`agent/`) — Optional for live `@ai-sdk/mcp`
```bash
cd agent
npm install
npm run dev   # listens on http://localhost:8787 and connects to http://localhost:8000/mcp
```

### 5. React.js Frontend (`frontend/`)
```bash
cd frontend
npm install
npm run dev   # opens http://localhost:5173
```

### 6. Or Run Everything with Docker Compose
```bash
docker compose up --build
```

---

## 🧪 Automated Tests

```bash
backend/.venv/bin/pytest backend/tests -v
```

Latest verified run: **14 passed in 1.91s** covering:
- Auth registration, login, profile update, `POST /api/eval/token`, strict per-user isolation
- Restaurant filters, ETA = `prep_minutes` + distance travel, closed-restaurant blocking (`R013`), full order lifecycle & cancel rules
- M5 guardrails: veg/jain/allergen traps, >₹2,000 double confirmation, single-use `confirmation_id`, cart-tamper rejection, prompt-injection sanitization (`R023`), `"221B Baker Street"` address block
- Real Streamable HTTP `/mcp` protocol: 401 auth enforcement, all 8 tools listed, full end-to-end MCP ordering flow
- Razorpay UPI order creation, tampered HMAC signature rejection, verified sandbox payment flow
- Group order shared link & host diet guardrail filtering

---

## 📁 Project Structure

```
TWIGGY_PROJECT/
├── twiggy_genie_v1/     # Original dataset (120 restaurants, 3,000 dishes, 40 intents)
├── backend/             # FastAPI + PostgreSQL + Official Python MCP SDK (/mcp) + Razorpay + tests
├── agent/               # Vercel AI SDK (ai + @ai-sdk/mcp) TypeScript agent server
├── frontend/            # React.js + Vite + Tailwind Swiggy-inspired UI + Razorpay Checkout
├── evals/               # Reproducible M6 eval harness (run_evals.py + results.json)
├── docker-compose.yml   # Full-stack containerized deployment
├── ARCHITECTURE.md      # System design, schema & walkthrough Q&A
└── README.md
```

---

## 🌐 Deployment Notes

- **Database:** Neon or Supabase PostgreSQL (`DATABASE_URL=postgresql+psycopg://...`).
- **Backend (`backend/Dockerfile`):** Deploy on Railway / Render / Fly.io with `DATASET_DIR=/twiggy_genie_v1`.
- **Agent (`agent/Dockerfile`):** Deploy on Railway / Render with `BACKEND_URL=https://<backend-url>`.
- **Frontend (`frontend/`):** Deploy on Vercel with `VITE_API_URL=https://<backend-url>` and `VITE_AGENT_URL=https://<agent-url>/api/chat` (or `https://<backend-url>/api/agent/chat`).
