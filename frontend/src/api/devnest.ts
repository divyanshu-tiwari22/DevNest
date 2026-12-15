export interface User {
  id: number;
  email: string;
  username: string;
  name: string;
  github_username: string;
  has_github_token?: boolean;
  avatar_url: string;
  created_at: string;
}

export interface Organization {
  id: number;
  name: string;
  slug: string;
  description: string;
  role: 'owner' | 'admin' | 'member';
  member_count: number;
  repo_count: number;
  created_at: string;
}

export interface Member {
  id: number;
  user_id: number;
  username: string;
  email: string;
  name: string;
  role: 'owner' | 'admin' | 'member';
  created_at: string;
}

export interface Project {
  id: number;
  org_id: number;
  name: string;
  description: string;
  status: string;
  created_at: string;
}

export interface Repository {
  id: number;
  github_id: number;
  org_id: number;
  project_id?: number;
  full_name: string;
  name: string;
  owner: string;
  description: string;
  default_branch: string;
  html_url: string;
  language: string;
  stars: number;
  open_issues_count: number;
  open_prs_count: number;
  ci_reliability: number;
  importance: number;
  last_synced_at?: string;
  created_at: string;
}

export interface Issue {
  id: number;
  repo_id: number;
  github_id: number;
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string;
  assignee_id?: number;
  author_login: string;
  ai_category: string;
  ai_priority: string;
  ai_summary: string;
  opened_at: string;
  closed_at?: string;
  created_at: string;
}

export interface PullRequest {
  id: number;
  repo_id: number;
  github_id: number;
  number: number;
  title: string;
  body: string;
  author_login: string;
  requested_reviewer: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  files_changed: number;
  additions: number;
  deletions: number;
  ci_state: 'success' | 'failure' | 'pending';
  ai_summary: string;
  ai_risk_notes: string;
  opened_at: string;
  first_review_at?: string;
  merged_at?: string;
  created_at: string;
}

export interface InboxItem {
  id: number;
  user_id: number;
  org_id: number;
  repo_id?: number;
  repo_full_name: string;
  signal_type: 'ci_failure' | 'pr_needs_review' | 'old_issue' | 'task_due_soon' | 'mention' | 'release_activity';
  title: string;
  subtitle: string;
  source_url: string;
  ref_type: string;
  ref_id: number;
  status: 'unread' | 'read' | 'snoozed' | 'resolved';
  priority_score: number;
  urgency_score: number;
  age_weight: number;
  direct_assignment_score: number;
  blocking_factor: number;
  repo_weight: number;
  explanation: string;
  snoozed_until?: string;
  created_at: string;
}

export interface TaskItem {
  id: number;
  org_id: number;
  project_id?: number;
  assignee_id?: number;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'blocked' | 'done';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  due_at?: string;
  created_at: string;
}

export interface JobRun {
  id: number;
  job_type: string;
  payload: string;
  status: 'queued' | 'running' | 'retrying' | 'completed' | 'dead_letter';
  attempts: number;
  max_attempts: number;
  error: string;
  next_retry_at?: string;
  started_at?: string;
  finished_at?: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  title: string;
  message: string;
  type: string;
  link: string;
  read_at?: string;
  created_at: string;
}

export interface CacheStats {
  mode: string;
  redis_addr: string;
  hits: number;
  misses: number;
  hit_rate_pct: number;
  invalidations: number;
  cached_keys: number;
  queue_depth: number;
}

export interface CommitItem {
  id: number;
  repo_id: number;
  repo_full_name?: string;
  sha: string;
  short_sha: string;
  message: string;
  author_login: string;
  author_name: string;
  branch: string;
  html_url: string;
  additions: number;
  deletions: number;
  committed_at: string;
}

export interface ActivityFeedItem {
  id: string;
  type: 'commit' | 'pr' | 'issue' | 'review';
  repo: string;
  title: string;
  meta: string;
  sha?: string;
  branch?: string;
  diff?: string;
  actionPill?: string;
  url?: string;
  timestamp: string;
}

export interface HeatmapDay {
  iso_date: string;
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ProgressStats {
  total_commits: number;
  commits_last_30d: number;
  total_contributions_16w: number;
  total_prs: number;
  open_prs: number;
  merged_prs: number;
  merge_rate_pct: number;
  avg_pr_cycle_hours: number;
  total_issues: number;
  open_issues: number;
  closed_issues: number;
  total_additions: number;
  total_deletions: number;
  ci_reliability_pct: number;
  current_streak_days: number;
  longest_streak_days: number;
  daily_avg_commits: number;
  top_languages: Array<{ language: string; count: number }>;
}

export interface GitHubStatusData {
  github_username: string;
  has_token: boolean;
  local_git_remote: string | null;
  profile: {
    login: string;
    name: string;
    avatar_url: string;
    html_url: string;
    bio: string;
    public_repos: number;
    followers: number;
    following: number;
  } | null;
}

export interface DashboardData {
  cache_hit: boolean;
  cache_key: string;
  cached_at: string;
  cache_ttl_s: number;
  cache_stats: CacheStats;
  workspace: Organization;
  kpis: {
    connected_repos: number;
    open_issues: number;
    open_prs: number;
    open_tasks: number;
    workload_total: number;
    avg_ci_reliability: number;
    actionable_inbox: number;
    unread_notifications: number;
  };
  progress_stats: ProgressStats;
  repo_commit_counts: Record<number, number>;
  heatmap: HeatmapDay[][];
  commits: CommitItem[];
  activity_feed: ActivityFeedItem[];
  repositories: Repository[];
  top_inbox: InboxItem[];
  recent_jobs: JobRun[];
  ai_recap: {
    generated_at: string;
    is_ai_suggestion: boolean;
    headline: string;
    summary: string;
    highlights: string[];
  };
}

export interface RepoAnalyticsData {
  repository: Repository;
  health_metrics: {
    pr_cycle_time_hours: number;
    review_latency_hours: number;
    issue_age_hours: number;
    issue_age_days: number;
    ci_reliability_pct: number;
    release_cadence_weekly: number;
    workload_total: number;
    open_prs: number;
    failing_prs: number;
    open_issues: number;
    open_tasks: number;
  };
  category_breakdown: Record<string, number>;
  daily_series: Array<{
    date: string;
    pr_cycle_time_hours: number;
    review_latency_hours: number;
    ci_reliability_pct: number;
    commits_count: number;
  }>;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000')
  .trim()
  .replace(/\/+$/, '');

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      `Backend server (${API_BASE}) is unreachable. Check VITE_API_URL, CORS (FRONTEND_URL), or wait if the server is waking up.`,
      0
    );
  }

  if (!res.ok) {
    let errDetail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (typeof data.detail === 'string' && data.detail.trim()) {
        errDetail = data.detail;
      } else if (Array.isArray(data.detail)) {
        const msgs = data.detail
          .map((item: { loc?: unknown[]; msg?: string }) => {
            const loc = Array.isArray(item.loc)
              ? item.loc.filter((seg) => seg !== 'body').join('.')
              : '';
            return loc ? `${loc}: ${item.msg || 'Invalid value'}` : item.msg || 'Invalid value';
          })
          .filter(Boolean);
        if (msgs.length > 0) errDetail = msgs.join('; ');
      } else if (data.detail !== undefined && data.detail !== null) {
        errDetail = JSON.stringify(data.detail);
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(errDetail, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

