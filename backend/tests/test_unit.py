from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.cache import HybridCacheStore
from app.core.database import Base
from app.core.exceptions import BadRequestError, UnprocessableEntityError
from app.core.security import (
    compute_webhook_signature,
    create_access_token,
    decode_access_token,
    generate_reset_token_pair,
    hash_password,
    hash_reset_token,
    verify_password,
    verify_webhook_signature,
)
from app.core.validation import (
    parse_positive_id,
    validate_email,
    validate_github_handle,
    validate_strong_password,
    validate_username,
)
from app.github.ai_classifier import IssueAiClassifier
from app.github.repo_parser import deterministic_fallback_id, parse_repo_input
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    Issue,
    Organization,
    PullRequest,
    Repository,
    TaskItem,
    User,
)


def test_bcrypt_password_hashing_and_verification() -> None:
    encoded = hash_password("Sup3r!SecretPass")
    assert encoded.startswith("$2")
    assert verify_password("Sup3r!SecretPass", encoded)
    assert not verify_password("Wrong!Password1", encoded)
    assert not verify_password("", encoded)
    assert not verify_password("Sup3r!SecretPass", "not-bcrypt")


def test_jwt_issue_and_decode() -> None:
    secret = "test-jwt-secret-key-at-least-32-chars"
    token = create_access_token(42, secret, "HS256", 60)
    assert decode_access_token(token, secret, "HS256") == 42
    assert decode_access_token(f"{token}tampered", secret, "HS256") is None
    assert decode_access_token(token, "wrong-secret-key-at-least-32-chars", "HS256") is None
    assert decode_access_token("", secret, "HS256") is None


def test_webhook_hmac_sha256_verification() -> None:
    raw = b'{"action":"opened","pull_request":{"number":7}}'
    secret = "devnest-webhook-secret"
    sig = compute_webhook_signature(raw, secret)
    assert sig.startswith("sha256=")
    assert verify_webhook_signature(raw, sig, secret)
    assert not verify_webhook_signature(raw + b" ", sig, secret)
    assert not verify_webhook_signature(raw, "sha256=deadbeef", secret)
    assert not verify_webhook_signature(raw, "", secret)


def test_reset_token_pair_and_bounds() -> None:
    raw, hashed = generate_reset_token_pair()
    assert len(raw) == 64
    assert len(hashed) == 64
    assert hash_reset_token(raw) == hashed
    assert hash_reset_token("too-short") == ""
    assert hash_reset_token("a" * 257) == ""


@pytest.mark.parametrize(
    ("raw_input", "expected_full"),
    [
        ("tiwari-dev/DevNest", "tiwari-dev/DevNest"),
        ("https://github.com/tiwari-dev/DevNest", "tiwari-dev/DevNest"),
        ("https://github.com/tiwari-dev/DevNest.git", "tiwari-dev/DevNest"),
        ("git@github.com:tiwari-dev/DevNest.git", "tiwari-dev/DevNest"),
    ],
)
def test_parse_repo_input_formats(raw_input: str, expected_full: str) -> None:
    parsed = parse_repo_input(raw_input)
    assert parsed.full_name == expected_full
    assert parsed.html_url == f"https://github.com/{expected_full}"


@pytest.mark.parametrize("bad_input", ["", "   ", "onlyowner", "a/b/c", "bad repo/name"])
def test_parse_repo_input_rejects_invalid(bad_input: str) -> None:
    with pytest.raises(BadRequestError):
        parse_repo_input(bad_input)


def test_deterministic_fallback_id() -> None:
    first = deterministic_fallback_id("1:owner/repo")
    second = deterministic_fallback_id("1:owner/repo")
    other = deterministic_fallback_id("1:owner/other")
    assert first > 0
    assert first == second
    assert first != other


def test_ai_classifier_categories_and_priorities() -> None:
    cat, prio, summary = IssueAiClassifier.classify_issue_data(
        "Critical JWT token auth bypass",
        "Potential production outage due to token validation",
        "security",
    )
    assert cat == "security"
    assert prio == "critical"
    assert "[SECURITY | CRITICAL]" in summary

    cat2, prio2, _ = IssueAiClassifier.classify_issue_data(
        "Slow dashboard query timeout", "High p1 memory bottleneck", "perf"
    )
    assert cat2 == "performance"
    assert prio2 == "high"

    cat3, _, _ = IssueAiClassifier.classify_issue_data("Fix README typo", "minor guide edit", "")
    assert cat3 == "documentation"


def test_validation_rules() -> None:
    assert validate_email("  Dev@Example.COM ") == "dev@example.com"
    assert validate_username("divyanshu_22") == "divyanshu_22"
    assert validate_github_handle("tiwari-dev") == "tiwari-dev"
    assert parse_positive_id("15", "ID") == 15

    with pytest.raises(BadRequestError):
        parse_positive_id("abc", "ID")
    with pytest.raises(BadRequestError):
        parse_positive_id("0", "ID")
    with pytest.raises(UnprocessableEntityError):
        validate_email("not-an-email")
    with pytest.raises(UnprocessableEntityError):
        validate_username("ab")
    with pytest.raises(UnprocessableEntityError):
        validate_strong_password("weakpass")
    with pytest.raises(UnprocessableEntityError):
        validate_strong_password("NoDigit!Pass")


