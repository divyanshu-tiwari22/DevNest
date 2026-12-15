import { useState, useEffect, useCallback } from 'react';
import {
  apiRequest,
  type Organization,
  type Repository,
  type HeatmapDay,
  type DashboardData,
  type RepoAnalyticsData,
} from '../api/devnest';

export function useServerStatus() {
  const [online, setOnline] = useState<boolean>(false);
  const [cacheMode, setCacheMode] = useState<string>('checking...');

  const checkHealth = useCallback(async () => {
    try {
      const res = await apiRequest<{ status: string; cache?: string; cache_mode?: string }>('/health');
      setOnline(res.status === 'ok');
      setCacheMode(res.cache || res.cache_mode || 'memory-fallback');
    } catch {
      setOnline(false);
      setCacheMode('offline');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await apiRequest<{ status: string; cache?: string; cache_mode?: string }>('/health');
        if (!active) return;
        setOnline(res.status === 'ok');
        setCacheMode(res.cache || res.cache_mode || 'memory-fallback');
      } catch {
        if (!active) return;
        setOnline(false);
        setCacheMode('offline');
      }
    };
    void poll();
    const id = setInterval(() => {
      void poll();
    }, 8000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  return { online, cacheMode, checkHealth };
}

export function createEmptyOrg(username = ''): Organization {
  return {
    id: 0,
    name: username ? `${username} Workspace` : 'Workspace',
    slug: 'workspace',
    description: 'Engineering workspace for GitHub activity compilation and analytics',
    role: 'owner',
    member_count: 1,
    repo_count: 0,
    created_at: new Date().toISOString(),
  };
}

export function buildEmptyHeatmap(): HeatmapDay[][] {
  const weeks: HeatmapDay[][] = [];
  const dayMs = 86400 * 1000;
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days: HeatmapDay[] = [];

  for (let i = 111; i >= 0; i--) {
    const dt = new Date(todayUtcMs - i * dayMs);
    days.push({
      iso_date: dt.toISOString().slice(0, 10),
      date: dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }),
      count: 0,
      level: 0,
    });
  }

  for (let w = 0; w < 16; w++) {
    weeks.push(days.slice(w * 7, (w + 1) * 7));
  }
  return weeks;
}

export function createEmptyDashboard(org?: Organization): DashboardData {
  const workspace = org || createEmptyOrg();
  return {
    cache_hit: false,
    cache_key: '',
    cached_at: new Date().toISOString(),
    cache_ttl_s: 60,
    cache_stats: {
      mode: 'pending',
      redis_addr: '',
      hits: 0,
      misses: 0,
      hit_rate_pct: 0,
      invalidations: 0,
      cached_keys: 0,
      queue_depth: 0,
    },
    workspace,
    kpis: {
      connected_repos: 0,
      open_issues: 0,
      open_prs: 0,
      open_tasks: 0,
      workload_total: 0,
      avg_ci_reliability: 0,
      actionable_inbox: 0,
      unread_notifications: 0,
    },
    progress_stats: {
      total_commits: 0,
      commits_last_30d: 0,
      total_contributions_16w: 0,
      total_prs: 0,
      open_prs: 0,
      merged_prs: 0,
      merge_rate_pct: 0,
      avg_pr_cycle_hours: 0,
      total_issues: 0,
      open_issues: 0,
      closed_issues: 0,
      total_additions: 0,
      total_deletions: 0,
      ci_reliability_pct: 0,
      current_streak_days: 0,
      longest_streak_days: 0,
      daily_avg_commits: 0,
      top_languages: [],
    },
    repo_commit_counts: {},
    heatmap: buildEmptyHeatmap(),
    commits: [],
    activity_feed: [],
    repositories: [],
    top_inbox: [],
    recent_jobs: [],
    ai_recap: {
      generated_at: new Date().toISOString(),
      is_ai_suggestion: false,
      headline: 'Connect a repository to compile GitHub activity',
      summary: 'No connected repositories loaded yet.',
      highlights: [],
    },
  };
}

export function createEmptyAnalytics(repo?: Repository): RepoAnalyticsData {
  const placeholderRepo: Repository = repo || {
    id: 0,
    github_id: 0,
    org_id: 0,
    full_name: 'No repository selected',
    name: 'No repository',
    owner: '',
    description: '',
    default_branch: 'main',
    html_url: '',
    language: '',
    stars: 0,
    open_issues_count: 0,
    open_prs_count: 0,
    ci_reliability: 0,
    importance: 0,
    created_at: new Date().toISOString(),
  };

  return {
    repository: placeholderRepo,
    health_metrics: {
      pr_cycle_time_hours: 0,
      review_latency_hours: 0,
      issue_age_hours: 0,
      issue_age_days: 0,
      ci_reliability_pct: repo ? repo.ci_reliability : 0,
      release_cadence_weekly: 0,
      workload_total: 0,
      open_prs: 0,
      failing_prs: 0,
      open_issues: 0,
      open_tasks: 0,
    },
    category_breakdown: {
      security: 0,
      bug: 0,
      performance: 0,
      feature: 0,
      reliability: 0,
    },
    daily_series: [],
  };
}
