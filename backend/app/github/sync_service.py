from __future__ import annotations

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.cache import HybridCacheStore
from app.core.exceptions import (
    BadRequestError,
    NotFoundError,
    UnprocessableEntityError,
)
from app.github.ai_classifier import IssueAiClassifier
from app.github.api_client import GitHubApiClient, normalize_github_username
from app.github.local_git import LocalGitService
from app.github.repo_parser import deterministic_fallback_id, parse_repo_input
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    Commit,
    DailyMetric,
    InboxItem,
    Issue,
    JobRun,
    Notification,
    OrganizationMember,
    Project,
    PullRequest,
    Repository,
    Review,
    User,
)
from app.schemas.dtos import (
    CommitResponse,
    CommitsPageResponse,
    ConnectRepoResponse,
    GitHubImportRequest,
    GitHubProfileDto,
    ImportErrorDto,
    ImportGitHubResponse,
    IssueCreateRequest,
    IssueResponse,
    IssuesPageResponse,
    IssueUpdateRequest,
    JobRunResponse,
    PullRequestResponse,
    PullRequestsResponse,
    RepositoryConnectRequest,
    RepositoryResponse,
)
from app.workspace.service import WorkspaceService, invalidate_org_dashboard_caches

logger = logging.getLogger(__name__)


def parse_gh_timestamp(raw: str | None) -> datetime | None:
    """Parse an ISO-8601 GitHub timestamp into timezone-aware UTC datetime."""
    if not raw or not str(raw).strip():
        return None
    cleaned = str(raw).strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _compute_ci_reliability(runs: list[dict]) -> float:
    if not runs:
        return 100.0
    considered = 0
    passed = 0
    for run in runs:
        conclusion = str(run.get("conclusion") or "").lower()
        status = str(run.get("status") or "").lower()
        if not conclusion and status != "completed":
            continue
        considered += 1
        if conclusion in {"success", "neutral", "skipped"}:
            passed += 1
    if considered == 0:
        return 100.0
    return round((passed / considered) * 100.0, 1)


def _infer_pr_ci_state(
    pr_item: dict, runs: list[dict], repo_ci_reliability: float
) -> str:
    head = pr_item.get("head")
    head_sha = str(head.get("sha") or "") if isinstance(head, dict) else ""
    if head_sha and runs:
        for run in runs:
            if str(run.get("head_sha") or "") == head_sha:
                conclusion = str(run.get("conclusion") or "").lower()
                if conclusion in {"failure", "timed_out", "cancelled", "action_required"}:
                    return "failure"
                if conclusion in {"success", "neutral", "skipped"}:
                    return "success"
                return "pending"
    if repo_ci_reliability < 80.0 and str(pr_item.get("state") or "") == "open":
        return "pending"
    return "success"


