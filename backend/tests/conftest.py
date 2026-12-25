import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Use isolated temp SQLite DB during pytest so dev Postgres isn't polluted
TEST_DB = BACKEND_DIR / ".pytest_twiggy.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB}"
os.environ["DISABLE_SIMULATOR"] = "true"
os.environ["LLM_PROVIDER"] = "mock"
os.environ["DATASET_DIR"] = str(ROOT_DIR / "twiggy_genie_v1")

from app.config import get_settings  # noqa: E402
from app.database import init_db, reset_engine  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    get_settings.cache_clear()
    if TEST_DB.exists():
        TEST_DB.unlink()
    reset_engine(f"sqlite:///{TEST_DB}")
    init_db()
    seed_database()
    yield
    if TEST_DB.exists():
        TEST_DB.unlink()


@pytest.fixture(scope="session")
def client(setup_test_db):
    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def eval_token(client):
    def _make(diet="veg", allergens=None, city="Bengaluru", budget=500):
        resp = client.post(
            "/api/eval/token",
            json={
                "diet": diet,
                "allergens": allergens or [],
                "city": city,
                "budget": budget,
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert "token" in data
        return data["token"], data["user_id"]

    return _make
