import React, { useState, useMemo } from 'react';
import type {
  User,
  Organization,
  Repository,
  CommitItem,
  Issue,
  PullRequest,
  InboxItem,
  TaskItem,
  JobRun,
  NotificationItem,
  DashboardData,
  RepoAnalyticsData,
  Member,
  GitHubStatusData,
} from '../api/devnest';
import {
  VelocityChart,
  CommitsBarChart,
  PriorityBreakdownBar,
} from './AnalyticsCharts';
import {
  InboxIcon,
  CodeIcon,
  WebhookIcon,
  ReportsIcon,
  WorkerIcon,
  SettingsIcon,
  BellIcon,
  SearchIcon,
  PlusIcon,
  TrashIcon,
  LogOutIcon,
  RefreshIcon,
  PriorityIcon,
  BugIcon,
  PullRequestIcon,
  CloseIcon,
  UserIcon,
  SunIcon,
  MoonIcon,
  GitCommitIcon,
  GitBranchIcon,
  FlameIcon,
  StarIcon,
  GithubIcon,
} from './Icons';

interface WorkspaceAppProps {
  user: User;
  token: string | null;
  online: boolean;
  loadingSync?: boolean;
  cacheMode: string;
  githubStatus?: GitHubStatusData | null;
  activeOrg: Organization;
  orgs: Organization[];
  onSelectOrg: (org: Organization) => void;
  repos: Repository[];
  selectedRepoId: number;
  onSelectRepoId: (id: number) => void;
  repoCommits?: CommitItem[];
  issues: Issue[];
  prs: PullRequest[];
  inbox: InboxItem[];
  tasks: TaskItem[];
  jobs: JobRun[];
  notifications: NotificationItem[];
  members: Member[];
  dashboard: DashboardData;
  analytics: RepoAnalyticsData;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onLogout: () => void;
  onSyncWorkspace: () => void;
  onImportGitHubRepos?: (githubUsername?: string) => Promise<void> | void;
  onDeleteRepo?: (repo: Repository) => Promise<void> | void;
  onUpdateProfile?: (updates: {
    name?: string;
    github_username?: string;
    github_token?: string;
  }) => Promise<void> | void;
  onTestCacheHit: () => void;
  onInvalidateCache: () => void;
  onInboxAction: (item: InboxItem, action: 'read' | 'unread' | 'snooze' | 'resolve') => void;
  onRecomputeInbox: () => void;
  onConnectRepo: (data: {
    full_name: string;
    description: string;
    language: string;
    importance: number;
  }) => Promise<void> | void;
  onSyncRepo: (repo: Repository) => void;
  onCreateIssue: (data: { title: string; body: string; labels: string }) => void;
  onToggleIssueState: (issue: Issue) => void;
  onSimulateWebhook: (data: {
    event_type: string;
    action: string;
    title: string;
    duplicate: boolean;
  }) => void;
  webhookResult: {
    status: string;
    idempotent: boolean;
    signature: string;
    delivery_id: string;
    message: string;
  } | null;
  onCreateTask: (data: {
    title: string;
    description: string;
    priority: 'low' | 'medium' | 'high' | 'urgent';
    due_at: string;
  }) => void;
  onUpdateTaskStatus: (task: TaskItem, status: 'todo' | 'in_progress' | 'blocked' | 'done') => void;
  onDeleteTask: (id: number) => void;
  onTriggerJob: (jobType: string, simulateFail: boolean) => void;
  onRetryJob: (job: JobRun) => void;
  onAddMember: (data: { username: string; role: 'owner' | 'admin' | 'member' }) => void;
  onMarkNotificationRead: (id: number) => void;
  onMarkAllNotificationsRead: () => void;
  onGoToLanding?: () => void;
}

export type WorkspaceView =
  | 'overview'
  | 'prs'
  | 'issues'
  | 'analytics'
  | 'signals'
  | 'repos'
  | 'webhooks'
  | 'settings'
  | 'board'
  | 'summary'
  | 'inbox'
  | 'code'
  | 'reports'
  | 'workers';

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return 'Recently';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatLineCount(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) {
    return `${(n / 1000).toFixed(1)}k`;
  }
  return String(n);
}

