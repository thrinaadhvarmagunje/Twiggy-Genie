import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import init_db
from .mcp_server import MCP_TOOL_NAMES, build_mcp_asgi_app, mcp
from .realtime import hub
from .routers import agent, auth, cart, groups, orders, partner, payments, push, restaurants
from .seed import seed_database


logger = logging.getLogger("twiggy_genie")
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    try:
        summary = seed_database()
        logger.info("Database ready: %s", summary)
    except Exception as exc:
        logger.warning("Auto-seed warning: %s", exc)

    # Start Redis Pub/Sub listener if REDIS_URL is configured (for WebSocket + Celery fan-out)
    await hub.start_redis_listener()

    # Start official FastMCP Streamable HTTP session manager cleanly
    async with mcp.session_manager.run():
        yield

    await hub.stop()


settings = get_settings()
app = FastAPI(
    title="Twiggy Genie API & MCP Server",
    description=(
        "Swiggy-inspired food ordering Commerce API, Razorpay UPI Payments Gateway, "
        "official Python MCP Server (/mcp), and Genie AI Agent."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?|https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register REST routers
app.include_router(auth.router)
app.include_router(restaurants.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(payments.router)
app.include_router(groups.router)
app.include_router(partner.router)
app.include_router(push.router)
app.include_router(agent.router)


@app.get("/")
def root():
    return {
        "service": "Twiggy Genie API & MCP Server",
        "status": "running",
        "swagger_docs": "/docs",
        "health": "/api/health",
        "restaurants": "/api/restaurants",
        "eval_token": "POST /api/eval/token",
        "mcp_info": "/api/mcp/info",
        "mcp_endpoint": "/mcp",
        "frontend_dev_url": "http://localhost:5173",
    }


@app.get("/api/health")
def health():
    from .push_service import is_web_push_configured

    return {
        "status": "ok",
        "service": "twiggy-genie-backend",
        "mcp_endpoint": "/mcp",
        "websocket_endpoint": "/ws/orders",
        "redis_enabled": hub.redis_enabled,
        "web_push_enabled": is_web_push_configured(),
        "mcp_tools": MCP_TOOL_NAMES,
        "razorpay_mode": "live" if settings.razorpay_live_configured else "sandbox",
        "llm_provider": settings.llm_provider,
    }


@app.get("/api/mcp/info")
def mcp_info():
    return {
        "endpoint": "/mcp",
        "transport": "streamable-http",
        "auth": "Bearer token (obtain via POST /api/eval/token or POST /api/auth/login)",
        "tools": MCP_TOOL_NAMES,
        "example_client_config": {
            "mcpServers": {
                "twiggy-genie": {
                    "url": "http://localhost:8000/mcp",
                    "headers": {"Authorization": "Bearer <YOUR_TOKEN>"},
                }
            }
        },
    }


# Mount official authenticated Streamable HTTP MCP server at /mcp (accepting both /mcp and /mcp/ without 307 redirect!)
mcp_app = build_mcp_asgi_app()


class _McpNoRedirectMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path") == "/mcp":
            scope = dict(scope)
            scope["path"] = "/mcp/"
        await self.app(scope, receive, send)


app.mount("/mcp", mcp_app)
app.add_middleware(_McpNoRedirectMiddleware)

