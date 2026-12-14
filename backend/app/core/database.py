from __future__ import annotations

import logging
import warnings
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Generator

import psycopg
from sqlalchemy import DateTime, Engine, create_engine, event, inspect, text
from sqlalchemy.engine import Dialect
from sqlalchemy.exc import SAWarning
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.types import TypeDecorator

from app.core.config import Settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """Shared SQLAlchemy declarative base for all 16 DevNest tables."""


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetime that also parses legacy Sequelize/Hibernate SQLite strings."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: Any, dialect: Dialect) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            dt = _parse_flexible_datetime(value)
        elif isinstance(value, (int, float)):
            dt = _epoch_to_utc(value)
        else:
            dt = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        if dialect.name == "sqlite":
            return dt.replace(tzinfo=None)
        return dt

    def process_result_value(self, value: Any, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, datetime):
            return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        if isinstance(value, (int, float)):
            return _epoch_to_utc(value)
        if isinstance(value, str):
            return _parse_flexible_datetime(value)
        return None


def _epoch_to_utc(num: float | int) -> datetime:
    sec = float(num)
    if sec > 1e11:
        sec /= 1000.0
    return datetime.fromtimestamp(sec, tz=timezone.utc)


def _parse_flexible_datetime(raw: str) -> datetime:
    cleaned = raw.strip()
    if not cleaned:
        return datetime.now(timezone.utc)
    if cleaned.endswith(" +00:00"):
        cleaned = cleaned[: -len(" +00:00")]
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError:
        try:
            dt = datetime.fromisoformat(cleaned.replace(" ", "T"))
        except ValueError:
            return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


LEGACY_COLUMN_RENAMES: list[tuple[str, str, str]] = [
    ("users", "git_hub_username", "github_username"),
    ("users", "git_hub_token", "github_token"),
    ("repositories", "git_hub_id", "github_id"),
    ("repositories", "open_p_rs_count", "open_prs_count"),
    ("repositories", "c_i_reliability", "ci_reliability"),
    ("repositories", "c_ireliability", "ci_reliability"),
    ("issues", "git_hub_id", "github_id"),
    ("issues", "a_icategory", "ai_category"),
    ("issues", "a_i_category", "ai_category"),
    ("issues", "a_ipriority", "ai_priority"),
    ("issues", "a_i_priority", "ai_priority"),
    ("issues", "a_isummary", "ai_summary"),
    ("issues", "a_i_summary", "ai_summary"),
    ("pull_requests", "git_hub_id", "github_id"),
    ("pull_requests", "c_i_state", "ci_state"),
    ("pull_requests", "c_istate", "ci_state"),
    ("pull_requests", "a_isummary", "ai_summary"),
    ("pull_requests", "a_i_summary", "ai_summary"),
    ("pull_requests", "a_irisk_notes", "ai_risk_notes"),
    ("pull_requests", "a_i_risk_notes", "ai_risk_notes"),
    ("reviews", "git_hub_id", "github_id"),
    ("reviews", "p_rid", "pr_id"),
    ("reviews", "p_r_id", "pr_id"),
]

SQLITE_DATE_COLUMNS: list[tuple[str, str]] = [
    ("users", "created_at"),
    ("organizations", "created_at"),
    ("organization_members", "created_at"),
    ("projects", "created_at"),
    ("repositories", "last_synced_at"),
    ("repositories", "created_at"),
    ("commits", "committed_at"),
    ("commits", "created_at"),
    ("issues", "opened_at"),
    ("issues", "closed_at"),
    ("issues", "created_at"),
    ("issues", "updated_at"),
    ("pull_requests", "opened_at"),
    ("pull_requests", "first_review_at"),
    ("pull_requests", "merged_at"),
    ("pull_requests", "closed_at"),
    ("pull_requests", "created_at"),
    ("reviews", "submitted_at"),
    ("reviews", "created_at"),
    ("github_events", "processed_at"),
    ("github_events", "created_at"),
    ("tasks", "due_at"),
    ("tasks", "created_at"),
    ("tasks", "updated_at"),
    ("inbox_items", "snoozed_until"),
    ("inbox_items", "created_at"),
    ("inbox_items", "updated_at"),
    ("notifications", "read_at"),
    ("notifications", "created_at"),
    ("daily_metrics", "created_at"),
    ("job_runs", "next_retry_at"),
    ("job_runs", "started_at"),
    ("job_runs", "finished_at"),
    ("job_runs", "created_at"),
    ("password_reset_tokens", "expires_at"),
    ("password_reset_tokens", "used_at"),
    ("password_reset_tokens", "created_at"),
]

