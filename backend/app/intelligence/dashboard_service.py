from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.cache import HybridCacheStore
from app.github.api_client import GitHubApiClient
from app.github.local_git import LocalGitService
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    Commit,
    GitHubEvent,
    InboxItem,
    Issue,
    JobRun,
    Notification,
    PullRequest,
    Repository,
    TaskItem,
    User,
)
from app.schemas.dtos import (
    ActivityFeedItem,
    AiRecap,
    CacheStatsDto,
    CommitWithRepoDto,
    DashboardKpis,
    DashboardResponse,
    GitHubEventResponse,
    GitHubProfileDto,
    GitHubStatusResponse,
    HeatmapDay,
    InboxItemResponse,
    JobRunResponse,
    LanguageCount,
    ProgressStats,
    RepositoryResponse,
)
from app.workspace.service import WorkspaceService


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _heatmap_level(count: int) -> int:
    if count <= 0:
        return 0
    if count <= 2:
        return 1
    if count <= 5:
        return 2
    if count <= 9:
        return 3
    return 4


class DashboardService:
    """Computes real engineering telemetry, heatmaps, streaks, and cached /dashboard payloads."""

    CACHE_TTL_SECONDS = 60

    def __init__(
        self,
        cache: HybridCacheStore,
        workspace_service: WorkspaceService,
        inbox_scoring: InboxScoringService,
        api_client: GitHubApiClient,
        local_git: LocalGitService,
    ) -> None:
        self._cache = cache
        self._workspace = workspace_service
        self._inbox_scoring = inbox_scoring
        self._api = api_client
        self._local_git = local_git

    def get_dashboard(
        self, db: Session, user: User, org_id: int | None = None
    ) -> tuple[DashboardResponse, bool]:
        if org_id is not None:
            membership = self._workspace.require_membership_forbidden(db, org_id, user.id)
            org = self._workspace.get_organization_or_404(db, org_id)
            role = membership.role
        else:
            org = self._workspace.ensure_user_workspace(db, user)
            role = "owner"

        cache_key = f"dashboard:{user.id}:{org.id}"
        cached_raw = self._cache.get(cache_key)
        if cached_raw:
            try:
                dto = DashboardResponse.model_validate_json(cached_raw)
                dto.cache_hit = True
                dto.cache_stats = CacheStatsDto(**self._cache.stats())
                return dto, True
            except Exception:
                self._cache.delete(cache_key)

        existing_inbox = db.scalars(
            select(InboxItem.id)
            .where(InboxItem.user_id == user.id, InboxItem.org_id == org.id)
            .limit(1)
        ).first()
        if existing_inbox is None:
            self._inbox_scoring.recompute_developer_inbox(db, user.id, org.id)

        repos = list(
            db.scalars(
                select(Repository)
                .where(Repository.org_id == org.id)
                .order_by(Repository.id.desc())
            ).all()
        )
        repo_map = {r.id: r for r in repos}
        repo_ids = list(repo_map.keys())

        commits: list[Commit] = (
            list(
                db.scalars(
                    select(Commit)
                    .where(Commit.repo_id.in_(repo_ids))
                    .order_by(Commit.committed_at.desc(), Commit.id.desc())
                ).all()
            )
            if repo_ids
            else []
        )
        prs: list[PullRequest] = (
            list(
                db.scalars(
                    select(PullRequest)
                    .where(PullRequest.repo_id.in_(repo_ids))
                    .order_by(PullRequest.opened_at.desc(), PullRequest.id.desc())
                ).all()
            )
            if repo_ids
            else []
        )
        issues: list[Issue] = (
            list(
                db.scalars(
                    select(Issue)
                    .where(Issue.repo_id.in_(repo_ids))
                    .order_by(Issue.updated_at.desc(), Issue.id.desc())
                ).all()
            )
            if repo_ids
            else []
        )
        tasks = list(
            db.scalars(select(TaskItem).where(TaskItem.org_id == org.id)).all()
        )

        inbox_items = list(
            db.scalars(
                select(InboxItem)
                .where(
                    InboxItem.user_id == user.id,
                    InboxItem.org_id == org.id,
                    InboxItem.status == "unread",
                )
                .order_by(InboxItem.priority_score.desc(), InboxItem.id.desc())
                .limit(10)
            ).all()
        )
        actionable_inbox = int(
            db.scalar(
                select(func.count())
                .select_from(InboxItem)
                .where(
                    InboxItem.user_id == user.id,
                    InboxItem.org_id == org.id,
                    InboxItem.status == "unread",
                )
            )
            or 0
        )
        unread_notifications = int(
            db.scalar(
                select(func.count())
                .select_from(Notification)
                .where(Notification.user_id == user.id, Notification.read_at.is_(None))
            )
            or 0
        )
        recent_jobs = list(
            db.scalars(select(JobRun).order_by(JobRun.id.desc()).limit(12)).all()
        )

        if repo_ids:
            recent_events = list(
                db.scalars(
                    select(GitHubEvent)
                    .where(
                        (GitHubEvent.repo_id.in_(repo_ids)) | (GitHubEvent.repo_id == 0)
                    )
                    .order_by(GitHubEvent.id.desc())
                    .limit(15)
                ).all()
            )
        else:
            recent_events = list(
                db.scalars(
                    select(GitHubEvent)
                    .where(GitHubEvent.repo_id == 0)
                    .order_by(GitHubEvent.id.desc())
                    .limit(15)
                ).all()
            )

        open_issues = sum(1 for i in issues if (i.state or "").lower() == "open")
        closed_issues = sum(1 for i in issues if (i.state or "").lower() != "open")
        open_prs = sum(1 for p in prs if (p.state or "").lower() == "open")
        merged_prs = sum(1 for p in prs if (p.state or "").lower() == "merged")
        open_tasks = sum(1 for t in tasks if (t.status or "").lower() != "done")
        workload_total = open_issues + open_prs + open_tasks

        avg_ci = (
            round(
                sum(float(r.ci_reliability if r.ci_reliability is not None else 100.0) for r in repos)
                / len(repos),
                1,
            )
            if repos
            else 100.0
        )

        now = datetime.now(timezone.utc)
        thirty_days_ago = now - timedelta(days=30)

        repo_commit_counts: dict[int, int] = {r.id: 0 for r in repos}
        day_counts: dict[str, int] = {}
        commits_last_30d = 0
        total_additions = 0
        total_deletions = 0

        for c in commits:
            repo_commit_counts[c.repo_id] = repo_commit_counts.get(c.repo_id, 0) + 1
            committed_dt = _ensure_utc(c.committed_at)
            day_key = committed_dt.strftime("%Y-%m-%d")
            day_counts[day_key] = day_counts.get(day_key, 0) + 1
            if committed_dt >= thirty_days_ago:
                commits_last_30d += 1
            total_additions += int(c.additions or 0)
            total_deletions += int(c.deletions or 0)

        total_prs = len(prs)
        merge_rate_pct = (
            round((merged_prs / total_prs) * 100.0, 1) if total_prs > 0 else 0.0
        )
        cycle_hours = [
            max(0.5, (_ensure_utc(p.merged_at) - _ensure_utc(p.opened_at)).total_seconds() / 3600.0)
            for p in prs
            if p.merged_at is not None and p.opened_at is not None
        ]
        avg_pr_cycle_hours = (
            round(sum(cycle_hours) / len(cycle_hours), 1) if cycle_hours else 0.0
        )

        # Build 16x7 heatmap ending today (112 days)
        today_date = now.date()
        start_date = today_date - timedelta(days=111)
        heatmap: list[list[HeatmapDay]] = []
        total_contributions_16w = 0

        for week_idx in range(16):
            week_days: list[HeatmapDay] = []
            for day_idx in range(7):
                cur_date = start_date + timedelta(days=week_idx * 7 + day_idx)
                iso = cur_date.strftime("%Y-%m-%d")
                cnt = day_counts.get(iso, 0)
                total_contributions_16w += cnt
                week_days.append(
                    HeatmapDay(
                        iso_date=iso,
                        date=cur_date.strftime("%b %d"),
                        count=cnt,
                        level=_heatmap_level(cnt),
                    )
                )
            heatmap.append(week_days)

        # Streaks across 112-day window
        current_streak = 0
        longest_streak = 0
        running_streak = 0
        for offset in range(112):
            cur = start_date + timedelta(days=offset)
            cnt = day_counts.get(cur.strftime("%Y-%m-%d"), 0)
            if cnt > 0:
                running_streak += 1
                if running_streak > longest_streak:
                    longest_streak = running_streak
            else:
                running_streak = 0

        # Active streak ending today or yesterday
        cursor = today_date
        if day_counts.get(cursor.strftime("%Y-%m-%d"), 0) == 0:
            cursor = today_date - timedelta(days=1)
        while day_counts.get(cursor.strftime("%Y-%m-%d"), 0) > 0:
            current_streak += 1
            cursor = cursor - timedelta(days=1)

        daily_avg_commits = round(total_contributions_16w / 112.0, 2)

        lang_counts: dict[str, int] = {}
        for r in repos:
            lang = (r.language or "").strip()
            if lang:
                lang_counts[lang] = lang_counts.get(lang, 0) + 1
        top_languages = [
            LanguageCount(language=lang, count=cnt)
            for lang, cnt in sorted(
                lang_counts.items(), key=lambda kv: (-kv[1], kv[0].lower())
            )
        ]

        commit_dtos = [
            CommitWithRepoDto(
                id=c.id,
                repo_id=c.repo_id,
                repo_full_name=repo_map[c.repo_id].full_name if c.repo_id in repo_map else "",
                sha=c.sha,
                short_sha=c.short_sha,
                message=c.message,
                author_login=c.author_login or "",
                author_name=c.author_name or "",
                branch=c.branch or "main",
                html_url=c.html_url or "",
                additions=int(c.additions or 0),
                deletions=int(c.deletions or 0),
                committed_at=_ensure_utc(c.committed_at),
            )
            for c in commits[:30]
        ]

        activity_feed: list[ActivityFeedItem] = []
        for c in commits[:15]:
            r = repo_map.get(c.repo_id)
            activity_feed.append(
                ActivityFeedItem(
                    id=f"commit-{c.id}",
                    type="commit",
                    repo=r.full_name if r else "",
                    title=c.message,
                    meta=f"{c.author_name or c.author_login or 'author'} • {c.short_sha}",
                    sha=c.short_sha,
                    branch=c.branch or "main",
                    diff=f"+{int(c.additions or 0)} / -{int(c.deletions or 0)}",
                    actionPill="Commit",
                    url=c.html_url or (f"{r.html_url}/commit/{c.sha}" if r else ""),
                    timestamp=_ensure_utc(c.committed_at),
                )
            )
        for pr in prs[:10]:
            r = repo_map.get(pr.repo_id)
            pill = (
                "Merged"
                if (pr.state or "").lower() == "merged"
                else ("CI Fail" if (pr.ci_state or "").lower() == "failure" else "Pull Request")
            )
            activity_feed.append(
                ActivityFeedItem(
                    id=f"pr-{pr.id}",
                    type="pr",
                    repo=r.full_name if r else "",
                    title=f"PR #{pr.number}: {pr.title}",
                    meta=f"{(pr.state or 'open').upper()} • CI {pr.ci_state or 'success'}",
                    actionPill=pill,
                    url=f"{r.html_url}/pull/{pr.number}" if r and r.html_url else "",
                    timestamp=_ensure_utc(pr.merged_at or pr.opened_at),
                )
            )
        for iss in issues[:10]:
            r = repo_map.get(iss.repo_id)
            activity_feed.append(
                ActivityFeedItem(
                    id=f"issue-{iss.id}",
                    type="issue",
                    repo=r.full_name if r else "",
                    title=f"Issue #{iss.number}: {iss.title}",
                    meta=f"{(iss.state or 'open').upper()} • {iss.ai_category or 'triage'}",
                    actionPill=(iss.ai_priority or "Issue").title(),
                    url=f"{r.html_url}/issues/{iss.number}" if r and r.html_url else "",
                    timestamp=_ensure_utc(iss.updated_at or iss.opened_at),
                )
            )
        for ev in recent_events[:8]:
            r = repo_map.get(ev.repo_id or 0)
            activity_feed.append(
                ActivityFeedItem(
                    id=f"event-{ev.id}",
                    type="webhook",
                    repo=r.full_name if r else "github/webhook",
                    title=f"Webhook {ev.event_type} ({ev.action or 'delivered'})",
                    meta=f"Delivery {ev.delivery_id}",
                    actionPill="Processed" if ev.processed else "Queued",
                    url=r.html_url if r else "",
                    timestamp=_ensure_utc(ev.created_at),
                )
            )
        activity_feed.sort(key=lambda item: item.timestamp, reverse=True)
        activity_feed = activity_feed[:30]

        if repos:
            top_lang = top_languages[0].language if top_languages else "multi-language"
            headline = (
                f"{len(repos)} connected repositories • {open_prs} open PRs • "
                f"{avg_ci}% CI reliability"
            )
            summary = (
                f"Workspace '{org.name}' tracked {len(commits)} commits ({commits_last_30d} in the last 30 days) "
                f"and {actionable_inbox} prioritized inbox signals across {top_lang} services."
            )
            highlights = [
                f"{open_prs} open pull requests and {open_issues} open issues currently monitored.",
                f"Current commit streak: {current_streak} day(s) (longest 16w streak: {longest_streak}).",
                f"Priority Inbox holds {actionable_inbox} actionable item(s) with {unread_notifications} unread notifications.",
            ]
        else:
            headline = "Ready to connect your first GitHub repository"
            summary = (
                f"Workspace '{org.name}' is active with live Priority Inbox and FastAPI telemetry. "
                "Connect a repository or import from your GitHub account to populate commit streaks and analytics."
            )
            highlights = [
                "Supports live GitHub REST API sync and local .git repository inspection.",
                "Automatic HMAC-SHA256 webhook verification and AsyncIO background job workers.",
                f"Task board has {open_tasks} open workspace task(s).",
            ]

        workspace_dto = self._workspace.to_organization_response(db, org, role)
        dto = DashboardResponse(
            cache_hit=False,
            cache_key=cache_key,
            cached_at=now,
            cache_ttl_s=self.CACHE_TTL_SECONDS,
            cache_stats=CacheStatsDto(**self._cache.stats()),
            workspace=workspace_dto,
            kpis=DashboardKpis(
                connected_repos=len(repos),
                open_issues=open_issues,
                open_prs=open_prs,
                open_tasks=open_tasks,
                workload_total=workload_total,
                avg_ci_reliability=avg_ci,
                actionable_inbox=actionable_inbox,
                unread_notifications=unread_notifications,
            ),
            progress_stats=ProgressStats(
                total_commits=len(commits),
                commits_last_30d=commits_last_30d,
                total_contributions_16w=total_contributions_16w,
                total_prs=total_prs,
                open_prs=open_prs,
                merged_prs=merged_prs,
                merge_rate_pct=merge_rate_pct,
                avg_pr_cycle_hours=avg_pr_cycle_hours,
                total_issues=len(issues),
                open_issues=open_issues,
                closed_issues=closed_issues,
                total_additions=total_additions,
                total_deletions=total_deletions,
                ci_reliability_pct=avg_ci,
                current_streak_days=current_streak,
                longest_streak_days=longest_streak,
                daily_avg_commits=daily_avg_commits,
                top_languages=top_languages,
            ),
            repo_commit_counts=repo_commit_counts,
            heatmap=heatmap,
            commits=commit_dtos,
            activity_feed=activity_feed,
            repositories=[RepositoryResponse.model_validate(r) for r in repos],
            top_inbox=[InboxItemResponse.model_validate(i) for i in inbox_items],
            recent_jobs=[JobRunResponse.model_validate(j) for j in recent_jobs],
            recent_events=[GitHubEventResponse.model_validate(e) for e in recent_events],
            ai_recap=AiRecap(
                generated_at=now,
                is_ai_suggestion=False,
                headline=headline,
                summary=summary,
                highlights=highlights,
            ),
        )

        self._cache.set(cache_key, dto.model_dump_json(), ttl_seconds=self.CACHE_TTL_SECONDS)
        dto.cache_stats = CacheStatsDto(**self._cache.stats())
        return dto, False

    def invalidate_cache(self, user: User) -> CacheStatsDto:
        self._cache.invalidate_prefix(f"dashboard:{user.id}:")
        return CacheStatsDto(**self._cache.stats())

    def get_github_status(self, user: User) -> GitHubStatusResponse:
        local_info = self._local_git.get_local_origin_repo_info()
        gh_username = (user.github_username or "").strip()
        profile_dto: GitHubProfileDto | None = None

        if gh_username or user.has_github_token:
            remote_profile = self._api.fetch_user_profile(
                gh_username or None, user.github_token or None
            )
            if remote_profile is not None:
                profile_dto = GitHubProfileDto(
                    login=str(remote_profile.get("login") or gh_username),
                    name=str(remote_profile.get("name") or ""),
                    avatar_url=str(remote_profile.get("avatar_url") or ""),
                    html_url=str(remote_profile.get("html_url") or ""),
                    bio=str(remote_profile.get("bio") or ""),
                    public_repos=int(remote_profile.get("public_repos") or 0),
                    followers=int(remote_profile.get("followers") or 0),
                    following=int(remote_profile.get("following") or 0),
                    updated_at=remote_profile.get("updated_at"),
                )
                if not gh_username:
                    gh_username = profile_dto.login

        return GitHubStatusResponse(
            github_username=gh_username,
            has_token=user.has_github_token,
            local_git_remote=local_info.full_name if local_info else None,
            profile=profile_dto,
        )
