from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def _build_engine():
    settings = get_settings()
    url = settings.normalized_database_url
    connect_args = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    return create_engine(
        url,
        pool_pre_ping=not url.startswith("sqlite"),
        connect_args=connect_args,
        future=True,
    )


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)


def reset_engine(database_url: str | None = None):
    """Allow tests to rebind engine cleanly."""
    global engine, SessionLocal
    connect_args = {}
    url = database_url or get_settings().normalized_database_url
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://") and "+psycopg" not in url:
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    engine = create_engine(
        url,
        pool_pre_ping=not url.startswith("sqlite"),
        connect_args=connect_args,
        future=True,
    )
    SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)
    return engine


def init_db() -> None:
    from sqlalchemy import text
    from . import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    # Safe additive column migration for existing Postgres / SQLite deployments (e.g. Neon)
    with engine.begin() as conn:
        dialect = engine.dialect.name
        if dialect == "postgresql":
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(24) DEFAULT 'customer'"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(24) DEFAULT ''"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS address_label VARCHAR(24) DEFAULT 'Home'"))
            conn.execute(text("ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(64)"))
            conn.execute(text("ALTER TABLE order_confirmations ADD COLUMN IF NOT EXISTS discount INTEGER DEFAULT 0"))
            conn.execute(text("ALTER TABLE order_confirmations ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32)"))
            conn.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount INTEGER DEFAULT 0"))
            conn.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(32)"))
        else:
            for ddl in (
                "ALTER TABLE users ADD COLUMN role VARCHAR(24) DEFAULT 'customer'",
                "ALTER TABLE users ADD COLUMN phone VARCHAR(24) DEFAULT ''",
                "ALTER TABLE users ADD COLUMN address_label VARCHAR(24) DEFAULT 'Home'",
                "ALTER TABLE restaurants ADD COLUMN owner_user_id VARCHAR(64)",
                "ALTER TABLE order_confirmations ADD COLUMN discount INTEGER DEFAULT 0",
                "ALTER TABLE order_confirmations ADD COLUMN coupon_code VARCHAR(32)",
                "ALTER TABLE orders ADD COLUMN discount INTEGER DEFAULT 0",
                "ALTER TABLE orders ADD COLUMN coupon_code VARCHAR(32)",
            ):
                try:
                    conn.execute(text(ddl))
                except Exception:
                    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
