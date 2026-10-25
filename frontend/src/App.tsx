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
} from './api/devpulse';
import {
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
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { WorkspaceApp } from './components/WorkspaceApp';
import { BellIcon } from './components/Icons';
import './Workspace.css';
import './App.css';

type AppView = 'landing' | 'auth' | 'app';

function parseHashView(hasToken: boolean): { view: AppView; authMode: 'login' | 'register' } {
  if (typeof window === 'undefined') {
    return { view: 'landing', authMode: 'login' };
  }
  const hash = window.location.hash.toLowerCase();
  if (hash === '#app' || hash === '#workspace') {
    if (!hasToken) {
      return { view: 'auth', authMode: 'register' };
    }
    return { view: 'app', authMode: 'login' };
  }
  // If user already has token and navigates to login/register, keep them signed in on landing page
  if (hasToken && (hash === '#register' || hash === '#auth' || hash === '#login')) {
    return { view: 'landing', authMode: 'login' };
  }
  if (hash === '#register') {
    return { view: 'auth', authMode: 'register' };
  }
  if (hash === '#auth' || hash === '#login') {
    return { view: 'auth', authMode: 'login' };
  }
  // Default to landing page on root or section anchors
  return { view: 'landing', authMode: 'login' };
}

export function App() {
  const { online, cacheMode } = useServerStatus();

  // Auth & Workspace State
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('devpulse_token');
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('devpulse_user');
      if (saved && saved !== 'undefined' && saved !== 'null') {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const isAuthenticated = Boolean(
    (token || (typeof window !== 'undefined' && localStorage.getItem('devpulse_token'))) &&
    (user || (typeof window !== 'undefined' && localStorage.getItem('devpulse_user')))
  );

  // Theme State: 'light' | 'dark' (Resume Palette: #050505 rich black)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('devpulse_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {}
    return 'dark';
  });

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('devpulse_theme', next);
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
  }, [theme]);

  // Navigation / View State with Hash synchronization
  const initialNav = parseHashView(Boolean(token));
  const [currentView, setCurrentView] = useState<AppView>(initialNav.view);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialNav.authMode);
  const [toast, setToast] = useState<string | null>(null);

  // Sync browser tab title
  useEffect(() => {
    if (currentView === 'app') {
      document.title = 'DevPulse • Workspace Dashboard';
    } else if (currentView === 'auth') {
      document.title = authMode === 'register' ? 'DevPulse • Sign Up' : 'DevPulse • Sign In';
    } else {
      document.title = 'DevPulse • Engineering Platform';
    }
  }, [currentView, authMode]);

  const navigateTo = useCallback(
    (view: AppView, mode?: 'login' | 'register', replace: boolean = false) => {
      if (mode) setAuthMode(mode);
      setCurrentView(view);
      const targetHash =
        view === 'app'
          ? '#app'
          : view === 'auth'
          ? mode === 'register'
            ? '#register'
            : '#login'
          : '#landing';

      if (window.location.hash !== targetHash) {
        if (replace) {
          const newUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
          window.history.replaceState(null, '', newUrl);
        } else {
          window.location.hash = targetHash;
        }
      }
    },
    []
  );

  const handleOpenWorkspace = useCallback(() => {
    if (token && user) {
      navigateTo('app');
    } else {
      navigateTo('auth', 'register');
    }
  }, [token, user, navigateTo]);

  // Guard workspace access: unauthenticated users cannot access 'app'
  useEffect(() => {
    if (!isAuthenticated && currentView === 'app') {
      navigateTo('auth', 'register', true);
    }
  }, [isAuthenticated, currentView, navigateTo]);

  // Guard auth view: authenticated users should not land on login/signup page; stay signed in on landing page
  useEffect(() => {
    if (isAuthenticated && currentView === 'auth') {
      navigateTo('landing', undefined, true);
    }
  }, [isAuthenticated, currentView, navigateTo]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      const currentToken = token || localStorage.getItem('devpulse_token');
      const currentUser = user || (function () {
        try {
          const s = localStorage.getItem('devpulse_user');
          return s ? JSON.parse(s) : null;
        } catch {
          return null;
        }
      })();
      const isAuthed = Boolean(currentToken && currentUser);

      if (hash === '#app' || hash === '#workspace') {
        if (!isAuthed) {
          navigateTo('auth', 'register', true);
        } else {
          setCurrentView('app');
        }
      } else if (hash === '#register' || hash === '#login' || hash === '#auth') {
        // When logged in, hitting back to auth redirects to landing page with user signed in
        if (isAuthed) {
          navigateTo('landing', undefined, true);
        } else {
          setAuthMode(hash === '#register' ? 'register' : 'login');
          setCurrentView('auth');
        }
      } else {
        // Landing page or section hashes (#features, #board-preview, etc.)
        setCurrentView('landing');
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [token, user, navigateTo]);

  const [orgs, setOrganizations] = useState<Organization[]>([FALLBACK_ORG]);
  const [activeOrg, setActiveOrg] = useState<Organization>(FALLBACK_ORG);
  const [members, setMembers] = useState<Member[]>(FALLBACK_MEMBERS);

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

  // Cache & Analytics State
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

  // Webhook Simulator State
  const [lastDeliveryId, setLastDeliveryId] = useState<string>('gh-deliv-init-112');
  const [webhookResult, setWebhookResult] = useState<{
    status: string;
    idempotent: boolean;
    signature: string;
    delivery_id: string;
    message: string;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  // Sync state with live backend when online
  const syncWithBackend = useCallback(
    async (overrideToken?: string | null) => {
      const activeTok = overrideToken !== undefined ? overrideToken : token;
      if (!activeTok) {
        return;
      }
      try {
        const [dashRes, orgsRes, reposRes, inboxRes, tasksRes, jobsRes, notifsRes] =
          await Promise.all([
            apiRequest<DashboardData>('/dashboard', {}, activeTok),
            apiRequest<Organization[]>('/organizations', {}, activeTok),
            apiRequest<Repository[]>('/repositories', {}, activeTok),
            apiRequest<{ items: InboxItem[] }>('/inbox?status=all', {}, activeTok),
            apiRequest<TaskItem[]>('/tasks', {}, activeTok),
            apiRequest<{ items: JobRun[] }>('/jobs', {}, activeTok),
            apiRequest<{ items: NotificationItem[] }>('/notifications', {}, activeTok),
          ]);

        setDashboard(dashRes);
        setLastCacheHit(dashRes.cache_hit);
        if (orgsRes.length > 0) {
          const orgsWithRole = orgsRes.map((o) => ({
            ...o,
            role: (o.role || 'owner') as 'owner' | 'admin' | 'member',
          }));
          setOrganizations(orgsWithRole);
          setActiveOrg(orgsWithRole[0]);
          const mems = await apiRequest<Member[]>(
            `/organizations/${orgsRes[0].id}/members`,
            {},
            activeTok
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
        // Fallback simulation mode
      }
    },
    [token]
  );

  useEffect(() => {
    if (online && (currentView === 'app' || token)) {
      syncWithBackend();
    }
  }, [online, currentView, token, syncWithBackend]);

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

  // ---- Auth Handlers ----

  const handleLogin = async (credentials: { username: string; password: string }) => {
    if (online) {
      const loginRes = await apiRequest<{ access_token: string; user: User }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify(credentials),
        }
      );
      setToken(loginRes.access_token);
      setUser(loginRes.user);
      localStorage.setItem('devpulse_token', loginRes.access_token);
      localStorage.setItem('devpulse_user', JSON.stringify(loginRes.user));
      navigateTo('app', undefined, true);
      notify(`Welcome back, @${loginRes.user.username}`);
      syncWithBackend(loginRes.access_token).catch(() => {});
    } else {
      const mockUser: User = {
        id: Date.now(),
        email: `${credentials.username}@devpulse.dev`,
        username: credentials.username,
        name: credentials.username,
        github_username: credentials.username,
        avatar_url: `https://api.dicebear.com/7.x/identicon/svg?seed=${credentials.username}`,
        created_at: new Date().toISOString(),
      };
      const simToken = `token-sim-${Date.now()}`;
      setToken(simToken);
      localStorage.setItem('devpulse_token', simToken);
      setUser(mockUser);
      localStorage.setItem('devpulse_user', JSON.stringify(mockUser));
      navigateTo('app', undefined, true);
      notify(`Signed in as @${mockUser.username}`);
    }
  };

  const handleRegister = async (data: {
    email: string;
    username: string;
    name: string;
    password: string;
  }) => {
    if (online) {
      await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      const loginRes = await apiRequest<{ access_token: string; user: User }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            username: data.username,
            password: data.password,
          }),
        }
      );
      setToken(loginRes.access_token);
      setUser(loginRes.user);
      localStorage.setItem('devpulse_token', loginRes.access_token);
      localStorage.setItem('devpulse_user', JSON.stringify(loginRes.user));
      navigateTo('app', undefined, true);
      notify(`Welcome to DevPulse, @${loginRes.user.username}`);
      syncWithBackend(loginRes.access_token).catch(() => {});
    } else {
      const mockUser: User = {
        id: Date.now(),
        email: data.email,
        username: data.username,
        name: data.name || data.username,
        github_username: data.username,
        avatar_url: `https://api.dicebear.com/7.x/identicon/svg?seed=${data.username}`,
        created_at: new Date().toISOString(),
      };
      const simToken = `token-sim-${Date.now()}`;
      setToken(simToken);
      localStorage.setItem('devpulse_token', simToken);
      setUser(mockUser);
      localStorage.setItem('devpulse_user', JSON.stringify(mockUser));
      navigateTo('app', undefined, true);
      notify(`Registered and signed in as @${mockUser.username}`);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('devpulse_token');
    localStorage.removeItem('devpulse_user');
    navigateTo('landing');
    notify('Signed out of workspace');
  };

  // ---- Domain Handlers ----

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
      notify('Cache HIT on dashboard:user:1:v1 (0.4ms)');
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
      notify('Invalidated dashboard:* cache keys! Fresh data loaded from PostgreSQL.');
    } else {
      setLastCacheHit(false);
      setLocalCacheMisses((m) => m + 1);
      setLocalInvalidations((inv) => inv + 1);
      notify('Invalidated cache key dashboard:user:1:v1.');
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
        notify(`Inbox signal marked as ${updated.status}`);
        return;
      } catch {
        // Fallback below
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
    notify(`Inbox signal marked as ${nextStatus}`);
  };

  const handleRecomputeInbox = async () => {
    if (online && token) {
      const res = await apiRequest<{ items: InboxItem[] }>(
        '/inbox/recompute',
        { method: 'POST' },
        token
      );
      setInbox(res.items || []);
      notify('Recomputed priority scores for all inbox items');
    } else {
      setInbox((prev) =>
        [...prev].sort((a, b) => b.priority_score - a.priority_score)
      );
      notify('Recomputed priority scores across workspace signals');
    }
  };

  const handleConnectRepo = async (data: {
    full_name: string;
    description: string;
    language: string;
    importance: number;
  }) => {
    if (!data.full_name.trim()) return;

    if (online && token) {
      try {
        const res = await apiRequest<{ repository: Repository; sync_job: JobRun }>(
          '/repositories',
          {
            method: 'POST',
            body: JSON.stringify({
              org_id: activeOrg.id,
              ...data,
            }),
          },
          token
        );
        setRepos((prev) => [res.repository, ...prev]);
        setSelectedRepoId(res.repository.id);
        if (res.sync_job) {
          setJobs((prev) => [res.sync_job, ...prev]);
        }
        notify(`Connected ${res.repository.full_name} and queued initial sync`);
        setTimeout(() => syncWithBackend(), 900);
        return;
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Failed to connect repository');
        return;
      }
    }

    const parts = data.full_name.trim().split('/');
    const owner = parts.length > 1 ? parts[0] : (user?.username || 'developer');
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
        data.description ||
        `Connected GitHub repository ${fullName} monitored by DevPulse`,
      default_branch: 'main',
      html_url: `https://github.com/${fullName}`,
      language: data.language,
      stars: 19,
      open_issues_count: 2,
      open_prs_count: 1,
      ci_reliability: 96.5,
      importance: data.importance,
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
    notify(`Connected ${fullName} and completed initial sync`);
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
      notify(`Synced ${repo.full_name} via background worker`);
    }
  };

  const handleCreateIssue = async (data: {
    title: string;
    body: string;
    labels: string;
  }) => {
    if (!data.title.trim()) return;

    if (online && token) {
      const created = await apiRequest<Issue>(
        `/repositories/${selectedRepoId}/issues`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
        token
      );
      setIssues((prev) => [created, ...prev]);
      notify(
        `Created Issue #${created.number} (${created.ai_category} • ${created.ai_priority})`
      );
      setTimeout(() => syncWithBackend(), 600);
      return;
    }

    const text = (data.title + ' ' + data.labels).toLowerCase();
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
      title: data.title,
      body: data.body,
      state: 'open',
      labels: data.labels,
      author_login: user?.username || 'developer',
      ai_category: aiCategory,
      ai_priority: aiPriority,
      ai_summary: `Classified as ${aiCategory} (${aiPriority}) based on title and labels.`,
      opened_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    setIssues((prev) => [newIss, ...prev]);
    notify(`Created Issue #${newIss.number} (${aiCategory})`);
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

  const handleSimulateWebhook = async (data: {
    event_type: string;
    action: string;
    title: string;
    duplicate: boolean;
  }) => {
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
            ...data,
          }),
        },
        token
      );
      setWebhookResult(res);
      notify(res.message);
      setTimeout(() => syncWithBackend(), 800);
      return;
    }

    const delivId = data.duplicate ? lastDeliveryId : `gh-deliv-${Date.now()}`;
    if (!data.duplicate) {
      setLastDeliveryId(delivId);
    }
    const mockSig =
      'sha256=' +
      Array.from(delivId + data.event_type)
        .map((c) => c.charCodeAt(0).toString(16))
        .join('')
        .padEnd(64, 'a')
        .slice(0, 64);

    if (data.duplicate) {
      setWebhookResult({
        status: 'duplicate_ignored',
        idempotent: true,
        signature: mockSig,
        delivery_id: delivId,
        message:
          'Duplicate delivery ID detected. Idempotency guard prevented duplicate execution.',
      });
      notify('Duplicate webhook delivery ignored');
    } else {
      setWebhookResult({
        status: 'accepted',
        idempotent: false,
        signature: mockSig,
        delivery_id: delivId,
        message:
          'Webhook HMAC-SHA256 verified, delivery persisted, and worker job enqueued.',
      });
      setJobs((prev) => [
        {
          id: Date.now(),
          job_type: 'github.process_event',
          payload: JSON.stringify({
            delivery_id: delivId,
            event_type: data.event_type,
          }),
          status: 'completed',
          attempts: 1,
          max_attempts: 3,
          error: '',
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      notify('Webhook verified and processed by worker');
    }
  };

  const handleCreateTask = async (data: {
    title: string;
    description: string;
    priority: 'low' | 'medium' | 'high' | 'urgent';
    due_at: string;
  }) => {
    if (!data.title.trim()) return;

    if (online && token) {
      const created = await apiRequest<TaskItem>(
        '/tasks',
        {
          method: 'POST',
          body: JSON.stringify({
            org_id: activeOrg.id,
            ...data,
          }),
        },
        token
      );
      setTasks((prev) => [created, ...prev]);
      notify('Created task');
      setTimeout(() => syncWithBackend(), 500);
      return;
    }

    const created: TaskItem = {
      id: Date.now(),
      org_id: activeOrg.id,
      title: data.title,
      description: data.description,
      status: 'todo',
      priority: data.priority,
      due_at: new Date(data.due_at || Date.now() + 86400000).toISOString(),
      created_at: new Date().toISOString(),
    };
    setTasks((prev) => [created, ...prev]);
    notify('Created workspace task');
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
      notify(`Task updated to ${status}`);
      return;
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, status } : t))
    );
    notify(`Task updated to ${status}`);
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
          ? `Triggered ${jobType} with simulated 429 failure and exponential backoff`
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
        ? 'GitHub API 429 Too Many Requests: secondary rate limit exceeded'
        : '',
      created_at: new Date().toISOString(),
    };
    setJobs((prev) => [newJob, ...prev]);
    notify(
      simulateFail
        ? `Job failed after 3 backoff attempts -> moved to dead_letter`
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
      notify(`Job #${job.id} reset and re-queued`);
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
    notify(`Job #${job.id} retried and completed`);
  };

  const handleAddMember = async (data: {
    username: string;
    role: 'owner' | 'admin' | 'member';
  }) => {
    if (!data.username.trim()) return;
    if (online && token) {
      try {
        const added = await apiRequest<Member>(
          `/organizations/${activeOrg.id}/members`,
          {
            method: 'POST',
            body: JSON.stringify(data),
          },
          token
        );
        setMembers((prev) => [...prev, added]);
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
      username: data.username,
      email: `${data.username}@devpulse.dev`,
      name: data.username,
      role: data.role,
      created_at: new Date().toISOString(),
    };
    setMembers((prev) => [...prev, mockMember]);
    notify(`Added @${mockMember.username} (${mockMember.role})`);
  };

  const handleMarkNotificationRead = async (id: number) => {
    if (online && token) {
      await apiRequest(`/notifications/${id}/read`, { method: 'POST' }, token);
    }
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n))
    );
  };

  const handleMarkAllNotificationsRead = async () => {
    if (online && token) {
      await apiRequest('/notifications/mark-all-read', { method: 'POST' }, token);
    }
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read_at: new Date().toISOString() }))
    );
    notify('All notifications marked as read');
  };

  return (
    <div className="ws-root">
      {/* Toast Notification Banner */}
      {toast && (
        <div className="ws-toast">
          <BellIcon size={16} />
          <span>{toast}</span>
        </div>
      )}

      {/* Screen 1: Marketing / Product Landing Page */}
      {currentView === 'landing' && (
        <LandingPage
          user={user}
          isAuthenticated={isAuthenticated}
          theme={theme}
          onToggleTheme={toggleTheme}
          onGoToAuth={(mode) => navigateTo('auth', mode)}
          onOpenWorkspace={handleOpenWorkspace}
          onLogout={handleLogout}
        />
      )}

      {/* Screen 2: Auth Screen (Login / Register) */}
      {currentView === 'auth' && (
        <AuthPage
          initialMode={authMode}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogin={handleLogin}
          onRegister={handleRegister}
          onBackToLanding={() => navigateTo('landing')}
        />
      )}

      {/* Screen 3: Main Workspace Application Canvas */}
      {currentView === 'app' && user && (
        <WorkspaceApp
          user={user}
          token={token}
          online={online}
          cacheMode={cacheMode}
          activeOrg={activeOrg}
          orgs={orgs}
          onSelectOrg={setActiveOrg}
          repos={repos}
          selectedRepoId={selectedRepoId}
          onSelectRepoId={setSelectedRepoId}
          issues={issues}
          prs={prs}
          inbox={inbox}
          tasks={tasks}
          jobs={jobs}
          notifications={notifications}
          members={members}
          dashboard={dashboard}
          analytics={analytics}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          onGoToLanding={() => navigateTo('landing')}
          onSyncWorkspace={syncWithBackend}
          onTestCacheHit={handleTestCacheHit}
          onInvalidateCache={handleInvalidateCache}
          onInboxAction={handleInboxAction}
          onRecomputeInbox={handleRecomputeInbox}
          onConnectRepo={handleConnectRepo}
          onSyncRepo={handleSyncRepo}
          onCreateIssue={handleCreateIssue}
          onToggleIssueState={handleToggleIssueState}
          onSimulateWebhook={handleSimulateWebhook}
          webhookResult={webhookResult}
          onCreateTask={handleCreateTask}
          onUpdateTaskStatus={handleUpdateTaskStatus}
          onDeleteTask={handleDeleteTask}
          onTriggerJob={handleTriggerJob}
          onRetryJob={handleRetryJob}
          onAddMember={handleAddMember}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        />
      )}
    </div>
  );
}

export default App;
