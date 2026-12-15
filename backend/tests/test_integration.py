from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.auth.email_service import PasswordResetEmailPayload
from app.core.config import Settings
from app.core.security import compute_webhook_signature
from app.github.api_client import GitHubHttpResponse
from app.main import create_app


def _build_test_app(
    tmp_path: Path,
    *,
    rate_limit_max: int = 500,
    reset_rate_limit_max: int = 20,
) -> tuple[TestClient, object]:
    db_path = tmp_path / "integration_devnest.sqlite"
    settings = Settings(
        database_url=f"sqlite:///{db_path}",
        allow_sqlite_fallback=True,
        sqlite_fallback_path=str(db_path),
        redis_url="127.0.0.1:63998",
        secret_key="integration-test-jwt-secret-key-at-least-32-chars",
        github_webhook_secret="devnest-webhook-secret-2026",
        worker_enabled=False,
        rate_limit_max=rate_limit_max,
        reset_rate_limit_max=reset_rate_limit_max,
    )
    app = create_app(settings=settings)
    return TestClient(app), app


def _register_user(
    client: TestClient,
    email: str,
    username: str,
    password: str = "StrongPass!123",
    confirm_password: str | None = None,
    github_username: str = "octocat",
) -> dict:
    res = client.post(
        "/auth/register",
        json={
            "email": email,
            "username": username,
            "name": f"User {username}",
            "password": password,
            "confirm_password": password if confirm_password is None else confirm_password,
            "github_username": github_username,
        },
    )
    return {"status": res.status_code, "json": res.json()}


def _mock_github_fetcher(url: str, _token: str) -> GitHubHttpResponse:
    if url.endswith("/repos/acme/platform"):
        return GitHubHttpResponse(
            200,
            json.dumps(
                {
                    "id": 987654,
                    "full_name": "acme/platform",
                    "name": "platform",
                    "owner": {"login": "acme"},
                    "description": "Core platform service",
                    "default_branch": "main",
                    "html_url": "https://github.com/acme/platform",
                    "language": "Python",
                    "stargazers_count": 42,
                }
            ),
        )
    if "/repos/acme/platform/commits" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                [
                    {
                        "sha": "1111111222222233333334444444555555566666",
                        "html_url": "https://github.com/acme/platform/commit/1111111",
                        "commit": {
                            "message": "feat: migrate backend to FastAPI\n\ndetails",
                            "author": {
                                "name": "Dev Engineer",
                                "date": "2026-11-10T10:00:00Z",
                            },
                        },
                        "author": {"login": "devone"},
                        "stats": {"additions": 120, "deletions": 40},
                    }
                ]
            ),
        )
    if "/repos/acme/platform/pulls" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                [
                    {
                        "id": 2001,
                        "number": 14,
                        "title": "Harden webhook signature verification",
                        "body": "Validates exact raw request body bytes.",
                        "state": "open",
                        "draft": False,
                        "changed_files": 6,
                        "additions": 85,
                        "deletions": 12,
                        "head": {"sha": "headsha-fail-14"},
                        "user": {"login": "devone"},
                        "requested_reviewers": [{"login": "reviewer1"}],
                        "created_at": "2026-11-09T09:00:00Z",
                    }
                ]
            ),
        )
    if "/repos/acme/platform/issues" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                [
                    {
                        "id": 3001,
                        "number": 7,
                        "title": "Critical JWT secret rotation issue",
                        "body": "Token validation should reject expired signatures.",
                        "state": "open",
                        "labels": [{"name": "security"}, {"name": "critical"}],
                        "user": {"login": "devone"},
                        "created_at": "2026-11-08T12:00:00Z",
                    },
                    {
                        "id": 3002,
                        "number": 14,
                        "title": "PR item filtered out of issues",
                        "state": "open",
                        "pull_request": {"url": "https://api.github.com/..."},
                        "created_at": "2026-11-09T09:00:00Z",
                    },
                ]
            ),
        )
    if "/repos/acme/platform/actions/runs" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                {
                    "workflow_runs": [
                        {
                            "id": 4001,
                            "head_sha": "headsha-fail-14",
                            "status": "completed",
                            "conclusion": "failure",
                        },
                        {
                            "id": 4002,
                            "head_sha": "other-sha",
                            "status": "completed",
                            "conclusion": "success",
                        },
                    ]
                }
            ),
        )
    if url.endswith("/users/octocat"):
        return GitHubHttpResponse(
            200,
            json.dumps(
                {
                    "login": "octocat",
                    "name": "The Octocat",
                    "avatar_url": "https://github.com/octocat.png",
                    "html_url": "https://github.com/octocat",
                    "bio": "GitHub mascot",
                    "public_repos": 2,
                    "followers": 100,
                    "following": 5,
                }
            ),
        )
    if "/users/octocat/repos" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                [
                    {
                        "id": 987654,
                        "full_name": "acme/platform",
                        "description": "Core platform service",
                        "html_url": "https://github.com/acme/platform",
                        "language": "Python",
                        "archived": False,
                    },
                    {
                        "id": 987655,
                        "full_name": "octocat/forked-sdk",
                        "description": "Forked SDK repo",
                        "html_url": "https://github.com/octocat/forked-sdk",
                        "language": "TypeScript",
                        "fork": True,
                        "archived": False,
                    },
                ]
            ),
        )
    if "/users/octocat/events/public" in url:
        return GitHubHttpResponse(
            200,
            json.dumps(
                [
                    {
                        "type": "PullRequestEvent",
                        "repo": {"name": "upstream/participated-repo"},
                    }
                ]
            ),
        )
    if url.endswith("/repos/upstream/participated-repo"):
        return GitHubHttpResponse(
            200,
            json.dumps(
                {
                    "id": 987656,
                    "full_name": "upstream/participated-repo",
                    "name": "participated-repo",
                    "owner": {"login": "upstream"},
                    "description": "External repo contributed via PR",
                    "default_branch": "main",
                    "html_url": "https://github.com/upstream/participated-repo",
                    "language": "Go",
                    "stargazers_count": 15,
                    "archived": False,
                }
            ),
        )
    if url.endswith("/repos/octocat/forked-sdk"):
        return GitHubHttpResponse(
            200,
            json.dumps(
                {
                    "id": 987655,
                    "full_name": "octocat/forked-sdk",
                    "name": "forked-sdk",
                    "owner": {"login": "octocat"},
                    "description": "Forked SDK repo",
                    "default_branch": "main",
                    "html_url": "https://github.com/octocat/forked-sdk",
                    "language": "TypeScript",
                    "stargazers_count": 3,
                    "archived": False,
                }
            ),
        )
    return GitHubHttpResponse(404, '{"message":"Not Found"}')