UNIQUE_INDEX_STATEMENTS: list[str] = [
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique ON users (username)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_slug_unique ON organizations (slug)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_org_user_unique ON organization_members (org_id, user_id)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_repositories_org_github_unique ON repositories (org_id, github_id)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_commits_repo_sha_unique ON commits (repo_id, sha)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_github_events_delivery_id_unique ON github_events (delivery_id)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_password_reset_tokens_hash_unique ON password_reset_tokens (token_hash)",
]


@dataclass
class DatabaseRuntime:
    is_sqlite: bool
    dialect_name: str
    url: str
    engine: Engine
    session_factory: sessionmaker[Session]

    def get_session(self) -> Generator[Session, None, None]:
        db = self.session_factory()
        try:
            yield db
        finally:
            db.close()

    def close(self) -> None:
        self.engine.dispose()


def _normalize_postgres_url(raw_url: str) -> str:
    cleaned = raw_url.strip()
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


def _to_sqlalchemy_sqlite_url(raw_url: str) -> tuple[str, bool]:
    part = raw_url.strip()
    if part.startswith("sqlite:///"):
        path_part = part[len("sqlite:///") :]
        if path_part == ":memory:" or path_part == "":
            return "sqlite:///:memory:", True
        abs_path = Path(path_part).expanduser().resolve()
        abs_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{abs_path}", False

    if part.startswith("sqlite:"):
        part = part[len("sqlite:") :]
        if part.startswith("//"):
            part = part[2:]
    if not part or part == ":memory:":
        return "sqlite:///:memory:", True

    abs_path = Path(part).expanduser().resolve()
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{abs_path}", False