export const WorkspaceApp: React.FC<WorkspaceAppProps> = ({
  user,
  online,
  loadingSync = false,
  cacheMode,
  githubStatus,
  activeOrg,
  orgs,
  onSelectOrg,
  repos,
  selectedRepoId,
  onSelectRepoId,
  repoCommits = [],
  issues,
  prs,
  inbox,
  jobs,
  notifications,
  members,
  dashboard,
  analytics,
  theme = 'dark',
  onToggleTheme,
  onLogout,
  onGoToLanding,
  onSyncWorkspace,
  onImportGitHubRepos,
  onDeleteRepo,
  onUpdateProfile,
  onTestCacheHit,
  onInvalidateCache,
  onInboxAction,
  onRecomputeInbox,
  onConnectRepo,
  onSyncRepo,
  onCreateIssue,
  onToggleIssueState,
  onSimulateWebhook,
  webhookResult,
  onTriggerJob,
  onRetryJob,
  onAddMember,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
}) => {
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [showConnectRepoModal, setShowConnectRepoModal] = useState<boolean>(false);
  const [showNewIssueModal, setShowNewIssueModal] = useState<boolean>(false);
  const [showUserMenu, setShowUserMenu] = useState<boolean>(false);

  // Filters & Search
  const [globalSearch, setGlobalSearch] = useState<string>('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'commit' | 'pr' | 'issue'>('all');
  const [prFilter, setPrFilter] = useState<'all' | 'open' | 'merged' | 'failing'>('all');
  const [issueFilter, setIssueFilter] = useState<'all' | 'open' | 'closed' | 'bug' | 'security'>('all');
  const [selectedHeatmapCell, setSelectedHeatmapCell] = useState<{ date: string; count: number } | null>(null);

  // Connect Repo Modal State
  const [newRepoForm, setNewRepoForm] = useState({
    full_name: '',
    description: '',
    language: '',
    importance: 20,
  });
  // Single-page Repositories Directory + Direct GitHub Import State
  const [importUsernameDraft, setImportUsernameDraft] = useState<string | null>(null);
  const [importError, setImportError] = useState<string>('');
  const [repoListFilter, setRepoListFilter] = useState<string>('');
  const [repoDetailTab, setRepoDetailTab] = useState<'commits' | 'prs' | 'issues' | 'analytics'>('commits');
  const [connectingRepo, setConnectingRepo] = useState<boolean>(false);
  const [connectRepoError, setConnectRepoError] = useState<string>('');

  // Create Issue Modal State
  const [newIssueForm, setNewIssueForm] = useState({
    title: '',
    body: '',
    labels: 'bug,backend',
  });

  // Webhook Simulator State
  const [webhookSimForm, setWebhookSimForm] = useState({
    event_type: 'workflow_run',
    action: 'failed',
    title: 'CI Pipeline check failed on main',
    duplicate: false,
  });

  // Member State
  const [newMemberForm, setNewMemberForm] = useState({
    username: '',
    role: 'member' as 'owner' | 'admin' | 'member',
  });

  // Editable GitHub Profile & PAT State
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [githubUsernameDraft, setGithubUsernameDraft] = useState<string | null>(null);
  const [patDraft, setPatDraft] = useState<string>('');
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [profileFeedback, setProfileFeedback] = useState<string>('');

  const githubHandle = user?.github_username || user?.username || 'demo';
  const configuredGithubHandle = user?.github_username || '';
  const profileName = nameDraft ?? user?.name ?? '';
  const profileGithub = githubUsernameDraft ?? configuredGithubHandle;
  const importUsername = importUsernameDraft ?? configuredGithubHandle;
  const displayName = user?.name || user?.username || 'Developer';
  const userInitials = displayName.slice(0, 2).toUpperCase();

  const selectedRepo = useMemo(
    () => repos.find((r) => r.id === selectedRepoId) || repos[0] || null,
    [repos, selectedRepoId]
  );

  const selectedRepoCommits = useMemo(() => {
    if (!selectedRepo) return [];
    if (repoCommits.length > 0 && repoCommits[0]?.repo_id === selectedRepo.id) {
      return repoCommits;
    }
    return (dashboard.commits || []).filter((c) => c.repo_id === selectedRepo.id);
  }, [selectedRepo, repoCommits, dashboard.commits]);

  const filteredDirectoryRepos = useMemo(() => {
    const q = repoListFilter.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) =>
        (r.full_name || '').toLowerCase().includes(q) ||
        (r.language || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
    );
  }, [repos, repoListFilter]);

  const stats = dashboard.progress_stats;
  const heatmapWeeks = dashboard.heatmap || [];
  const totalHeatmapContributions = stats.total_contributions_16w;
  const compiledActivities = useMemo(
    () => dashboard.activity_feed || [],
    [dashboard.activity_feed]
  );
  const repoCommitCounts = dashboard.repo_commit_counts || {};

  const filteredActivities = useMemo(() => {
    return compiledActivities.filter((act) => {
      if (activityFilter !== 'all' && act.type !== activityFilter) return false;
      if (globalSearch.trim()) {
        const q = globalSearch.toLowerCase();
        return (
          (act.title || '').toLowerCase().includes(q) ||
          (act.repo || '').toLowerCase().includes(q) ||
          (act.sha ? act.sha.toLowerCase().includes(q) : false)
        );
      }
      return true;
    });
  }, [compiledActivities, activityFilter, globalSearch]);

  const filteredPrs = useMemo(() => {
    return prs.filter((p) => {
      if (prFilter === 'open' && p.state !== 'open') return false;
      if (prFilter === 'merged' && p.state !== 'merged') return false;
      if (prFilter === 'failing' && p.ci_state !== 'failure') return false;
      if (globalSearch.trim()) {
        const q = globalSearch.toLowerCase();
        return (
          (p.title || '').toLowerCase().includes(q) ||
          (p.author_login || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [prs, prFilter, globalSearch]);

  const filteredIssues = useMemo(() => {
    return issues.filter((i) => {
      if (issueFilter === 'open' && i.state !== 'open') return false;
      if (issueFilter === 'closed' && i.state !== 'closed') return false;
      if (issueFilter === 'bug' && i.ai_category !== 'bug') return false;
      if (issueFilter === 'security' && i.ai_category !== 'security') return false;
      if (globalSearch.trim()) {
        const q = globalSearch.toLowerCase();
        return (
          (i.title || '').toLowerCase().includes(q) ||
          (i.labels || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [issues, issueFilter, globalSearch]);

  const unreadNotifCount = notifications.filter((n) => !n.read_at).length;

  const localRemoteUnconnected = useMemo(() => {
    const localFull = githubStatus?.local_git_remote;
    if (!localFull) return null;
    const exists = repos.some(
      (r) => r.full_name.toLowerCase() === localFull.toLowerCase()
    );
    return exists ? null : localFull;
  }, [githubStatus?.local_git_remote, repos]);

  const getLanguageColor = () => {
    return 'var(--text-muted)';
  };

  const netLoc = stats.total_additions - stats.total_deletions;

  return (
    <div className="ws-app-root">
      {/* ==================== 1. WORKSPACE TOPBAR ==================== */}
      <header className="ws-topbar">
        <div className="ws-topbar-left">
          <button
            className="ws-app-switcher"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </button>

          <div
            className="ws-brand-title"
            onClick={onGoToLanding || (() => setActiveView('overview'))}
            title="DevNest Home / Return to Landing Page"
          >
            <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" className="dn-logo-rect" />
              <path
                d="M8 16h4l3-6 4 12 3-6h6"
                stroke="#ffffff"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>DevNest</span>
          </div>

          <div className="ws-topbar-nav">
            <button
              className={`ws-nav-dropdown ${activeView === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveView('overview')}
            >
              <span>Overview</span>
            </button>

            <button
              className={`ws-nav-dropdown ${activeView === 'repos' ? 'active' : ''}`}
              onClick={() => setActiveView('repos')}
            >
              <span>All Repositories ({repos.length})</span>
            </button>

            <button
              className={`ws-nav-dropdown ${activeView === 'prs' ? 'active' : ''}`}
              onClick={() => setActiveView('prs')}
            >
              <span>Pull Requests</span>
            </button>

            <button
              className={`ws-nav-dropdown ${activeView === 'issues' ? 'active' : ''}`}
              onClick={() => setActiveView('issues')}
            >
              <span>Issues</span>
            </button>

            <button
              className={`ws-nav-dropdown ${activeView === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveView('analytics')}
            >
              <span>Progress Analytics</span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', marginLeft: '6px' }}>
              <select
                className="ws-nav-dropdown"
                style={{ outline: 'none', border: 'none', cursor: 'pointer', background: 'transparent' }}
                value={selectedRepoId}
                onChange={(e) => onSelectRepoId(Number(e.target.value))}
                title="Select active repository for PRs, issues, and analytics"
                disabled={repos.length === 0}
              >
                {repos.length === 0 ? (
                  <option value={0}>No repos connected</option>
                ) : (
                  repos.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        </div>

        <div className="ws-topbar-right">
          <div
            className="ws-cache-badge"
            title={`Connection: ${online ? 'Online' : 'Offline'} | Cache Mode: ${cacheMode}`}
          >
            <span className={`ws-cache-dot ${online ? '' : 'miss'}`} />
            <span>{online ? 'Online' : 'Offline'}</span>
          </div>

          <div className="ws-search-bar">
            <SearchIcon size={14} className="ws-muted-icon" />
            <input
              type="text"
              className="ws-search-input"
              placeholder="Search commits, PRs, issues..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
            />
          </div>

          <button
            className="ws-icon-btn"
            title="Refresh Dashboard Telemetry"
            onClick={onSyncWorkspace}
            disabled={loadingSync}
          >
            <RefreshIcon size={15} />
          </button>

          <button
            className="ws-icon-btn"
            title="Priority Signals & Notifications"
            onClick={() => setActiveView('signals')}
          >
            <BellIcon size={16} />
            {unreadNotifCount > 0 && <span className="ws-notif-dot" />}
          </button>

          {onToggleTheme && (
            <button
              type="button"
              className="ws-icon-btn ws-theme-toggle"
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              onClick={onToggleTheme}
              aria-label="Toggle light and dark mode"
            >
              {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            </button>
          )}

          <div style={{ position: 'relative' }}>
            <button
              className="ws-avatar-btn"
              onClick={() => setShowUserMenu(!showUserMenu)}
              title={`${displayName} (@${githubHandle})`}
            >
              {userInitials}
            </button>

            {showUserMenu && (
              <div className="ws-popover">
                <div className="ws-popover-user-name">{displayName}</div>
                <div className="ws-popover-meta">
                  @{githubHandle} • {user.email}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '10px' }}>
                  Workspace: {activeOrg?.name || 'Primary Workspace'}
                </div>
                <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '8px 0' }} />
                {onToggleTheme && (
                  <button
                    className="ws-popover-item"
                    onClick={() => onToggleTheme()}
                    style={{ marginBottom: '4px' }}
                  >
                    {theme === 'dark' ? <SunIcon size={14} /> : <MoonIcon size={14} />}
                    <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                  </button>
                )}
                <button
                  className="ws-popover-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    setActiveView('settings');
                  }}
                  style={{ marginBottom: '4px' }}
                >
                  <SettingsIcon size={14} />
                  <span>GitHub & Profile Settings</span>
                </button>
                <button
                  className="ws-popover-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    if (onGoToLanding) onGoToLanding();
                  }}
                  style={{ marginBottom: '4px' }}
                >
                  <CodeIcon size={14} />
                  <span>Landing Page</span>
                </button>
                <button
                  className="ws-popover-item danger"
                  onClick={() => {
                    setShowUserMenu(false);
                    onLogout();
                  }}
                >
                  <LogOutIcon size={14} />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ==================== 2. WORKSPACE BODY ==================== */}
      <div className="ws-body">
        <aside className={`ws-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          {sidebarCollapsed ? (
            <div className="ws-sidebar-collapsed-icons">
              <button
                className={`ws-icon-nav-btn ${activeView === 'overview' ? 'active' : ''}`}
                onClick={() => setActiveView('overview')}
                title="Activity & Progress Overview"
              >
                <CodeIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'prs' ? 'active' : ''}`}
                onClick={() => setActiveView('prs')}
                title="Pull Requests"
              >
                <PullRequestIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'issues' ? 'active' : ''}`}
                onClick={() => setActiveView('issues')}
                title="Issues & Bug Resolutions"
              >
                <BugIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'analytics' ? 'active' : ''}`}
                onClick={() => setActiveView('analytics')}
                title="Progress Analytics"
              >
                <ReportsIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'signals' ? 'active' : ''}`}
                onClick={() => setActiveView('signals')}
                title="Priority Signals"
              >
                <InboxIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'repos' ? 'active' : ''}`}
                onClick={() => setActiveView('repos')}
                title="Connected Repositories"
              >
                <GithubIcon size={18} />
              </button>
              <button
                className={`ws-icon-nav-btn ${activeView === 'settings' ? 'active' : ''}`}
                onClick={() => setActiveView('settings')}
                title="Settings"
              >
                <SettingsIcon size={18} />
              </button>
            </div>
          ) : (
            <>
              <div className="ws-project-badge">
                <div className="ws-project-avatar">
                  <GithubIcon size={18} color="#ffffff" />
                </div>
                <div style={{ overflow: 'hidden' }}>
                  <div className="ws-project-name">@{githubHandle}</div>
                  <div className="ws-project-sub">
                    {repos.length} {repos.length === 1 ? 'Repository' : 'Repositories'} Connected
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div className="ws-sidebar-section-label">Activity & Progress</div>

                <button
                  className={`ws-menu-item ${activeView === 'overview' || activeView === 'board' || activeView === 'summary' ? 'active' : ''}`}
                  onClick={() => setActiveView('overview')}
                >
                  <CodeIcon size={16} />
                  <span>Activity & Progress</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'prs' || activeView === 'code' ? 'active' : ''}`}
                  onClick={() => setActiveView('prs')}
                >
                  <PullRequestIcon size={16} />
                  <span>Pull Requests</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'issues' ? 'active' : ''}`}
                  onClick={() => setActiveView('issues')}
                >
                  <BugIcon size={16} />
                  <span>Issues & Resolutions</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'analytics' || activeView === 'reports' ? 'active' : ''}`}
                  onClick={() => setActiveView('analytics')}
                >
                  <ReportsIcon size={16} />
                  <span>Progress Analytics</span>
                </button>

                <div className="ws-sidebar-section-label" style={{ marginTop: '16px' }}>
                  Intelligence & Repos
                </div>

                <button
                  className={`ws-menu-item ${activeView === 'signals' || activeView === 'inbox' ? 'active' : ''}`}
                  onClick={() => setActiveView('signals')}
                >
                  <InboxIcon size={16} />
                  <span>Priority Signals</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'repos' ? 'active' : ''}`}
                  onClick={() => setActiveView('repos')}
                >
                  <GithubIcon size={16} />
                  <span>All Repositories ({repos.length})</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'webhooks' ? 'active' : ''}`}
                  onClick={() => setActiveView('webhooks')}
                >
                  <WebhookIcon size={16} />
                  <span>Webhook Pipeline</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'settings' ? 'active' : ''}`}
                  onClick={() => setActiveView('settings')}
                >
                  <SettingsIcon size={16} />
                  <span>Project Settings</span>
                </button>
              </div>
            </>
          )}
        </aside>

        {/* ==================== 3. MAIN WORKSPACE CONTENT ==================== */}
        <main className="ws-content">
          <div className="ws-content-header">
            <div className="ws-content-title-area">
              <div className="ws-breadcrumbs">
                <span>GitHub Activity</span>
                <span>/</span>
                <span>{selectedRepo ? selectedRepo.full_name : activeOrg?.name || 'Workspace'}</span>
              </div>
              <h1 className="ws-page-title">
                {activeView === 'overview' || activeView === 'board' || activeView === 'summary'
                  ? 'Activity & Progress Overview'
                  : activeView === 'prs' || activeView === 'code'
                  ? 'Pull Requests & Code Delivery'
                  : activeView === 'issues'
                  ? 'Issues & Bug Resolutions'
                  : activeView === 'analytics' || activeView === 'reports'
                  ? 'Engineering Velocity & Progress Metrics'
                  : activeView === 'signals' || activeView === 'inbox'
                  ? 'Priority Signals & Attention Stream'
                  : activeView === 'repos'
                  ? 'Connected GitHub Repositories'
                  : activeView === 'webhooks'
                  ? 'Webhook Delivery & Ingestion'
                  : 'GitHub Account & Cache Settings'}
              </h1>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              {onImportGitHubRepos && (
                <button
                  className="lp-btn-demo"
                  onClick={() => {
                    if (configuredGithubHandle) {
                      void Promise.resolve(onImportGitHubRepos(configuredGithubHandle)).catch(() => {});
                    } else {
                      setActiveView('repos');
                    }
                  }}
                  disabled={loadingSync}
                  style={{ fontSize: '12.5px', padding: '6px 12px' }}
                  title={
                    configuredGithubHandle
                      ? `Import repositories for @${configuredGithubHandle}`
                      : 'Enter a GitHub username to import repositories'
                  }
                >
                  <GithubIcon size={14} />
                  <span>
                    {configuredGithubHandle
                      ? `Import @${configuredGithubHandle}`
                      : 'Import from GitHub'}
                  </span>
                </button>
              )}
              <button
                className="lp-btn-primary"
                onClick={() => {
                  setConnectRepoError('');
                  setShowConnectRepoModal(true);
                }}
                style={{ fontSize: '12.5px', padding: '6px 14px' }}
              >
                <PlusIcon size={14} />
                <span>Connect Repo</span>
              </button>
              {selectedRepo && (
                <button
                  className="lp-btn-demo"
                  onClick={() => setShowNewIssueModal(true)}
                  style={{ fontSize: '12.5px', padding: '6px 12px' }}
                >
                  <span>New Issue</span>
                </button>
              )}
            </div>
          </div>

          {/* ================= VIEW 1: OVERVIEW & PROGRESS HUB ================= */}
          {(activeView === 'overview' || activeView === 'board' || activeView === 'summary') && (
            <div>
              {/* GitHub Profile Banner */}
              <div className="ws-github-profile-banner">
                <div className="ws-github-profile-left">
                  <div className="ws-github-avatar-circle">{userInitials}</div>
                  <div>
                    <div className="ws-github-profile-title">
                      <span>{displayName}</span>
                      <a
                        href={
                          githubStatus?.profile?.html_url || `https://github.com/${githubHandle}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="ws-github-badge"
                        style={{ textDecoration: 'none' }}
                      >
                        <GithubIcon size={13} />
                        @{githubHandle}
                      </a>
                    </div>
                    <div className="ws-github-profile-meta">
                      <span>
                        {repos.length} {repos.length === 1 ? 'Repository' : 'Repositories'} Connected
                      </span>
                      <span>•</span>
                      <span>{totalHeatmapContributions} Contributions (16w)</span>
                      <span>•</span>
                      <span>{stats.current_streak_days}-Day Current Streak</span>
                      {githubStatus?.profile && (
                        <>
                          <span>•</span>
                          <span>
                            {githubStatus.profile.public_repos} Public GitHub Repos •{' '}
                            {githubStatus.profile.followers} Followers
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {localRemoteUnconnected && (
                    <button
                      className="lp-btn-demo"
                      onClick={() =>
                        onConnectRepo({
                          full_name: localRemoteUnconnected,
                          description: '',
                          language: '',
                          importance: 25,
                        })
                      }
                      style={{ fontSize: '12px', padding: '6px 12px' }}
                    >
                      <GitBranchIcon size={13} />
                      <span>Connect {localRemoteUnconnected}</span>
                    </button>
                  )}
                  <button
                    className="lp-btn-primary"
                    onClick={onSyncWorkspace}
                    disabled={loadingSync}
                    style={{ fontSize: '12.5px', padding: '6px 14px' }}
                  >
                    <RefreshIcon size={14} />
                    <span>{loadingSync ? 'Syncing...' : 'Refresh Activity'}</span>
                  </button>
                </div>
              </div>

              {/* Empty Workspace Callout */}
              {repos.length === 0 && (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">
                    Connect your GitHub repositories to start tracking real progress
                  </h3>
                  <p className="ws-empty-state-desc">
                    Import all repositories under <strong>@{githubHandle}</strong> in one click, or connect any repository by owner/repo or GitHub URL (including private local checkouts).
                  </p>
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    {onImportGitHubRepos && (
                      <button
                        className="lp-btn-primary"
                        onClick={() => onImportGitHubRepos(githubHandle)}
                        disabled={loadingSync}
                      >
                        <GithubIcon size={14} />
                        <span>Import GitHub Repos (@{githubHandle})</span>
                      </button>
                    )}
                    <button
                      className="lp-btn-demo"
                      onClick={() => {
                        setConnectRepoError('');
                        setShowConnectRepoModal(true);
                      }}
                    >
                      <PlusIcon size={14} />
                      <span>Connect Repository by Name / URL</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 4 Real Progress KPI Cards */}
              <div className="ws-progress-kpi-grid">
                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon">
                      <GitCommitIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill">
                      {stats.commits_last_30d} in last 30d
                    </span>
                  </div>
                  <div className="ws-progress-kpi-val">{stats.total_commits}</div>
                  <div className="ws-progress-kpi-label">Total Commits Synced</div>
                  <div className="ws-progress-kpi-sub">
                    Across {repos.length} connected {repos.length === 1 ? 'repository' : 'repositories'}
                  </div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon">
                      <PullRequestIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill">
                      {stats.total_prs > 0 ? `${stats.merge_rate_pct}% merge rate` : `${stats.open_prs} open`}
                    </span>
                  </div>
                  <div className="ws-progress-kpi-val">{stats.total_prs}</div>
                  <div className="ws-progress-kpi-label">Total Pull Requests</div>
                  <div className="ws-progress-kpi-sub">
                    {stats.merged_prs} merged •{' '}
                    {stats.avg_pr_cycle_hours > 0
                      ? `Avg cycle: ${stats.avg_pr_cycle_hours} hrs`
                      : `${stats.open_prs} currently open`}
                  </div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon">
                      <GitBranchIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill">
                      Net {netLoc >= 0 ? `+${formatLineCount(netLoc)}` : formatLineCount(netLoc)} LOC
                    </span>
                  </div>
                  <div className="ws-progress-kpi-val">
                    +{formatLineCount(stats.total_additions)} / -{formatLineCount(stats.total_deletions)}
                  </div>
                  <div className="ws-progress-kpi-label">Code Volume Compiled</div>
                  <div className="ws-progress-kpi-sub">Additions & deletions from synced history</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon">
                      <FlameIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill">
                      {stats.open_issues} open issues
                    </span>
                  </div>
                  <div className="ws-progress-kpi-val">
                    {repos.length > 0 ? `${stats.ci_reliability_pct}%` : '—'}
                  </div>
                  <div className="ws-progress-kpi-label">CI Reliability Rate</div>
                  <div className="ws-progress-kpi-sub">
                    {stats.closed_issues} resolved • {stats.total_issues} total issues synced
                  </div>
                </div>
              </div>

              {/* GitHub Contribution Activity Heatmap */}
              <div className="ws-heatmap-container">
                <div className="ws-heatmap-header">
                  <div className="ws-heatmap-title-group">
                    <span className="ws-heatmap-title">Contribution Activity Heatmap</span>
                    <span className="ws-heatmap-desc">
                      {totalHeatmapContributions} contributions recorded across connected repositories in the last 16 weeks
                    </span>
                  </div>
                  <div className="ws-heatmap-stats-strip">
                    <div className="ws-heatmap-stat-item">
                      <FlameIcon size={14} className="ws-muted-icon" />
                      <span>
                        Current: <strong>{stats.current_streak_days} days</strong>
                      </span>
                    </div>
                    <div className="ws-heatmap-stat-item">
                      <span>
                        Longest: <strong>{stats.longest_streak_days} days</strong>
                      </span>
                    </div>
                    <div className="ws-heatmap-stat-item">
                      <span>
                        Daily Avg (30d): <strong>{stats.daily_avg_commits} commits</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="ws-heatmap-scroll">
                  <div className="ws-heatmap-table">
                    <div className="ws-heatmap-day-labels">
                      <span>Mon</span>
                      <span>Wed</span>
                      <span>Fri</span>
                    </div>

                    {heatmapWeeks.map((week, wIdx) => (
                      <div key={wIdx} className="ws-heatmap-week-col">
                        {week.map((day, dIdx) => (
                          <div
                            key={day.iso_date || dIdx}
                            className={`ws-heatmap-cell l${day.level}`}
                            onClick={() => setSelectedHeatmapCell(day)}
                            title={`${day.count} contributions on ${day.date}`}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="ws-heatmap-footer">
                  {selectedHeatmapCell && (
                    <span style={{ marginRight: 'auto', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {selectedHeatmapCell.count} contributions on {selectedHeatmapCell.date}
                    </span>
                  )}
                  <span>Less</span>
                  <div className="ws-heatmap-legend-cell ws-heatmap-cell l0" />
                  <div className="ws-heatmap-legend-cell ws-heatmap-cell l1" />
                  <div className="ws-heatmap-legend-cell ws-heatmap-cell l2" />
                  <div className="ws-heatmap-legend-cell ws-heatmap-cell l3" />
                  <div className="ws-heatmap-legend-cell ws-heatmap-cell l4" />
                  <span>More</span>
                </div>
              </div>

              {/* Two-Column Section: Engineering Digest & Real Activity Stream */}
              <div className="ws-dashboard-two-col">
                <div className="ws-digest-card">
                  <div className="ws-digest-header">
                    <span className="ws-digest-tag">Engineering Telemetry Digest</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Updated {formatRelativeTime(dashboard.ai_recap?.generated_at)}
                    </span>
                  </div>
                  <div className="ws-digest-headline">
                    {dashboard.ai_recap?.headline || 'Connect a repository to compile insights'}
                  </div>
                  <div className="ws-digest-summary">
                    {dashboard.ai_recap?.summary || ''}
                  </div>
                  <div className="ws-digest-bullets">
                    {(dashboard.ai_recap?.highlights || []).map((line, idx) => (
                      <div key={idx} className="ws-digest-bullet">
                        <span className="ws-digest-bullet-dot" />
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="ws-activity-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '12px',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--text-primary)' }}>
                      Compiled GitHub Activity ({filteredActivities.length})
                    </div>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      Real Event Stream
                    </span>
                  </div>

                  <div className="ws-activity-filter-pills">
                    <button
                      className={`ws-activity-pill ${activityFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setActivityFilter('all')}
                    >
                      All
                    </button>
                    <button
                      className={`ws-activity-pill ${activityFilter === 'commit' ? 'active' : ''}`}
                      onClick={() => setActivityFilter('commit')}
                    >
                      Commits
                    </button>
                    <button
                      className={`ws-activity-pill ${activityFilter === 'pr' ? 'active' : ''}`}
                      onClick={() => setActivityFilter('pr')}
                    >
                      Pull Requests
                    </button>
                    <button
                      className={`ws-activity-pill ${activityFilter === 'issue' ? 'active' : ''}`}
                      onClick={() => setActivityFilter('issue')}
                    >
                      Issues
                    </button>
                  </div>

                  <div className="ws-activity-list">
                    {filteredActivities.length === 0 ? (
                      <div
                        style={{
                          padding: '24px 12px',
                          textAlign: 'center',
                          fontSize: '13px',
                          color: 'var(--text-muted)',
                        }}
                      >
                        No recorded commits, pull requests, or issues match this filter yet.
                      </div>
                    ) : (
                      filteredActivities.map((act) => (
                        <div key={act.id} className="ws-activity-item">
                          <div className={`ws-activity-icon-box ${act.type}`}>
                            {act.type === 'commit' ? (
                              <GitCommitIcon size={14} />
                            ) : act.type === 'pr' ? (
                              <PullRequestIcon size={14} />
                            ) : (
                              <BugIcon size={14} />
                            )}
                          </div>
                          <div className="ws-activity-content">
                            <div className="ws-activity-top">
                              <span className="ws-activity-repo">{act.repo}</span>
                              <span className="ws-activity-time">
                                {formatRelativeTime(act.timestamp)}
                              </span>
                            </div>
                            <div className="ws-activity-msg" title={act.title}>
                              {act.url ? (
                                <a
                                  href={act.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ color: 'inherit', textDecoration: 'none' }}
                                >
                                  {act.title}
                                </a>
                              ) : (
                                act.title
                              )}
                            </div>
                            <div className="ws-activity-meta">
                              {act.sha && <span className="ws-activity-sha">{act.sha}</span>}
                              <span>{act.meta}</span>
                              {act.diff && (
                                <span className="ws-diff-add">
                                  {act.diff}
                                </span>
                              )}
                              {act.actionPill && (
                                <span
                                  className="ws-filter-pill"
                                  style={{ padding: '1px 7px', fontSize: '10px' }}
                                >
                                  {act.actionPill}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Connected Repositories Compilation Hub */}
              <div
                style={{
                  marginBottom: '16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <h3 className="ws-panel-title" style={{ fontSize: '16px' }}>
                  Connected GitHub Repositories ({repos.length})
                </h3>
                <button
                  className="lp-btn-demo"
                  onClick={() => {
                    setConnectRepoError('');
                    setShowConnectRepoModal(true);
                  }}
                  style={{ fontSize: '12px', padding: '4px 10px' }}
                >
                  <PlusIcon size={13} />
                  <span>Add Repository</span>
                </button>
              </div>

              {repos.length > 0 && (
                <div className="ws-repo-grid">
                  {repos.map((repo) => {
                    const commitCount = repoCommitCounts[repo.id] ?? 0;
                    const reliability = repo.ci_reliability ?? 100;
                    const isSelected = selectedRepo?.id === repo.id;
                    return (
                      <div
                        key={repo.id}
                        className={`ws-repo-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => onSelectRepoId(repo.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className="ws-repo-card-top">
                          <div className="ws-repo-name">
                            <GithubIcon size={15} />
                            <span>{repo.full_name}</span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '12px',
                              color: 'var(--text-muted)',
                            }}
                          >
                            <StarIcon size={13} className="ws-muted-icon" />
                            <span>{repo.stars}</span>
                          </div>
                        </div>

                        <div className="ws-repo-desc">
                          {repo.description || 'No repository description on GitHub.'}
                        </div>

                        <div style={{ marginBottom: '14px' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: '11px',
                              color: 'var(--text-muted)',
                              marginBottom: '4px',
                            }}
                          >
                            <span>CI Pipeline Reliability</span>
                            <span>{reliability}%</span>
                          </div>
                          <div
                            style={{
                              width: '100%',
                              height: '5px',
                              background: 'var(--bg-subtle)',
                              borderRadius: '3px',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              className={`ws-ci-bar-fill ${reliability < 70 ? 'danger' : ''}`}
                              style={{ width: `${reliability}%` }}
                            />
                          </div>
                        </div>

                        <div className="ws-repo-stats-row">
                          <span>{commitCount} commits</span>
                          <span>•</span>
                          <span>{repo.open_prs_count} PRs</span>
                          <span>•</span>
                          <span>{repo.open_issues_count} issues</span>
                        </div>

                        <div className="ws-repo-footer" onClick={(e) => e.stopPropagation()}>
                          <span className="ws-repo-lang">
                            <span
                              className="ws-lang-dot"
                              style={{ background: getLanguageColor() }}
                            />
                            <span>{repo.language || 'Unknown'}</span>
                          </span>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <button
                              className="lp-btn-demo"
                              onClick={() => {
                                onSelectRepoId(repo.id);
                                setActiveView('repos');
                              }}
                              style={{ fontSize: '11px', padding: '3px 8px' }}
                              title={`View detailed view for ${repo.full_name}`}
                            >
                              Details
                            </button>
                            <button
                              className="lp-btn-demo"
                              onClick={() => onSyncRepo(repo)}
                              style={{ fontSize: '11px', padding: '3px 8px' }}
                              title="Sync latest commits and GitHub metadata"
                            >
                              Sync
                            </button>
                            {onDeleteRepo && (
                              <button
                                className="ws-icon-btn"
                                onClick={() => onDeleteRepo(repo)}
                                title={`Disconnect ${repo.full_name}`}
                                style={{ width: '26px', height: '26px' }}
                              >
                                <TrashIcon size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 2: PULL REQUESTS ================= */}
          {(activeView === 'prs' || activeView === 'code') && (
            <div>
              <div className="ws-filter-bar">
                <div className="ws-filter-group">
                  <button
                    className={`ws-filter-pill ${prFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setPrFilter('all')}
                  >
                    All PRs
                  </button>
                  <button
                    className={`ws-filter-pill ${prFilter === 'open' ? 'active' : ''}`}
                    onClick={() => setPrFilter('open')}
                  >
                    Open
                  </button>
                  <button
                    className={`ws-filter-pill ${prFilter === 'merged' ? 'active' : ''}`}
                    onClick={() => setPrFilter('merged')}
                  >
                    Merged
                  </button>
                  <button
                    className={`ws-filter-pill ${prFilter === 'failing' ? 'active' : ''}`}
                    onClick={() => setPrFilter('failing')}
                  >
                    CI Failing
                  </button>
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  {selectedRepo
                    ? `${filteredPrs.length} Pull Requests in ${selectedRepo.full_name}`
                    : 'No repository selected'}
                </div>
              </div>

              {filteredPrs.length === 0 ? (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">No pull requests synced for this filter</h3>
                  <p className="ws-empty-state-desc">
                    {selectedRepo
                      ? `${selectedRepo.full_name} currently has no recorded pull requests matching "${prFilter}". If this is a private GitHub repository, add a GitHub Personal Access Token in Project Settings to pull remote PRs.`
                      : 'Connect a repository first to inspect pull requests.'}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {filteredPrs.map((pr) => (
                    <div
                      key={pr.id}
                      className="ws-panel-card"
                      style={{ marginBottom: '0px', padding: '18px 20px' }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '14px',
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '6px',
                            }}
                          >
                            <span className="ws-ref-num">
                              #{pr.number}
                            </span>
                            <span className="ws-status-pill">
                              {pr.state.toUpperCase()}
                            </span>
                            <span
                              className={`ws-status-pill ${
                                pr.ci_state === 'failure' ? 'danger' : ''
                              }`}
                            >
                              CI: {pr.ci_state.toUpperCase()}
                            </span>
                          </div>

                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              marginBottom: '4px',
                            }}
                          >
                            {pr.title}
                          </div>
                          {pr.body && (
                            <div
                              style={{
                                fontSize: '13px',
                                color: 'var(--text-secondary)',
                                marginBottom: '8px',
                              }}
                            >
                              {pr.body}
                            </div>
                          )}

                          {pr.ai_summary && (
                            <div
                              style={{
                                fontSize: '12px',
                                color: 'var(--text-secondary)',
                                background: 'var(--bg-subtle)',
                                padding: '8px 12px',
                                borderRadius: '6px',
                                marginBottom: '8px',
                              }}
                            >
                              <strong>Summary:</strong> {pr.ai_summary}
                            </div>
                          )}

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '14px',
                              fontSize: '12px',
                              color: 'var(--text-muted)',
                            }}
                          >
                            <span>Author: @{pr.author_login}</span>
                            {pr.requested_reviewer && <span>Reviewer: @{pr.requested_reviewer}</span>}
                            <span className="ws-diff-add">
                              +{pr.additions}
                            </span>
                            <span className="ws-diff-del">
                              -{pr.deletions}
                            </span>
                            <span>{pr.files_changed} files changed</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 3: ISSUES & BUG RESOLUTIONS ================= */}
          {activeView === 'issues' && (
            <div>
              <div className="ws-filter-bar">
                <div className="ws-filter-group">
                  <button
                    className={`ws-filter-pill ${issueFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setIssueFilter('all')}
                  >
                    All Issues
                  </button>
                  <button
                    className={`ws-filter-pill ${issueFilter === 'open' ? 'active' : ''}`}
                    onClick={() => setIssueFilter('open')}
                  >
                    Open
                  </button>
                  <button
                    className={`ws-filter-pill ${issueFilter === 'closed' ? 'active' : ''}`}
                    onClick={() => setIssueFilter('closed')}
                  >
                    Resolved
                  </button>
                  <button
                    className={`ws-filter-pill ${issueFilter === 'bug' ? 'active' : ''}`}
                    onClick={() => setIssueFilter('bug')}
                  >
                    Bugs
                  </button>
                  <button
                    className={`ws-filter-pill ${issueFilter === 'security' ? 'active' : ''}`}
                    onClick={() => setIssueFilter('security')}
                  >
                    Security
                  </button>
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  {selectedRepo
                    ? `${filteredIssues.length} issues in ${selectedRepo.full_name}`
                    : 'No repository selected'}
                </div>
              </div>

              {filteredIssues.length === 0 ? (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">No issues synced for this repository</h3>
                  <p className="ws-empty-state-desc">
                    {selectedRepo
                      ? `${selectedRepo.full_name} has no recorded issues matching this filter.`
                      : 'Connect a repository first to inspect or open issues.'}
                  </p>
                  {selectedRepo && (
                    <button
                      className="lp-btn-primary"
                      onClick={() => setShowNewIssueModal(true)}
                    >
                      <PlusIcon size={14} />
                      <span>Open New Issue</span>
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {filteredIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className="ws-panel-card"
                      style={{ marginBottom: '0px', padding: '18px 20px' }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '14px',
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '6px',
                            }}
                          >
                            <span className="ws-ref-num">
                              #{issue.number}
                            </span>
                            <span className="ws-status-pill">
                              {issue.state.toUpperCase()}
                            </span>
                            <span className="ws-status-pill">
                              {issue.ai_category.toUpperCase()}
                            </span>
                          </div>

                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              marginBottom: '4px',
                            }}
                          >
                            {issue.title}
                          </div>
                          {issue.body && (
                            <div
                              style={{
                                fontSize: '13px',
                                color: 'var(--text-secondary)',
                                marginBottom: '8px',
                              }}
                            >
                              {issue.body}
                            </div>
                          )}

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                              fontSize: '12px',
                              color: 'var(--text-muted)',
                            }}
                          >
                            <span>Opened by @{issue.author_login}</span>
                            {issue.labels && <span>Labels: {issue.labels}</span>}
                            <PriorityIcon priority={issue.ai_priority} />
                          </div>
                        </div>

                        <button
                          className="lp-btn-demo"
                          onClick={() => onToggleIssueState(issue)}
                          style={{ fontSize: '11.5px', padding: '4px 10px', whiteSpace: 'nowrap' }}
                        >
                          {issue.state === 'open' ? 'Mark Resolved' : 'Reopen'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 4: PROGRESS ANALYTICS & VELOCITY ================= */}
          {(activeView === 'analytics' || activeView === 'reports') && (
            <div>
              {!selectedRepo ? (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">No repository selected for analytics</h3>
                  <p className="ws-empty-state-desc">
                    Connect or import a GitHub repository to view PR cycle time, commit velocity, and CI reliability series.
                  </p>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: '16px',
                      marginBottom: '24px',
                    }}
                  >
                    <div className="ws-progress-kpi-card">
                      <div className="ws-progress-kpi-val">
                        {analytics.health_metrics.pr_cycle_time_hours} hrs
                      </div>
                      <div className="ws-progress-kpi-label">PR Cycle Time</div>
                      <div className="ws-progress-kpi-sub">Mean elapsed time to merge</div>
                    </div>

                    <div className="ws-progress-kpi-card">
                      <div className="ws-progress-kpi-val">
                        {analytics.health_metrics.review_latency_hours} hrs
                      </div>
                      <div className="ws-progress-kpi-label">Review Turnaround</div>
                      <div className="ws-progress-kpi-sub">Time to first code review</div>
                    </div>

                    <div className="ws-progress-kpi-card">
                      <div className="ws-progress-kpi-val">
                        {analytics.health_metrics.ci_reliability_pct}%
                      </div>
                      <div className="ws-progress-kpi-label">CI Reliability</div>
                      <div className="ws-progress-kpi-sub">Passing pipeline executions</div>
                    </div>

                    <div className="ws-progress-kpi-card">
                      <div className="ws-progress-kpi-val">
                        {analytics.health_metrics.release_cadence_weekly} / wk
                      </div>
                      <div className="ws-progress-kpi-label">Merge Cadence</div>
                      <div className="ws-progress-kpi-sub">PRs merged over trailing 4 weeks</div>
                    </div>
                  </div>

                  <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                    <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                      Velocity & Turnaround History ({selectedRepo.full_name})
                    </h3>
                    <VelocityChart data={analytics.daily_series} />
                  </div>

                  <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                    <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                      Daily Commit Frequency (14-Day Window)
                    </h3>
                    <CommitsBarChart data={analytics.daily_series} />
                  </div>

                  {inbox.length > 0 && (
                    <div className="ws-panel-card">
                      <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                        Priority Signal Factor Breakdown
                      </h3>
                      <PriorityBreakdownBar item={inbox[0]} />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================= VIEW 5: PRIORITY SIGNALS ================= */}
          {(activeView === 'signals' || activeView === 'inbox') && (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '20px',
                }}
              >
                <div>
                  <h3 className="ws-panel-title">Actionable Priority Signals</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    Ranked by deterministic urgency, CI failure factors, and review blockers
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="lp-btn-demo"
                    onClick={onMarkAllNotificationsRead}
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                  >
                    Mark All Read
                  </button>
                  <button
                    className="lp-btn-primary"
                    onClick={onRecomputeInbox}
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                  >
                    Recompute Priority
                  </button>
                </div>
              </div>

              {inbox.length === 0 ? (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">Inbox clear</h3>
                  <p className="ws-empty-state-desc">
                    No active CI failures, overdue PR reviews, or high-priority open issues detected across connected repositories.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {inbox.map((item) => (
                    <div
                      key={item.id}
                      className="ws-panel-card"
                      style={{ marginBottom: '0px', padding: '18px 20px' }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '14px',
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '6px',
                            }}
                          >
                            <span
                              className={`ws-status-pill ${
                                item.signal_type === 'ci_failure' ? 'danger' : ''
                              }`}
                            >
                              {item.signal_type.replace('_', ' ').toUpperCase()}
                            </span>
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                              Score: <strong>{item.priority_score.toFixed(1)}</strong>
                            </span>
                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                              Status: {item.status.toUpperCase()}
                            </span>
                          </div>

                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 700,
                              color: 'var(--text-primary)',
                              marginBottom: '4px',
                            }}
                          >
                            {item.title}
                          </div>
                          <div
                            style={{
                              fontSize: '13px',
                              color: 'var(--text-secondary)',
                              marginBottom: '8px',
                            }}
                          >
                            {item.subtitle}
                          </div>

                          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            <strong>Reason:</strong> {item.explanation}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="lp-btn-demo"
                            onClick={() => {
                              onInboxAction(item, 'resolve');
                              onMarkNotificationRead(item.id);
                            }}
                            style={{ fontSize: '11.5px', padding: '4px 10px' }}
                          >
                            Resolve
                          </button>
                          <button
                            className="lp-btn-demo"
                            onClick={() => onInboxAction(item, 'snooze')}
                            style={{ fontSize: '11.5px', padding: '4px 10px' }}
                          >
                            Snooze
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 6: ALL REPOSITORIES DIRECTORY & DETAIL VIEW ================= */}
          {activeView === 'repos' && (
            <div>
              {/* Top Import & Connect Bar */}
              <div className="ws-repos-toolbar">
                <div>
                  <h3 className="ws-panel-title" style={{ marginBottom: '2px' }}>
                    All Repositories ({repos.length})
                  </h3>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', margin: 0 }}>
                    Select any repository in the directory column to inspect commits, PRs, issues, and analytics on this page.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {onImportGitHubRepos && (
                    <form
                      className="ws-repos-import-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const target = importUsername.trim();
                        setImportError('');
                        if (!target) {
                          setImportError('Enter a GitHub username to import repositories.');
                          return;
                        }
                        try {
                          await onImportGitHubRepos(target);
                          setImportUsernameDraft(null);
                        } catch (err: unknown) {
                          setImportError(
                            err instanceof Error ? err.message : 'Unable to import repositories'
                          );
                        }
                      }}
                    >
                      <input
                        type="text"
                        className="auth-input"
                        style={{ flex: 1, minWidth: '190px', padding: '7px 11px', fontSize: '13px' }}
                        placeholder="Enter GitHub username (e.g. devnest-demo)"
                        value={importUsername}
                        onChange={(e) => {
                          setImportUsernameDraft(e.target.value);
                          if (importError) setImportError('');
                        }}
                      />
                      <button
                        type="submit"
                        className="lp-btn-demo"
                        disabled={loadingSync}
                        style={{ fontSize: '12.5px', padding: '7px 12px', whiteSpace: 'nowrap' }}
                      >
                        <GithubIcon size={14} />
                        <span>{loadingSync ? 'Importing...' : 'Import Repos'}</span>
                      </button>
                    </form>
                  )}

                  <button
                    className="lp-btn-primary"
                    onClick={() => {
                      setConnectRepoError('');
                      setShowConnectRepoModal(true);
                    }}
                    style={{ fontSize: '12.5px', padding: '7px 14px', whiteSpace: 'nowrap' }}
                  >
                    <PlusIcon size={14} />
                    <span>Connect Repository</span>
                  </button>
                </div>
              </div>

              {importError && (
                <div className="auth-error-banner" style={{ marginBottom: '14px' }}>
                  {importError}
                </div>
              )}

              {repos.length === 0 ? (
                <div className="ws-empty-state">
                  <h3 className="ws-empty-state-title">No repositories connected yet</h3>
                  <p className="ws-empty-state-desc">
                    Enter your GitHub username above and click <strong>Import Repos</strong>, or connect a specific repository via <strong>owner/repo</strong>.
                  </p>
                </div>
              ) : (
                <div className="ws-repos-split">
                  {/* LEFT COLUMN: ALL REPOSITORIES DIRECTORY */}
                  <aside className="ws-repos-list-col" aria-label="All Repositories Directory">
                    <div className="ws-repos-list-head">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: 'var(--text-secondary)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        <span>All Repositories</span>
                        <span>{filteredDirectoryRepos.length}</span>
                      </div>
                      <input
                        type="text"
                        className="auth-input"
                        style={{ padding: '6px 10px', fontSize: '12.5px' }}
                        placeholder="Filter repositories..."
                        value={repoListFilter}
                        onChange={(e) => setRepoListFilter(e.target.value)}
                      />
                    </div>

                    <div className="ws-repos-list-scroll">
                      {filteredDirectoryRepos.length === 0 ? (
                        <div
                          style={{
                            padding: '18px 12px',
                            textAlign: 'center',
                            fontSize: '12.5px',
                            color: 'var(--text-muted)',
                          }}
                        >
                          No repositories match "{repoListFilter}".
                        </div>
                      ) : (
                        filteredDirectoryRepos.map((repo) => {
                          const isSelected = selectedRepo?.id === repo.id;
                          return (
                            <button
                              key={repo.id}
                              type="button"
                              className={`ws-repo-list-item ${isSelected ? 'active' : ''}`}
                              onClick={() => onSelectRepoId(repo.id)}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '8px',
                                }}
                              >
                                <span
                                  style={{
                                    fontWeight: 700,
                                    fontSize: '13.5px',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {repo.name}
                                </span>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '3px',
                                    fontSize: '11.5px',
                                    color: 'var(--text-muted)',
                                    flexShrink: 0,
                                  }}
                                >
                                  <StarIcon size={12} className="ws-muted-icon" />
                                  {repo.stars}
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: '11.5px',
                                  color: 'var(--text-muted)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {repo.full_name}
                              </div>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  fontSize: '11px',
                                  color: 'var(--text-secondary)',
                                  flexWrap: 'wrap',
                                }}
                              >
                                <span>{repo.language || 'Repo'}</span>
                                <span>•</span>
                                <span>{repo.open_prs_count} PRs</span>
                                <span>•</span>
                                <span>{repo.open_issues_count} issues</span>
                                <span>•</span>
                                <span>{repo.ci_reliability ?? 100}% CI</span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </aside>

                  {/* RIGHT COLUMN: SELECTED REPOSITORY DETAILED VIEW */}
                  {selectedRepo && (
                    <section className="ws-repo-detail-col" aria-label="Repository Detailed View">
                      <div className="ws-repo-detail-header">
                        <div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                              marginBottom: '6px',
                            }}
                          >
                            <GithubIcon size={18} />
                            <h3 className="ws-panel-title" style={{ margin: 0, fontSize: '18px' }}>
                              {selectedRepo.full_name}
                            </h3>
                            <span className="ws-filter-pill" style={{ fontSize: '11px', padding: '2px 8px' }}>
                              {selectedRepo.default_branch || 'main'}
                            </span>
                            {selectedRepo.language && (
                              <span className="ws-filter-pill" style={{ fontSize: '11px', padding: '2px 8px' }}>
                                {selectedRepo.language}
                              </span>
                            )}
                          </div>
                          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 6px' }}>
                            {selectedRepo.description || 'No description provided on GitHub.'}
                          </p>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            Stars: <strong>{selectedRepo.stars}</strong> • Last synced:{' '}
                            <strong>
                              {selectedRepo.last_synced_at
                                ? formatRelativeTime(selectedRepo.last_synced_at)
                                : 'Pending'}
                            </strong>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <button
                            className="lp-btn-demo"
                            onClick={() => onSyncRepo(selectedRepo)}
                            disabled={loadingSync}
                            style={{ fontSize: '12px', padding: '5px 11px' }}
                          >
                            <RefreshIcon size={13} />
                            <span>Sync Now</span>
                          </button>
                          <button
                            className="lp-btn-demo"
                            onClick={() => setShowNewIssueModal(true)}
                            style={{ fontSize: '12px', padding: '5px 11px' }}
                          >
                            <PlusIcon size={13} />
                            <span>New Issue</span>
                          </button>
                          {selectedRepo.html_url && (
                            <a
                              href={selectedRepo.html_url}
                              target="_blank"
                              rel="noreferrer"
                              className="lp-btn-demo"
                              style={{ fontSize: '12px', padding: '5px 11px', textDecoration: 'none' }}
                            >
                              Open on GitHub
                            </a>
                          )}
                          {onDeleteRepo && (
                            <button
                              className="ws-icon-btn"
                              onClick={() => onDeleteRepo(selectedRepo)}
                              title={`Disconnect ${selectedRepo.full_name}`}
                              style={{ width: '30px', height: '30px' }}
                            >
                              <TrashIcon size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Repo KPI Row */}
                      <div className="ws-repo-detail-kpis">
                        <div className="ws-repo-detail-kpi">
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>
                            Commits Synced
                          </div>
                          <div style={{ fontSize: '20px', fontWeight: 700 }}>
                            {repoCommitCounts[selectedRepo.id] ?? selectedRepoCommits.length}
                          </div>
                        </div>
                        <div className="ws-repo-detail-kpi">
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>
                            Open Pull Requests
                          </div>
                          <div style={{ fontSize: '20px', fontWeight: 700 }}>
                            {prs.length > 0 ? analytics.health_metrics.open_prs : selectedRepo.open_prs_count}
                          </div>
                        </div>
                        <div className="ws-repo-detail-kpi">
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>
                            Open Issues
                          </div>
                          <div style={{ fontSize: '20px', fontWeight: 700 }}>
                            {issues.length > 0 ? analytics.health_metrics.open_issues : selectedRepo.open_issues_count}
                          </div>
                        </div>
                        <div className="ws-repo-detail-kpi">
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>
                            CI Reliability
                          </div>
                          <div style={{ fontSize: '20px', fontWeight: 700 }}>
                            {selectedRepo.ci_reliability ?? 100}%
                          </div>
                        </div>
                      </div>

                      {/* Repo Detail Navigation Tabs */}
                      <div className="ws-repo-detail-tabs">
                        <button
                          className={`ws-filter-pill ${repoDetailTab === 'commits' ? 'active' : ''}`}
                          onClick={() => setRepoDetailTab('commits')}
                        >
                          Commits ({selectedRepoCommits.length})
                        </button>
                        <button
                          className={`ws-filter-pill ${repoDetailTab === 'prs' ? 'active' : ''}`}
                          onClick={() => setRepoDetailTab('prs')}
                        >
                          Pull Requests ({prs.length})
                        </button>
                        <button
                          className={`ws-filter-pill ${repoDetailTab === 'issues' ? 'active' : ''}`}
                          onClick={() => setRepoDetailTab('issues')}
                        >
                          Issues ({issues.length})
                        </button>
                        <button
                          className={`ws-filter-pill ${repoDetailTab === 'analytics' ? 'active' : ''}`}
                          onClick={() => setRepoDetailTab('analytics')}
                        >
                          Health Analytics
                        </button>
                      </div>

                      {/* Tab Content */}
                      {repoDetailTab === 'commits' && (
                        <div className="ws-activity-list" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                          {selectedRepoCommits.length === 0 ? (
                            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                              No commits synced yet for this repository. Click <strong>Sync Now</strong> above to pull commit history from GitHub.
                            </div>
                          ) : (
                            selectedRepoCommits.map((commit) => (
                              <div key={commit.id} className="ws-activity-item">
                                <div className="ws-activity-icon-box commit">
                                  <GitCommitIcon size={14} />
                                </div>
                                <div className="ws-activity-content">
                                  <div className="ws-activity-top">
                                    <span className="ws-activity-repo">
                                      {commit.author_name || commit.author_login || selectedRepo.owner}
                                    </span>
                                    <span className="ws-activity-time">
                                      {formatRelativeTime(commit.committed_at)}
                                    </span>
                                  </div>
                                  <div className="ws-activity-msg">
                                    {commit.html_url ? (
                                      <a
                                        href={commit.html_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{ color: 'inherit', textDecoration: 'none' }}
                                      >
                                        {commit.message}
                                      </a>
                                    ) : (
                                      commit.message
                                    )}
                                  </div>
                                  <div className="ws-activity-meta">
                                    <span className="ws-activity-sha">{commit.short_sha}</span>
                                    <span>{commit.branch || 'main'}</span>
                                    <span className="ws-diff-add">
                                      +{commit.additions} / -{commit.deletions}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}

                      {repoDetailTab === 'prs' && (
                        <div>
                          {prs.length === 0 ? (
                            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                              No pull requests recorded for {selectedRepo.full_name}. Click <strong>Sync Now</strong> to refresh from GitHub.
                            </div>
                          ) : (
                            <div className="ws-activity-list" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                              {prs.map((pr) => (
                                <div key={pr.id} className="ws-activity-item">
                                  <div className="ws-activity-icon-box pr">
                                    <PullRequestIcon size={14} />
                                  </div>
                                  <div className="ws-activity-content">
                                    <div className="ws-activity-top">
                                      <span className="ws-activity-repo">PR #{pr.number}</span>
                                      <span className="ws-activity-time">{formatRelativeTime(pr.opened_at)}</span>
                                    </div>
                                    <div className="ws-activity-msg">{pr.title}</div>
                                    <div className="ws-activity-meta">
                                      <span className="ws-filter-pill" style={{ padding: '1px 7px', fontSize: '10px' }}>
                                        {pr.state.toUpperCase()}
                                      </span>
                                      <span
                                        className={`ws-status-pill ${pr.ci_state === 'failure' ? 'danger' : ''}`}
                                        style={{ padding: '1px 7px', fontSize: '10px' }}
                                      >
                                        CI: {pr.ci_state}
                                      </span>
                                      <span>{pr.author_login || 'contributor'}</span>
                                      <span>+{pr.additions} / -{pr.deletions}</span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <div style={{ marginTop: '12px', textAlign: 'right' }}>
                            <button className="lp-btn-demo" onClick={() => setActiveView('prs')} style={{ fontSize: '12px' }}>
                              Open Full Pull Requests Tab
                            </button>
                          </div>
                        </div>
                      )}

                      {repoDetailTab === 'issues' && (
                        <div>
                          {issues.length === 0 ? (
                            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                              No issues tracked for {selectedRepo.full_name} yet.
                            </div>
                          ) : (
                            <div className="ws-activity-list" style={{ maxHeight: '420px', overflowY: 'auto' }}>
                              {issues.map((issue) => (
                                <div key={issue.id} className="ws-activity-item">
                                  <div className="ws-activity-icon-box issue">
                                    <BugIcon size={14} />
                                  </div>
                                  <div className="ws-activity-content">
                                    <div className="ws-activity-top">
                                      <span className="ws-activity-repo">Issue #{issue.number}</span>
                                      <span className="ws-activity-time">{formatRelativeTime(issue.opened_at)}</span>
                                    </div>
                                    <div className="ws-activity-msg">{issue.title}</div>
                                    <div className="ws-activity-meta" style={{ justifyContent: 'space-between', width: '100%' }}>
                                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                        <span className="ws-filter-pill" style={{ padding: '1px 7px', fontSize: '10px' }}>
                                          {issue.state.toUpperCase()}
                                        </span>
                                        {issue.ai_category && (
                                          <span className="ws-filter-pill" style={{ padding: '1px 7px', fontSize: '10px' }}>
                                            {issue.ai_category}
                                          </span>
                                        )}
                                        {issue.ai_priority && (
                                          <span className="ws-filter-pill" style={{ padding: '1px 7px', fontSize: '10px' }}>
                                            {issue.ai_priority}
                                          </span>
                                        )}
                                      </div>
                                      <button
                                        className="lp-btn-demo"
                                        onClick={() => onToggleIssueState(issue)}
                                        style={{ fontSize: '11px', padding: '2px 8px' }}
                                      >
                                        {issue.state === 'open' ? 'Close' : 'Reopen'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <div style={{ marginTop: '12px', textAlign: 'right' }}>
                            <button className="lp-btn-demo" onClick={() => setActiveView('issues')} style={{ fontSize: '12px' }}>
                              Open Full Issues Tab
                            </button>
                          </div>
                        </div>
                      )}

                      {repoDetailTab === 'analytics' && (
                        <div>
                          <div className="ws-dashboard-two-col" style={{ marginBottom: '12px' }}>
                            <div className="ws-panel-card">
                              <h4 className="ws-panel-title" style={{ marginBottom: '10px', fontSize: '14px' }}>
                                PR Cycle Time & Review Latency
                              </h4>
                              <VelocityChart data={analytics.daily_series} />
                            </div>
                            <div className="ws-panel-card">
                              <h4 className="ws-panel-title" style={{ marginBottom: '10px', fontSize: '14px' }}>
                                14-Day Commit Activity
                              </h4>
                              <CommitsBarChart data={analytics.daily_series} />
                            </div>
                          </div>
                          <div className="ws-panel-card">
                            <h4 className="ws-panel-title" style={{ marginBottom: '10px', fontSize: '14px' }}>
                              Issue Category Breakdown & Latency
                            </h4>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                              {Object.entries(analytics.category_breakdown || {}).map(([cat, count]) => (
                                <span
                                  key={cat}
                                  className="ws-filter-pill"
                                  style={{ fontSize: '12px', padding: '4px 10px' }}
                                >
                                  {cat}: <strong>{count}</strong>
                                </span>
                              ))}
                            </div>
                            <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                              <span>
                                Avg PR Cycle: <strong>{analytics.health_metrics.pr_cycle_time_hours}h</strong>
                              </span>
                              <span>
                                First Review Latency: <strong>{analytics.health_metrics.review_latency_hours}h</strong>
                              </span>
                              <span>
                                Avg Issue Age: <strong>{analytics.health_metrics.issue_age_days}d</strong>
                              </span>
                              <span>
                                Release Cadence: <strong>{analytics.health_metrics.release_cadence_weekly}/wk</strong>
                              </span>
                            </div>
                          </div>
                          <div style={{ marginTop: '12px', textAlign: 'right' }}>
                            <button className="lp-btn-demo" onClick={() => setActiveView('analytics')} style={{ fontSize: '12px' }}>
                              Open Full Analytics Tab
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 7: WEBHOOK PIPELINE ================= */}
          {activeView === 'webhooks' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '8px' }}>
                  GitHub Webhook Ingestion & Idempotency Pipeline
                </h3>
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--text-secondary)',
                    marginBottom: '16px',
                  }}
                >
                  Test signed GitHub webhook events with HMAC-SHA256 verification and X-GitHub-Delivery idempotency against the active repository.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSimulateWebhook(webhookSimForm);
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        Event Type
                      </label>
                      <select
                        className="auth-input"
                        value={webhookSimForm.event_type}
                        onChange={(e) =>
                          setWebhookSimForm({ ...webhookSimForm, event_type: e.target.value })
                        }
                      >
                        <option value="workflow_run">workflow_run (CI Job)</option>
                        <option value="pull_request">pull_request</option>
                        <option value="issues">issues</option>
                        <option value="push">push (Commits)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        Action State
                      </label>
                      <select
                        className="auth-input"
                        value={webhookSimForm.action}
                        onChange={(e) =>
                          setWebhookSimForm({ ...webhookSimForm, action: e.target.value })
                        }
                      >
                        <option value="failed">failed / CI failure</option>
                        <option value="completed">completed / CI success</option>
                        <option value="opened">opened</option>
                        <option value="closed">closed / merged</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        display: 'block',
                        marginBottom: '4px',
                      }}
                    >
                      Payload Title
                    </label>
                    <input
                      type="text"
                      className="auth-input"
                      value={webhookSimForm.title}
                      onChange={(e) =>
                        setWebhookSimForm({ ...webhookSimForm, title: e.target.value })
                      }
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' }}>
                    <input
                      type="checkbox"
                      id="dupCheckbox"
                      checked={webhookSimForm.duplicate}
                      onChange={(e) =>
                        setWebhookSimForm({ ...webhookSimForm, duplicate: e.target.checked })
                      }
                    />
                    <label
                      htmlFor="dupCheckbox"
                      style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}
                    >
                      Simulate Duplicate Delivery (Test idempotency drop)
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="lp-btn-primary"
                    style={{ alignSelf: 'flex-start' }}
                  >
                    Trigger Webhook Event
                  </button>
                </form>

                {webhookResult && (
                  <div
                    style={{
                      marginTop: '16px',
                      padding: '12px 16px',
                      borderRadius: '8px',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '12.5px',
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        marginBottom: '4px',
                      }}
                    >
                      Delivery Status: {webhookResult.status}{' '}
                      {webhookResult.idempotent ? '(Idempotent Repeat)' : '(Processed)'}
                    </div>
                    <div
                      style={{
                        color: 'var(--text-secondary)',
                        fontFamily: 'monospace',
                        fontSize: '11px',
                      }}
                    >
                      ID: {webhookResult.delivery_id} • Signature:{' '}
                      {webhookResult.signature.slice(0, 24)}...
                    </div>
                  </div>
                )}

                <div
                  style={{
                    marginTop: '20px',
                    paddingTop: '16px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '12px',
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '13.5px',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Background Telemetry Dispatcher ({jobs.length} jobs)
                    </div>
                    <button
                      className="lp-btn-demo"
                      onClick={() => onTriggerJob('github.initial_sync', false)}
                      style={{ fontSize: '11px', padding: '3px 8px' }}
                      disabled={!selectedRepo}
                    >
                      Queue Repo Sync Job
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {jobs.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                        No background jobs queued yet.
                      </div>
                    ) : (
                      jobs.slice(0, 6).map((job) => (
                        <div
                          key={job.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 12px',
                            borderRadius: '6px',
                            background: 'var(--bg-subtle)',
                            fontSize: '12px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <WorkerIcon size={14} color="#64748b" />
                            <span>{job.job_type}</span>
                            <span
                              className="ws-filter-pill"
                              style={{ padding: '1px 6px', fontSize: '10px' }}
                            >
                              {job.status}
                            </span>
                          </div>
                          {job.status === 'dead_letter' && (
                            <button
                              className="lp-btn-primary"
                              onClick={() => onRetryJob(job)}
                              style={{ fontSize: '10px', padding: '2px 8px' }}
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= VIEW 8: PROJECT & GITHUB SETTINGS ================= */}
          {activeView === 'settings' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '12px' }}>
                  GitHub Account & Profile Settings
                </h3>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                  Configure your GitHub handle and optional Personal Access Token (PAT) to sync private repositories, pull requests, issues, and higher GitHub REST API quotas (5,000 req/hr).
                </p>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'var(--bg-subtle)',
                    fontSize: '12.5px',
                    color: 'var(--text-secondary)',
                    marginBottom: '16px',
                  }}
                >
                  <span>
                    Email: <strong>{user.email}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    GitHub Auth:{' '}
                    <strong>
                      {user.has_github_token || githubStatus?.has_token
                        ? 'PAT Configured (Private Repos Enabled)'
                        : 'Public API Mode (60 req/hr + local git fallback)'}
                    </strong>
                  </span>
                  {githubStatus?.local_git_remote && (
                    <>
                      <span>•</span>
                      <span>
                        Local Checkout: <strong>{githubStatus.local_git_remote}</strong>
                      </span>
                    </>
                  )}
                </div>

                {profileFeedback && (
                  <div className="ws-feedback-banner">
                    {profileFeedback}
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onUpdateProfile) return;
                    setSavingProfile(true);
                    setProfileFeedback('');
                    try {
                      const payload: {
                        name?: string;
                        github_username?: string;
                        github_token?: string;
                      } = {
                        name: profileName.trim(),
                        github_username: profileGithub.trim(),
                      };
                      if (patDraft.trim()) {
                        payload.github_token = patDraft.trim();
                      }
                      await onUpdateProfile(payload);
                      setNameDraft(null);
                      setGithubUsernameDraft(null);
                      setPatDraft('');
                      setProfileFeedback('Saved profile settings and refreshed GitHub status.');
                    } catch (err: unknown) {
                      setProfileFeedback(
                        err instanceof Error ? err.message : 'Failed to update settings'
                      );
                    } finally {
                      setSavingProfile(false);
                    }
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        Display Name
                      </label>
                      <input
                        type="text"
                        className="auth-input"
                        value={profileName}
                        onChange={(e) => setNameDraft(e.target.value)}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        GitHub Handle
                      </label>
                      <input
                        type="text"
                        className="auth-input"
                        placeholder="e.g. devnest-demo"
                        value={profileGithub}
                        onChange={(e) => setGithubUsernameDraft(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        display: 'block',
                        marginBottom: '4px',
                      }}
                    >
                      GitHub Personal Access Token (optional, write-only)
                    </label>
                    <input
                      type="password"
                      className="auth-input"
                      placeholder={
                        user.has_github_token
                          ? 'Token stored on backend (enter a new PAT only to replace it)'
                          : 'ghp_... (needed for remote private repo PRs/Issues/Actions)'
                      }
                      value={patDraft}
                      onChange={(e) => setPatDraft(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="submit" className="lp-btn-primary" disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save GitHub Settings'}
                    </button>
                    {onImportGitHubRepos && (
                      <button
                        type="button"
                        className="lp-btn-demo"
                        onClick={async () => {
                          const target = profileGithub.trim();
                          setProfileFeedback('');
                          if (!target) {
                            setProfileFeedback('Enter a GitHub Handle above before importing.');
                            return;
                          }
                          try {
                            await onImportGitHubRepos(target);
                            setGithubUsernameDraft(null);
                            setProfileFeedback(`Imported repositories from @${target}.`);
                          } catch (err: unknown) {
                            setProfileFeedback(
                              err instanceof Error ? err.message : 'GitHub import failed'
                            );
                          }
                        }}
                        disabled={loadingSync}
                      >
                        <GithubIcon size={14} />
                        <span>
                          {profileGithub.trim()
                            ? `Import Repositories for @${profileGithub.trim()}`
                            : 'Import Repositories from GitHub Handle'}
                        </span>
                      </button>
                    )}
                  </div>
                </form>

                <div
                  style={{
                    marginTop: '16px',
                    paddingTop: '16px',
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <label
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      display: 'block',
                      marginBottom: '6px',
                    }}
                  >
                    Active Workspace / Organization ({(activeOrg?.role || 'owner').toUpperCase()})
                  </label>
                  <select
                    className="auth-input"
                    value={activeOrg.id}
                    onChange={(e) => {
                      const found = orgs.find((o) => o.id === Number(e.target.value));
                      if (found) onSelectOrg(found);
                    }}
                  >
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Collaborators & Permissions */}
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  Collaborators & Permissions
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {members.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: 'var(--bg-subtle)',
                        borderRadius: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <UserIcon size={16} color="#64748b" />
                        <div>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: '13px',
                              color: 'var(--text-primary)',
                            }}
                          >
                            @{m.username}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {m.email}
                          </div>
                        </div>
                      </div>
                      <span
                        className="ws-filter-pill"
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                      >
                        {m.role.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newMemberForm.username.trim()) return;
                    onAddMember(newMemberForm);
                    setNewMemberForm({ username: '', role: 'member' });
                  }}
                  style={{ display: 'flex', gap: '10px', marginTop: '16px' }}
                >
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Collaborator username"
                    value={newMemberForm.username}
                    onChange={(e) =>
                      setNewMemberForm({ ...newMemberForm, username: e.target.value })
                    }
                  />
                  <select
                    className="auth-input"
                    value={newMemberForm.role}
                    onChange={(e) =>
                      setNewMemberForm({
                        ...newMemberForm,
                        role: e.target.value as 'owner' | 'admin' | 'member',
                      })
                    }
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                    <option value="owner">Owner</option>
                  </select>
                  <button type="submit" className="lp-btn-primary" style={{ whiteSpace: 'nowrap' }}>
                    Add Collaborator
                  </button>
                </form>
              </div>

              {/* Redis Cache & Telemetry Controls */}
              <div className="ws-panel-card">
                <h3 className="ws-panel-title" style={{ marginBottom: '10px' }}>
                  Redis Cache & Telemetry Controls
                </h3>
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--text-secondary)',
                    marginBottom: '16px',
                  }}
                >
                  Connection status: <strong>{online ? 'Online' : 'Offline'}</strong> • Cache mode:{' '}
                  <strong>{cacheMode}</strong> • Last read status:{' '}
                  <strong>{dashboard.cache_hit ? 'HIT' : 'MISS'}</strong>
                </p>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    className="lp-btn-primary"
                    onClick={onTestCacheHit}
                    style={{ fontSize: '12.5px', padding: '6px 14px' }}
                  >
                    Test Cache Read
                  </button>
                  <button
                    className="lp-btn-demo"
                    onClick={onInvalidateCache}
                    style={{ fontSize: '12.5px', padding: '6px 14px' }}
                  >
                    Invalidate Cache
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ==================== CONNECT REPOSITORY MODAL ==================== */}
      {showConnectRepoModal && (
        <div className="ws-modal-backdrop" onClick={() => setShowConnectRepoModal(false)}>
          <div className="ws-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="ws-modal-header">
              <span className="ws-modal-title">Connect GitHub Repository</span>
              <button
                className="ws-icon-btn"
                onClick={() => setShowConnectRepoModal(false)}
                aria-label="Close modal"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newRepoForm.full_name.trim()) return;
                setConnectingRepo(true);
                setConnectRepoError('');
                try {
                  await onConnectRepo(newRepoForm);
                  setShowConnectRepoModal(false);
                  setNewRepoForm({
                    full_name: '',
                    description: '',
                    language: '',
                    importance: 20,
                  });
                } catch (err: unknown) {
                  setConnectRepoError(
                    err instanceof Error ? err.message : 'Failed to connect repository'
                  );
                } finally {
                  setConnectingRepo(false);
                }
              }}
              style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              {connectRepoError && (
                <div className="auth-error-banner" style={{ marginBottom: 0 }}>
                  {connectRepoError}
                </div>
              )}

              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Repository Full Name or GitHub URL *
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="e.g. devnest-demo/sample-repo or https://github.com/owner/repo"
                  value={newRepoForm.full_name}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, full_name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Description Override (optional)
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="Leave blank to auto-sync from GitHub"
                  value={newRepoForm.description}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, description: e.target.value })}
                />
              </div>

              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Primary Language (optional)
                </label>
                <select
                  className="auth-input"
                  value={newRepoForm.language}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, language: e.target.value })}
                >
                  <option value="">Auto-detect from GitHub</option>
                  <option value="TypeScript">TypeScript</option>
                  <option value="JavaScript">JavaScript</option>
                  <option value="Python">Python</option>
                  <option value="Go">Go</option>
                  <option value="Rust">Rust</option>
                  <option value="Java">Java</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button
                  type="button"
                  className="lp-btn-demo"
                  onClick={() => setShowConnectRepoModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="lp-btn-primary" disabled={connectingRepo}>
                  {connectingRepo ? 'Connecting & Syncing...' : 'Connect & Sync'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== CREATE ISSUE MODAL ==================== */}
      {showNewIssueModal && (
        <div className="ws-modal-backdrop" onClick={() => setShowNewIssueModal(false)}>
          <div className="ws-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="ws-modal-header">
              <span className="ws-modal-title">Open New Repository Issue</span>
              <button
                className="ws-icon-btn"
                onClick={() => setShowNewIssueModal(false)}
                aria-label="Close modal"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newIssueForm.title.trim()) return;
                onCreateIssue(newIssueForm);
                setShowNewIssueModal(false);
                setNewIssueForm({ title: '', body: '', labels: 'bug,backend' });
              }}
              style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Issue Title *
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="e.g. Fix pagination offset on repository commits query"
                  value={newIssueForm.title}
                  onChange={(e) => setNewIssueForm({ ...newIssueForm, title: e.target.value })}
                  required
                />
              </div>

              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Description / Body
                </label>
                <textarea
                  className="auth-input"
                  rows={4}
                  placeholder="Detailed description of the issue or feature"
                  value={newIssueForm.body}
                  onChange={(e) => setNewIssueForm({ ...newIssueForm, body: e.target.value })}
                />
              </div>

              <div>
                <label
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'block',
                    marginBottom: '6px',
                  }}
                >
                  Labels (comma-separated)
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="bug, backend, urgent"
                  value={newIssueForm.labels}
                  onChange={(e) => setNewIssueForm({ ...newIssueForm, labels: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button
                  type="button"
                  className="lp-btn-demo"
                  onClick={() => setShowNewIssueModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="lp-btn-primary">
                  Open Issue
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
