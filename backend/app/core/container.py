from __future__ import annotations

from collections.abc import Iterator

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.auth.email_service import EmailService
from app.auth.service import UserService
from app.core.cache import HybridCacheStore
from app.core.config import Settings, get_settings
from app.core.database import DatabaseRuntime, build_database_runtime
from app.core.exceptions import UnauthorizedError
from app.core.security import decode_access_token
from app.github.ai_classifier import IssueAiClassifier
from app.github.api_client import GitHubApiClient
from app.github.local_git import LocalGitService
from app.github.sync_service import GitHubSyncService
from app.github.webhook_service import WebhookService
from app.intelligence.analytics_service import AnalyticsService
from app.intelligence.dashboard_service import DashboardService
from app.intelligence.inbox_actions import InboxNotificationService
from app.intelligence.inbox_scoring import InboxScoringService
from app.intelligence.worker import BackgroundWorkerService
from app.models.models import User
from app.workspace.service import TaskService, WorkspaceService

_bearer_scheme = HTTPBearer(auto_error=False)


class AppContainer:
    """Dependency injection container owning runtime DB, cache, and service instances."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.db_runtime: DatabaseRuntime = build_database_runtime(self.settings)
        self.cache: HybridCacheStore = HybridCacheStore(self.settings.redis_url)

        self.inbox_scoring = InboxScoringService()
        self.workspace_service = WorkspaceService(cache=self.cache)
        self.task_service = TaskService(
            workspace_service=self.workspace_service,
            inbox_scoring=self.inbox_scoring,
            cache=self.cache,
        )
        self.email_service = EmailService(self.settings)
        self.user_service = UserService(
            settings=self.settings,
            workspace_service=self.workspace_service,
            inbox_scoring=self.inbox_scoring,
            email_service=self.email_service,
        )

        self.api_client = GitHubApiClient(self.settings)
        self.local_git = LocalGitService()
        self.ai_classifier = IssueAiClassifier()
        self.sync_service = GitHubSyncService(
            api_client=self.api_client,
            local_git=self.local_git,
            ai_classifier=self.ai_classifier,
            inbox_scoring=self.inbox_scoring,
            workspace_service=self.workspace_service,
            cache=self.cache,
        )

        self.worker_service = BackgroundWorkerService(
            db_runtime=self.db_runtime,
            cache=self.cache,
            settings=self.settings,
            sync_service=self.sync_service,
            ai_classifier=self.ai_classifier,
            inbox_scoring=self.inbox_scoring,
            workspace_service=self.workspace_service,
        )
        self.webhook_service = WebhookService(
            settings=self.settings,
            sync_service=self.sync_service,
            worker_service=self.worker_service,
        )
        self.dashboard_service = DashboardService(
            cache=self.cache,
            workspace_service=self.workspace_service,
            inbox_scoring=self.inbox_scoring,
            api_client=self.api_client,
            local_git=self.local_git,
        )
        self.analytics_service = AnalyticsService(sync_service=self.sync_service)
        self.inbox_notification_service = InboxNotificationService(cache=self.cache)

    def close(self) -> None:
        self.cache.close()
        self.db_runtime.close()


def get_container(request: Request) -> AppContainer:
    return request.app.state.container


def get_db(container: AppContainer = Depends(get_container)) -> Iterator[Session]:
    with container.db_runtime.session_factory() as db:
        yield db


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise UnauthorizedError("Could not validate credentials")

    user_id = decode_access_token(
        credentials.credentials,
        container.settings.secret_key,
        container.settings.jwt_algorithm,
    )
    if user_id is None:
        raise UnauthorizedError("Could not validate credentials")

    user = db.get(User, user_id)
    if user is None:
        raise UnauthorizedError("User not found")
    return user
