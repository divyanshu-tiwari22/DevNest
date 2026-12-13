from __future__ import annotations

import subprocess
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from app.github.repo_parser import parse_repo_input


@dataclass(frozen=True)
class LocalCommitData:
    sha: str
    short_sha: str
    message: str
    author_name: str
    committed_at: datetime
    additions: int
    deletions: int


@dataclass(frozen=True)
class LocalOriginInfo:
    full_name: str
    owner: str
    name: str
    default_branch: str
    html_url: str


class LocalGitService:
    """Reads git remote and commit telemetry from local workspace `.git` metadata."""

    _SEARCH_ROOTS = (".", "..", "../..")

    def _find_git_root(self) -> Path | None:
        for rel in self._SEARCH_ROOTS:
            candidate = Path(rel).resolve()
            if (candidate / ".git").exists():
                return candidate
        return None

    def _run_git(self, root: Path, args: list[str]) -> str:
        try:
            proc = subprocess.run(
                ["git", "-C", str(root), *args],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )
            if proc.returncode != 0:
                return ""
            return proc.stdout.strip()
        except Exception:
            return ""

    def get_local_origin_repo_info(self) -> LocalOriginInfo | None:
        root = self._find_git_root()
        if root is None:
            return None
        remote_url = self._run_git(root, ["config", "--get", "remote.origin.url"])
        if not remote_url:
            return None
        try:
            parsed = parse_repo_input(remote_url)
        except Exception:
            return None

        branch = self._run_git(root, ["rev-parse", "--abbrev-ref", "HEAD"])
        if not branch or branch == "HEAD":
            branch = "main"

        return LocalOriginInfo(
            full_name=parsed.full_name,
            owner=parsed.owner,
            name=parsed.name,
            default_branch=branch,
            html_url=parsed.html_url,
        )

    def detect_local_language(self) -> str:
        root = self._find_git_root()
        if root is None:
            return ""
        if (root / "backend" / "requirements.txt").exists() or (root / "backend" / "pyproject.toml").exists():
            return "Python"
        if (root / "frontend" / "tsconfig.json").exists():
            return "TypeScript"
        if (root / "pom.xml").exists() or (root / "backend" / "pom.xml").exists():
            return "Java"
        if (root / "go.mod").exists():
            return "Go"
        if (root / "package.json").exists():
            return "JavaScript"
        return ""

    def read_local_git_commits(self, limit: int = 80) -> list[LocalCommitData]:
        root = self._find_git_root()
        if root is None:
            return []
        safe_limit = max(1, min(200, limit))
        raw = self._run_git(
            root,
            [
                "log",
                f"-n{safe_limit}",
                "--date=iso-strict",
                "--pretty=format:%H%x1f%an%x1f%aI%x1f%s",
                "--shortstat",
            ],
        )
        if not raw:
            return []

        commits: list[LocalCommitData] = []
        lines = raw.splitlines()
        idx = 0
        while idx < len(lines):
            line = lines[idx].strip()
            if "\x1f" not in line:
                idx += 1
                continue
            parts = line.split("\x1f", 3)
            if len(parts) < 4:
                idx += 1
                continue
            sha, author_name, iso_ts, subject = parts
            additions = 0
            deletions = 0

            if idx + 1 < len(lines):
                stat_line = lines[idx + 1].strip()
                if "insertion" in stat_line or "deletion" in stat_line:
                    for segment in stat_line.split(","):
                        seg = segment.strip()
                        num_token = seg.split(" ", 1)[0]
                        if num_token.isdigit():
                            if "insertion" in seg:
                                additions = int(num_token)
                            elif "deletion" in seg:
                                deletions = int(num_token)
                    idx += 1

            try:
                ts_cleaned = iso_ts.replace("Z", "+00:00")
                committed_at = datetime.fromisoformat(ts_cleaned).astimezone(timezone.utc)
            except ValueError:
                committed_at = datetime.now(timezone.utc)

            commits.append(
                LocalCommitData(
                    sha=sha[:64],
                    short_sha=sha[:7],
                    message=(subject or "Commit")[:500],
                    author_name=(author_name or "")[:120],
                    committed_at=committed_at,
                    additions=additions,
                    deletions=deletions,
                )
            )
            idx += 1

        return commits