def test_hybrid_cache_memory_fallback_operations() -> None:
    store = HybridCacheStore("127.0.0.1:63999")
    assert store.backend_mode() == "memory-fallback"
    assert store.get("dashboard:1:1") is None

    store.set("dashboard:1:1", '{"ok":true}', ttl_seconds=60)
    assert store.get("dashboard:1:1") == '{"ok":true}'

    removed = store.invalidate_prefix("dashboard:1:")
    assert removed == 1
    assert store.get("dashboard:1:1") is None

    d1 = store.allow_rate_limit("127.0.0.1", limit=2, window_seconds=60)
    d2 = store.allow_rate_limit("127.0.0.1", limit=2, window_seconds=60)
    d3 = store.allow_rate_limit("127.0.0.1", limit=2, window_seconds=60)
    assert d1.allowed and d2.allowed and not d3.allowed

    store.enqueue("devnest:jobs:v1", "101")
    assert store.dequeue("devnest:jobs:v1") == "101"
    assert store.dequeue("devnest:jobs:v1") is None


def test_inbox_scoring_determinism() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with SessionLocal() as db:
        now = datetime.now(timezone.utc)
        user = User(
            email="lead@example.com",
            username="leaddev",
            name="Lead Dev",
            password_hash="x",
        )
        db.add(user)
        db.flush()

        org = Organization(name="Core", slug="core")
        db.add(org)
        db.flush()

        repo = Repository(
            github_id=1001,
            org_id=org.id,
            full_name="core/api",
            name="api",
            owner="core",
            html_url="https://github.com/core/api",
            importance=20,
        )
        db.add(repo)
        db.flush()

        db.add(
            PullRequest(
                repo_id=repo.id,
                github_id=501,
                number=12,
                title="Fix failing worker retry",
                author_login="contrib",
                requested_reviewer="leaddev",
                state="open",
                files_changed=7,
                ci_state="failure",
                opened_at=now - timedelta(hours=12),
            )
        )
        db.add(
            Issue(
                repo_id=repo.id,
                github_id=601,
                number=4,
                title="Critical token leak",
                state="open",
                ai_category="security",
                ai_priority="critical",
                opened_at=now - timedelta(hours=10),
            )
        )
        db.add(
            TaskItem(
                org_id=org.id,
                assignee_id=user.id,
                title="Rotate webhook secret",
                status="todo",
                priority="high",
                due_at=now + timedelta(hours=6),
            )
        )
        db.commit()

        InboxScoringService().recompute_developer_inbox(db, user.id, org.id)

        from sqlalchemy import select
        from app.models.models import InboxItem

        items = list(
            db.scalars(
                select(InboxItem)
                .where(InboxItem.user_id == user.id)
                .order_by(InboxItem.priority_score.desc())
            ).all()
        )
        assert len(items) >= 3
        assert items[0].signal_type == "ci_failure"
        assert items[0].priority_score > items[1].priority_score
        assert "RepoWeight(20)" in (items[0].explanation or "")


def test_commit_stats_enrichment_and_backfill() -> None:
    import json
    from sqlalchemy import select
    from app.core.config import Settings
    from app.github.api_client import GitHubApiClient, GitHubHttpResponse
    from app.github.local_git import LocalGitService
    from app.github.sync_service import GitHubSyncService
    from app.models.models import Commit
    from app.workspace.service import WorkspaceService

    sha = "abcdef1234567890abcdef1234567890abcdef12"

    def _mock_fetcher(url: str, _token: str) -> GitHubHttpResponse:
        if f"/commits/{sha}" in url:
            return GitHubHttpResponse(
                200,
                json.dumps({"sha": sha, "stats": {"additions": 47, "deletions": 19}}),
            )
        return GitHubHttpResponse(404, "{}")

    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    api_client = GitHubApiClient(Settings())
    api_client.set_http_fetcher(_mock_fetcher)
    sync_service = GitHubSyncService(
        api_client=api_client,
        local_git=LocalGitService(),
        ai_classifier=IssueAiClassifier(),
        inbox_scoring=InboxScoringService(),
        workspace_service=WorkspaceService(),
    )

    with SessionLocal() as db:
        org = Organization(name="Org", slug="org")
        db.add(org)
        db.flush()
        repo = Repository(
            github_id=4242,
            org_id=org.id,
            full_name="acme/sample",
            name="sample",
            owner="acme",
        )
        db.add(repo)
        db.flush()

        # Pre-seed an existing commit with 0/0 stats as previously imported from list endpoint
        db.add(
            Commit(
                repo_id=repo.id,
                sha=sha,
                short_sha=sha[:7],
                message="Initial commit",
                additions=0,
                deletions=0,
                committed_at=datetime.now(timezone.utc),
            )
        )
        db.commit()

        # Remote list payload omits `stats`; sync should backfill via /commits/{sha}
        remote_list_item = {
            "sha": sha,
            "html_url": f"https://github.com/acme/sample/commit/{sha}",
            "commit": {
                "message": "Initial commit",
                "author": {"name": "Dev", "date": "2026-11-10T10:00:00Z"},
            },
            "author": {"login": "dev"},
        }
        sync_service._upsert_remote_commits(db, repo, [remote_list_item], "main", token="pat")
        db.commit()

        updated = db.scalar(select(Commit).where(Commit.repo_id == repo.id, Commit.sha == sha))
        assert updated is not None
        assert updated.additions == 47
        assert updated.deletions == 19


def test_cors_origin_parsing_handles_quotes_paths_and_bare_hosts() -> None:
    from app.main import _parse_allowed_origins

    parsed = _parse_allowed_origins(
        ' "https://devnest-ui.onrender.com/#app" , devnest.vercel.app/ , http://localhost:5173 '
    )
    assert parsed == [
        "https://devnest-ui.onrender.com",
        "https://devnest.vercel.app",
        "http://localhost:5173",
    ]
    assert _parse_allowed_origins("*") == ["*"]
