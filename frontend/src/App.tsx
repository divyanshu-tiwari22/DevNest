import React, { useState, useEffect, useMemo, useCallback } from 'react';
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
} from './api/devpulse';
import {
  FALLBACK_USER,
  FALLBACK_ORG,
  FALLBACK_REPOS,
  FALLBACK_INBOX,
  FALLBACK_ISSUES,
  FALLBACK_PRS,
  FALLBACK_TASKS,
  FALLBACK_JOBS,
  FALLBACK_NOTIFICATIONS,
  FALLBACK_MEMBERS,
  useServerStatus,
  buildFallbackAnalytics,
  buildFallbackDashboard,
} from './hooks/useDevPulse';
import {
  VelocityChart,
  CommitsBarChart,
  PriorityBreakdownBar,
} from './components/AnalyticsCharts';
import './App.css';

type NavTab =
  | 'dashboard'
  | 'inbox'
  | 'repositories'
  | 'tasks'
  | 'analytics'
  | 'workers'
  | 'settings';

export function App() {
  const { online, cacheMode, checkHealth } = useServerStatus();

  // Auth & Workspace State
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('devpulse_token')
  );
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('devpulse_user');
    return saved ? JSON.parse(saved) : FALLBACK_USER;
  });
  const [orgs, setOrganizations] = useState<Organization[]>([FALLBACK_ORG]);
  const [activeOrg, setActiveOrg] = useState<Organization>(FALLBACK_ORG);
  const [members, setMembers] = useState<Member[]>(FALLBACK_MEMBERS);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    username: '',
    name: '',
    password: '',
  });
  const [authError, setAuthError] = useState<string>('');

  // Navigation & Banner State
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [toast, setToast] = useState<string | null>(null);

  // Core Domain State
  const [repos, setRepos] = useState<Repository[]>(FALLBACK_REPOS);
  const [selectedRepoId, setSelectedRepoId] = useState<number>(1);
  const [issues, setIssues] = useState<Issue[]>(FALLBACK_ISSUES);
  const [prs, setPrs] = useState<PullRequest[]>(FALLBACK_PRS);
  const [inbox, setInbox] = useState<InboxItem[]>(FALLBACK_INBOX);
  const [tasks, setTasks] = useState<TaskItem[]>(FALLBACK_TASKS);
  const [jobs, setJobs] = useState<JobRun[]>(FALLBACK_JOBS);
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    FALLBACK_NOTIFICATIONS
  );

  // Cache Simulation & Dashboard State
  const [localCacheHits, setLocalCacheHits] = useState<number>(3);
  const [localCacheMisses, setLocalCacheMisses] = useState<number>(1);
  const [localInvalidations, setLocalInvalidations] = useState<number>(1);
  const [lastCacheHit, setLastCacheHit] = useState<boolean>(true);
  const [dashboard, setDashboard] = useState<DashboardData>(() =>
    buildFallbackDashboard(
      FALLBACK_REPOS,
      FALLBACK_INBOX,
      FALLBACK_TASKS,
      FALLBACK_JOBS,
      true,
      3,
      1,
      1
    )
  );
  const [analytics, setAnalytics] = useState<RepoAnalyticsData>(() =>
    buildFallbackAnalytics(FALLBACK_REPOS[0])
  );

  // Filters & Forms State
  const [inboxSignalFilter, setInboxSignalFilter] = useState<string>('all');
  const [inboxStatusFilter, setInboxStatusFilter] = useState<string>('active');
  const [inboxSearch, setInboxSearch] = useState<string>('');
  const [expandedInboxId, setExpandedInboxId] = useState<number | null>(1);

  const [repoSubTab, setRepoSubTab] = useState<'issues' | 'prs' | 'webhooks'>('issues');
  const [issueSearch, setIssueSearch] = useState<string>('');
  const [issueStateFilter, setIssueStateFilter] = useState<string>('all');
  const [issueCategoryFilter, setIssueCategoryFilter] = useState<string>('all');

  const [showConnectRepoModal, setShowConnectRepoModal] = useState<boolean>(false);
  const [newRepoForm, setNewRepoForm] = useState({
    full_name: '',
    description: '',
    language: 'Go',
    importance: 18,
  });

  const [showNewIssueModal, setShowNewIssueModal] = useState<boolean>(false);
  const [newIssueForm, setNewIssueForm] = useState({
    title: '',
    body: '',
    labels: 'bug,triage',
  });

  // Webhook Simulator State
  const [webhookForm, setWebhookForm] = useState({
    event_type: 'workflow_run',
    action: 'failed',
    title: 'CI Pipeline: integration-tests failed on branch feat/webhooks',
    duplicate: false,
  });
  const [lastDeliveryId, setLastDeliveryId] = useState<string>('gh-deliv-init-112');
  const [webhookResult, setWebhookResult] = useState<{
    status: string;
    idempotent: boolean;
    signature: string;
    delivery_id: string;
    message: string;
  } | null>(null);

  // Task Form & Filter State
  const [taskStatusFilter, setTaskStatusFilter] = useState<string>('all');
  const [taskPriorityFilter, setTaskPriorityFilter] = useState<string>('all');
  const [newTaskForm, setNewTaskForm] = useState({
    title: '',
    description: '',
    priority: 'high' as 'low' | 'medium' | 'high' | 'urgent',
    due_at: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  });

  // Member RBAC Form
  const [newMemberForm, setNewMemberForm] = useState({
    username: '',
    role: 'member' as 'owner' | 'admin' | 'member',
  });

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Auto-authenticate with demo workspace when backend comes online
  const syncWithBackend = useCallback(
    async (overrideToken?: string | null) => {
      const activeTok = overrideToken !== undefined ? overrideToken : token;
      try {
        let tok = activeTok;
        if (!tok) {
          const demoRes = await apiRequest<{
            access_token: string;
            user: User;
          }>('/auth/demo', { method: 'POST' });
          tok = demoRes.access_token;
          setToken(tok);
          setUser(demoRes.user);
          localStorage.setItem('devpulse_token', tok);
          localStorage.setItem('devpulse_user', JSON.stringify(demoRes.user));
        }

        const [dashRes, orgsRes, reposRes, inboxRes, tasksRes, jobsRes, notifsRes] =
          await Promise.all([
            apiRequest<DashboardData>('/dashboard', {}, tok),
            apiRequest<Organization[]>('/organizations', {}, tok),
            apiRequest<Repository[]>('/repositories', {}, tok),
            apiRequest<{ items: InboxItem[] }>('/inbox?status=all', {}, tok),
            apiRequest<TaskItem[]>('/tasks', {}, tok),
            apiRequest<{ items: JobRun[] }>('/jobs', {}, tok),
            apiRequest<{ items: NotificationItem[] }>('/notifications', {}, tok),
          ]);

        setDashboard(dashRes);
        setLastCacheHit(dashRes.cache_hit);
        if (orgsRes.length > 0) {
          setOrganizations(orgsRes);
          setActiveOrg(orgsRes[0]);
          const mems = await apiRequest<Member[]>(
            `/organizations/${orgsRes[0].id}/members`,
            {},
            tok
          );
          setMembers(mems);
        }
        if (reposRes.length > 0) {
          setRepos(reposRes);
          const targetRepoId = reposRes[0].id;
          setSelectedRepoId((prev) =>
            reposRes.some((r) => r.id === prev) ? prev : targetRepoId
          );
        }
        setInbox(inboxRes.items || []);
        setTasks(tasksRes || []);
        setJobs(jobsRes.items || []);
        setNotifications(notifsRes.items || []);
      } catch {
        // Operate smoothly in local simulation mode if backend isn't running
      }
    },
    [token]
  );

  useEffect(() => {
    if (online) {
      syncWithBackend();
    }
  }, [online, syncWithBackend]);

  // Load repository issues, PRs, and analytics whenever selectedRepoId changes
  useEffect(() => {
    const selectedRepo =
      repos.find((r) => r.id === selectedRepoId) || repos[0] || FALLBACK_REPOS[0];
    if (!online || !token) {
      setAnalytics(buildFallbackAnalytics(selectedRepo));
      return;
    }
    (async () => {
      try {
        const [issRes, prRes, anaRes] = await Promise.all([
          apiRequest<{ items: Issue[] }>(
            `/repositories/${selectedRepo.id}/issues`,
            {},
            token
          ),
          apiRequest<{ items: PullRequest[] }>(
            `/repositories/${selectedRepo.id}/pull-requests`,
            {},
            token
          ),
          apiRequest<RepoAnalyticsData>(
            `/analytics/repositories/${selectedRepo.id}`,
            {},
            token
          ),
        ]);
        setIssues(issRes.items || []);
        setPrs(prRes.items || []);
        setAnalytics(anaRes);
      } catch {
        setAnalytics(buildFallbackAnalytics(selectedRepo));
      }
    })();
  }, [selectedRepoId, repos, online, token]);

  // Keep fallback dashboard in sync with local state mutations
  useEffect(() => {
    if (!online) {
      setDashboard(
        buildFallbackDashboard(
          repos,
          inbox,
          tasks,
          jobs,
          lastCacheHit,
          localCacheHits,
          localCacheMisses,
          localInvalidations
        )
      );
    }
  }, [
    online,
    repos,
    inbox,
    tasks,
    jobs,
    lastCacheHit,
    localCacheHits,
    localCacheMisses,
    localInvalidations,
  ]);

  // ---- Handlers ----

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      if (online) {
        if (authMode === 'register') {
          await apiRequest('/auth/register', {
            method: 'POST',
            body: JSON.stringify(authForm),
          });
        }
        const loginRes = await apiRequest<{ access_token: string; user: User }>(
          '/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({
              username: authForm.username || authForm.email,
              password: authForm.password,
            }),
          }
        );
        setToken(loginRes.access_token);
        setUser(loginRes.user);
        localStorage.setItem('devpulse_token', loginRes.access_token);
        localStorage.setItem('devpulse_user', JSON.stringify(loginRes.user));
        setShowAuthModal(false);
        notify(`Welcome, @${loginRes.user.username}!`);
        await syncWithBackend(loginRes.access_token);
      } else {
        const mockUser: User = {
          id: Date.now(),
          email: authForm.email || `${authForm.username}@devpulse.dev`,
          username: authForm.username || 'dev-user',
          name: authForm.name || authForm.username || 'Developer',
          github_username: authForm.username || 'dev-user',
          avatar_url: '',
          created_at: new Date().toISOString(),
        };
        setUser(mockUser);
        localStorage.setItem('devpulse_user', JSON.stringify(mockUser));
        setShowAuthModal(false);
        notify(`Signed in as @${mockUser.username}`);
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    }
  };

  const handleTestCacheHit = async () => {
    if (online && token) {
      const dash = await apiRequest<DashboardData>('/dashboard', {}, token);
      setDashboard(dash);
      setLastCacheHit(dash.cache_hit);
      notify(
        dash.cache_hit
          ? `Redis Cache HIT on key ${dash.cache_key}`
          : `Cache MISS — populated ${dash.cache_key} (TTL 60s)`
      );
    } else {
      setLastCacheHit(true);
      setLocalCacheHits((h) => h + 1);
      notify('Cache HIT on dashboard:user:1:v1 (served in 0.4ms)');
    }
  };

  const handleInvalidateCache = async () => {
    if (online && token) {
      await apiRequest('/dashboard/invalidate-cache', { method: 'POST' }, token);
      const dash = await apiRequest<DashboardData>(
        '/dashboard?refresh=true',
        {},
        token
      );
      setDashboard(dash);
      setLastCacheHit(false);
      notify('Invalidated dashboard:* cache keys! Fresh data aggregated from PostgreSQL.');
    } else {
      setLastCacheHit(false);
      setLocalCacheMisses((m) => m + 1);
      setLocalInvalidations((inv) => inv + 1);
      notify('Invalidated dashboard:user:1:v1 cache! Next read fetched from source of truth.');
    }
  };

  const handleInboxAction = async (
    item: InboxItem,
    action: 'read' | 'unread' | 'snooze' | 'resolve'
  ) => {
    if (online && token) {
      try {
        const updated = await apiRequest<InboxItem>(
          `/inbox/${item.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ action, snooze_hours: 4 }),
          },
          token
        );
        setInbox((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
        notify(`Inbox item marked as ${updated.status}`);
        return;
      } catch {
        // fallback below
      }
    }
    const nextStatus =
      action === 'snooze'
        ? 'snoozed'
        : action === 'resolve'
        ? 'resolved'
        : action;
    setInbox((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, status: nextStatus } : i))
    );
    notify(`Inbox item marked as ${nextStatus}`);
  };

  const handleRecomputeInbox = async () => {
    if (online && token) {
      const res = await apiRequest<{ items: InboxItem[] }>(
        '/inbox/recompute',
        { method: 'POST' },
        token
      );
      setInbox(res.items || []);
      notify('Recomputed deterministic priority scores for all inbox items!');
    } else {
      setInbox((prev) =>
        [...prev].sort((a, b) => b.priority_score - a.priority_score)
      );
      notify('Recomputed deterministic priority scores across workspace signals!');
    }
  };

  const handleConnectRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoForm.full_name.trim()) return;

    if (online && token) {
      try {
        const res = await apiRequest<{ repository: Repository; sync_job: JobRun }>(
          '/repositories',
          {
            method: 'POST',
            body: JSON.stringify({
              org_id: activeOrg.id,
              ...newRepoForm,
            }),
          },
          token
        );
        setRepos((prev) => [res.repository, ...prev]);
        setSelectedRepoId(res.repository.id);
        if (res.sync_job) {
          setJobs((prev) => [res.sync_job, ...prev]);
        }
        setShowConnectRepoModal(false);
        setNewRepoForm({ full_name: '', description: '', language: 'Go', importance: 18 });
        notify(`Connected ${res.repository.full_name} & queued github.initial_sync job!`);
        setTimeout(() => syncWithBackend(), 900);
        return;
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Failed to connect repository');
        return;
      }
    }

    const parts = newRepoForm.full_name.trim().split('/');
    const owner = parts.length > 1 ? parts[0] : user?.username || 'alex-dev';
    const name = parts.length > 1 ? parts[1] : parts[0];
    const fullName = `${owner}/${name}`;
    const newRepo: Repository = {
      id: Date.now(),
      github_id: Date.now(),
      org_id: activeOrg.id,
      full_name: fullName,
      name,
      owner,
      description:
        newRepoForm.description ||
        `Connected GitHub repository ${fullName} monitored by DevPulse`,
      default_branch: 'main',
      html_url: `https://github.com/${fullName}`,
      language: newRepoForm.language,
      stars: 19,
      open_issues_count: 2,
      open_prs_count: 1,
      ci_reliability: 96.5,
      importance: newRepoForm.importance,
      last_synced_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    setRepos((prev) => [newRepo, ...prev]);
    setSelectedRepoId(newRepo.id);
    setJobs((prev) => [
      {
        id: Date.now(),
        job_type: 'github.initial_sync',
        payload: JSON.stringify({ repo_id: newRepo.id, full_name: fullName }),
        status: 'completed',
        attempts: 1,
        max_attempts: 3,
        error: '',
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    setShowConnectRepoModal(false);
    setNewRepoForm({ full_name: '', description: '', language: 'Go', importance: 18 });
    notify(`Connected ${fullName} & completed initial sync!`);
  };

  const handleSyncRepo = async (repo: Repository) => {
    if (online && token) {
      const res = await apiRequest<{ message: string; job: JobRun }>(
        `/repositories/${repo.id}/sync`,
        { method: 'POST' },
        token
      );
      if (res.job) setJobs((prev) => [res.job, ...prev]);
      notify(res.message);
      setTimeout(() => syncWithBackend(), 800);
    } else {
      const syncJob: JobRun = {
        id: Date.now(),
        job_type: 'github.initial_sync',
        payload: JSON.stringify({ repo_id: repo.id, full_name: repo.full_name }),
        status: 'completed',
        attempts: 1,
        max_attempts: 3,
        error: '',
        created_at: new Date().toISOString(),
      };
      setJobs((prev) => [syncJob, ...prev]);
      setRepos((prev) =>
        prev.map((r) =>
          r.id === repo.id ? { ...r, last_synced_at: new Date().toISOString() } : r
        )
      );
      notify(`Synced ${repo.full_name} via background worker!`);
    }
  };

  const handleCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIssueForm.title.trim()) return;

    if (online && token) {
      const created = await apiRequest<Issue>(
        `/repositories/${selectedRepoId}/issues`,
        {
          method: 'POST',
          body: JSON.stringify(newIssueForm),
        },
        token
      );
      setIssues((prev) => [created, ...prev]);
      setShowNewIssueModal(false);
      setNewIssueForm({ title: '', body: '', labels: 'bug,triage' });
      notify(`Created Issue #${created.number} & classified as ${created.ai_category} (${created.ai_priority})`);
      setTimeout(() => syncWithBackend(), 600);
      return;
    }

    const text = (newIssueForm.title + ' ' + newIssueForm.labels).toLowerCase();
    const aiCategory = text.includes('sec')
      ? 'security'
      : text.includes('perf')
      ? 'performance'
      : text.includes('bug')
      ? 'bug'
      : 'feature';
    const aiPriority = aiCategory === 'security' ? 'P0' : aiCategory === 'bug' ? 'P1' : 'P2';
    const newIss: Issue = {
      id: Date.now(),
      repo_id: selectedRepoId,
      github_id: Date.now(),
      number: issues.length + 50,
      title: newIssueForm.title,
      body: newIssueForm.body,
      state: 'open',
      labels: newIssueForm.labels,
      author_login: user?.username || 'alex-dev',
      ai_category: aiCategory,
      ai_priority: aiPriority,
      ai_summary: `AI Suggestion: Classified as ${aiCategory} (${aiPriority}) based on issue title and labels.`,
      opened_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    setIssues((prev) => [newIss, ...prev]);
    setShowNewIssueModal(false);
    setNewIssueForm({ title: '', body: '', labels: 'bug,triage' });
    notify(`Created Issue #${newIss.number} & queued AI classification!`);
  };

  const handleToggleIssueState = async (issue: Issue) => {
    const nextState = issue.state === 'open' ? 'closed' : 'open';
    if (online && token) {
      const updated = await apiRequest<Issue>(
        `/repositories/${issue.repo_id}/issues/${issue.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ state: nextState }),
        },
        token
      );
      setIssues((prev) => prev.map((i) => (i.id === issue.id ? updated : i)));
      notify(`Issue #${issue.number} marked as ${nextState}`);
      return;
    }
    setIssues((prev) =>
      prev.map((i) => (i.id === issue.id ? { ...i, state: nextState } : i))
    );
    notify(`Issue #${issue.number} marked as ${nextState}`);
  };

  const handleSimulateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (online && token) {
      const res = await apiRequest<{
        status: string;
        idempotent: boolean;
        signature: string;
        delivery_id: string;
        message: string;
      }>(
        '/webhooks/github/simulate',
        {
          method: 'POST',
          body: JSON.stringify({
            repo_id: selectedRepoId,
            ...webhookForm,
          }),
        },
        token
      );
      setWebhookResult(res);
      notify(res.message);
      setTimeout(() => syncWithBackend(), 800);
      return;
    }

    const delivId = webhookForm.duplicate
      ? lastDeliveryId
      : `gh-deliv-${Date.now()}`;
    if (!webhookForm.duplicate) {
      setLastDeliveryId(delivId);
    }
    const mockSig =
      'sha256=' +
      Array.from(delivId + webhookForm.event_type)
        .map((c) => c.charCodeAt(0).toString(16))
        .join('')
        .padEnd(64, 'a')
        .slice(0, 64);

    if (webhookForm.duplicate) {
      setWebhookResult({
        status: 'duplicate_ignored',
        idempotent: true,
        signature: mockSig,
        delivery_id: delivId,
        message:
          'Duplicate delivery ID detected! Idempotency guard prevented duplicate state transition.',
      });
      notify('Idempotency check passed: duplicate webhook ignored!');
    } else {
      setWebhookResult({
        status: 'accepted',
        idempotent: false,
        signature: mockSig,
        delivery_id: delivId,
        message:
          'Webhook HMAC-SHA256 verified, delivery persisted, and github.process_event worker job enqueued.',
      });
      setJobs((prev) => [
        {
          id: Date.now(),
          job_type: 'github.process_event',
          payload: JSON.stringify({
            delivery_id: delivId,
            event_type: webhookForm.event_type,
          }),
          status: 'completed',
          attempts: 1,
          max_attempts: 3,
          error: '',
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      notify('Webhook verified & processed by worker!');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskForm.title.trim()) return;

    if (online && token) {
      const created = await apiRequest<TaskItem>(
        '/tasks',
        {
          method: 'POST',
          body: JSON.stringify({
            org_id: activeOrg.id,
            ...newTaskForm,
          }),
        },
        token
      );
      setTasks((prev) => [created, ...prev]);
      setNewTaskForm({
        title: '',
        description: '',
        priority: 'high',
        due_at: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      });
      notify('Created task & updated Developer Inbox priorities!');
      setTimeout(() => syncWithBackend(), 500);
      return;
    }

    const created: TaskItem = {
      id: Date.now(),
      org_id: activeOrg.id,
      title: newTaskForm.title,
      description: newTaskForm.description,
      status: 'todo',
      priority: newTaskForm.priority,
      due_at: new Date(newTaskForm.due_at).toISOString(),
      created_at: new Date().toISOString(),
    };
    setTasks((prev) => [created, ...prev]);
    setNewTaskForm({
      title: '',
      description: '',
      priority: 'high',
      due_at: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    });
    notify('Created workspace task!');
  };

  const handleUpdateTaskStatus = async (
    task: TaskItem,
    status: 'todo' | 'in_progress' | 'blocked' | 'done'
  ) => {
    if (online && token) {
      const updated = await apiRequest<TaskItem>(
        `/tasks/${task.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        },
        token
      );
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
      notify(`Task status updated to ${status}`);
      return;
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, status } : t))
    );
    notify(`Task status updated to ${status}`);
  };

  const handleDeleteTask = async (taskId: number) => {
    if (online && token) {
      await apiRequest(`/tasks/${taskId}`, { method: 'DELETE' }, token);
    }
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    notify('Task deleted');
  };

  const handleTriggerJob = async (jobType: string, simulateFail: boolean) => {
    if (online && token) {
      const job = await apiRequest<JobRun>(
        '/jobs/trigger',
        {
          method: 'POST',
          body: JSON.stringify({
            job_type: jobType,
            repo_id: selectedRepoId,
            issue_id: issues[0]?.id || 1,
            simulate_fail: simulateFail,
          }),
        },
        token
      );
      setJobs((prev) => [job, ...prev]);
      notify(
        simulateFail
          ? `Triggered ${jobType} with simulated 429 failure — watch exponential backoff!`
          : `Queued worker job ${jobType}`
      );
      setTimeout(() => syncWithBackend(), 1200);
      setTimeout(() => syncWithBackend(), 3500);
      return;
    }

    const newJob: JobRun = {
      id: Date.now(),
      job_type: jobType,
      payload: JSON.stringify({
        repo_id: selectedRepoId,
        simulate_fail: simulateFail,
      }),
      status: simulateFail ? 'dead_letter' : 'completed',
      attempts: simulateFail ? 3 : 1,
      max_attempts: 3,
      error: simulateFail
        ? 'GitHub API 429 Too Many Requests: secondary rate limit exceeded (Retry-After: backoff)'
        : '',
      created_at: new Date().toISOString(),
    };
    setJobs((prev) => [newJob, ...prev]);
    notify(
      simulateFail
        ? `Job failed after 3 exponential backoff attempts -> moved to dead_letter`
        : `Job ${jobType} completed`
    );
  };

  const handleRetryJob = async (job: JobRun) => {
    if (online && token) {
      const updated = await apiRequest<JobRun>(
        `/jobs/${job.id}/retry`,
        { method: 'POST' },
        token
      );
      setJobs((prev) => prev.map((j) => (j.id === job.id ? updated : j)));
      notify(`Job #${job.id} reset and re-queued!`);
      setTimeout(() => syncWithBackend(), 900);
      return;
    }
    setJobs((prev) =>
      prev.map((j) =>
        j.id === job.id
          ? { ...j, status: 'completed', attempts: 1, error: '' }
          : j
      )
    );
    notify(`Job #${job.id} retried and completed!`);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberForm.username.trim()) return;
    if (online && token) {
      try {
        const added = await apiRequest<Member>(
          `/organizations/${activeOrg.id}/members`,
          {
            method: 'POST',
            body: JSON.stringify(newMemberForm),
          },
          token
        );
        setMembers((prev) => [...prev, added]);
        setNewMemberForm({ username: '', role: 'member' });
        notify(`Added @${added.username} as ${added.role}`);
        return;
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Could not add member');
        return;
      }
    }
    const mockMember: Member = {
      id: Date.now(),
      user_id: Date.now(),
      username: newMemberForm.username,
      email: `${newMemberForm.username}@devpulse.dev`,
      name: newMemberForm.username,
      role: newMemberForm.role,
      created_at: new Date().toISOString(),
    };
    setMembers((prev) => [...prev, mockMember]);
    setNewMemberForm({ username: '', role: 'member' });
    notify(`Added @${mockMember.username} with RBAC role '${mockMember.role}'`);
  };

  // ---- Memoized Filtered Lists (useMemo as required by Section 5) ----

  const filteredInbox = useMemo(() => {
    return inbox
      .filter((item) => {
        if (inboxSignalFilter !== 'all' && item.signal_type !== inboxSignalFilter) {
          return false;
        }
        if (inboxStatusFilter === 'active') {
          if (item.status === 'resolved') return false;
        } else if (inboxStatusFilter !== 'all' && item.status !== inboxStatusFilter) {
          return false;
        }
        if (inboxSearch.trim()) {
          const q = inboxSearch.toLowerCase();
          return (
            item.title.toLowerCase().includes(q) ||
            item.subtitle.toLowerCase().includes(q) ||
            item.repo_full_name.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.priority_score - a.priority_score);
  }, [inbox, inboxSignalFilter, inboxStatusFilter, inboxSearch]);

  const filteredIssues = useMemo(() => {
    return issues.filter((iss) => {
      if (issueStateFilter !== 'all' && iss.state !== issueStateFilter) return false;
      if (issueCategoryFilter !== 'all' && iss.ai_category !== issueCategoryFilter)
        return false;
      if (issueSearch.trim()) {
        const q = issueSearch.toLowerCase();
        return (
          iss.title.toLowerCase().includes(q) ||
          iss.labels.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [issues, issueStateFilter, issueCategoryFilter, issueSearch]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (taskStatusFilter !== 'all' && t.status !== taskStatusFilter) return false;
      if (taskPriorityFilter !== 'all' && t.priority !== taskPriorityFilter)
        return false;
      return true;
    });
  }, [tasks, taskStatusFilter, taskPriorityFilter]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read_at).length,
    [notifications]
  );

  const selectedRepo = useMemo(
    () => repos.find((r) => r.id === selectedRepoId) || repos[0] || FALLBACK_REPOS[0],
    [repos, selectedRepoId]
  );

  return (
    <div className="dp-layout">
      {/* Sidebar Navigation */}
      <aside className="dp-sidebar">
        <div className="dp-brand">
          <div className="dp-logo">DP</div>
          <div>
            <div className="dp-brand-title">DevPulse</div>
            <div className="dp-brand-sub">Workflow & Issue Intelligence</div>
          </div>
        </div>

        <div className="dp-workspace-switcher">
          <div className="ws-label">ACTIVE WORKSPACE (RBAC)</div>
          <select
            className="ws-select"
            value={activeOrg.id}
            onChange={(e) => {
              const found = orgs.find((o) => o.id === Number(e.target.value));
              if (found) setActiveOrg(found);
            }}
          >
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.role})
              </option>
            ))}
          </select>
        </div>

        <nav className="dp-nav">
          <button
            className={`dp-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <span>📊</span> Dashboard
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'inbox' ? 'active' : ''}`}
            onClick={() => setActiveTab('inbox')}
          >
            <span>📥</span> Developer Inbox
            <span className="nav-badge">
              {inbox.filter((i) => i.status === 'unread').length}
            </span>
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'repositories' ? 'active' : ''}`}
            onClick={() => setActiveTab('repositories')}
          >
            <span>📦</span> Repositories & Webhooks
            <span className="nav-badge-muted">{repos.length}</span>
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'tasks' ? 'active' : ''}`}
            onClick={() => setActiveTab('tasks')}
          >
            <span>✅</span> Tasks & Projects
            <span className="nav-badge-muted">
              {tasks.filter((t) => t.status !== 'done').length}
            </span>
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => setActiveTab('analytics')}
          >
            <span>📈</span> Repo Health Analytics
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'workers' ? 'active' : ''}`}
            onClick={() => setActiveTab('workers')}
          >
            <span>⚙️</span> Workers & Queues
          </button>
          <button
            className={`dp-nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <span>🔔</span> Notifications & RBAC
            {unreadNotifCount > 0 && (
              <span className="nav-badge">{unreadNotifCount}</span>
            )}
          </button>
        </nav>

        <div className="dp-sidebar-footer">
          <div className="sys-pill">
            <span className={`status-dot ${online ? 'online' : 'sim'}`} />
            <span>
              {online ? `Go API Online (${cacheMode})` : 'Interactive Local Mode'}
            </span>
          </div>
          <div className="user-card">
            <div className="user-avatar">
              {(user?.username || 'A').slice(0, 2).toUpperCase()}
            </div>
            <div className="user-meta">
              <div className="user-name">{user?.name || 'Alex Rivera'}</div>
              <div className="user-handle">@{user?.username || 'alex-dev'}</div>
            </div>
            <button
              className="btn-ghost-sm"
              onClick={() => setShowAuthModal(true)}
            >
              Switch
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="dp-main">
        {/* Top Header */}
        <header className="dp-header">
          <div>
            <h1 className="page-title">
              {activeTab === 'dashboard' && 'Engineering Command Center'}
              {activeTab === 'inbox' && 'Developer Attention Inbox'}
              {activeTab === 'repositories' && 'Connected Repositories, Issues & Webhooks'}
              {activeTab === 'tasks' && 'Workspace Tasks & Execution'}
              {activeTab === 'analytics' && 'Repository Health & Velocity Analytics'}
              {activeTab === 'workers' && 'Async Queue, Retries & Worker Observability'}
              {activeTab === 'settings' && 'Notifications Feed & Workspace RBAC'}
            </h1>
            <p className="page-subtitle">
              {activeOrg.name} • Role: <strong className="uppercase">{activeOrg.role}</strong> •{' '}
              {repos.length} repositories monitored
            </p>
          </div>
          <div className="header-actions">
            <button
              className="btn-secondary"
              onClick={() => {
                checkHealth();
                syncWithBackend();
                notify('Refreshed state');
              }}
            >
              ↻ Sync Workspace
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                setActiveTab('repositories');
                setShowConnectRepoModal(true);
              }}
            >
              + Connect GitHub Repo
            </button>
          </div>
        </header>

        {toast && <div className="dp-toast">{toast}</div>}

        {/* ==================== 1. DASHBOARD VIEW ==================== */}
        {activeTab === 'dashboard' && (
          <div className="dp-content-stack">
            {/* Redis Cache-Aside Live Bar */}
            <div className="redis-cache-banner">
              <div className="redis-info">
                <span
                  className={`cache-badge ${
                    dashboard.cache_hit ? 'hit' : 'miss'
                  }`}
                >
                  {dashboard.cache_hit ? '⚡ CACHE HIT' : '🗄️ CACHE MISS (DB AGGREGATED)'}
                </span>
                <span className="cache-key">
                  Key: <code>{dashboard.cache_key}</code> (TTL: {dashboard.cache_ttl_s}s)
                </span>
                <span className="cache-meta">
                  Hits: <strong>{dashboard.cache_stats?.hits ?? localCacheHits}</strong> • Misses:{' '}
                  <strong>{dashboard.cache_stats?.misses ?? localCacheMisses}</strong> • Invalidations:{' '}
                  <strong>{dashboard.cache_stats?.invalidations ?? localInvalidations}</strong>
                </span>
              </div>
              <div className="redis-actions">
                <button className="btn-xs" onClick={handleTestCacheHit}>
                  Test Cache Hit
                </button>
                <button
                  className="btn-xs btn-danger-outline"
                  onClick={handleInvalidateCache}
                >
                  Invalidate Cache
                </button>
              </div>
            </div>

            {/* KPI Grid */}
            <div className="kpi-grid">
              <div className="kpi-card" onClick={() => setActiveTab('inbox')}>
                <div className="kpi-label">Actionable Inbox</div>
                <div className="kpi-value text-amber">
                  {dashboard.kpis.actionable_inbox}
                </div>
                <div className="kpi-foot">Ranked by priority score</div>
              </div>
              <div
                className="kpi-card"
                onClick={() => setActiveTab('repositories')}
              >
                <div className="kpi-label">Open Pull Requests</div>
                <div className="kpi-value text-indigo">
                  {dashboard.kpis.open_prs}
                </div>
                <div className="kpi-foot">Across {dashboard.kpis.connected_repos} repos</div>
              </div>
              <div
                className="kpi-card"
                onClick={() => setActiveTab('repositories')}
              >
                <div className="kpi-label">Open Issues</div>
                <div className="kpi-value text-cyan">
                  {dashboard.kpis.open_issues}
                </div>
                <div className="kpi-foot">AI-classified & triaged</div>
              </div>
              <div
                className="kpi-card"
                onClick={() => setActiveTab('analytics')}
              >
                <div className="kpi-label">Avg CI Reliability</div>
                <div className="kpi-value text-emerald">
                  {dashboard.kpis.avg_ci_reliability}%
                </div>
                <div className="kpi-foot">Workflow pass ratio</div>
              </div>
              <div className="kpi-card" onClick={() => setActiveTab('tasks')}>
                <div className="kpi-label">Active Workload</div>
                <div className="kpi-value">
                  {dashboard.kpis.workload_total}
                </div>
                <div className="kpi-foot">
                  {dashboard.kpis.open_tasks} tasks + PRs + issues
                </div>
              </div>
            </div>

            {/* AI Weekly Summary Banner (Section 17 Optional AI Layer) */}
            <div className="ai-recap-card">
              <div className="ai-recap-header">
                <span className="ai-badge">✨ AI WEEKLY ENGINEERING PULSE (ASYNC SUGGESTION)</span>
                <span className="ai-timestamp">
                  Deterministic metrics + AI synthesis
                </span>
              </div>
              <h3 className="ai-headline">{dashboard.ai_recap.headline}</h3>
              <p className="ai-summary">{dashboard.ai_recap.summary}</p>
              <ul className="ai-highlights">
                {dashboard.ai_recap.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>

            {/* Two-Column Split: Top Priority Inbox & Connected Repositories */}
            <div className="split-grid">
              <div className="panel-card">
                <div className="panel-header">
                  <h2>🔥 Top Developer Attention Items</h2>
                  <button
                    className="btn-link"
                    onClick={() => setActiveTab('inbox')}
                  >
                    Open Full Inbox →
                  </button>
                </div>
                <div className="inbox-compact-list">
                  {filteredInbox.slice(0, 4).map((item) => (
                    <div key={item.id} className="inbox-compact-row">
                      <div className="score-pill">{item.priority_score}</div>
                      <div className="inbox-compact-body">
                        <div className="inbox-compact-title">{item.title}</div>
                        <div className="inbox-compact-sub">{item.subtitle}</div>
                        <div className="inbox-compact-exp">
                          <code>{item.explanation}</code>
                        </div>
                      </div>
                      <span className={`signal-tag ${item.signal_type}`}>
                        {item.signal_type.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h2>📦 Connected Repositories Health</h2>
                  <button
                    className="btn-link"
                    onClick={() => setActiveTab('repositories')}
                  >
                    Manage Repos →
                  </button>
                </div>
                <div className="repo-compact-list">
                  {repos.map((repo) => (
                    <div key={repo.id} className="repo-card-row">
                      <div>
                        <div className="repo-title-line">
                          <strong>{repo.full_name}</strong>
                          <span className="lang-tag">{repo.language}</span>
                        </div>
                        <div className="repo-sub-line">{repo.description}</div>
                        <div className="repo-stats-line">
                          <span>🔴 {repo.open_issues_count} open issues</span>
                          <span>🟣 {repo.open_prs_count} open PRs</span>
                          <span>
                            ✅ CI: <strong>{repo.ci_reliability}%</strong>
                          </span>
                        </div>
                      </div>
                      <div className="repo-row-actions">
                        <button
                          className="btn-xs"
                          onClick={() => handleSyncRepo(repo)}
                        >
                          ↻ Sync
                        </button>
                        <button
                          className="btn-xs"
                          onClick={() => {
                            setSelectedRepoId(repo.id);
                            setActiveTab('analytics');
                          }}
                        >
                          Metrics
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 2. DEVELOPER INBOX VIEW ==================== */}
        {activeTab === 'inbox' && (
          <div className="dp-content-stack">
            <div className="filter-bar">
              <input
                type="text"
                className="dp-input"
                placeholder="Search attention signals, PRs, issues, repositories..."
                value={inboxSearch}
                onChange={(e) => setInboxSearch(e.target.value)}
              />
              <select
                className="dp-select"
                value={inboxSignalFilter}
                onChange={(e) => setInboxSignalFilter(e.target.value)}
              >
                <option value="all">All Signal Types</option>
                <option value="ci_failure">🚨 CI Failure</option>
                <option value="pr_needs_review">👀 PR Needs Review</option>
                <option value="old_issue">🐛 Aging / Security Issue</option>
                <option value="task_due_soon">⏰ Task Due Soon</option>
              </select>
              <select
                className="dp-select"
                value={inboxStatusFilter}
                onChange={(e) => setInboxStatusFilter(e.target.value)}
              >
                <option value="active">Active (Unread + Read + Snoozed)</option>
                <option value="unread">Unread Only</option>
                <option value="snoozed">Snoozed</option>
                <option value="resolved">Resolved</option>
                <option value="all">All Statuses</option>
              </select>
              <button className="btn-secondary" onClick={handleRecomputeInbox}>
                ⚡ Recompute Priority Scores
              </button>
            </div>

            <div className="formula-callout">
              <strong>Deterministic Priority Formula (Section 10):</strong>{' '}
              <code>
                score = urgency + age_weight + direct_assignment + blocking_factor +
                repository_weight
              </code>{' '}
              — click any item to inspect its factor breakdown.
            </div>

            <div className="inbox-list">
              {filteredInbox.length === 0 ? (
                <div className="empty-box">
                  🎉 Inbox Zero! No attention signals match your current filters.
                </div>
              ) : (
                filteredInbox.map((item) => {
                  const isExpanded = expandedInboxId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`inbox-card ${item.status}`}
                      onClick={() =>
                        setExpandedInboxId(isExpanded ? null : item.id)
                      }
                    >
                      <div className="inbox-card-main">
                        <div className="priority-score-box">
                          <div className="score-num">{item.priority_score}</div>
                          <div className="score-lbl">SCORE</div>
                        </div>

                        <div className="inbox-card-info">
                          <div className="inbox-badges-row">
                            <span className={`signal-tag ${item.signal_type}`}>
                              {item.signal_type.replace(/_/g, ' ')}
                            </span>
                            <span className="repo-pill">{item.repo_full_name}</span>
                            <span className={`status-pill ${item.status}`}>
                              {item.status}
                            </span>
                          </div>
                          <h3 className="inbox-title">{item.title}</h3>
                          <p className="inbox-subtitle">{item.subtitle}</p>
                        </div>

                        <div
                          className="inbox-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {item.status === 'unread' ? (
                            <button
                              className="btn-xs"
                              onClick={() => handleInboxAction(item, 'read')}
                            >
                              Mark Read
                            </button>
                          ) : (
                            <button
                              className="btn-xs"
                              onClick={() => handleInboxAction(item, 'unread')}
                            >
                              Unread
                            </button>
                          )}
                          <button
                            className="btn-xs"
                            onClick={() => handleInboxAction(item, 'snooze')}
                          >
                            Snooze 4h
                          </button>
                          <button
                            className="btn-xs btn-success"
                            onClick={() => handleInboxAction(item, 'resolve')}
                          >
                            ✓ Resolve
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="inbox-expanded">
                          <div className="exp-title">
                            Why this item is ranked #{item.priority_score} (Factor
                            Breakdown):
                          </div>
                          <PriorityBreakdownBar item={item} />
                          <div className="exp-formula">{item.explanation}</div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ==================== 3. REPOSITORIES, ISSUES, PRS & WEBHOOKS ==================== */}
        {activeTab === 'repositories' && (
          <div className="dp-content-stack">
            <div className="repo-selector-strip">
              {repos.map((r) => (
                <div
                  key={r.id}
                  className={`repo-tab-card ${
                    r.id === selectedRepo.id ? 'selected' : ''
                  }`}
                  onClick={() => setSelectedRepoId(r.id)}
                >
                  <div className="repo-tab-top">
                    <strong>{r.full_name}</strong>
                    <span className="lang-tag">{r.language}</span>
                  </div>
                  <div className="repo-tab-metrics">
                    <span>Issues: {r.open_issues_count}</span>
                    <span>PRs: {r.open_prs_count}</span>
                    <span>CI: {r.ci_reliability}%</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="subtab-bar">
              <div className="subtab-group">
                <button
                  className={`subtab-btn ${
                    repoSubTab === 'issues' ? 'active' : ''
                  }`}
                  onClick={() => setRepoSubTab('issues')}
                >
                  🐛 Issues ({issues.length})
                </button>
                <button
                  className={`subtab-btn ${repoSubTab === 'prs' ? 'active' : ''}`}
                  onClick={() => setRepoSubTab('prs')}
                >
                  🔀 Pull Requests ({prs.length})
                </button>
                <button
                  className={`subtab-btn ${
                    repoSubTab === 'webhooks' ? 'active' : ''
                  }`}
                  onClick={() => setRepoSubTab('webhooks')}
                >
                  🔐 Webhook Ingestion & Simulator
                </button>
              </div>
              <div className="subtab-actions">
                <button
                  className="btn-secondary"
                  onClick={() => handleSyncRepo(selectedRepo)}
                >
                  ↻ Run Initial Sync Job
                </button>
                {repoSubTab === 'issues' && (
                  <button
                    className="btn-primary"
                    onClick={() => setShowNewIssueModal(true)}
                  >
                    + New Issue
                  </button>
                )}
              </div>
            </div>

            {repoSubTab === 'issues' && (
              <div className="panel-card">
                <div className="filter-bar">
                  <input
                    type="text"
                    className="dp-input"
                    placeholder="Filter issues by title or label..."
                    value={issueSearch}
                    onChange={(e) => setIssueSearch(e.target.value)}
                  />
                  <select
                    className="dp-select"
                    value={issueStateFilter}
                    onChange={(e) => setIssueStateFilter(e.target.value)}
                  >
                    <option value="all">All States</option>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                  <select
                    className="dp-select"
                    value={issueCategoryFilter}
                    onChange={(e) => setIssueCategoryFilter(e.target.value)}
                  >
                    <option value="all">All AI Categories</option>
                    <option value="security">Security</option>
                    <option value="bug">Bug</option>
                    <option value="performance">Performance</option>
                    <option value="feature">Feature</option>
                    <option value="reliability">Reliability</option>
                  </select>
                </div>

                <table className="dp-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Issue Title & AI Suggestion</th>
                      <th>Labels</th>
                      <th>AI Triage</th>
                      <th>State</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIssues.map((iss) => (
                      <tr key={iss.id}>
                        <td className="mono">#{iss.number}</td>
                        <td>
                          <div className="table-primary">{iss.title}</div>
                          <div className="table-ai-note">
                            ✨ {iss.ai_summary || 'Classified by async worker'}
                          </div>
                        </td>
                        <td>
                          <div className="tag-list">
                            {iss.labels
                              .split(',')
                              .filter(Boolean)
                              .map((l) => (
                                <span key={l} className="label-chip">
                                  {l}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td>
                          <span className={`prio-chip ${iss.ai_priority}`}>
                            {iss.ai_priority || 'P2'}
                          </span>{' '}
                          <span className="cat-chip">
                            {iss.ai_category || 'feature'}
                          </span>
                        </td>
                        <td>
                          <span className={`state-badge ${iss.state}`}>
                            {iss.state}
                          </span>
                        </td>
                        <td>
                          <button
                            className="btn-xs"
                            onClick={() => handleToggleIssueState(iss)}
                          >
                            {iss.state === 'open' ? 'Close' : 'Reopen'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {repoSubTab === 'prs' && (
              <div className="panel-card">
                <table className="dp-table">
                  <thead>
                    <tr>
                      <th>PR #</th>
                      <th>Pull Request & AI Risk Notes</th>
                      <th>Author / Reviewer</th>
                      <th>Diff Scope</th>
                      <th>CI Status</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prs.map((pr) => (
                      <tr key={pr.id}>
                        <td className="mono">#{pr.number}</td>
                        <td>
                          <div className="table-primary">{pr.title}</div>
                          <div className="table-ai-note">
                            🛡️ {pr.ai_risk_notes || pr.ai_summary}
                          </div>
                        </td>
                        <td>
                          <div>@{pr.author_login}</div>
                          <div className="muted-xs">
                            Reviewer: @{pr.requested_reviewer}
                          </div>
                        </td>
                        <td className="mono">
                          <span className="text-emerald">+{pr.additions}</span> /{' '}
                          <span className="text-danger">-{pr.deletions}</span> (
                          {pr.files_changed} files)
                        </td>
                        <td>
                          <span className={`ci-badge ${pr.ci_state}`}>
                            {pr.ci_state === 'success'
                              ? '✓ Passing'
                              : '✗ Failing'}
                          </span>
                        </td>
                        <td>
                          <span className={`state-badge ${pr.state}`}>
                            {pr.state}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {repoSubTab === 'webhooks' && (
              <div className="panel-card">
                <h2>🔐 GitHub Webhook Security & Idempotency Simulator</h2>
                <p className="muted-sm">
                  Tests the 6-step flow from Section 9: Raw Body Read →{' '}
                  <code>X-Hub-Signature-256</code> HMAC Verification → Delivery ID
                  Idempotency Check → Persist Event → Enqueue Worker Job → Return
                  202 Accepted.
                </p>

                <form className="webhook-sim-form" onSubmit={handleSimulateWebhook}>
                  <div className="form-row">
                    <div className="form-group">
                      <label>GitHub Event Type</label>
                      <select
                        className="dp-select"
                        value={webhookForm.event_type}
                        onChange={(e) =>
                          setWebhookForm({
                            ...webhookForm,
                            event_type: e.target.value,
                          })
                        }
                      >
                        <option value="workflow_run">workflow_run (CI State)</option>
                        <option value="pull_request">pull_request</option>
                        <option value="issues">issues</option>
                        <option value="release">release</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Action</label>
                      <select
                        className="dp-select"
                        value={webhookForm.action}
                        onChange={(e) =>
                          setWebhookForm({ ...webhookForm, action: e.target.value })
                        }
                      >
                        <option value="failed">failed</option>
                        <option value="opened">opened</option>
                        <option value="synchronize">synchronize</option>
                        <option value="published">published</option>
                      </select>
                    </div>
                    <div className="form-group flex-2">
                      <label>Event Title / Summary</label>
                      <input
                        type="text"
                        className="dp-input"
                        value={webhookForm.title}
                        onChange={(e) =>
                          setWebhookForm({ ...webhookForm, title: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="webhook-sim-footer">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={webhookForm.duplicate}
                        onChange={(e) =>
                          setWebhookForm({
                            ...webhookForm,
                            duplicate: e.target.checked,
                          })
                        }
                      />
                      <span>
                        Re-send identical <code>X-GitHub-Delivery</code> ID (Test
                        Idempotency / Duplicate Protection)
                      </span>
                    </label>
                    <button type="submit" className="btn-primary">
                      🚀 Send Signed Webhook Delivery
                    </button>
                  </div>
                </form>

                {webhookResult && (
                  <div
                    className={`webhook-result-box ${
                      webhookResult.idempotent ? 'idempotent' : 'accepted'
                    }`}
                  >
                    <div className="wh-res-header">
                      <strong>
                        Status: {webhookResult.status.toUpperCase()}
                      </strong>
                      <span>
                        HMAC Signature Verified: ✅ • Idempotent Replay:{' '}
                        {webhookResult.idempotent ? 'YES (Deduplicated)' : 'NO (New Event)'}
                      </span>
                    </div>
                    <div className="wh-res-meta">
                      <div>
                        <code>X-GitHub-Delivery: {webhookResult.delivery_id}</code>
                      </div>
                      <div>
                        <code>X-Hub-Signature-256: {webhookResult.signature}</code>
                      </div>
                    </div>
                    <p>{webhookResult.message}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== 4. TASKS & PROJECTS VIEW ==================== */}
        {activeTab === 'tasks' && (
          <div className="dp-content-stack">
            <div className="split-grid">
              <div className="panel-card">
                <h2>➕ Create Engineering Task</h2>
                <form className="task-form" onSubmit={handleCreateTask}>
                  <div className="form-group">
                    <label>Task Title *</label>
                    <input
                      type="text"
                      className="dp-input"
                      placeholder="e.g., Add rate-limit backoff headers to sync worker"
                      value={newTaskForm.title}
                      onChange={(e) =>
                        setNewTaskForm({ ...newTaskForm, title: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Description / Context</label>
                    <textarea
                      className="dp-textarea"
                      rows={3}
                      placeholder="Technical details or PR reference..."
                      value={newTaskForm.description}
                      onChange={(e) =>
                        setNewTaskForm({
                          ...newTaskForm,
                          description: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Priority</label>
                      <select
                        className="dp-select"
                        value={newTaskForm.priority}
                        onChange={(e) =>
                          setNewTaskForm({
                            ...newTaskForm,
                            priority: e.target.value as
                              | 'low'
                              | 'medium'
                              | 'high'
                              | 'urgent',
                          })
                        }
                      >
                        <option value="urgent">Urgent (Surfaces in Inbox)</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Due Date</label>
                      <input
                        type="date"
                        className="dp-input"
                        value={newTaskForm.due_at}
                        onChange={(e) =>
                          setNewTaskForm({
                            ...newTaskForm,
                            due_at: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-primary">
                    Create Task
                  </button>
                </form>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h2>📋 Workspace Tasks ({filteredTasks.length})</h2>
                  <div className="inline-filters">
                    <select
                      className="dp-select-sm"
                      value={taskStatusFilter}
                      onChange={(e) => setTaskStatusFilter(e.target.value)}
                    >
                      <option value="all">All Statuses</option>
                      <option value="todo">Todo</option>
                      <option value="in_progress">In Progress</option>
                      <option value="blocked">Blocked</option>
                      <option value="done">Done</option>
                    </select>
                    <select
                      className="dp-select-sm"
                      value={taskPriorityFilter}
                      onChange={(e) => setTaskPriorityFilter(e.target.value)}
                    >
                      <option value="all">All Priorities</option>
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                </div>

                <div className="task-list">
                  {filteredTasks.map((t) => (
                    <div key={t.id} className={`task-row ${t.status}`}>
                      <div className="task-row-info">
                        <div className="task-title-line">
                          <span className={`prio-dot ${t.priority}`}>
                            {t.priority}
                          </span>
                          <strong>{t.title}</strong>
                        </div>
                        <div className="task-desc">{t.description}</div>
                        {t.due_at && (
                          <div className="task-due">
                            Due: {new Date(t.due_at).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                      <div className="task-row-controls">
                        <select
                          className="dp-select-sm"
                          value={t.status}
                          onChange={(e) =>
                            handleUpdateTaskStatus(
                              t,
                              e.target.value as
                                | 'todo'
                                | 'in_progress'
                                | 'blocked'
                                | 'done'
                            )
                          }
                        >
                          <option value="todo">Todo</option>
                          <option value="in_progress">In Progress</option>
                          <option value="blocked">Blocked</option>
                          <option value="done">Done</option>
                        </select>
                        <button
                          className="btn-xs btn-danger-outline"
                          onClick={() => handleDeleteTask(t.id)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 5. ANALYTICS & REPO HEALTH VIEW ==================== */}
        {activeTab === 'analytics' && (
          <div className="dp-content-stack">
            <div className="filter-bar">
              <label>Select Repository:</label>
              <select
                className="dp-select"
                value={selectedRepo.id}
                onChange={(e) => setSelectedRepoId(Number(e.target.value))}
              >
                {repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} ({r.language})
                  </option>
                ))}
              </select>
            </div>

            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">PR Cycle Time</div>
                <div className="kpi-value text-indigo">
                  {analytics.health_metrics.pr_cycle_time_hours}h
                </div>
                <div className="kpi-foot">merged_at - opened_at</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Review Latency</div>
                <div className="kpi-value text-emerald">
                  {analytics.health_metrics.review_latency_hours}h
                </div>
                <div className="kpi-foot">first_review_at - opened_at</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Avg Open Issue Age</div>
                <div className="kpi-value text-amber">
                  {analytics.health_metrics.issue_age_days}d
                </div>
                <div className="kpi-foot">
                  ({analytics.health_metrics.issue_age_hours} hours)
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">CI Reliability</div>
                <div className="kpi-value text-cyan">
                  {analytics.health_metrics.ci_reliability_pct}%
                </div>
                <div className="kpi-foot">successful / total runs</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Release Cadence</div>
                <div className="kpi-value">
                  {analytics.health_metrics.release_cadence_weekly}/wk
                </div>
                <div className="kpi-foot">
                  Workload: {analytics.health_metrics.workload_total} items
                </div>
              </div>
            </div>

            <div className="split-grid">
              <div className="panel-card">
                <h2>📉 14-Day PR Cycle Time vs First Review Latency</h2>
                <VelocityChart data={analytics.daily_series} />
              </div>
              <div className="panel-card">
                <h2>📊 Daily Commit Activity & CI Stability</h2>
                <CommitsBarChart data={analytics.daily_series} />
              </div>
            </div>
          </div>
        )}

        {/* ==================== 6. WORKERS & QUEUE OBSERVABILITY ==================== */}
        {activeTab === 'workers' && (
          <div className="dp-content-stack">
            <div className="panel-card">
              <div className="panel-header">
                <div>
                  <h2>⚙️ Asynchronous Queue & Worker Pool Controls</h2>
                  <p className="muted-sm">
                    Trigger background jobs or simulate transient GitHub 429
                    failures to observe exponential backoff and dead-letter state
                    handling (Section 8 & 13).
                  </p>
                </div>
              </div>
              <div className="worker-btn-grid">
                <button
                  className="btn-secondary"
                  onClick={() =>
                    handleTriggerJob('github.initial_sync', false)
                  }
                >
                  ▶ Run github.initial_sync
                </button>
                <button
                  className="btn-secondary"
                  onClick={() =>
                    handleTriggerJob('metrics.refresh_repo', false)
                  }
                >
                  ▶ Run metrics.refresh_repo
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => handleTriggerJob('ai.classify_issue', false)}
                >
                  ▶ Run ai.classify_issue
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => handleTriggerJob('github.reconcile', false)}
                >
                  ▶ Run github.reconcile
                </button>
                <button
                  className="btn-danger"
                  onClick={() =>
                    handleTriggerJob('github.initial_sync', true)
                  }
                >
                  ⚡ Simulate GitHub 429 Failure (Test Backoff & Dead-Letter)
                </button>
              </div>
            </div>

            <div className="panel-card">
              <h2>📜 Job Runs Audit Log (job_runs table)</h2>
              <table className="dp-table">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Job Type</th>
                    <th>Payload</th>
                    <th>Attempts</th>
                    <th>Status</th>
                    <th>Error / Backoff</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td className="mono">#{j.id}</td>
                      <td>
                        <code>{j.job_type}</code>
                      </td>
                      <td className="mono muted-xs">{j.payload}</td>
                      <td>
                        {j.attempts} / {j.max_attempts}
                      </td>
                      <td>
                        <span className={`job-status ${j.status}`}>
                          {j.status}
                        </span>
                      </td>
                      <td className="text-danger muted-xs">
                        {j.error || '—'}
                      </td>
                      <td>
                        {(j.status === 'dead_letter' ||
                          j.status === 'retrying') && (
                          <button
                            className="btn-xs btn-primary"
                            onClick={() => handleRetryJob(j)}
                          >
                            ↻ Manual Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== 7. NOTIFICATIONS & WORKSPACE RBAC ==================== */}
        {activeTab === 'settings' && (
          <div className="dp-content-stack">
            <div className="split-grid">
              <div className="panel-card">
                <div className="panel-header">
                  <h2>🔔 In-App Notification Feed</h2>
                  <button
                    className="btn-xs"
                    onClick={async () => {
                      if (online && token) {
                        await apiRequest(
                          '/notifications/read-all',
                          { method: 'POST' },
                          token
                        );
                      }
                      setNotifications((prev) =>
                        prev.map((n) => ({
                          ...n,
                          read_at: new Date().toISOString(),
                        }))
                      );
                      notify('All notifications marked as read');
                    }}
                  >
                    Mark All Read
                  </button>
                </div>
                <div className="notif-list">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`notif-row ${n.read_at ? 'read' : 'unread'}`}
                    >
                      <div>
                        <div className="notif-title">{n.title}</div>
                        <div className="notif-msg">{n.message}</div>
                      </div>
                      <span className="muted-xs">
                        {n.read_at ? 'Read' : 'New'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <h2>👥 Workspace RBAC Members ({activeOrg.name})</h2>
                <p className="muted-sm">
                  Every organization-scoped query verifies membership and role (
                  <code>owner</code>, <code>admin</code>, <code>member</code>).
                </p>

                <form className="form-row" onSubmit={handleAddMember}>
                  <input
                    type="text"
                    className="dp-input"
                    placeholder="Username or email..."
                    value={newMemberForm.username}
                    onChange={(e) =>
                      setNewMemberForm({
                        ...newMemberForm,
                        username: e.target.value,
                      })
                    }
                  />
                  <select
                    className="dp-select"
                    value={newMemberForm.role}
                    onChange={(e) =>
                      setNewMemberForm({
                        ...newMemberForm,
                        role: e.target.value as 'owner' | 'admin' | 'member',
                      })
                    }
                  >
                    <option value="member">member</option>
                    <option value="admin">admin</option>
                    <option value="owner">owner</option>
                  </select>
                  <button type="submit" className="btn-primary">
                    Add Member
                  </button>
                </form>

                <table className="dp-table" style={{ marginTop: '14px' }}>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Email</th>
                      <th>RBAC Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong>@{m.username}</strong> ({m.name})
                        </td>
                        <td>{m.email}</td>
                        <td>
                          <span className={`role-badge ${m.role}`}>
                            {m.role}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ==================== MODALS ==================== */}
      {showConnectRepoModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowConnectRepoModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>Connect GitHub Repository</h2>
            <form onSubmit={handleConnectRepo} className="task-form">
              <div className="form-group">
                <label>Repository Full Name (owner/repo) *</label>
                <input
                  type="text"
                  className="dp-input"
                  placeholder="e.g., alex-dev/payment-gateway"
                  value={newRepoForm.full_name}
                  onChange={(e) =>
                    setNewRepoForm({ ...newRepoForm, full_name: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-group">
                <label>Description</label>
                <input
                  type="text"
                  className="dp-input"
                  placeholder="Short service description"
                  value={newRepoForm.description}
                  onChange={(e) =>
                    setNewRepoForm({
                      ...newRepoForm,
                      description: e.target.value,
                    })
                  }
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Primary Language</label>
                  <select
                    className="dp-select"
                    value={newRepoForm.language}
                    onChange={(e) =>
                      setNewRepoForm({
                        ...newRepoForm,
                        language: e.target.value,
                      })
                    }
                  >
                    <option value="Go">Go</option>
                    <option value="TypeScript">TypeScript</option>
                    <option value="Python">Python</option>
                    <option value="Rust">Rust</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Inbox Priority Weight (5–25)</label>
                  <input
                    type="number"
                    min={5}
                    max={25}
                    className="dp-input"
                    value={newRepoForm.importance}
                    onChange={(e) =>
                      setNewRepoForm({
                        ...newRepoForm,
                        importance: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowConnectRepoModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Connect & Start Initial Sync
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showNewIssueModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNewIssueModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>Create Issue in {selectedRepo.full_name}</h2>
            <form onSubmit={handleCreateIssue} className="task-form">
              <div className="form-group">
                <label>Issue Title *</label>
                <input
                  type="text"
                  className="dp-input"
                  placeholder="e.g., Security: validate webhook HMAC signature before parsing"
                  value={newIssueForm.title}
                  onChange={(e) =>
                    setNewIssueForm({ ...newIssueForm, title: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-group">
                <label>Description</label>
                <textarea
                  className="dp-textarea"
                  rows={3}
                  value={newIssueForm.body}
                  onChange={(e) =>
                    setNewIssueForm({ ...newIssueForm, body: e.target.value })
                  }
                />
              </div>
              <div className="form-group">
                <label>Labels (comma-separated)</label>
                <input
                  type="text"
                  className="dp-input"
                  value={newIssueForm.labels}
                  onChange={(e) =>
                    setNewIssueForm({ ...newIssueForm, labels: e.target.value })
                  }
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowNewIssueModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Create & Run AI Classifier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAuthModal && (
        <div className="modal-backdrop" onClick={() => setShowAuthModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>
              {authMode === 'login'
                ? 'Sign In to DevPulse'
                : 'Create Developer Account'}
            </h2>
            {authError && <div className="error-banner">{authError}</div>}
            <form onSubmit={handleAuthSubmit} className="task-form">
              {authMode === 'register' && (
                <>
                  <div className="form-group">
                    <label>Email</label>
                    <input
                      type="email"
                      className="dp-input"
                      value={authForm.email}
                      onChange={(e) =>
                        setAuthForm({ ...authForm, email: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Full Name</label>
                    <input
                      type="text"
                      className="dp-input"
                      value={authForm.name}
                      onChange={(e) =>
                        setAuthForm({ ...authForm, name: e.target.value })
                      }
                    />
                  </div>
                </>
              )}
              <div className="form-group">
                <label>Username</label>
                <input
                  type="text"
                  className="dp-input"
                  value={authForm.username}
                  onChange={(e) =>
                    setAuthForm({ ...authForm, username: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-group">
                <label>Password</label>
                <input
                  type="password"
                  className="dp-input"
                  value={authForm.password}
                  onChange={(e) =>
                    setAuthForm({ ...authForm, password: e.target.value })
                  }
                  required
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    setAuthMode(authMode === 'login' ? 'register' : 'login')
                  }
                >
                  {authMode === 'login'
                    ? 'Need an account? Register'
                    : 'Already have an account? Sign In'}
                </button>
                <button type="submit" className="btn-primary">
                  {authMode === 'login' ? 'Sign In' : 'Register'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
