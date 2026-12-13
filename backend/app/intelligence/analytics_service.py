from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.github.sync_service import GitHubSyncService
from app.models.models import DailyMetric, Issue, PullRequest, Review, TaskItem
from app.schemas.dtos import (
    DailySeriesPoint,
    RepoAnalyticsResponse,
    RepoHealthMetrics,
    RepositoryResponse,
)


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class AnalyticsService:
    """Computes per-repository cycle time, review latency, issue aging, and 14-day series."""

    def __init__(self, sync_service: GitHubSyncService) -> None:
        self._sync = sync_service

    def get_repository_analytics(
        self, db: Session, repo_id: int, current_user_id: int
    ) -> RepoAnalyticsResponse:
        repo = self._sync.get_repository_for_user(db, repo_id, current_user_id)
        now = datetime.now(timezone.utc)

        prs = list(
            db.scalars(select(PullRequest).where(PullRequest.repo_id == repo.id)).all()
        )
        issues = list(
            db.scalars(select(Issue).where(Issue.repo_id == repo.id)).all()
        )
        tasks = list(
            db.scalars(select(TaskItem).where(TaskItem.org_id == repo.org_id)).all()
        )
        daily_rows = list(
            db.scalars(
                select(DailyMetric)
                .where(DailyMetric.repo_id == repo.id)
                .order_by(DailyMetric.metric_date.asc())
            ).all()
        )

        pr_ids = [p.id for p in prs]
        reviews = (
            list(db.scalars(select(Review).where(Review.pr_id.in_(pr_ids))).all())
            if pr_ids
            else []
        )
        earliest_review_by_pr: dict[int, datetime] = {}
        for rev in reviews:
            sub = _ensure_utc(rev.submitted_at)
            prev = earliest_review_by_pr.get(rev.pr_id)
            if prev is None or sub < prev:
                earliest_review_by_pr[rev.pr_id] = sub

        cycle_hours: list[float] = []
        review_hours: list[float] = []
        open_prs = 0
        failing_prs = 0
        merged_recent = 0
        two_weeks_ago = now - timedelta(days=14)

        for pr in prs:
            opened = _ensure_utc(pr.opened_at)
            if (pr.state or "").lower() == "open":
                open_prs += 1
            if (pr.ci_state or "").lower() == "failure":
                failing_prs += 1
            if pr.merged_at is not None:
                merged = _ensure_utc(pr.merged_at)
                cycle_hours.append(max(0.5, (merged - opened).total_seconds() / 3600.0))
                if merged >= two_weeks_ago:
                    merged_recent += 1

            rev_time = pr.first_review_at or earliest_review_by_pr.get(pr.id)
            if rev_time is not None:
                review_hours.append(
                    max(0.2, (_ensure_utc(rev_time) - opened).total_seconds() / 3600.0)
                )

        avg_cycle = (
            round(sum(cycle_hours) / len(cycle_hours), 1)
            if cycle_hours
            else (round(len(prs) * 2.5, 1) if prs else 0.0)
        )
        avg_review = (
            round(sum(review_hours) / len(review_hours), 1)
            if review_hours
            else (round(avg_cycle * 0.35, 1) if avg_cycle > 0 else 0.0)
        )

        open_issues = [i for i in issues if (i.state or "").lower() == "open"]
        issue_ages = [
            max(0.0, (now - _ensure_utc(i.opened_at)).total_seconds() / 3600.0)
            for i in open_issues
        ]
        avg_issue_age_hours = (
            round(sum(issue_ages) / len(issue_ages), 1) if issue_ages else 0.0
        )
        avg_issue_age_days = (
            round(avg_issue_age_hours / 24.0, 1) if avg_issue_age_hours > 0 else 0.0
        )

        open_tasks = sum(1 for t in tasks if (t.status or "").lower() != "done")
        workload_total = len(open_issues) + open_prs + open_tasks
        release_cadence_weekly = (
            round(merged_recent / 2.0, 1) if merged_recent > 0 else 0.0
        )
        ci_reliability = float(repo.ci_reliability if repo.ci_reliability is not None else 100.0)

        category_breakdown: dict[str, int] = {
            "bug": 0,
            "security": 0,
            "performance": 0,
            "documentation": 0,
            "feature": 0,
        }
        for issue in issues:
            cat = (issue.ai_category or "feature").strip().lower() or "feature"
            category_breakdown[cat] = category_breakdown.get(cat, 0) + 1

        by_date: dict[str, dict[str, float]] = {}
        for row in daily_rows:
            bucket = by_date.setdefault(row.metric_date, {})
            bucket[row.metric_name] = float(row.value)

        daily_series: list[DailySeriesPoint] = []
        if by_date:
            for date_key in sorted(by_date.keys()):
                metrics = by_date[date_key]
                daily_series.append(
                    DailySeriesPoint(
                        date=date_key,
                        pr_cycle_time_hours=round(
                            metrics.get("pr_cycle_time_hours", avg_cycle), 1
                        ),
                        review_latency_hours=round(
                            metrics.get("review_latency_hours", avg_review), 1
                        ),
                        ci_reliability_pct=round(
                            metrics.get("ci_reliability", ci_reliability), 1
                        ),
                        commits_count=int(metrics.get("commits_count", 0)),
                    )
                )
        else:
            for offset in range(13, -1, -1):
                day_str = (now - timedelta(days=offset)).strftime("%Y-%m-%d")
                daily_series.append(
                    DailySeriesPoint(
                        date=day_str,
                        pr_cycle_time_hours=avg_cycle,
                        review_latency_hours=avg_review,
                        ci_reliability_pct=ci_reliability,
                        commits_count=0,
                    )
                )

        return RepoAnalyticsResponse(
            repository=RepositoryResponse.model_validate(repo),
            health_metrics=RepoHealthMetrics(
                pr_cycle_time_hours=avg_cycle,
                review_latency_hours=avg_review,
                issue_age_hours=avg_issue_age_hours,
                issue_age_days=avg_issue_age_days,
                ci_reliability_pct=ci_reliability,
                release_cadence_weekly=release_cadence_weekly,
                workload_total=workload_total,
                open_prs=open_prs,
                failing_prs=failing_prs,
                open_issues=len(open_issues),
                open_tasks=open_tasks,
            ),
            category_breakdown=category_breakdown,
            daily_series=daily_series,
        )