def _can_connect_postgres(sqlalchemy_pg_url: str) -> bool:
    conninfo = sqlalchemy_pg_url.replace("postgresql+psycopg://", "postgresql://", 1)
    try:
        with psycopg.connect(conninfo, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                return True
    except Exception:
        return False


def build_database_runtime(settings: Settings) -> DatabaseRuntime:
    """Resolve PostgreSQL or fallback SQLite engine, reconcile legacy schema, and sync ORM tables."""
    raw_url = (settings.database_url or "").strip()
    is_sqlite = False
    is_memory = False

    if raw_url.startswith("sqlite:") or raw_url == ":memory:":
        sa_url, is_memory = _to_sqlalchemy_sqlite_url(raw_url)
        is_sqlite = True
    else:
        pg_sa_url = _normalize_postgres_url(raw_url)
        logger.info("Checking PostgreSQL database connectivity...")
        if _can_connect_postgres(pg_sa_url):
            sa_url = pg_sa_url
            logger.info("PostgreSQL database connection verified")
        elif settings.allow_sqlite_fallback:
            sa_url, is_memory = _to_sqlalchemy_sqlite_url(settings.sqlite_fallback_path)
            is_sqlite = True
            logger.warning(
                "PostgreSQL unavailable at %s; using local SQLite persistence at %s",
                pg_sa_url,
                settings.sqlite_fallback_path,
            )
        else:
            sa_url = pg_sa_url

    if is_sqlite:
        connect_args: dict[str, Any] = {"check_same_thread": False}
        if is_memory:
            engine = create_engine(
                sa_url,
                connect_args=connect_args,
                poolclass=StaticPool,
                future=True,
            )
        else:
            engine = create_engine(
                sa_url,
                connect_args=connect_args,
                future=True,
            )

        @event.listens_for(engine, "connect")
        def _configure_sqlite_pragmas(dbapi_conn: Any, _conn_record: Any) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.execute("PRAGMA foreign_keys=OFF")
            cursor.close()

        dialect_name = "SQLite"
    else:
        engine = create_engine(
            sa_url,
            connect_args={"connect_timeout": 5},
            pool_size=15,
            max_overflow=10,
            pool_timeout=10,
            pool_pre_ping=True,
            future=True,
        )
        dialect_name = "PostgreSQL"

    # Ensure model metadata is registered before creating/reconciling tables
    import app.models.models  # noqa: F401

    logger.info("Synchronizing database schema (%s)...", dialect_name)
    try:
        if not is_sqlite and _postgres_schema_is_current(engine):
            logger.info("Database schema already up to date (%s)", dialect_name)
        else:
            reconcile_legacy_schema(engine, is_sqlite=is_sqlite)
            with engine.begin() as conn:
                if not is_sqlite:
                    conn.execute(text("SET LOCAL lock_timeout = '3000ms'"))
                    conn.execute(text("SET LOCAL statement_timeout = '15000ms'"))
                Base.metadata.create_all(bind=conn)
            _sync_missing_columns(engine, is_sqlite=is_sqlite)
            ensure_unique_indexes(engine)
            logger.info("Database schema sync complete (%s)", dialect_name)
    except Exception as exc:
        if not is_sqlite:
            logger.warning("Database schema initialization deferred or partial: %s", exc)
        else:
            raise

    factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    return DatabaseRuntime(
        is_sqlite=is_sqlite,
        dialect_name=dialect_name,
        url=sa_url,
        engine=engine,
        session_factory=factory,
    )


def _postgres_schema_is_current(engine: Engine) -> bool:
    """Fast lock-free check verifying whether all tables, unique indexes, and key columns exist."""
    expected_tables = set(Base.metadata.tables.keys())
    expected_indexes = {
        "idx_users_email_unique",
        "idx_users_username_unique",
        "idx_organizations_slug_unique",
        "idx_org_members_org_user_unique",
        "idx_repositories_org_github_unique",
        "idx_commits_repo_sha_unique",
        "idx_github_events_delivery_id_unique",
        "idx_password_reset_tokens_hash_unique",
    }
    try:
        with engine.begin() as conn:
            conn.execute(text("SET LOCAL statement_timeout = '5000ms'"))
            existing_tables = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT tablename FROM pg_tables "
                        "WHERE schemaname = current_schema()"
                    )
                ).fetchall()
            }
            if not expected_tables.issubset(existing_tables):
                return False

            existing_indexes = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT indexname FROM pg_indexes "
                        "WHERE schemaname = current_schema()"
                    )
                ).fetchall()
            }
            if not expected_indexes.issubset(existing_indexes):
                return False

            col_rows = conn.execute(
                text(
                    "SELECT table_name, column_name FROM information_schema.columns "
                    "WHERE table_schema = current_schema() "
                    "AND table_name = ANY(:tables)"
                ),
                {"tables": list(expected_tables)},
            ).fetchall()
            cols_by_table: dict[str, set[str]] = {}
            for tbl, col in col_rows:
                cols_by_table.setdefault(tbl, set()).add(str(col).lower())

            for table_name, table_obj in Base.metadata.tables.items():
                actual_cols = cols_by_table.get(table_name, set())
                for col in table_obj.columns:
                    if col.name.lower() not in actual_cols:
                        return False

            for table, old_col, _new_col in LEGACY_COLUMN_RENAMES:
                if old_col.lower() in cols_by_table.get(table, set()):
                    return False

            return True
    except Exception as exc:
        logger.debug("Fast Postgres schema check fell back to full sync: %s", exc)
        return False


def reconcile_legacy_schema(engine: Engine, is_sqlite: bool) -> None:
    """Rename legacy GORM columns and normalize Sequelize SQLite timestamps prior to ORM sync."""
    with engine.begin() as conn:
        if not is_sqlite:
            conn.execute(text("SET LOCAL lock_timeout = '3000ms'"))
            conn.execute(text("SET LOCAL statement_timeout = '10000ms'"))
        try:
            insp = inspect(conn)
            existing_tables = set(insp.get_table_names())
        except Exception as exc:
            logger.debug("Pre-ORM schema reconciliation skipped: %s", exc)
            return

        if not existing_tables:
            return

        if not is_sqlite:
            _cleanup_legacy_postgres_constraints(conn, existing_tables)

        for table, old_col, new_col in LEGACY_COLUMN_RENAMES:
            if table not in existing_tables:
                continue
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", category=SAWarning)
                    cols = {c["name"].lower() for c in insp.get_columns(table)}
            except Exception:
                continue
            if old_col.lower() not in cols:
                continue
            with conn.begin_nested():
                if new_col.lower() not in cols:
                    conn.execute(text(f"ALTER TABLE {table} RENAME COLUMN {old_col} TO {new_col}"))
                else:
                    conn.execute(
                        text(
                            f"UPDATE {table} SET {new_col} = {old_col} "
                            f"WHERE {new_col} IS NULL OR CAST({new_col} AS TEXT) = ''"
                        )
                    )
                    conn.execute(text(f"ALTER TABLE {table} DROP COLUMN {old_col}"))

        if is_sqlite:
            for table, col in SQLITE_DATE_COLUMNS:
                if table not in existing_tables:
                    continue
                try:
                    with conn.begin_nested():
                        conn.execute(
                            text(
                                f"UPDATE {table} SET {col} = REPLACE({col}, ' +00:00', '') "
                                f"WHERE {col} LIKE '% +00:00'"
                            )
                        )
                        conn.execute(
                            text(
                                f"UPDATE {table} SET {col} = REPLACE(REPLACE({col}, 'T', ' '), 'Z', '') "
                                f"WHERE {col} LIKE '____-__-__T%Z'"
                            )
                        )
                except Exception:
                    pass


