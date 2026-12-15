import { useState, useEffect, useCallback } from 'react';
import {
  apiRequest,
  ApiError,
  type User,
  type Organization,
  type Repository,
  type CommitItem,
  type Issue,
  type PullRequest,
  type InboxItem,
  type TaskItem,
  type JobRun,
  type NotificationItem,
  type DashboardData,
  type RepoAnalyticsData,
  type Member,
  type GitHubStatusData,
} from './api/devnest';
import {
  useServerStatus,
  createEmptyOrg,
  createEmptyDashboard,
  createEmptyAnalytics,
} from './hooks/useDevNest';
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { type AuthMode } from './utils/authValidation';
import { WorkspaceApp } from './components/WorkspaceApp';
import { BellIcon } from './components/Icons';
import './App.css';
import './Workspace.css';

type AppView = 'landing' | 'auth' | 'app';

function extractResetToken(rawHash: string, searchStr: string): string {
  const hashQ = rawHash.indexOf('?');
  if (hashQ !== -1) {
    const hashParams = new URLSearchParams(rawHash.slice(hashQ + 1));
    const tok = hashParams.get('token');
    if (tok) return tok.trim();
  }
  const searchParams = new URLSearchParams(searchStr);
  return (searchParams.get('token') || '').trim();
}

function parseHashView(hasToken: boolean): {
  view: AppView;
  authMode: AuthMode;
  resetToken: string;
} {
  if (typeof window === 'undefined') {
    return { view: 'landing', authMode: 'login', resetToken: '' };
  }
  const rawHash = window.location.hash || '';
  const hash = rawHash.split('?')[0].toLowerCase();
  const resetToken = extractResetToken(rawHash, window.location.search);

  if (hash === '#reset-password') {
    return { view: 'auth', authMode: 'reset-password', resetToken };
  }
  if (hash === '#forgot-password') {
    return { view: 'auth', authMode: 'forgot-password', resetToken: '' };
  }
  if (hash === '#app' || hash === '#workspace') {
    if (!hasToken) {
      return { view: 'auth', authMode: 'register', resetToken: '' };
    }
    return { view: 'app', authMode: 'login', resetToken: '' };
  }
  if (hasToken && (hash === '#register' || hash === '#auth' || hash === '#login')) {
    return { view: 'landing', authMode: 'login', resetToken: '' };
  }
  if (hash === '#register') {
    return { view: 'auth', authMode: 'register', resetToken: '' };
  }
  if (hash === '#auth' || hash === '#login') {
    return { view: 'auth', authMode: 'login', resetToken: '' };
  }
  return { view: 'landing', authMode: 'login', resetToken: '' };
}