def test_health_ready_docs_and_auth_flows(tmp_path: Path) -> None:
    client, _app = _build_test_app(tmp_path)
    with client:
        root_get = client.get("/")
        assert root_get.status_code == 200
        assert root_get.json()["status"] == "ok"
        assert client.head("/").status_code == 200

        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"
        assert h.json()["database"] == "SQLite"
        assert "X-RateLimit-Limit" in h.headers
        assert client.head("/health").status_code == 200

        r = client.get("/ready")
        assert r.status_code == 200
        assert r.json()["status"] == "ready"
        assert client.head("/ready").status_code == 200

        assert client.get("/openapi.json").status_code == 200
        assert client.get("/docs").status_code == 200
        assert client.get("/auth/me").status_code == 401

        # Password mismatch + weak password validations
        mismatch = _register_user(
            client, "a@example.com", "alpha_dev", "StrongPass!123", "OtherPass!123"
        )
        assert mismatch["status"] == 422

        weak = _register_user(client, "a@example.com", "alpha_dev", "weak", "weak")
        assert weak["status"] == 422

        # Successful registration + duplicate checks
        ok = _register_user(client, "alpha@example.com", "alpha_dev")
        assert ok["status"] == 201
        token = ok["json"]["access_token"]
        user_id = ok["json"]["user"]["id"]
        assert token

        dup = _register_user(client, "alpha@example.com", "alpha_two")
        assert dup["status"] == 409

        # Malformed JSON & wrong credentials on login
        bad_json = client.post(
            "/auth/login",
            content="{not-json",
            headers={"Content-Type": "application/json"},
        )
        assert bad_json.status_code == 400

        wrong_pw = client.post(
            "/auth/login",
            json={"username": "alpha_dev", "password": "Wrong!Password9"},
        )
        assert wrong_pw.status_code == 401

        # JSON login & OAuth2 form login both work
        login_json = client.post(
            "/auth/login",
            json={"username": "alpha_dev", "password": "StrongPass!123"},
        )
        assert login_json.status_code == 200

        login_form = client.post(
            "/auth/login",
            data={"username": "alpha@example.com", "password": "StrongPass!123"},
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        assert login_form.status_code == 200

        auth_headers = {"Authorization": f"Bearer {token}"}
        assert client.get("/auth/me", headers=auth_headers).status_code == 200
        assert client.get("/me", headers=auth_headers).status_code == 200
        assert client.get("/users/notanid", headers=auth_headers).status_code == 400

        users_page = client.get("/users", headers=auth_headers)
        assert users_page.status_code == 200
        assert users_page.json()["total"] == 1

        patched = client.patch(
            f"/users/{user_id}",
            json={"name": "Alpha Lead", "github_token": "ghp_test_token"},
            headers=auth_headers,
        )
        assert patched.status_code == 200
        assert patched.json()["name"] == "Alpha Lead"
        assert patched.json()["has_github_token"] is True

        # Demo workspace login
        demo = client.post("/auth/demo")
        assert demo.status_code == 200
        assert demo.json()["user"]["email"] == "demo@devnest.dev"


def test_password_reset_lifecycle_and_rate_limit(tmp_path: Path) -> None:
    client, app = _build_test_app(tmp_path, reset_rate_limit_max=7)
    sent_emails: list[PasswordResetEmailPayload] = []
    app.state.container.email_service.set_email_sender(sent_emails.append)

    with client:
        reg = _register_user(client, "resetme@example.com", "reset_dev")
        assert reg["status"] == 201

        # Non-enumerating 200 for unknown email
        unknown_res = client.post(
            "/auth/forgot-password", json={"email": "nobody@example.com"}
        )
        assert unknown_res.status_code == 200
        assert len(sent_emails) == 0

        # Trigger reset for existing user
        known_res = client.post(
            "/auth/forgot-password", json={"email": "resetme@example.com"}
        )
        assert known_res.status_code == 200
        assert len(sent_emails) == 1
        raw_token = sent_emails[0].reset_url.split("token=")[-1]

        assert client.post("/auth/verify-reset-token", json={"token": "short"}).status_code == 422
        assert (
            client.post("/auth/verify-reset-token", json={"token": "a" * 64}).status_code
            == 400
        )

        valid_check = client.post("/auth/verify-reset-token", json={"token": raw_token})
        assert valid_check.status_code == 200
        assert valid_check.json()["valid"] is True

        reset_res = client.post(
            "/auth/reset-password",
            json={
                "token": raw_token,
                "password": "NewStrong!Pass99",
                "confirm_password": "NewStrong!Pass99",
            },
        )
        assert reset_res.status_code == 200

        # Replay fails cleanly (7th reset-bucket request), 8th request hits 429 rate limit
        replay_res = client.post(
            "/auth/reset-password",
            json={
                "token": raw_token,
                "password": "Another!Pass99",
                "confirm_password": "Another!Pass99",
            },
        )
        assert replay_res.status_code == 400

        rate_limited = client.post(
            "/auth/forgot-password", json={"email": "resetme@example.com"}
        )
        assert rate_limited.status_code == 429

        # Old password rejected, new password succeeds
        assert (
            client.post(
                "/auth/login",
                json={"username": "reset_dev", "password": "StrongPass!123"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/auth/login",
                json={"username": "reset_dev", "password": "NewStrong!Pass99"},
            ).status_code
            == 200
        )


def test_rbac_github_sync_cache_webhooks_and_dlq_worker(tmp_path: Path) -> None:
    client, app = _build_test_app(tmp_path)
    app.state.container.api_client.set_http_fetcher(_mock_github_fetcher)

    with client:
        owner = _register_user(client, "owner@example.com", "owner_dev")
        outsider = _register_user(client, "outsider@example.com", "outsider_dev")
        owner_headers = {"Authorization": f"Bearer {owner['json']['access_token']}"}
        outsider_headers = {
            "Authorization": f"Bearer {outsider['json']['access_token']}"
        }

        orgs = client.get("/organizations", headers=owner_headers)
        assert orgs.status_code == 200
        org_id = orgs.json()[0]["id"]

        # RBAC: outsider blocked from reading or adding members or connecting repos
        assert (
            client.get(f"/organizations/{org_id}/members", headers=outsider_headers).status_code
            == 403
        )
        assert (
            client.post(
                "/repositories",
                json={"org_id": org_id, "full_name": "acme/platform"},
                headers=outsider_headers,
            ).status_code
            == 403
        )

        # Add outsider as member then verify access
        add_member = client.post(
            f"/organizations/{org_id}/members",
            json={"username": "outsider_dev", "role": "member"},
            headers=owner_headers,
        )
        assert add_member.status_code == 201
        assert (
            client.get(f"/organizations/{org_id}/members", headers=outsider_headers).status_code
            == 200
        )
        # Non-owner member cannot add another member
        assert (
            client.post(
                f"/organizations/{org_id}/members",
                json={"username": "demo", "role": "viewer"},
                headers=outsider_headers,
            ).status_code
            == 403
        )

        # Connect and sync mocked GitHub repository
        connect = client.post(
            "/repositories",
            json={"org_id": org_id, "full_name": "https://github.com/acme/platform.git"},
            headers=owner_headers,
        )
        assert connect.status_code == 201
        body = connect.json()
        assert body["source"] == "github_rest"
        assert body["commits_synced"] == 1
        assert body["pulls_synced"] == 1
        assert body["issues_synced"] == 1
        repo_id = body["repository"]["id"]

        # Dashboard MISS -> HIT -> invalidation on task create -> MISS
        d1 = client.get(f"/dashboard?org_id={org_id}", headers=owner_headers)
        assert d1.status_code == 200
        assert d1.headers["x-cache"] == "MISS"
        assert d1.json()["kpis"]["connected_repos"] == 1
        assert d1.json()["progress_stats"]["total_commits"] == 1

        d2 = client.get(f"/dashboard?org_id={org_id}", headers=owner_headers)
        assert d2.status_code == 200
        assert d2.headers["x-cache"] == "HIT"
        assert d2.json()["cache_stats"]["hits"] >= 1

        task_res = client.post(
            "/tasks",
            json={
                "org_id": org_id,
                "title": "Audit webhook replay queue",
                "priority": "high",
            },
            headers=owner_headers,
        )
        assert task_res.status_code == 201

        d3 = client.get(f"/dashboard?org_id={org_id}", headers=owner_headers)
        assert d3.status_code == 200
        assert d3.headers["x-cache"] == "MISS"
        assert d3.json()["kpis"]["open_tasks"] == 1

        # Repo drilldown, AI classification, and analytics
        issues_res = client.get(f"/repositories/{repo_id}/issues", headers=owner_headers)
        assert issues_res.status_code == 200
        assert issues_res.json()["total"] == 1
        issue_id = issues_res.json()["items"][0]["id"]

        ai_res = client.post(f"/ai/classify-issue/{issue_id}", headers=owner_headers)
        assert ai_res.status_code == 200
        assert ai_res.json()["issue"]["ai_category"] == "security"
        assert ai_res.json()["issue"]["ai_priority"] == "critical"

        analytics = client.get(
            f"/analytics/repositories/{repo_id}", headers=owner_headers
        )
        assert analytics.status_code == 200
        assert len(analytics.json()["daily_series"]) == 14
        assert analytics.json()["health_metrics"]["failing_prs"] == 1

        # Priority inbox & GitHub import & status
        inbox_res = client.get("/inbox", headers=owner_headers)
        assert inbox_res.status_code == 200
        assert inbox_res.json()["total"] >= 1
        first_inbox_id = inbox_res.json()["items"][0]["id"]
        assert (
            client.patch(
                f"/inbox/{first_inbox_id}",
                json={"action": "snooze", "snooze_hours": 4},
                headers=owner_headers,
            ).status_code
            == 200
        )

        gh_status = client.get("/github/status", headers=owner_headers)
        assert gh_status.status_code == 200
        assert gh_status.json()["profile"]["login"] == "octocat"

        # PATCH /auth/me alias updates profile + github_username
        me_patch = client.patch(
            "/auth/me",
            json={"name": "Owner Updated", "github_username": "octocat"},
            headers=owner_headers,
        )
        assert me_patch.status_code == 200
        assert me_patch.json()["name"] == "Owner Updated"

        # Direct @username import normalizes handle and imports owned, forked & participated repos
        gh_import = client.post(
            "/repositories/import-github",
            json={"org_id": org_id, "github_username": "@octocat"},
            headers=owner_headers,
        )
        assert gh_import.status_code == 200
        assert gh_import.json()["github_username"] == "octocat"
        assert gh_import.json()["updated_count"] == 1
        assert gh_import.json()["imported_count"] == 2
        imported_names = {r["full_name"] for r in gh_import.json()["imported"]}
        assert "octocat/forked-sdk" in imported_names
        assert "upstream/participated-repo" in imported_names

        # Frontend alias routes work cleanly
        assert (
            client.get(
                f"/repositories/{repo_id}/pull-requests", headers=owner_headers
            ).status_code
            == 200
        )
        assert (
            client.patch(
                f"/repositories/{repo_id}/issues/{issue_id}",
                json={"state": "closed"},
                headers=owner_headers,
            ).status_code
            == 200
        )
        assert client.post("/inbox/recompute", headers=owner_headers).status_code == 200
        sim_res = client.post(
            "/webhooks/github/simulate",
            json={"repo_id": repo_id, "event_type": "workflow_run", "title": "CI pass"},
            headers=owner_headers,
        )
        assert sim_res.status_code == 202
        assert "signature" in sim_res.json()
        assert "message" in sim_res.json()

        # Webhook HMAC-SHA256 + idempotency + worker execution
        wh_payload = json.dumps(
            {
                "action": "opened",
                "repository": {"id": 987654, "full_name": "acme/platform"},
                "pull_request": {
                    "number": 99,
                    "title": "Add FastAPI router coverage",
                    "state": "open",
                },
            }
        ).encode("utf-8")
        wh_sig = compute_webhook_signature(wh_payload, "devnest-webhook-secret-2026")
        wh_headers = {
            "X-GitHub-Event": "pull_request",
            "X-GitHub-Delivery": "deliv-1001",
            "X-Hub-Signature-256": wh_sig,
            "Content-Type": "application/json",
        }

        assert (
            client.post(
                "/webhooks/github",
                content=wh_payload,
                headers={**wh_headers, "X-Hub-Signature-256": "sha256=bad"},
            ).status_code
            == 401
        )

        accepted = client.post("/webhooks/github", content=wh_payload, headers=wh_headers)
        assert accepted.status_code == 202
        job_id = accepted.json()["job_id"]

        dup_wh = client.post("/webhooks/github", content=wh_payload, headers=wh_headers)
        assert dup_wh.status_code == 200
        assert dup_wh.json()["idempotent"] is True

        # Simulate DLQ transition + retry recovery synchronously via worker_service
        fail_job = client.post(
            "/jobs/trigger",
            json={"job_type": "github.reconcile", "repo_id": repo_id, "simulate_fail": True},
            headers=owner_headers,
        )
        assert fail_job.status_code == 202
        dlq_id = fail_job.json()["id"]

        with app.state.container.db_runtime.session_factory() as db:
            # Process webhook job
            wh_job = app.state.container.worker_service.process_job_by_id(db, job_id)
            assert wh_job is not None and wh_job.status == "completed"

            # Exhaust attempts on simulated failing job
            for _ in range(3):
                step = app.state.container.worker_service.process_job_by_id(db, dlq_id)
            assert step is not None and step.status == "dead_letter"

        notifs = client.get("/notifications", headers=owner_headers)
        assert notifs.status_code == 200
        assert notifs.json()["unread_count"] >= 1
        assert (
            client.post("/notifications/read-all", headers=owner_headers).status_code
            == 200
        )

        retried = client.post(f"/jobs/{dlq_id}/retry", headers=owner_headers)
        assert retried.status_code == 200
        assert retried.json()["status"] == "queued"

        with app.state.container.db_runtime.session_factory() as db:
            recovered = app.state.container.worker_service.process_job_by_id(db, dlq_id)
            assert recovered is not None and recovered.status == "completed"