def _sync_missing_columns(engine: Engine, is_sqlite: bool) -> None:
    """Add any ORM columns missing from pre-existing legacy tables cleanly."""
    with engine.begin() as conn:
        if not is_sqlite:
            conn.execute(text("SET LOCAL lock_timeout = '3000ms'"))
            conn.execute(text("SET LOCAL statement_timeout = '10000ms'"))
        try:
            insp = inspect(conn)
            existing_tables = set(insp.get_table_names())
        except Exception:
            return

        if not existing_tables:
            return

        for table_name, table_obj in Base.metadata.tables.items():
            if table_name not in existing_tables:
                continue
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", category=SAWarning)
                    existing_cols = {c["name"].lower() for c in insp.get_columns(table_name)}
            except Exception:
                continue

            for col in table_obj.columns:
                if col.name.lower() in existing_cols:
                    continue
                try:
                    col_type_sql = col.type.compile(dialect=engine.dialect)
                except Exception:
                    col_type_sql = "TEXT"

                upper_type = col_type_sql.upper()
                default_clause = ""
                if not col.nullable:
                    if "INT" in upper_type or "FLOAT" in upper_type or "REAL" in upper_type:
                        default_clause = " DEFAULT 0"
                    elif "BOOL" in upper_type:
                        default_clause = " DEFAULT 0" if is_sqlite else " DEFAULT FALSE"
                    elif "CHAR" in upper_type or "TEXT" in upper_type:
                        default_clause = " DEFAULT ''"

                try:
                    with conn.begin_nested():
                        conn.execute(
                            text(
                                f"ALTER TABLE {table_name} ADD COLUMN {col.name} "
                                f"{col_type_sql}{default_clause}"
                            )
                        )
                except Exception as exc:
                    logger.debug(
                        "Skipping add column %s.%s: %s", table_name, col.name, exc
                    )


def ensure_unique_indexes(engine: Engine) -> None:
    """Guarantee critical unique indexes exist on both new and upgraded schemas."""
    is_sqlite = engine.dialect.name == "sqlite"
    with engine.begin() as conn:
        if not is_sqlite:
            conn.execute(text("SET LOCAL lock_timeout = '3000ms'"))
            conn.execute(text("SET LOCAL statement_timeout = '10000ms'"))
        for ddl in UNIQUE_INDEX_STATEMENTS:
            try:
                with conn.begin_nested():
                    conn.execute(text(ddl))
            except Exception as exc:
                logger.debug("Skipping index DDL (%s): %s", ddl, exc)


def _cleanup_legacy_postgres_constraints(conn: Any, existing_tables: set[str]) -> None:
    if "users" in existing_tables:
        try:
            with conn.begin_nested():
                rows = conn.execute(
                    text(
                        "SELECT c.conname FROM pg_constraint c "
                        "JOIN pg_class t ON c.conrelid = t.oid "
                        "JOIN pg_namespace n ON n.oid = t.relnamespace "
                        "WHERE n.nspname = current_schema() AND t.relname = 'users' AND c.contype = 'u'"
                    )
                ).fetchall()
                for (con_name,) in rows:
                    conn.execute(text(f'ALTER TABLE users DROP CONSTRAINT IF EXISTS "{con_name}"'))
        except Exception as exc:
            logger.debug("Skipping legacy users unique constraint cleanup: %s", exc)

    if "repositories" in existing_tables:
        try:
            with conn.begin_nested():
                has_idx = conn.execute(
                    text(
                        "SELECT 1 FROM pg_indexes "
                        "WHERE schemaname = current_schema() "
                        "AND tablename = 'repositories' "
                        "AND indexname = 'idx_repositories_github_id_unique'"
                    )
                ).scalar()
                if has_idx:
                    conn.execute(text("DROP INDEX IF EXISTS idx_repositories_github_id_unique"))
        except Exception as exc:
            logger.debug("Skipping legacy repository index cleanup: %s", exc)
