import { useState, useEffect, useCallback } from 'react';
import {
  apiRequest,
  type User,
  type Organization,
  type Repository,
  type Issue,
  type PullRequest,
  type InboxItem,
  type TaskItem,
  type JobRun,
  type NotificationItem,
  type DashboardData,
  type RepoAnalyticsData,
  type Member,
} from '../api/devpulse';

export const FALLBACK_USER: User = {
  id: 1,
  email: 'alex@devpulse.dev',
  username: 'alex-dev',
  name: 'Alex Rivera',
  github_username: 'alex-dev',
  avatar_url: '',
  created_at: new Date().toISOString(),
};

export const FALLBACK_ORG: Organization = {
  id: 1,
  name: 'Alex-Dev Engineering',
  slug: 'alex-dev-workspace-1',
  description: 'Primary engineering workspace for repository intelligence, CI telemetry, and developer workflow',
  role: 'owner',
  member_count: 3,
  repo_count: 3,
  created_at: new Date().toISOString(),
};

export const FALLBACK_REPOS: Repository[] = [
  {
    id: 1,
    github_id: 101011,
    org_id: 1,
    full_name: 'alex-dev/devpulse-api',
    name: 'devpulse-api',
    owner: 'alex-dev',
    description: 'Event-driven developer workflow & issue intelligence API service',
    default_branch: 'main',
    html_url: 'https://github.com/alex-dev/devpulse-api',
    language: 'Go',
    stars: 142,
    open_issues_count: 3,
    open_prs_count: 2,
    ci_reliability: 94.5,
    importance: 20,
    last_synced_at: new Date(Date.now() - 5 * 60000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    github_id: 101012,
    org_id: 1,
    full_name: 'alex-dev/devpulse-web',
    name: 'devpulse-web',
    owner: 'alex-dev',
    description: 'React + TypeScript frontend for developer inbox and repository health metrics',
    default_branch: 'main',
    html_url: 'https://github.com/alex-dev/devpulse-web',
    language: 'TypeScript',
    stars: 89,
    open_issues_count: 1,
    open_prs_count: 1,
    ci_reliability: 98.0,
    importance: 15,
    last_synced_at: new Date(Date.now() - 8 * 60000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 3,
    github_id: 101013,
    org_id: 1,
    full_name: 'alex-dev/worker-runtime',
    name: 'worker-runtime',
    owner: 'alex-dev',
    description: 'Asynchronous job processor with exponential backoff and dead-letter queue',
    default_branch: 'main',
    html_url: 'https://github.com/alex-dev/worker-runtime',
    language: 'Go',
    stars: 64,
    open_issues_count: 1,
    open_prs_count: 0,
    ci_reliability: 88.2,
    importance: 18,
    last_synced_at: new Date(Date.now() - 12 * 60000).toISOString(),
    created_at: new Date().toISOString(),
  },
];

export const FALLBACK_INBOX: InboxItem[] = [
  {
    id: 1,
    user_id: 1,
    org_id: 1,
    repo_id: 1,
    repo_full_name: 'alex-dev/devpulse-api',
    signal_type: 'ci_failure',
    title: 'CI Failing on PR #112: feat(webhooks): enforce unique delivery_id idempotency',
    subtitle: 'alex-dev/devpulse-api • Branch blocked by failing CI checks (8 files touched)',
    source_url: 'https://github.com/alex-dev/devpulse-api/pull/112',
    ref_type: 'pr',
    ref_id: 1,
    status: 'unread',
    priority_score: 105,
    urgency_score: 35,
    age_weight: 5,
    direct_assignment_score: 20,
    blocking_factor: 25,
    repo_weight: 20,
    explanation: 'Urgency(35) + Age(5) + DirectAssignment(20) + BlockingCI(25) + RepoWeight(20) = 105',
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    user_id: 1,
    org_id: 1,
    repo_id: 1,
    repo_full_name: 'alex-dev/devpulse-api',
    signal_type: 'old_issue',
    title: 'Issue #42 (P0): Webhook signature verification fails when payload contains escaped unicode',
    subtitle: 'alex-dev/devpulse-api • Opened 96h ago • Labels: bug,security,webhooks',
    source_url: 'https://github.com/alex-dev/devpulse-api/issues/42',
    ref_type: 'issue',
    ref_id: 1,
    status: 'unread',
    priority_score: 104,
    urgency_score: 35,
    age_weight: 24,
    direct_assignment_score: 20,
    blocking_factor: 25,
    repo_weight: 20,
    explanation: 'Urgency(35) + IssueAge(24) + Assigned(20) + Severity(25) + RepoWeight(20) = 104',
    created_at: new Date().toISOString(),
  },
  {
    id: 3,
    user_id: 1,
    org_id: 1,
    repo_id: 1,
    repo_full_name: 'alex-dev/devpulse-api',
    signal_type: 'pr_needs_review',
    title: 'Review Requested on PR #115: perf(cache): implement Redis cache-aside for /dashboard',
    subtitle: 'alex-dev/devpulse-api • Author: @alex-k • +198/-21 across 5 files',
    source_url: 'https://github.com/alex-dev/devpulse-api/pull/115',
    ref_type: 'pr_review',
    ref_id: 2,
    status: 'unread',
    priority_score: 85,
    urgency_score: 25,
    age_weight: 5,
    direct_assignment_score: 25,
    blocking_factor: 10,
    repo_weight: 20,
    explanation: 'Urgency(25) + Age(5) + ReviewerRequested(25) + ScopeBlocking(10) + RepoWeight(20) = 85',
    created_at: new Date().toISOString(),
  },
  {
    id: 4,
    user_id: 1,
    org_id: 1,
    repo_full_name: 'Workspace Task',
    signal_type: 'task_due_soon',
    title: 'Task [URGENT]: Fix failing CI integration test on PR #112 (webhook signature)',
    subtitle: 'Status: in_progress • Inspect raw body buffer before HMAC verification and re-run workflow.',
    source_url: '/tasks',
    ref_type: 'task',
    ref_id: 1,
    status: 'unread',
    priority_score: 94,
    urgency_score: 35,
    age_weight: 22,
    direct_assignment_score: 20,
    blocking_factor: 12,
    repo_weight: 15,
    explanation: 'TaskPriority(35) + DueUrgency(22) + Assigned(20) + StatusFactor(12) + WorkspaceWeight(15) = 94',
    created_at: new Date().toISOString(),
  },
];

export const FALLBACK_ISSUES: Issue[] = [
  {
    id: 1,
    repo_id: 1,
    github_id: 5101,
    number: 42,
    title: 'Webhook signature verification fails when payload contains escaped unicode',
    body: 'Raw request body must be hashed before JSON parsing so HMAC-SHA256 matches GitHub X-Hub-Signature-256 header.',
    state: 'open',
    labels: 'bug,security,webhooks',
    author_login: 'sarah-chen',
    ai_category: 'security',
    ai_priority: 'P0',
    ai_summary: 'Critical webhook HMAC validation edge case on raw byte stream; recommended immediate fix.',
    opened_at: new Date(Date.now() - 96 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    repo_id: 1,
    github_id: 5102,
    number: 45,
    title: 'Redis rate limiter counter should expose X-RateLimit-Reset header',
    body: 'Clients need deterministic backoff windows when hitting 429 responses on sync endpoints.',
    state: 'open',
    labels: 'enhancement,redis,api',
    author_login: 'alex-k',
    ai_category: 'feature',
    ai_priority: 'P1',
    ai_summary: 'Adds standard rate-limit headers from fixed-window Redis counters to improve client retry behavior.',
    opened_at: new Date(Date.now() - 52 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 3,
    repo_id: 1,
    github_id: 5103,
    number: 48,
    title: 'Optimize PostgreSQL composite index on pull_requests(repo_id, state, created_at)',
    body: 'Sequential scan observed when filtering open PRs across workspaces with >10k historical records.',
    state: 'open',
    labels: 'performance,database',
    author_login: 'alex-dev',
    ai_category: 'performance',
    ai_priority: 'P1',
    ai_summary: 'Database query optimization using composite index to eliminate sequential scan during dashboard aggregation.',
    opened_at: new Date(Date.now() - 28 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
];

export const FALLBACK_PRS: PullRequest[] = [
  {
    id: 1,
    repo_id: 1,
    github_id: 7101,
    number: 112,
    title: 'feat(webhooks): enforce unique delivery_id idempotency & HMAC verification',
    body: 'Prevents duplicate state transitions when GitHub redelivers webhook events.',
    author_login: 'sarah-chen',
    requested_reviewer: 'alex-dev',
    state: 'open',
    draft: false,
    files_changed: 8,
    additions: 312,
    deletions: 44,
    ci_state: 'failure',
    ai_summary: 'Adds HMAC-SHA256 verification and delivery_id unique constraint check.',
    ai_risk_notes: 'High priority: touches authentication & webhook ingestion pipeline; 1 integration test failing in CI.',
    opened_at: new Date(Date.now() - 16 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    repo_id: 1,
    github_id: 7102,
    number: 115,
    title: 'perf(cache): implement Redis cache-aside for /dashboard with 60s TTL',
    body: 'Reduces dashboard P95 latency from 48ms to 1.8ms with automatic invalidation on webhook events.',
    author_login: 'alex-k',
    requested_reviewer: 'alex-dev',
    state: 'open',
    draft: false,
    files_changed: 5,
    additions: 198,
    deletions: 21,
    ci_state: 'success',
    ai_summary: 'Introduces cache-aside pattern with versioned keys and event-driven invalidation.',
    ai_risk_notes: 'Low risk: includes graceful fallback to PostgreSQL when Redis is unreachable.',
    opened_at: new Date(Date.now() - 9 * 3600000).toISOString(),
    first_review_at: new Date(Date.now() - 6 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
];

export const FALLBACK_TASKS: TaskItem[] = [
  {
    id: 1,
    org_id: 1,
    title: 'Fix failing CI integration test on PR #112 (webhook signature)',
    description: 'Inspect raw body buffer before HMAC verification and re-run workflow.',
    status: 'in_progress',
    priority: 'urgent',
    due_at: new Date(Date.now() + 6 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    org_id: 1,
    title: 'Review PR #115: Redis cache-aside implementation',
    description: 'Verify cache key versioning and TTL settings before merge.',
    status: 'todo',
    priority: 'high',
    due_at: new Date(Date.now() + 28 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 3,
    org_id: 1,
    title: 'Configure production GitHub Webhook secret in workspace settings',
    description: 'Ensure X-Hub-Signature-256 secret is rotated and stored in environment.',
    status: 'todo',
    priority: 'medium',
    due_at: new Date(Date.now() - 12 * 3600000).toISOString(),
    created_at: new Date().toISOString(),
  },
];

export const FALLBACK_JOBS: JobRun[] = [
  {
    id: 1,
    job_type: 'github.initial_sync',
    payload: '{"repo_id":1,"full_name":"alex-dev/devpulse-api"}',
    status: 'completed',
    attempts: 1,
    max_attempts: 3,
    error: '',
    created_at: new Date(Date.now() - 240000).toISOString(),
  },
  {
    id: 2,
    job_type: 'metrics.refresh_repo',
    payload: '{"repo_id":1}',
    status: 'completed',
    attempts: 1,
    max_attempts: 3,
    error: '',
    created_at: new Date(Date.now() - 180000).toISOString(),
  },
  {
    id: 3,
    job_type: 'ai.classify_issue',
    payload: '{"issue_id":1,"repo_id":1}',
    status: 'completed',
    attempts: 1,
    max_attempts: 3,
    error: '',
    created_at: new Date(Date.now() - 120000).toISOString(),
  },
];

export const FALLBACK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 1,
    user_id: 1,
    title: 'CI Failure on PR #112',
    message: 'alex-dev/devpulse-api: workflow "CI Build & Test" failed on branch feat/webhooks',
    type: 'ci_failure',
    link: '/inbox',
    created_at: new Date(Date.now() - 300000).toISOString(),
  },
  {
    id: 2,
    user_id: 1,
    title: 'Review Requested: PR #115',
    message: 'alex-k requested your review on alex-dev/devpulse-api#115 (Redis cache-aside)',
    type: 'review_requested',
    link: '/repositories',
    created_at: new Date(Date.now() - 600000).toISOString(),
  },
];

export function useServerStatus() {
  const [online, setOnline] = useState<boolean>(false);
  const [cacheMode, setCacheMode] = useState<string>('checking...');

  const checkHealth = useCallback(async () => {
    try {
      const res = await apiRequest<{ status: string; cache_mode: string }>('/health');
      setOnline(res.status === 'ok');
      setCacheMode(res.cache_mode || 'redis');
    } catch {
      setOnline(false);
      setCacheMode('local-simulation');
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const id = setInterval(checkHealth, 8000);
    return () => clearInterval(id);
  }, [checkHealth]);

  return { online, cacheMode, checkHealth };
}

export function buildFallbackAnalytics(repo: Repository): RepoAnalyticsData {
  const series = Array.from({ length: 14 }, (_, idx) => {
    const d = new Date(Date.now() - (13 - idx) * 86400000);
    const dateStr = d.toISOString().slice(0, 10);
    return {
      date: dateStr,
      pr_cycle_time_hours: Number((11.2 - idx * 0.25 + (idx % 3) * 0.5).toFixed(1)),
      review_latency_hours: Number((3.6 - idx * 0.1 + (idx % 2) * 0.3).toFixed(1)),
      ci_reliability_pct: Number(Math.min(99.5, 92 + (idx % 6) * 1.2).toFixed(1)),
      commits_count: 5 + ((idx * 3) % 10),
    };
  });

  return {
    repository: repo,
    health_metrics: {
      pr_cycle_time_hours: 8.6,
      review_latency_hours: 2.7,
      issue_age_hours: 44.5,
      issue_age_days: 1.9,
      ci_reliability_pct: repo.ci_reliability,
      release_cadence_weekly: 2.4,
      workload_total: repo.open_issues_count + repo.open_prs_count + 3,
      open_prs: repo.open_prs_count,
      failing_prs: repo.id === 1 ? 1 : 0,
      open_issues: repo.open_issues_count,
      open_tasks: 3,
    },
    category_breakdown: {
      security: 1,
      bug: 2,
      performance: 1,
      feature: 3,
      reliability: 1,
    },
    daily_series: series,
  };
}

export const FALLBACK_MEMBERS: Member[] = [
  {
    id: 1,
    user_id: 1,
    username: 'alex-dev',
    email: 'alex@devpulse.dev',
    name: 'Alex Rivera',
    role: 'owner',
    created_at: new Date().toISOString(),
  },
  {
    id: 2,
    user_id: 2,
    username: 'sarah-chen',
    email: 'sarah@devpulse.dev',
    name: 'Sarah Chen',
    role: 'admin',
    created_at: new Date().toISOString(),
  },
  {
    id: 3,
    user_id: 3,
    username: 'marcus-v',
    email: 'marcus@devpulse.dev',
    name: 'Marcus Vance',
    role: 'member',
    created_at: new Date().toISOString(),
  },
];

export function buildFallbackDashboard(
  repos: Repository[],
  inbox: InboxItem[],
  tasks: TaskItem[],
  jobs: JobRun[],
  cacheHit: boolean,
  hits: number,
  misses: number,
  invalidations: number
): DashboardData {
  const openIssues = repos.reduce((acc, r) => acc + r.open_issues_count, 0);
  const openPRs = repos.reduce((acc, r) => acc + r.open_prs_count, 0);
  const openTasks = tasks.filter((t) => t.status !== 'done').length;
  const avgCI =
    repos.length > 0
      ? Number((repos.reduce((acc, r) => acc + r.ci_reliability, 0) / repos.length).toFixed(1))
      : 100;
  const activeInbox = inbox.filter((i) => i.status !== 'resolved');

  return {
    cache_hit: cacheHit,
    cache_key: 'dashboard:user:1:v1',
    cached_at: new Date().toISOString(),
    cache_ttl_s: 60,
    cache_stats: {
      mode: 'memory-fallback',
      redis_addr: 'localhost:6379',
      hits,
      misses,
      hit_rate_pct: hits + misses > 0 ? Number(((hits * 100) / (hits + misses)).toFixed(1)) : 0,
      invalidations,
      cached_keys: cacheHit ? 2 : 1,
      queue_depth: jobs.filter((j) => j.status === 'queued').length,
    },
    workspace: FALLBACK_ORG,
    kpis: {
      connected_repos: repos.length,
      open_issues: openIssues,
      open_prs: openPRs,
      open_tasks: openTasks,
      workload_total: openIssues + openPRs + openTasks,
      avg_ci_reliability: avgCI,
      actionable_inbox: activeInbox.length,
      unread_notifications: 2,
    },
    repositories: repos,
    top_inbox: activeInbox.slice(0, 5),
    recent_jobs: jobs.slice(0, 6),
    ai_recap: {
      generated_at: new Date().toISOString(),
      is_ai_suggestion: true,
      headline: `Engineering Pulse for @alex-dev: ${repos.length} active repos, ${avgCI}% CI reliability`,
      summary: `Across ${repos.length} connected repositories, your team has ${openPRs} open pull requests and ${openIssues} open issues alongside ${openTasks} workspace tasks. Priority attention is recommended on failing CI checks and security-tagged webhook issues.`,
      highlights: [
        'PR review latency improved by 18% over the past 7 days (avg 2.7h to first review).',
        'Webhook ingestion pipeline verified 100% of deliveries with zero duplicate state transitions.',
        '1 high-priority security issue (#42) and 1 failing CI pull request (#112) require immediate attention in your Developer Inbox.',
      ],
    },
  };
}
