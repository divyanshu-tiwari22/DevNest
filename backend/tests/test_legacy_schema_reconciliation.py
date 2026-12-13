from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import sessionmaker

from app.core.database import (
    Base,
    _sync_missing_columns,
    ensure_unique_indexes,
    reconcile_legacy_schema,
)
from app.models.models import Commit, Issue, PullRequest, Repository, User


def test_legacy_gorm_sqlite_schema_reconciliation(tmp_path: Path) -> None:
    db_file = tmp_path / "legacy_devpulse.sqlite"
    url = f"sqlite:///{db_file}"
    engine = create_engine(url, connect_args={"check_same_thread": False}, future=True)

    # Create legacy GORM/Sequelize schema with misspelled columns & varied timestamp strings
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email VARCHAR(255) NOT NULL,
                    username VARCHAR(50) NOT NULL,
                    name VARCHAR(120),
                    password_hash VARCHAR(255) NOT NULL,
                    git_hub_username VARCHAR(100),
                    git_hub_token VARCHAR(500),
                    avatar_url VARCHAR(500),
                    created_at TEXT NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE repositories (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    git_hub_id BIGINT NOT NULL,
                    org_id BIGINT NOT NULL,
                    full_name VARCHAR(255) NOT NULL,
                    name VARCHAR(120) NOT NULL,
                    owner VARCHAR(120) NOT NULL,
                    c_i_reliability FLOAT,
                    last_synced_at TEXT,
                    created_at TEXT NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE pull_requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    repo_id BIGINT NOT NULL,
                    git_hub_id BIGINT NOT NULL,
                    number INTEGER NOT NULL,
                    title VARCHAR(300) NOT NULL,
                    state VARCHAR(30) NOT NULL,
                    c_i_state VARCHAR(30),
                    opened_at TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE issues (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    repo_id BIGINT NOT NULL,
                    git_hub_id BIGINT NOT NULL,
                    number INTEGER NOT NULL,
                    title VARCHAR(300) NOT NULL,
                    state VARCHAR(30) NOT NULL,
                    opened_at TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE commits (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    repo_id BIGINT NOT NULL,
                    sha VARCHAR(64) NOT NULL,
                    short_sha VARCHAR(12) NOT NULL,
                    message VARCHAR(500) NOT NULL,
                    committed_at TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
        )

        conn.execute(
            text(
                """
                INSERT INTO users (email, username, name, password_hash, git_hub_username, git_hub_token, created_at)
                VALUES ('legacy@devnest.dev', 'legacyuser', 'Legacy User', '$2b$10$dummyhashdummyhashdummyhashdummyhashdummyhash', 'octocat', '', '2026-11-10T13:55:22Z')
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO repositories (git_hub_id, org_id, full_name, name, owner, c_i_reliability, created_at)
                VALUES (777, 1, 'octocat/Hello-World', 'Hello-World', 'octocat', 98.5, '2026-11-10 13:55:22 +00:00')
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO pull_requests (repo_id, git_hub_id, number, title, state, c_i_state, opened_at, created_at)
                VALUES (1, 888, 5, 'Legacy PR', 'open', 'failure', '2026-11-10 13:55:22.545', '2026-11-10 13:55:22.545')
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO issues (repo_id, git_hub_id, number, title, state, opened_at, created_at, updated_at)
                VALUES (1, 999, 2, 'Legacy Issue', 'open', '2026-11-10 13:55:22', '2026-11-10 13:55:22', '2026-11-10 13:55:22')
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO commits (repo_id, sha, short_sha, message, committed_at, created_at)
                VALUES (1, 'abcdef1234567', 'abcdef1', 'Initial legacy commit', '2026-11-10T13:55:22+00:00', '2026-11-10T13:55:22Z')
                """
            )
        )

    reconcile_legacy_schema(engine, is_sqlite=True)
    Base.metadata.create_all(bind=engine)
    _sync_missing_columns(engine, is_sqlite=True)
    ensure_unique_indexes(engine)

    insp = inspect(engine)
    user_cols = {c["name"] for c in insp.get_columns("users")}
    repo_cols = {c["name"] for c in insp.get_columns("repositories")}
    pr_cols = {c["name"] for c in insp.get_columns("pull_requests")}

    assert "github_username" in user_cols
    assert "git_hub_username" not in user_cols
    assert "ci_reliability" in repo_cols
    assert "c_i_reliability" not in repo_cols
    assert "ci_state" in pr_cols
    assert "c_i_state" not in pr_cols

    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    with SessionLocal() as db:
        user = db.scalars(select(User)).first()
        repo = db.scalars(select(Repository)).first()
        pr = db.scalars(select(PullRequest)).first()
        issue = db.scalars(select(Issue)).first()
        commit = db.scalars(select(Commit)).first()

        assert user is not None and user.github_username == "octocat"
        assert user.created_at.tzinfo == timezone.utc
        assert repo is not None and repo.github_id == 777 and repo.ci_reliability == 98.5
        assert pr is not None and pr.ci_state == "failure" and pr.github_id == 888
        assert issue is not None and issue.github_id == 999
        assert commit is not None and commit.committed_at == datetime(2026, 11, 10, 13, 55, 22, tzinfo=timezone.utc)

    engine.dispose()