class GitHubSyncService:
    """Orchestrates live GitHub REST API sync, local `.git` fallback, and repo CRUD."""

    def __init__(
        self,
        api_client: GitHubApiClient,
        local_git: LocalGitService,
        ai_classifier: IssueAiClassifier,
        inbox_scoring: InboxScoringService,
        workspace_service: WorkspaceService,
        cache: HybridCacheStore | None = None,
    ) -> None:
        self._api = api_client
        self._local_git = local_git
        self._ai = ai_classifier
        self._inbox_scoring = inbox_scoring
        self._workspace = workspace_service
        self._cache = cache

    def list_repositories(
        self, db: Session, org_id: int | None, current_user_id: int
    ) -> list[RepositoryResponse]:
        if org_id is not None:
            self._workspace.require_membership_forbidden(db, org_id, current_user_id)
            repos = list(
                db.scalars(
                    select(Repository)
                    .where(Repository.org_id == org_id)
                    .order_by(Repository.id.desc())
                ).all()
            )
        else:
            org_ids = list(
                db.scalars(
                    select(OrganizationMember.org_id).where(
                        OrganizationMember.user_id == current_user_id
                    )
                ).all()
            )
            if not org_ids:
                return []
            repos = list(
                db.scalars(
                    select(Repository)
                    .where(Repository.org_id.in_(org_ids))
                    .order_by(Repository.id.desc())
                ).all()
            )
        return [RepositoryResponse.model_validate(r) for r in repos]

    def get_repository_for_user(
        self, db: Session, repo_id: int, current_user_id: int
    ) -> Repository:
        repo = db.get(Repository, repo_id)
        if repo is None:
            raise NotFoundError("Repository not found")
        self._workspace.require_membership_forbidden(db, repo.org_id, current_user_id)
        return repo

    def connect_and_sync_repository(
        self, db: Session, user: User, req: RepositoryConnectRequest
    ) -> ConnectRepoResponse:
        parsed = parse_repo_input(req.full_name)
        self._workspace.require_membership_forbidden(db, req.org_id, user.id)
        effective_token = (
            (req.github_token or "").strip()
            or (user.github_token or "").strip()
            or self._api.resolve_token(None)
        )
        return self._sync_repository_into_org(
            db=db,
            user_id=user.id,
            org_id=req.org_id,
            full_name=parsed.full_name,
            owner=parsed.owner,
            name=parsed.name,
            html_url=parsed.html_url,
            fallback_description=(req.description or "").strip(),
            fallback_language=(req.language or "").strip(),
            importance=req.importance if req.importance and req.importance > 0 else 18,
            token=effective_token,
            existing_repo=None,
        )

    def sync_repository_by_id(
        self, db: Session, repo_id: int, user: User
    ) -> ConnectRepoResponse:
        repo = self.get_repository_for_user(db, repo_id, user.id)
        effective_token = (user.github_token or "").strip() or self._api.resolve_token(None)
        parsed = parse_repo_input(repo.full_name)
        return self._sync_repository_into_org(
            db=db,
            user_id=user.id,
            org_id=repo.org_id,
            full_name=parsed.full_name,
            owner=parsed.owner,
            name=parsed.name,
            html_url=parsed.html_url,
            fallback_description=repo.description or "",
            fallback_language=repo.language or "",
            importance=repo.importance if repo.importance and repo.importance > 0 else 18,
            token=effective_token,
            existing_repo=repo,
        )

    def sync_repository_system(self, db: Session, repo_id: int) -> None:
        """Internal worker entrypoint syncing a repository without user request context."""
        repo = db.get(Repository, repo_id)
        if repo is None:
            raise NotFoundError(f"Repository {repo_id} not found")
        member = db.scalars(
            select(OrganizationMember)
            .where(OrganizationMember.org_id == repo.org_id)
            .order_by(OrganizationMember.id.asc())
        ).first()
        user_id = member.user_id if member else 1
        token = self._api.resolve_token(None)
        if member is not None:
            u = db.get(User, member.user_id)
            if u and u.github_token:
                token = u.github_token
        parsed = parse_repo_input(repo.full_name)
        self._sync_repository_into_org(
            db=db,
            user_id=user_id,
            org_id=repo.org_id,
            full_name=parsed.full_name,
            owner=parsed.owner,
            name=parsed.name,
            html_url=parsed.html_url,
            fallback_description=repo.description or "",
            fallback_language=repo.language or "",
            importance=repo.importance if repo.importance and repo.importance > 0 else 18,
            token=token,
            existing_repo=repo,
            create_job_record=False,
        )

    def _sync_repository_into_org(
        self,
        db: Session,
        user_id: int,
        org_id: int,
        full_name: str,
        owner: str,
        name: str,
        html_url: str,
        fallback_description: str,
        fallback_language: str,
        importance: int,
        token: str,
        existing_repo: Repository | None = None,
        create_job_record: bool = True,
    ) -> ConnectRepoResponse:
        started_at = datetime.now(timezone.utc)

        with ThreadPoolExecutor(max_workers=5) as executor:
            f_repo = executor.submit(self._api.fetch_repo, full_name, token)
            f_commits = executor.submit(self._api.fetch_commits, full_name, 100, token)
            f_pulls = executor.submit(self._api.fetch_pulls, full_name, 30, token)
            f_issues = executor.submit(self._api.fetch_issues, full_name, 50, token)
            f_runs = executor.submit(
                self._api.fetch_workflow_runs, full_name, 25, token
            )

            remote_repo = f_repo.result()
            remote_commits = f_commits.result()
            remote_pulls = f_pulls.result()
            remote_issues = f_issues.result()
            remote_runs = f_runs.result()

        local_origin = self._local_git.get_local_origin_repo_info()
        source = "metadata_only"
        local_commits = []

        if remote_repo is not None and remote_repo.get("id"):
            source = "github_rest"
        elif (
            local_origin is not None
            and local_origin.full_name.lower() == full_name.lower()
        ):
            source = "local_git"
            local_commits = self._local_git.read_local_git_commits(80)
        elif remote_commits or remote_pulls or remote_issues:
            source = "github_rest"

        github_id = (
            int(remote_repo["id"])
            if remote_repo and remote_repo.get("id")
            else (
                existing_repo.github_id
                if existing_repo is not None
                else deterministic_fallback_id(f"{org_id}:{full_name.lower()}")
            )
        )

        repo = existing_repo
        if repo is None:
            repo = db.scalars(
                select(Repository).where(
                    Repository.org_id == org_id,
                    (Repository.github_id == github_id)
                    | (func.lower(Repository.full_name) == full_name.lower()),
                )
            ).first()

        default_project = db.scalars(
            select(Project)
            .where(Project.org_id == org_id)
            .order_by(Project.id.asc())
        ).first()

        default_branch = "main"
        description = fallback_description
        language = fallback_language
        stars = repo.stars if repo and repo.stars else 0

        if remote_repo is not None:
            default_branch = str(remote_repo.get("default_branch") or "main")[:80]
            if remote_repo.get("description") is not None:
                description = str(remote_repo.get("description") or "")[:500]
            if remote_repo.get("language"):
                language = str(remote_repo.get("language") or "")[:60]
            stars = int(remote_repo.get("stargazers_count") or 0)
            html_url = str(remote_repo.get("html_url") or html_url)[:500]
        elif source == "local_git" and local_origin is not None:
            default_branch = local_origin.default_branch[:80]
            if not language:
                language = self._local_git.detect_local_language()

        ci_reliability = (
            _compute_ci_reliability(remote_runs)
            if remote_runs
            else (repo.ci_reliability if repo and repo.ci_reliability is not None else 100.0)
        )
        now = datetime.now(timezone.utc)

        if repo is None:
            repo = Repository(
                github_id=github_id,
                org_id=org_id,
                project_id=default_project.id if default_project else None,
                full_name=full_name,
                name=name,
                owner=owner,
                description=description,
                default_branch=default_branch,
                html_url=html_url,
                language=language,
                stars=stars,
                ci_reliability=ci_reliability,
                importance=importance,
                last_synced_at=now,
            )
            db.add(repo)
            db.flush()
        else:
            repo.github_id = github_id
            repo.full_name = full_name
            repo.name = name
            repo.owner = owner
            if description:
                repo.description = description
            repo.default_branch = default_branch or "main"
            repo.html_url = html_url or repo.html_url
            if language:
                repo.language = language
            repo.stars = stars
            repo.ci_reliability = ci_reliability
            repo.importance = importance
            repo.last_synced_at = now
            db.flush()

        commits_synced = 0
        pulls_synced = 0
        issues_synced = 0

        if source == "github_rest":
            local_stats_by_sha: dict[str, tuple[int, int]] = {}
            if (
                local_origin is not None
                and local_origin.full_name.lower() == full_name.lower()
            ):
                for lc in self._local_git.read_local_git_commits(100):
                    local_stats_by_sha[lc.sha] = (lc.additions, lc.deletions)

            commits_synced = self._upsert_remote_commits(
                db,
                repo,
                remote_commits,
                default_branch,
                token=token,
                local_stats_by_sha=local_stats_by_sha,
            )
            pulls_synced = self._upsert_remote_pulls(
                db, repo, remote_pulls, remote_runs, ci_reliability
            )
            issues_synced = self._upsert_remote_issues(db, repo, remote_issues)
        elif source == "local_git":
            commits_synced = self._upsert_local_commits(
                db, repo, local_commits, default_branch
            )

        open_issues = int(
            db.scalar(
                select(func.count())
                .select_from(Issue)
                .where(Issue.repo_id == repo.id, Issue.state == "open")
            )
            or 0
        )
        open_prs = int(
            db.scalar(
                select(func.count())
                .select_from(PullRequest)
                .where(PullRequest.repo_id == repo.id, PullRequest.state == "open")
            )
            or 0
        )
        repo.open_issues_count = open_issues
        repo.open_prs_count = open_prs

        self.rebuild_repo_daily_metrics(db, repo)

        sync_job = JobRun(
            job_type="github.sync_repo",
            payload=json.dumps(
                {
                    "repo_id": repo.id,
                    "full_name": repo.full_name,
                    "source": source,
                }
            ),
            status="completed",
            attempts=1,
            max_attempts=3,
            started_at=started_at,
            finished_at=datetime.now(timezone.utc),
        )
        if create_job_record:
            db.add(sync_job)
            self._emit_sync_notifications(
                db=db,
                user_id=user_id,
                repo=repo,
                commits_synced=commits_synced,
                pulls_synced=pulls_synced,
                issues_synced=issues_synced,
            )

        db.commit()
        db.refresh(repo)
        if create_job_record:
            db.refresh(sync_job)
        else:
            sync_job.id = 0
            sync_job.created_at = started_at

        self._inbox_scoring.recompute_developer_inbox(db, user_id, org_id)
        invalidate_org_dashboard_caches(db, self._cache, org_id)

        return ConnectRepoResponse(
            repository=RepositoryResponse.model_validate(repo),
            sync_job=JobRunResponse.model_validate(sync_job),
            source=source,
            commits_synced=commits_synced,
            pulls_synced=pulls_synced,
            issues_synced=issues_synced,
        )

    def _emit_notification_unique(
        self,
        db: Session,
        user_id: int,
        title: str,
        message: str,
        notif_type: str,
        link: str,
        dedupe_title: bool = False,
    ) -> None:
        if dedupe_title:
            exists = db.scalars(
                select(Notification.id)
                .where(
                    Notification.user_id == user_id,
                    Notification.title == title[:255],
                )
                .limit(1)
            ).first()
            if exists is not None:
                return
        db.add(
            Notification(
                user_id=user_id,
                title=title[:255],
                message=message[:500],
                type=notif_type[:50],
                link=(link or "")[:500],
            )
        )

    def _emit_sync_notifications(
        self,
        db: Session,
        user_id: int,
        repo: Repository,
        commits_synced: int,
        pulls_synced: int,
        issues_synced: int,
    ) -> None:
        if commits_synced > 0:
            self._emit_notification_unique(
                db=db,
                user_id=user_id,
                title=f"{commits_synced} new commit(s) synced on {repo.full_name}",
                message=f"Branch {repo.default_branch or 'main'} updated in {repo.full_name}.",
                notif_type="commit",
                link=repo.html_url or "",
            )

        if pulls_synced > 0:
            recent_prs = list(
                db.scalars(
                    select(PullRequest)
                    .where(PullRequest.repo_id == repo.id)
                    .order_by(PullRequest.opened_at.desc(), PullRequest.id.desc())
                    .limit(4)
                ).all()
            )
            for pr in recent_prs:
                ci_failed = (pr.ci_state or "").lower() == "failure"
                pr_label = f"PR #{pr.number} ({(pr.state or 'open').upper()}): {pr.title}"
                if ci_failed:
                    pr_label = f"CI failing on PR #{pr.number} in {repo.full_name}: {pr.title}"
                self._emit_notification_unique(
                    db=db,
                    user_id=user_id,
                    title=pr_label,
                    message=(
                        f"{repo.full_name} • CI {pr.ci_state or 'success'} • "
                        f"by @{pr.author_login or 'contributor'}"
                    ),
                    notif_type="warning" if ci_failed else "pr",
                    link=f"{repo.html_url}/pull/{pr.number}" if repo.html_url else "",
                    dedupe_title=True,
                )

        if issues_synced > 0:
            recent_issues = list(
                db.scalars(
                    select(Issue)
                    .where(Issue.repo_id == repo.id)
                    .order_by(Issue.opened_at.desc(), Issue.id.desc())
                    .limit(3)
                ).all()
            )
            for iss in recent_issues:
                self._emit_notification_unique(
                    db=db,
                    user_id=user_id,
                    title=f"Issue #{iss.number} ({(iss.state or 'open').upper()}) in {repo.full_name}: {iss.title}",
                    message=f"Category: {iss.ai_category or 'feature'} • Priority: {iss.ai_priority or 'medium'}",
                    notif_type="issue",
                    link=f"{repo.html_url}/issues/{iss.number}" if repo.html_url else "",
                    dedupe_title=True,
                )

    def _upsert_remote_commits(
        self,
        db: Session,
        repo: Repository,
        remote_commits: list[dict],
        default_branch: str,
        token: str = "",
        local_stats_by_sha: dict[str, tuple[int, int]] | None = None,
    ) -> int:
        if not remote_commits:
            return 0
        existing_rows = list(
            db.scalars(select(Commit).where(Commit.repo_id == repo.id)).all()
        )
        existing_by_sha = {row.sha: row for row in existing_rows}
        local_stats = local_stats_by_sha or {}

        # GitHub's /commits list endpoint omits `stats`; enrich recent commits via /commits/{sha}.
        detail_budget = 15 if (token or "").strip() else 6
        candidate_shas: list[str] = []
        for item in remote_commits:
            if len(candidate_shas) >= detail_budget:
                break
            sha = str(item.get("sha") or "").strip()[:64]
            if not sha or sha in local_stats or isinstance(item.get("stats"), dict):
                continue
            existing_row = existing_by_sha.get(sha)
            if existing_row is not None and (
                int(existing_row.additions or 0) > 0
                or int(existing_row.deletions or 0) > 0
            ):
                continue
            candidate_shas.append(sha)

        fetched_stats: dict[str, dict[str, int]] = {}
        if candidate_shas:
            with ThreadPoolExecutor(max_workers=5) as executor:
                futures = {
                    sha: executor.submit(
                        self._api.fetch_commit_stats, repo.full_name, sha, token
                    )
                    for sha in candidate_shas
                }
                for sha, fut in futures.items():
                    try:
                        res = fut.result()
                        if res is not None:
                            fetched_stats[sha] = res
                    except Exception:
                        pass

        seen_shas: set[str] = set()
        synced = 0
        for item in remote_commits:
            sha = str(item.get("sha") or "").strip()[:64]
            if not sha or sha in seen_shas:
                continue
            seen_shas.add(sha)

            commit_obj = item.get("commit") if isinstance(item.get("commit"), dict) else {}
            message_raw = str(commit_obj.get("message") or "Commit").splitlines()[0]
            author_meta = (
                commit_obj.get("author")
                if isinstance(commit_obj.get("author"), dict)
                else {}
            )
            gh_author = (
                item.get("author") if isinstance(item.get("author"), dict) else {}
            )
            stats = item.get("stats") if isinstance(item.get("stats"), dict) else None
            if stats is not None:
                additions = int(stats.get("additions") or 0)
                deletions = int(stats.get("deletions") or 0)
            elif sha in local_stats:
                additions, deletions = local_stats[sha]
            elif sha in fetched_stats:
                additions = fetched_stats[sha]["additions"]
                deletions = fetched_stats[sha]["deletions"]
            else:
                additions = 0
                deletions = 0

            html_url = str(item.get("html_url") or "")[:500]
            committed_at = (
                parse_gh_timestamp(author_meta.get("date"))
                or datetime.now(timezone.utc)
            )
            existing_row = existing_by_sha.get(sha)
            if existing_row is not None:
                if (
                    int(existing_row.additions or 0) == 0
                    and int(existing_row.deletions or 0) == 0
                    and (additions > 0 or deletions > 0)
                ):
                    existing_row.additions = additions
                    existing_row.deletions = deletions
                if not existing_row.html_url and html_url:
                    existing_row.html_url = html_url
                continue

            new_commit = Commit(
                repo_id=repo.id,
                sha=sha,
                short_sha=sha[:7],
                message=message_raw[:500] or "Commit",
                author_login=str(gh_author.get("login") or "")[:100],
                author_name=str(author_meta.get("name") or "")[:120],
                branch=default_branch[:100] or "main",
                html_url=html_url,
                additions=additions,
                deletions=deletions,
                committed_at=committed_at,
            )
            db.add(new_commit)
            existing_by_sha[sha] = new_commit
            synced += 1
        db.flush()
        return synced

    def _upsert_local_commits(
        self,
        db: Session,
        repo: Repository,
        local_commits: list,
        default_branch: str,
    ) -> int:
        if not local_commits:
            return 0
        existing_shas = set(
            db.scalars(select(Commit.sha).where(Commit.repo_id == repo.id)).all()
        )
        synced = 0
        for item in local_commits:
            if item.sha in existing_shas:
                continue
            existing_shas.add(item.sha)
            db.add(
                Commit(
                    repo_id=repo.id,
                    sha=item.sha,
                    short_sha=item.short_sha,
                    message=item.message,
                    author_login="",
                    author_name=item.author_name,
                    branch=default_branch[:100] or "main",
                    html_url=f"{repo.html_url}/commit/{item.sha}",
                    additions=item.additions,
                    deletions=item.deletions,
                    committed_at=item.committed_at,
                )
            )
            synced += 1
        db.flush()
        return synced

    def _upsert_remote_pulls(
        self,
        db: Session,
        repo: Repository,
        remote_pulls: list[dict],
        remote_runs: list[dict],
        repo_ci_reliability: float,
    ) -> int:
        if not remote_pulls:
            return 0
        existing_by_num = {
            pr.number: pr
            for pr in db.scalars(
                select(PullRequest).where(PullRequest.repo_id == repo.id)
            ).all()
        }
        synced = 0
        for item in remote_pulls:
            number = int(item.get("number") or 0)
            gh_id = int(item.get("id") or 0) or deterministic_fallback_id(
                f"pr:{repo.id}:{number}"
            )
            if number <= 0:
                continue

            merged_at = parse_gh_timestamp(item.get("merged_at"))
            closed_at = parse_gh_timestamp(item.get("closed_at"))
            opened_at = (
                parse_gh_timestamp(item.get("created_at"))
                or datetime.now(timezone.utc)
            )
            raw_state = str(item.get("state") or "open").lower()
            state = "merged" if merged_at is not None else raw_state
            user_meta = (
                item.get("user") if isinstance(item.get("user"), dict) else {}
            )
            reviewers = item.get("requested_reviewers")
            req_reviewer = ""
            if isinstance(reviewers, list) and reviewers and isinstance(reviewers[0], dict):
                req_reviewer = str(reviewers[0].get("login") or "")[:100]

            ci_state = _infer_pr_ci_state(item, remote_runs, repo_ci_reliability)
            title = str(item.get("title") or f"Pull Request #{number}")[:300]
            body = str(item.get("body") or "")

            existing = existing_by_num.get(number)
            if existing is None:
                db.add(
                    PullRequest(
                        repo_id=repo.id,
                        github_id=gh_id,
                        number=number,
                        title=title,
                        body=body,
                        author_login=str(user_meta.get("login") or "")[:100],
                        requested_reviewer=req_reviewer,
                        state=state,
                        draft=bool(item.get("draft")),
                        files_changed=int(item.get("changed_files") or 1),
                        additions=int(item.get("additions") or 0),
                        deletions=int(item.get("deletions") or 0),
                        ci_state=ci_state,
                        opened_at=opened_at,
                        merged_at=merged_at,
                        closed_at=closed_at,
                    )
                )
            else:
                existing.title = title
                existing.body = body
                existing.author_login = str(user_meta.get("login") or existing.author_login or "")[:100]
                if req_reviewer:
                    existing.requested_reviewer = req_reviewer
                existing.state = state
                existing.draft = bool(item.get("draft"))
                existing.ci_state = ci_state
                existing.merged_at = merged_at
                existing.closed_at = closed_at
            synced += 1
        db.flush()
        return synced

    def _upsert_remote_issues(
        self, db: Session, repo: Repository, remote_issues: list[dict]
    ) -> int:
        if not remote_issues:
            return 0
        existing_by_num = {
            issue.number: issue
            for issue in db.scalars(
                select(Issue).where(Issue.repo_id == repo.id)
            ).all()
        }
        synced = 0
        now = datetime.now(timezone.utc)
        for item in remote_issues:
            if "pull_request" in item:
                continue
            number = int(item.get("number") or 0)
            if number <= 0:
                continue
            gh_id = int(item.get("id") or 0) or deterministic_fallback_id(
                f"issue:{repo.id}:{number}"
            )
            title = str(item.get("title") or f"Issue #{number}")[:300]
            body = str(item.get("body") or "")
            raw_labels = item.get("labels")
            label_names: list[str] = []
            if isinstance(raw_labels, list):
                for lbl in raw_labels:
                    if isinstance(lbl, dict) and lbl.get("name"):
                        label_names.append(str(lbl["name"]))
            labels_str = ", ".join(label_names)[:500]
            user_meta = (
                item.get("user") if isinstance(item.get("user"), dict) else {}
            )
            author_login = str(user_meta.get("login") or "")[:100]
            state = str(item.get("state") or "open").lower()
            opened_at = parse_gh_timestamp(item.get("created_at")) or now
            closed_at = parse_gh_timestamp(item.get("closed_at"))
            cat, prio, summary = self._ai.classify_issue_for_sync(
                title, body, labels_str
            )

            existing = existing_by_num.get(number)
            if existing is None:
                db.add(
                    Issue(
                        repo_id=repo.id,
                        github_id=gh_id,
                        number=number,
                        title=title,
                        body=body,
                        state=state,
                        labels=labels_str,
                        author_login=author_login,
                        ai_category=cat,
                        ai_priority=prio,
                        ai_summary=summary,
                        opened_at=opened_at,
                        closed_at=closed_at,
                    )
                )
            else:
                existing.title = title
                existing.body = body
                existing.state = state
                existing.labels = labels_str
                existing.closed_at = closed_at
                if not existing.ai_category:
                    existing.ai_category = cat
                    existing.ai_priority = prio
                    existing.ai_summary = summary
                existing.updated_at = now
            synced += 1
        db.flush()
        return synced

    def rebuild_repo_daily_metrics(self, db: Session, repo: Repository) -> None:
        """Rebuild 14-day rolling telemetry series (`DailyMetric`) for a repository."""
        db.execute(delete(DailyMetric).where(DailyMetric.repo_id == repo.id))

        now = datetime.now(timezone.utc)
        commits = list(
            db.scalars(select(Commit).where(Commit.repo_id == repo.id)).all()
        )
        prs = list(
            db.scalars(select(PullRequest).where(PullRequest.repo_id == repo.id)).all()
        )

        commits_by_day: dict[str, int] = {}
        for c in commits:
            day_key = (c.committed_at or now).astimezone(timezone.utc).strftime("%Y-%m-%d")
            commits_by_day[day_key] = commits_by_day.get(day_key, 0) + 1

        cycle_samples = [
            max(0.5, (pr.merged_at - pr.opened_at).total_seconds() / 3600.0)
            for pr in prs
            if pr.merged_at is not None and pr.opened_at is not None
        ]
        avg_cycle = (
            round(sum(cycle_samples) / len(cycle_samples), 1)
            if cycle_samples
            else (round(len(prs) * 2.5, 1) if prs else 0.0)
        )

        review_samples = [
            max(0.2, (pr.first_review_at - pr.opened_at).total_seconds() / 3600.0)
            for pr in prs
            if pr.first_review_at is not None and pr.opened_at is not None
        ]
        avg_review = (
            round(sum(review_samples) / len(review_samples), 1)
            if review_samples
            else (round(avg_cycle * 0.35, 1) if avg_cycle > 0 else 0.0)
        )

        ci_val = float(repo.ci_reliability if repo.ci_reliability is not None else 100.0)

        for offset in range(13, -1, -1):
            day = (now - timedelta(days=offset)).strftime("%Y-%m-%d")
            count = float(commits_by_day.get(day, 0))
            db.add_all(
                [
                    DailyMetric(
                        repo_id=repo.id,
                        metric_date=day,
                        metric_name="commits_count",
                        value=count,
                    ),
                    DailyMetric(
                        repo_id=repo.id,
                        metric_date=day,
                        metric_name="pr_cycle_time_hours",
                        value=avg_cycle,
                    ),
                    DailyMetric(
                        repo_id=repo.id,
                        metric_date=day,
                        metric_name="review_latency_hours",
                        value=avg_review,
                    ),
                    DailyMetric(
                        repo_id=repo.id,
                        metric_date=day,
                        metric_name="ci_reliability",
                        value=ci_val,
                    ),
                ]
            )
        db.flush()

    def import_user_github_repositories(
        self, db: Session, user: User, req: GitHubImportRequest
    ) -> ImportGitHubResponse:
        self._workspace.require_membership_forbidden(db, req.org_id, user.id)
        explicit_handle = normalize_github_username(req.github_username)
        gh_username = explicit_handle or normalize_github_username(user.github_username)
        token = (
            (req.github_token or "").strip()
            or (user.github_token or "").strip()
            or self._api.resolve_token(None)
        )

        if not gh_username and not token:
            raise BadRequestError(
                "Provide a GitHub username or personal access token to import repositories"
            )

        prof_status, remote_profile, prof_err = self._api.fetch_user_profile_result(
            gh_username or None, token
        )
        profile_dto: GitHubProfileDto | None = None
        if remote_profile is not None:
            gh_username = str(remote_profile.get("login") or gh_username)
            profile_dto = GitHubProfileDto(
                login=gh_username,
                name=str(remote_profile.get("name") or gh_username),
                avatar_url=str(remote_profile.get("avatar_url") or ""),
                html_url=str(remote_profile.get("html_url") or ""),
                bio=str(remote_profile.get("bio") or ""),
                public_repos=int(remote_profile.get("public_repos") or 0),
                followers=int(remote_profile.get("followers") or 0),
                following=int(remote_profile.get("following") or 0),
                updated_at=remote_profile.get("updated_at"),
            )

        repos_status, remote_repos, repos_err = self._api.fetch_user_repos_result(
            gh_username or None, token
        )

        if prof_status == 404 or repos_status == 404:
            raise BadRequestError(
                f"GitHub user '{gh_username}' was not found on GitHub"
            )
        if prof_status == 401 or repos_status == 401:
            raise BadRequestError(
                "GitHub Personal Access Token was rejected (401 Unauthorized)"
            )
        if prof_status in (403, 429) or repos_status in (403, 429):
            detail = repos_err or prof_err or "rate limit reached"
            raise BadRequestError(
                f"GitHub API rate limit exceeded ({detail}). Add a GitHub Personal Access Token in Profile or retry shortly."
            )
        if not remote_repos and remote_profile is None:
            raise BadRequestError(
                f"Unable to fetch repositories for GitHub account '{gh_username or 'authenticated user'}'"
            )

        if gh_username and (explicit_handle or not user.github_username):
            user.github_username = gh_username
            if profile_dto and profile_dto.avatar_url and (
                not user.avatar_url or "github.com/" in user.avatar_url or "githubusercontent.com/" in user.avatar_url
            ):
                user.avatar_url = profile_dto.avatar_url
            db.commit()
            db.refresh(user)

        imported: list[RepositoryResponse] = []
        updated: list[RepositoryResponse] = []
        errors: list[ImportErrorDto] = []

        existing_by_name = {
            r.full_name.lower(): r
            for r in db.scalars(
                select(Repository).where(Repository.org_id == req.org_id)
            ).all()
        }

        non_archived = [
            item
            for item in remote_repos
            if not item.get("archived") and "/" in str(item.get("full_name") or "")
        ]
        seen_names = {
            str(item.get("full_name") or "").strip().lower() for item in non_archived
        }

        if gh_username:
            participated_names = self._api.fetch_user_participated_repo_names(
                gh_username, token
            )
            participated_cap = 20 if token else 8
            fetched_extra = 0
            for ext_name in participated_names:
                if ext_name.lower() in seen_names:
                    continue
                if fetched_extra >= participated_cap:
                    break
                ext_repo = self._api.fetch_repo(ext_name, token)
                fetched_extra += 1
                if ext_repo and not ext_repo.get("archived"):
                    seen_names.add(ext_name.lower())
                    non_archived.append(ext_repo)

        non_archived = non_archived[:100]

        # Full REST sync consumes 5 requests/repo, so cap unauthenticated deep-syncs to 5
        # and still import all remaining owned, forked, and participated repos cleanly.
        deep_sync_limit = 15 if token else 5

        for idx, item in enumerate(non_archived):
            full_name = str(item.get("full_name") or "").strip()
            was_existing = full_name.lower() in existing_by_name
            try:
                parsed = parse_repo_input(full_name)
                if idx < deep_sync_limit:
                    result = self._sync_repository_into_org(
                        db=db,
                        user_id=user.id,
                        org_id=req.org_id,
                        full_name=parsed.full_name,
                        owner=parsed.owner,
                        name=parsed.name,
                        html_url=str(item.get("html_url") or parsed.html_url),
                        fallback_description=str(item.get("description") or ""),
                        fallback_language=str(item.get("language") or ""),
                        importance=18,
                        token=token,
                        existing_repo=existing_by_name.get(full_name.lower()),
                    )
                    repo_dto = result.repository
                else:
                    repo_dto = self._upsert_repo_from_listing(
                        db=db,
                        org_id=req.org_id,
                        item=item,
                        parsed=parsed,
                        existing_repo=existing_by_name.get(full_name.lower()),
                    )

                if was_existing:
                    updated.append(repo_dto)
                else:
                    imported.append(repo_dto)
            except Exception as exc:
                errors.append(ImportErrorDto(full_name=full_name, detail=str(exc)))

        if imported or updated:
            self._emit_notification_unique(
                db=db,
                user_id=user.id,
                title=f"GitHub sync completed for @{gh_username or 'account'}",
                message=(
                    f"Imported {len(imported)} and refreshed {len(updated)} "
                    "repositories (owned, forked, and participated)."
                ),
                notif_type="sync",
                link=profile_dto.html_url if profile_dto else "",
            )
            db.commit()

        self._inbox_scoring.recompute_developer_inbox(db, user.id, req.org_id)
        invalidate_org_dashboard_caches(db, self._cache, req.org_id)

        return ImportGitHubResponse(
            github_username=gh_username,
            github_profile=profile_dto,
            imported_count=len(imported),
            updated_count=len(updated),
            imported=imported,
            updated=updated,
            errors=errors,
        )

    def _upsert_repo_from_listing(
        self,
        db: Session,
        org_id: int,
        item: dict,
        parsed,
        existing_repo: Repository | None = None,
    ) -> RepositoryResponse:
        now = datetime.now(timezone.utc)
        gh_id = int(item.get("id") or 0) or (
            existing_repo.github_id
            if existing_repo is not None
            else deterministic_fallback_id(f"{org_id}:{parsed.full_name.lower()}")
        )
        default_project = db.scalars(
            select(Project).where(Project.org_id == org_id).order_by(Project.id.asc())
        ).first()

        description = str(item.get("description") or "")[:500]
        language = str(item.get("language") or "")[:60]
        default_branch = str(item.get("default_branch") or "main")[:80]
        html_url = str(item.get("html_url") or parsed.html_url)[:500]
        stars = int(item.get("stargazers_count") or 0)
        open_issues = int(item.get("open_issues_count") or 0)

        repo = existing_repo
        if repo is None:
            repo = Repository(
                github_id=gh_id,
                org_id=org_id,
                project_id=default_project.id if default_project else None,
                full_name=parsed.full_name,
                name=parsed.name,
                owner=parsed.owner,
                description=description,
                default_branch=default_branch,
                html_url=html_url,
                language=language,
                stars=stars,
                open_issues_count=open_issues,
                open_prs_count=0,
                ci_reliability=100.0,
                importance=18,
                last_synced_at=now,
            )
            db.add(repo)
        else:
            repo.github_id = gh_id
            if description:
                repo.description = description
            if language:
                repo.language = language
            repo.default_branch = default_branch or repo.default_branch
            repo.html_url = html_url or repo.html_url
            repo.stars = stars
            if repo.last_synced_at is None:
                repo.last_synced_at = now

        db.commit()
        db.refresh(repo)
        return RepositoryResponse.model_validate(repo)

    def delete_repository(
        self, db: Session, repo_id: int, current_user_id: int
    ) -> dict[str, object]:
        repo = self.get_repository_for_user(db, repo_id, current_user_id)
        org_id = repo.org_id

        pr_ids = list(
            db.scalars(select(PullRequest.id).where(PullRequest.repo_id == repo.id)).all()
        )
        if pr_ids:
            db.execute(delete(Review).where(Review.pr_id.in_(pr_ids)))

        db.execute(delete(Commit).where(Commit.repo_id == repo.id))
        db.execute(delete(Issue).where(Issue.repo_id == repo.id))
        db.execute(delete(PullRequest).where(PullRequest.repo_id == repo.id))
        db.execute(delete(DailyMetric).where(DailyMetric.repo_id == repo.id))
        db.execute(delete(InboxItem).where(InboxItem.repo_id == repo.id))
        db.delete(repo)
        db.commit()

        self._inbox_scoring.recompute_developer_inbox(db, current_user_id, org_id)
        invalidate_org_dashboard_caches(db, self._cache, org_id)
        return {"deleted": True, "id": repo_id}

    def list_commits(
        self, db: Session, repo_id: int, current_user_id: int, limit: int = 50
    ) -> CommitsPageResponse:
        repo = self.get_repository_for_user(db, repo_id, current_user_id)
        safe_limit = min(200, max(1, limit))
        total = int(
            db.scalar(
                select(func.count()).select_from(Commit).where(Commit.repo_id == repo.id)
            )
            or 0
        )
        items = list(
            db.scalars(
                select(Commit)
                .where(Commit.repo_id == repo.id)
                .order_by(Commit.committed_at.desc(), Commit.id.desc())
                .limit(safe_limit)
            ).all()
        )
        return CommitsPageResponse(
            items=[CommitResponse.model_validate(c) for c in items],
            total=total,
        )

    def list_issues(
        self,
        db: Session,
        repo_id: int,
        current_user_id: int,
        state: str = "all",
        page: int = 1,
        limit: int = 30,
    ) -> IssuesPageResponse:
        repo = self.get_repository_for_user(db, repo_id, current_user_id)
        safe_page = max(1, page)
        safe_limit = min(100, max(1, limit))
        offset = (safe_page - 1) * safe_limit

        stmt = select(Issue).where(Issue.repo_id == repo.id)
        count_stmt = select(func.count()).select_from(Issue).where(Issue.repo_id == repo.id)
        if state and state.strip().lower() != "all":
            clean_state = state.strip().lower()
            stmt = stmt.where(Issue.state == clean_state)
            count_stmt = count_stmt.where(Issue.state == clean_state)

        total = int(db.scalar(count_stmt) or 0)
        items = list(
            db.scalars(
                stmt.order_by(Issue.id.desc()).offset(offset).limit(safe_limit)
            ).all()
        )
        total_pages = max(1, (total + safe_limit - 1) // safe_limit) if total > 0 else 1
        return IssuesPageResponse(
            items=[IssueResponse.model_validate(i) for i in items],
            page=safe_page,
            limit=safe_limit,
            total=total,
            total_pages=total_pages,
        )

    def create_issue(
        self,
        db: Session,
        repo_id: int,
        user: User,
        req: IssueCreateRequest,
    ) -> IssueResponse:
        repo = self.get_repository_for_user(db, repo_id, user.id)
        max_num = int(
            db.scalar(select(func.max(Issue.number)).where(Issue.repo_id == repo.id))
            or 0
        )
        next_num = max_num + 1
        title = req.title.strip()
        body = (req.body or "").strip()
        labels = (req.labels or "").strip()
        author_login = (req.author_login or user.github_username or user.username).strip()

        cat, prio, summary = self._ai.classify_issue_for_sync(title, body, labels)
        now = datetime.now(timezone.utc)
        issue = Issue(
            repo_id=repo.id,
            github_id=deterministic_fallback_id(f"local-issue:{repo.id}:{next_num}:{now.timestamp()}"),
            number=next_num,
            title=title,
            body=body,
            state="open",
            labels=labels,
            author_login=author_login[:100],
            ai_category=cat,
            ai_priority=prio,
            ai_summary=summary,
            opened_at=now,
        )
        db.add(issue)
        db.flush()

        repo.open_issues_count = int(
            db.scalar(
                select(func.count())
                .select_from(Issue)
                .where(Issue.repo_id == repo.id, Issue.state == "open")
            )
            or 0
        )
        self._emit_notification_unique(
            db=db,
            user_id=user.id,
            title=f"Opened Issue #{next_num} in {repo.full_name}: {title}",
            message=f"Classified as {cat} ({prio}).",
            notif_type="issue",
            link=f"{repo.html_url}/issues/{next_num}" if repo.html_url else "",
        )
        db.commit()
        db.refresh(issue)

        self._inbox_scoring.recompute_developer_inbox(db, user.id, repo.org_id)
        invalidate_org_dashboard_caches(db, self._cache, repo.org_id)
        return IssueResponse.model_validate(issue)

    def update_issue(
        self,
        db: Session,
        issue_id: int,
        current_user_id: int,
        req: IssueUpdateRequest,
        expected_repo_id: int | None = None,
    ) -> IssueResponse:
        issue = db.get(Issue, issue_id)
        if issue is None:
            raise NotFoundError("Issue not found")
        if expected_repo_id is not None and issue.repo_id != expected_repo_id:
            raise NotFoundError("Issue not found in repository")
        repo = self.get_repository_for_user(db, issue.repo_id, current_user_id)
        now = datetime.now(timezone.utc)

        if req.state is not None:
            clean_state = req.state.strip().lower()
            if clean_state not in {"open", "closed"}:
                raise UnprocessableEntityError("state: Issue state must be open or closed")
            issue.state = clean_state
            issue.closed_at = now if clean_state == "closed" else None
        if req.labels is not None:
            issue.labels = req.labels.strip()[:500]
        if req.ai_category is not None:
            issue.ai_category = req.ai_category.strip()[:60]
        if req.ai_priority is not None:
            issue.ai_priority = req.ai_priority.strip()[:30]

        if not issue.ai_category or not issue.ai_summary:
            cat, prio, summary = self._ai.classify_issue_for_sync(
                issue.title, issue.body, issue.labels
            )
            issue.ai_category = issue.ai_category or cat
            issue.ai_priority = issue.ai_priority or prio
            issue.ai_summary = issue.ai_summary or summary

        issue.updated_at = now
        db.flush()

        repo.open_issues_count = int(
            db.scalar(
                select(func.count())
                .select_from(Issue)
                .where(Issue.repo_id == repo.id, Issue.state == "open")
            )
            or 0
        )
        self._emit_notification_unique(
            db=db,
            user_id=current_user_id,
            title=f"Issue #{issue.number} marked {issue.state} in {repo.full_name}",
            message=issue.title,
            notif_type="issue",
            link=f"{repo.html_url}/issues/{issue.number}" if repo.html_url else "",
        )
        db.commit()
        db.refresh(issue)

        self._inbox_scoring.recompute_developer_inbox(db, current_user_id, repo.org_id)
        invalidate_org_dashboard_caches(db, self._cache, repo.org_id)
        return IssueResponse.model_validate(issue)

    def list_pulls(
        self,
        db: Session,
        repo_id: int,
        current_user_id: int,
        state: str = "all",
    ) -> PullRequestsResponse:
        repo = self.get_repository_for_user(db, repo_id, current_user_id)
        stmt = select(PullRequest).where(PullRequest.repo_id == repo.id)
        if state and state.strip().lower() != "all":
            stmt = stmt.where(PullRequest.state == state.strip().lower())
        items = list(
            db.scalars(
                stmt.order_by(PullRequest.opened_at.desc(), PullRequest.id.desc())
            ).all()
        )
        return PullRequestsResponse(
            items=[PullRequestResponse.model_validate(p) for p in items],
            total=len(items),
        )