function readValidStoredToken(): string | null {
  try {
    const raw = localStorage.getItem('devnest_token');
    if (!raw || raw === 'null' || raw === 'undefined') return null;
    const parts = raw.split('.');
    if (parts.length !== 3) {
      localStorage.removeItem('devnest_token');
      localStorage.removeItem('devnest_user');
      return null;
    }
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(atob(base64)) as { exp?: number };
    if (decoded && typeof decoded.exp === 'number' && decoded.exp * 1000 <= Date.now()) {
      localStorage.removeItem('devnest_token');
      localStorage.removeItem('devnest_user');
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

function isAuthError(err: unknown): boolean {
  if (err instanceof ApiError && err.status === 401) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('could not validate credentials') ||
    msg.includes('user not found') ||
    msg.includes('unauthorized') ||
    msg.includes('401')
  );
}

export function App() {
  const { online, cacheMode, checkHealth } = useServerStatus();

  // Auth & Workspace State
  const [token, setToken] = useState<string | null>(() => readValidStoredToken());
  const [user, setUser] = useState<User | null>(() => {
    if (!readValidStoredToken()) return null;
    try {
      const saved = localStorage.getItem('devnest_user');
      if (saved && saved !== 'undefined' && saved !== 'null') {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const isAuthenticated = Boolean(token && user);

  // Theme State: 'light' | 'dark'
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('devnest_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // ignore
    }
    return 'dark';
  });

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('devnest_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
  }, [theme]);

  const initialNav = parseHashView(Boolean(token));
  const [currentView, setCurrentView] = useState<AppView>(initialNav.view);
  const [authMode, setAuthMode] = useState<AuthMode>(initialNav.authMode);
  const [resetTokenParam, setResetTokenParam] = useState<string>(initialNav.resetToken);
  const [toast, setToast] = useState<string | null>(null);

  const effectiveView: AppView =
    !isAuthenticated && currentView === 'app'
      ? 'auth'
      : isAuthenticated &&
        currentView === 'auth' &&
        authMode !== 'reset-password' &&
        authMode !== 'forgot-password'
      ? 'landing'
      : currentView;

  useEffect(() => {
    if (effectiveView === 'app') {
      document.title = 'DevNest • GitHub Activity Dashboard';
    } else if (effectiveView === 'auth') {
      if (authMode === 'register') {
        document.title = 'DevNest • Sign Up';
      } else if (authMode === 'forgot-password') {
        document.title = 'DevNest • Forgot Password';
      } else if (authMode === 'reset-password') {
        document.title = 'DevNest • Reset Password';
      } else {
        document.title = 'DevNest • Sign In';
      }
    } else {
      document.title = 'DevNest • GitHub Activity & Engineering Telemetry';
    }
  }, [effectiveView, authMode]);

  const navigateTo = useCallback(
    (view: AppView, mode?: AuthMode, replace: boolean = false) => {
      if (mode) setAuthMode(mode);
      setCurrentView(view);
      const targetHash =
        view === 'app'
          ? '#app'
          : view === 'auth'
          ? mode === 'register'
            ? '#register'
            : mode === 'forgot-password'
            ? '#forgot-password'
            : mode === 'reset-password'
            ? '#reset-password'
            : '#login'
          : '#landing';

      const keepResetQuery =
        targetHash === '#reset-password' &&
        window.location.hash.toLowerCase().startsWith('#reset-password?');

      if (!keepResetQuery && window.location.hash !== targetHash) {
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

  useEffect(() => {
    const desiredHash =
      effectiveView === 'app'
        ? '#app'
        : effectiveView === 'auth'
        ? authMode === 'register'
          ? '#register'
          : authMode === 'forgot-password'
          ? '#forgot-password'
          : authMode === 'reset-password'
          ? '#reset-password'
          : '#login'
        : '#landing';
    if (!isAuthenticated && currentView === 'app' && window.location.hash !== desiredHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${desiredHash}`
      );
    } else if (
      isAuthenticated &&
      currentView === 'auth' &&
      authMode !== 'reset-password' &&
      authMode !== 'forgot-password' &&
      window.location.hash !== desiredHash
    ) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${desiredHash}`
      );
    }
  }, [isAuthenticated, currentView, effectiveView, authMode]);

  useEffect(() => {
    const handleHashChange = () => {
      const rawHash = window.location.hash || '';
      const hash = rawHash.split('?')[0].toLowerCase();
      const currentToken = token || readValidStoredToken();
      const currentUser =
        user ||
        (function () {
          try {
            const s = localStorage.getItem('devnest_user');
            return s ? JSON.parse(s) : null;
          } catch {
            return null;
          }
        })();
      const isAuthed = Boolean(currentToken && currentUser);

      if (hash === '#reset-password') {
        setResetTokenParam(extractResetToken(rawHash, window.location.search));
        setAuthMode('reset-password');
        setCurrentView('auth');
      } else if (hash === '#forgot-password') {
        setResetTokenParam('');
        setAuthMode('forgot-password');
        setCurrentView('auth');
      } else if (hash === '#app' || hash === '#workspace') {
        if (!isAuthed) {
          navigateTo('auth', 'register', true);
        } else {
          setCurrentView('app');
        }
      } else if (hash === '#register' || hash === '#login' || hash === '#auth') {
        if (isAuthed) {
          navigateTo('landing', undefined, true);
        } else {
          setAuthMode(hash === '#register' ? 'register' : 'login');
          setCurrentView('auth');
        }
      } else {
        setCurrentView('landing');
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [token, user, navigateTo]);

  // Real Domain State (initialized clean & empty — zero dummy records)
  const [orgs, setOrganizations] = useState<Organization[]>(() => [
    createEmptyOrg(user?.username || ''),
  ]);
  const [activeOrg, setActiveOrg] = useState<Organization>(() =>
    createEmptyOrg(user?.username || '')
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [repos, setRepos] = useState<Repository[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number>(0);
  const [repoCommits, setRepoCommits] = useState<CommitItem[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [jobs, setJobs] = useState<JobRun[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [githubStatus, setGithubStatus] = useState<GitHubStatusData | null>(null);
  const [loadingSync, setLoadingSync] = useState<boolean>(false);

  const [dashboard, setDashboard] = useState<DashboardData>(() => createEmptyDashboard());
  const [analytics, setAnalytics] = useState<RepoAnalyticsData>(() => createEmptyAnalytics());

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
    }, 5000);
  }, []);

  const clearExpiredSession = useCallback(
    (reason = 'Session expired or account not found. Please sign in or create an account.') => {
      setToken(null);
      setUser(null);
      setRepos([]);
      setIssues([]);
      setPrs([]);
      setInbox([]);
      setTasks([]);
      setJobs([]);
      setNotifications([]);
      setDashboard(createEmptyDashboard());
      setAnalytics(createEmptyAnalytics());
      try {
        localStorage.removeItem('devnest_token');
        localStorage.removeItem('devnest_user');
      } catch {
        // ignore
      }
      navigateTo('auth', 'login', true);
      notify(reason);
    },
    [navigateTo, notify]
  );

  const syncWithBackend = useCallback(
    async (overrideToken?: string | null, forceRefresh: boolean = false) => {
      const activeTok = overrideToken !== undefined ? overrideToken : token;
      if (!activeTok) return;

      setLoadingSync(true);
      try {
        // Validate session first so an expired/invalid JWT clears cleanly instead of fanning out 401s
        const meRes = await apiRequest<User>('/auth/me', {}, activeTok);

        const dashPath = forceRefresh ? '/dashboard?refresh=true' : '/dashboard';
        const [dashRes, orgsRes, reposRes, inboxRes, tasksRes, jobsRes, notifsRes, ghRes] =
          await Promise.all([
            apiRequest<DashboardData>(dashPath, {}, activeTok),
            apiRequest<Organization[]>('/organizations', {}, activeTok),
            apiRequest<Repository[]>('/repositories', {}, activeTok),
            apiRequest<{ items: InboxItem[] }>('/inbox?status=all', {}, activeTok),
            apiRequest<TaskItem[]>('/tasks', {}, activeTok),
            apiRequest<{ items: JobRun[] }>('/jobs', {}, activeTok),
            apiRequest<{ items: NotificationItem[] }>('/notifications', {}, activeTok),
            apiRequest<GitHubStatusData>('/github/status', {}, activeTok).catch(() => null),
          ]);

        setUser(meRes);
        localStorage.setItem('devnest_user', JSON.stringify(meRes));
        setDashboard(dashRes);
        setGithubStatus(ghRes);

        if (orgsRes.length > 0) {
          const orgsWithRole = orgsRes.map((o) => ({
            ...o,
            role: (o.role || 'owner') as 'owner' | 'admin' | 'member',
          }));
          setOrganizations(orgsWithRole);
          setActiveOrg((prev) => orgsWithRole.find((o) => o.id === prev.id) || orgsWithRole[0]);

          const targetOrgId = orgsWithRole[0].id;
          const mems = await apiRequest<Member[]>(
            `/organizations/${targetOrgId}/members`,
            {},
            activeTok
          );
          setMembers(mems);
        }

        setRepos(reposRes);
        if (reposRes.length > 0) {
          setSelectedRepoId((prev) =>
            reposRes.some((r) => r.id === prev) ? prev : reposRes[0].id
          );
        } else {
          setSelectedRepoId(0);
          setRepoCommits([]);
          setIssues([]);
          setPrs([]);
          setAnalytics(createEmptyAnalytics());
        }

        setInbox(inboxRes.items || []);
        setTasks(tasksRes || []);
        setJobs(jobsRes.items || []);
        setNotifications(notifsRes.items || []);
      } catch (err) {
        if (isAuthError(err)) {
          clearExpiredSession();
        }
      } finally {
        setLoadingSync(false);
      }
    },
    [token, clearExpiredSession]
  );

  useEffect(() => {
    if (!token || effectiveView !== 'app') return;
    const timer = setTimeout(() => {
      void syncWithBackend();
    }, 0);
    return () => clearTimeout(timer);
  }, [token, effectiveView, syncWithBackend]);

  // Load repository commits, issues, PRs, and analytics whenever selectedRepoId changes
  useEffect(() => {
    const selectedRepo = repos.find((r) => r.id === selectedRepoId) || repos[0];
    if (!selectedRepo || !token) {
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const [commitRes, issRes, prRes, anaRes] = await Promise.all([
          apiRequest<{ items: CommitItem[] }>(
            `/repositories/${selectedRepo.id}/commits?limit=40`,
            {},
            token
          ),
          apiRequest<{ items: Issue[] }>(
            `/repositories/${selectedRepo.id}/issues`,
            {},
            token
          ),
          apiRequest<{ items: PullRequest[] }>(
            `/repositories/${selectedRepo.id}/pulls`,
            {},
            token
          ),
          apiRequest<RepoAnalyticsData>(
            `/analytics/repositories/${selectedRepo.id}`,
            {},
            token
          ),
        ]);
        if (cancelled) return;
        setRepoCommits(commitRes.items || []);
        setIssues(issRes.items || []);
        setPrs(prRes.items || []);
        setAnalytics(anaRes);
      } catch (err) {
        if (cancelled) return;
        if (isAuthError(err)) {
          clearExpiredSession();
          return;
        }
        setRepoCommits([]);
        setAnalytics(createEmptyAnalytics(selectedRepo));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedRepoId, repos, token, clearExpiredSession]);

  // ---- Auth Handlers ----

  const handleLogin = async (credentials: { username: string; password: string }) => {
    const loginRes = await apiRequest<{ access_token: string; user: User }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(credentials),
      }
    );
    void checkHealth();
    setToken(loginRes.access_token);
    setUser(loginRes.user);
    localStorage.setItem('devnest_token', loginRes.access_token);
    localStorage.setItem('devnest_user', JSON.stringify(loginRes.user));
    navigateTo('app', undefined, true);
    notify(`Signed in as @${loginRes.user.username}`);
    syncWithBackend(loginRes.access_token, true).catch(() => {});
  };

  const handleRegister = async (data: {
    email: string;
    username: string;
    name: string;
    github_username?: string;
    password: string;
    confirm_password?: string;
  }) => {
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
    void checkHealth();
    setToken(loginRes.access_token);
    setUser(loginRes.user);
    localStorage.setItem('devnest_token', loginRes.access_token);
    localStorage.setItem('devnest_user', JSON.stringify(loginRes.user));
    navigateTo('app', undefined, true);
    notify(`Workspace created for @${loginRes.user.username}`);
    syncWithBackend(loginRes.access_token, true).catch(() => {});
  };

  const handleRequestPasswordReset = async (email: string) => {
    const res = await apiRequest<{ message: string; delivery_mode?: string }>(
      '/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
    void checkHealth();
    return res;
  };

  const handleVerifyResetToken = async (resetToken: string) => {
    const res = await apiRequest<{ valid: boolean; expires_at?: string }>(
      '/auth/verify-reset-token',
      {
        method: 'POST',
        body: JSON.stringify({ token: resetToken }),
      }
    );
    void checkHealth();
    return res;
  };

  const handleResetPassword = async (data: {
    token: string;
    password: string;
    confirm_password: string;
  }) => {
    const res = await apiRequest<{ message: string }>(
      '/auth/reset-password',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
    void checkHealth();
    setResetTokenParam('');
    notify('Password updated successfully');
    return res;
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setRepos([]);
    setIssues([]);
    setPrs([]);
    setInbox([]);
    setTasks([]);
    setJobs([]);
    setNotifications([]);
    setDashboard(createEmptyDashboard());
    setAnalytics(createEmptyAnalytics());
    localStorage.removeItem('devnest_token');
    localStorage.removeItem('devnest_user');
    navigateTo('landing');
    notify('Signed out of workspace');
  };

  // ---- Domain Handlers ----

  const requireBackend = () => {
    if (!token) {
      notify('Session expired. Please sign in again.');
      return false;
    }
    return true;
  };

  const handleSyncWorkspace = async () => {
    if (!requireBackend()) return;
    await syncWithBackend(token, true);
    notify('Dashboard metrics refreshed from live backend');
  };

  const handleTestCacheHit = async () => {
    if (!requireBackend()) return;
    const dash = await apiRequest<DashboardData>('/dashboard', {}, token);
    setDashboard(dash);
    notify(
      dash.cache_hit
        ? `Cache HIT on key ${dash.cache_key}`
        : `Cache MISS — populated ${dash.cache_key} (TTL 60s)`
    );
  };

  const handleInvalidateCache = async () => {
    if (!requireBackend()) return;
    await apiRequest('/dashboard/invalidate-cache', { method: 'POST' }, token);
    const dash = await apiRequest<DashboardData>('/dashboard?refresh=true', {}, token);
    setDashboard(dash);
    notify('Invalidated dashboard:* cache keys and reloaded from database.');
  };

  const handleInboxAction = async (
    item: InboxItem,
    action: 'read' | 'unread' | 'snooze' | 'resolve'
  ) => {
    if (!requireBackend()) return;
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
  };

  const handleRecomputeInbox = async () => {
    if (!requireBackend()) return;
    const res = await apiRequest<{ items: InboxItem[] }>(
      '/inbox/recompute',
      { method: 'POST' },
      token
    );
    setInbox(res.items || []);
    notify('Recomputed priority scores from active repositories');
  };

  const handleConnectRepo = async (data: {
    full_name: string;
    description: string;
    language: string;
    importance: number;
  }) => {
    if (!data.full_name.trim() || !requireBackend()) return;
    try {
      const res = await apiRequest<{
        repository: Repository;
        sync_job: JobRun;
        source?: string;
        commits_synced?: number;
        pulls_synced?: number;
        issues_synced?: number;
      }>(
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
      setSelectedRepoId(res.repository.id);
      await syncWithBackend(token, true);
      notify(
        `Connected ${res.repository.full_name} (${res.commits_synced ?? 0} commits, ${res.pulls_synced ?? 0} PRs synced)`
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to connect repository');
      throw err;
    }
  };

  const handleImportGitHubRepos = async (githubUsername?: string) => {
    if (!requireBackend()) return;
    const targetUsername = (
      githubUsername !== undefined ? githubUsername : user?.github_username || ''
    ).trim();
    if (!targetUsername && !user?.has_github_token) {
      const msg = 'Enter a GitHub username to import repositories.';
      notify(msg);
      throw new Error(msg);
    }

    setLoadingSync(true);
    try {
      const res = await apiRequest<{
        github_username: string;
        imported_count: number;
        updated_count: number;
        imported?: Repository[];
        updated?: Repository[];
        errors: Array<{ full_name: string; detail: string }>;
      }>(
        '/repositories/import-github',
        {
          method: 'POST',
          body: JSON.stringify({
            org_id: activeOrg.id,
            github_username: targetUsername,
          }),
        },
        token
      );
      const firstRepo = res.imported?.[0] || res.updated?.[0];
      if (firstRepo) {
        setSelectedRepoId(firstRepo.id);
      }
      await syncWithBackend(token, true);
      const errNote = res.errors && res.errors.length > 0 ? ` (${res.errors.length} failed)` : '';
      notify(
        `GitHub @${res.github_username}: ${res.imported_count} imported, ${res.updated_count} updated${errNote}`
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'GitHub import failed');
      throw err;
    } finally {
      setLoadingSync(false);
    }
  };

  const handleSyncRepo = async (repo: Repository) => {
    if (!requireBackend()) return;
    setLoadingSync(true);
    try {
      const res = await apiRequest<{
        repository?: Repository;
        commits_synced?: number;
        pulls_synced?: number;
        issues_synced?: number;
      }>(
        `/repositories/${repo.id}/sync?immediate=true`,
        { method: 'POST' },
        token
      );
      await syncWithBackend(token, true);
      notify(
        `Synced ${res.repository?.full_name || repo.full_name} (${res.commits_synced ?? 0} commits, ${res.pulls_synced ?? 0} PRs, ${res.issues_synced ?? 0} issues)`
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : `Failed to sync ${repo.full_name}`);
    } finally {
      setLoadingSync(false);
    }
  };

  const handleDeleteRepo = async (repo: Repository) => {
    if (!requireBackend()) return;
    await apiRequest(`/repositories/${repo.id}`, { method: 'DELETE' }, token);
    await syncWithBackend(token, true);
    notify(`Disconnected ${repo.full_name}`);
  };

  const handleUpdateProfile = async (updates: {
    name?: string;
    github_username?: string;
    github_token?: string;
  }) => {
    if (!requireBackend()) return;
    const updatedUser = await apiRequest<User>(
      '/auth/me',
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      },
      token
    );
    setUser(updatedUser);
    localStorage.setItem('devnest_user', JSON.stringify(updatedUser));
    await syncWithBackend(token, true);
    notify('Saved GitHub account & workspace profile');
  };

  const handleCreateIssue = async (data: {
    title: string;
    body: string;
    labels: string;
  }) => {
    if (!data.title.trim() || !requireBackend()) return;
    if (!selectedRepoId) {
      notify('Connect a repository first before opening an issue.');
      return;
    }
    const created = await apiRequest<Issue>(
      `/repositories/${selectedRepoId}/issues`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      token
    );
    setIssues((prev) => [created, ...prev]);
    notify(`Created Issue #${created.number} (${created.ai_category} • ${created.ai_priority})`);
    syncWithBackend(token, true).catch(() => {});
  };

  const handleToggleIssueState = async (issue: Issue) => {
    if (!requireBackend()) return;
    const nextState = issue.state === 'open' ? 'closed' : 'open';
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
    syncWithBackend(token, true).catch(() => {});
  };

  const handleSimulateWebhook = async (data: {
    event_type: string;
    action: string;
    title: string;
    duplicate: boolean;
  }) => {
    if (!requireBackend()) return;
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
    setTimeout(() => syncWithBackend(token, true), 700);
  };

  const handleCreateTask = async (data: {
    title: string;
    description: string;
    priority: 'low' | 'medium' | 'high' | 'urgent';
    due_at: string;
  }) => {
    if (!data.title.trim() || !requireBackend()) return;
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
    syncWithBackend(token, true).catch(() => {});
  };

  const handleUpdateTaskStatus = async (
    task: TaskItem,
    status: 'todo' | 'in_progress' | 'blocked' | 'done'
  ) => {
    if (!requireBackend()) return;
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
  };

  const handleDeleteTask = async (taskId: number) => {
    if (!requireBackend()) return;
    await apiRequest(`/tasks/${taskId}`, { method: 'DELETE' }, token);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    notify('Task deleted');
  };

  const handleTriggerJob = async (jobType: string, simulateFail: boolean) => {
    if (!requireBackend()) return;
    const job = await apiRequest<JobRun>(
      '/jobs/trigger',
      {
        method: 'POST',
        body: JSON.stringify({
          job_type: jobType,
          repo_id: selectedRepoId,
          issue_id: issues[0]?.id || 0,
          simulate_fail: simulateFail,
        }),
      },
      token
    );
    setJobs((prev) => [job, ...prev]);
    notify(
      simulateFail
        ? `Triggered ${jobType} with simulated 429 backoff`
        : `Queued worker job ${jobType}`
    );
    setTimeout(() => syncWithBackend(token, true), 1200);
  };

  const handleRetryJob = async (job: JobRun) => {
    if (!requireBackend()) return;
    const updated = await apiRequest<JobRun>(
      `/jobs/${job.id}/retry`,
      { method: 'POST' },
      token
    );
    setJobs((prev) => prev.map((j) => (j.id === job.id ? updated : j)));
    notify(`Job #${job.id} reset and re-queued`);
    setTimeout(() => syncWithBackend(token, true), 900);
  };

  const handleAddMember = async (data: {
    username: string;
    role: 'owner' | 'admin' | 'member';
  }) => {
    if (!data.username.trim() || !requireBackend()) return;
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
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not add member');
    }
  };

  const handleMarkNotificationRead = async (id: number) => {
    if (!requireBackend()) return;
    await apiRequest(`/notifications/${id}/read`, { method: 'POST' }, token);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n))
    );
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!requireBackend()) return;
    await apiRequest('/notifications/mark-all-read', { method: 'POST' }, token);
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read_at: new Date().toISOString() }))
    );
    notify('All notifications marked as read');
  };

  const hasActiveRepo = repos.length > 0;
  const displayedCommits = hasActiveRepo ? repoCommits : [];
  const displayedIssues = hasActiveRepo ? issues : [];
  const displayedPrs = hasActiveRepo ? prs : [];
  const displayedAnalytics = hasActiveRepo ? analytics : createEmptyAnalytics();

  return (
    <div className="ws-root">
      {toast && (
        <div className="ws-toast">
          <BellIcon size={16} />
          <span>{toast}</span>
        </div>
      )}

      {effectiveView === 'landing' && (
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

      {effectiveView === 'auth' && (
        <AuthPage
          initialMode={authMode}
          initialResetToken={resetTokenParam}
          theme={theme}
          onToggleTheme={toggleTheme}
          onModeChange={(nextMode) => navigateTo('auth', nextMode)}
          onLogin={handleLogin}
          onRegister={handleRegister}
          onRequestPasswordReset={handleRequestPasswordReset}
          onVerifyResetToken={handleVerifyResetToken}
          onResetPassword={handleResetPassword}
          onBackToLanding={() => navigateTo('landing')}
        />
      )}

      {effectiveView === 'app' && user && (
        <WorkspaceApp
          user={user}
          token={token}
          online={online}
          loadingSync={loadingSync}
          cacheMode={cacheMode}
          githubStatus={githubStatus}
          activeOrg={activeOrg}
          orgs={orgs}
          onSelectOrg={setActiveOrg}
          repos={repos}
          selectedRepoId={selectedRepoId}
          onSelectRepoId={setSelectedRepoId}
          repoCommits={displayedCommits}
          issues={displayedIssues}
          prs={displayedPrs}
          inbox={inbox}
          tasks={tasks}
          jobs={jobs}
          notifications={notifications}
          members={members}
          dashboard={dashboard}
          analytics={displayedAnalytics}
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          onGoToLanding={() => navigateTo('landing')}
          onSyncWorkspace={handleSyncWorkspace}
          onImportGitHubRepos={handleImportGitHubRepos}
          onDeleteRepo={handleDeleteRepo}
          onUpdateProfile={handleUpdateProfile}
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
