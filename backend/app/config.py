from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]
DATASET_DIR = ROOT_DIR / "twiggy_genie_v1"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://vaishnavi@localhost:5432/twiggy_genie"
    jwt_secret: str = "twiggy-genie-dev-secret-change-in-production-64bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440

    confirmation_ttl_seconds: int = 300
    high_value_threshold_inr: int = 2000

    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    # LLM settings for Python Genie Agent (used by /api/agent/chat and evals)
    llm_provider: str = "gemini"  # gemini | openai | groq | openrouter | mock
    llm_model: str = "gemini-2.5-flash"
    google_generative_ai_api_key: str = ""
    gemini_api_key: str = ""
    openai_api_key: str = ""
    groq_api_key: str = ""
    openrouter_api_key: str = ""

    # Optional admin key to lock down /api/partner/* in production (open for demo if empty)
    partner_admin_key: str = ""

    @property
    def effective_gemini_api_key(self) -> str:
        return (self.google_generative_ai_api_key or self.gemini_api_key).strip()

    # Razorpay UPI Gateway
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    # Redis & Celery (for distributed WebSocket pub/sub & background order lifecycle tasks)
    redis_url: str = ""

    # Web Push Notifications (VAPID keys — generate once via pywebpush / scripts)
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@twiggy.in"

    # Order lifecycle simulator (used for unowned dataset restaurants R001–R120 per M2 brief)
    simulator_step_seconds: float = 25.0
    disable_simulator: bool = False

    # Dataset path
    dataset_dir: str = str(DATASET_DIR)

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def normalized_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            url = "postgresql+psycopg://" + url[len("postgres://") :]
        elif url.startswith("postgresql://") and "+psycopg" not in url and "+asyncpg" not in url:
            url = "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def razorpay_live_configured(self) -> bool:
        return bool(self.razorpay_key_id.strip() and self.razorpay_key_secret.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
