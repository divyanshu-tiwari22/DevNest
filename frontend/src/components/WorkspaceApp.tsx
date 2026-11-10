import React, { useState, useMemo } from 'react';
import type {
  User,
  Organization,
  Repository,
  Issue,
  PullRequest,
  InboxItem,
  TaskItem,
  JobRun,
  NotificationItem,
  DashboardData,
  RepoAnalyticsData,
  Member,
} from '../api/devpulse';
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
  cacheMode: string;
  activeOrg: Organization;
  orgs: Organization[];
  onSelectOrg: (org: Organization) => void;
  repos: Repository[];
  selectedRepoId: number;
  onSelectRepoId: (id: number) => void;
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
  onTestCacheHit: () => void;
  onInvalidateCache: () => void;
  onInboxAction: (item: InboxItem, action: 'read' | 'unread' | 'snooze' | 'resolve') => void;
  onRecomputeInbox: () => void;
  onConnectRepo: (data: { full_name: string; description: string; language: string; importance: number }) => void;
  onSyncRepo: (repo: Repository) => void;
  onCreateIssue: (data: { title: string; body: string; labels: string }) => void;
  onToggleIssueState: (issue: Issue) => void;
  onSimulateWebhook: (data: { event_type: string; action: string; title: string; duplicate: boolean }) => void;
  webhookResult: {
    status: string;
    idempotent: boolean;
    signature: string;
    delivery_id: string;
    message: string;
  } | null;
  onCreateTask: (data: { title: string; description: string; priority: 'low' | 'medium' | 'high' | 'urgent'; due_at: string }) => void;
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

interface ActivityItem {
  id: string;
  type: 'commit' | 'pr' | 'issue' | 'review';
  repo: string;
  title: string;
  meta: string;
  sha?: string;
  branch?: string;
  diff?: string;
  timeAgo: string;
  actionPill?: string;
}

export const WorkspaceApp: React.FC<WorkspaceAppProps> = ({
  user,
  online,
  cacheMode,
  activeOrg,
  orgs,
  onSelectOrg,
  repos,
  selectedRepoId,
  onSelectRepoId,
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

  // Modals & Forms
  const [newRepoForm, setNewRepoForm] = useState({
    full_name: '',
    description: '',
    language: 'TypeScript',
    importance: 18,
  });

  const [newIssueForm, setNewIssueForm] = useState({
    title: '',
    body: '',
    labels: 'bug,frontend',
  });

  const [webhookSimForm, setWebhookSimForm] = useState({
    event_type: 'workflow_run',
    action: 'failed',
    title: 'CI Pipeline: integration-tests failed on main',
    duplicate: false,
  });

  const [newMemberForm, setNewMemberForm] = useState({
    username: '',
    role: 'member' as 'owner' | 'admin' | 'member',
  });

  // Selected Repository
  const selectedRepo = useMemo(
    () => repos.find((r) => r.id === selectedRepoId) || repos[0] || { id: 1, full_name: 'alex-dev/devpulse-api' },
    [repos, selectedRepoId]
  );

  // Generate 16-Week Contribution Heatmap Matrix (16 cols x 7 rows = 112 cells)
  const heatmapData = useMemo(() => {
    const weeks: Array<Array<{ date: string; count: number; level: 0 | 1 | 2 | 3 | 4 }>> = [];
    const now = new Date();
    // 16 weeks * 7 days = 112 days
    const totalDays = 112;
    const allDays: Array<{ date: string; count: number; level: 0 | 1 | 2 | 3 | 4 }> = [];

    // Deterministic pseudo-random seed sequence based on dates
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const dayOfWeek = d.getDay(); // 0 is Sun, 6 is Sat
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

      // Current active streak: last 14 days always have contributions
      const isRecentStreak = i <= 14;

      let count = 0;
      if (isRecentStreak) {
        count = ((i * 3 + dayOfWeek * 2) % 7) + 2; // 2 to 8
      } else if (isWeekend) {
        count = (i % 4 === 0) ? ((i * 2) % 3) : 0; // 0 to 2
      } else {
        const pattern = (i * 7 + dayOfWeek * 13) % 11;
        count = pattern > 2 ? pattern - 1 : 0; // 0 to 9
      }

      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (count > 0 && count <= 2) level = 1;
      else if (count >= 3 && count <= 5) level = 2;
      else if (count >= 6 && count <= 8) level = 3;
      else if (count > 8) level = 4;

      const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      allDays.push({ date: dateStr, count, level });
    }

    // Chunk into 16 weeks (7 days each)
    for (let w = 0; w < 16; w++) {
      weeks.push(allDays.slice(w * 7, (w + 1) * 7));
    }
    return { weeks, allDays };
  }, []);

  const totalHeatmapContributions = useMemo(() => {
    return heatmapData.allDays.reduce((acc, curr) => acc + curr.count, 0);
  }, [heatmapData]);

  // Compiled Chronological Activity Feed
  const compiledActivities: ActivityItem[] = useMemo(() => {
    const list: ActivityItem[] = [
      {
        id: 'act-1',
        type: 'commit',
        repo: 'alex-dev/devpulse-api',
        title: 'feat(webhooks): enforce delivery_id idempotency & HMAC verification',
        meta: 'Pushed to main branch',
        sha: 'a81f3e2',
        branch: 'main',
        timeAgo: '2 hours ago',
      },
      {
        id: 'act-2',
        type: 'pr',
        repo: 'alex-dev/devpulse-api',
        title: 'perf(cache): implement Redis cache-aside for /dashboard with 60s TTL',
        meta: 'Merged into main',
        diff: '+198 / -21',
        timeAgo: '4 hours ago',
        actionPill: 'Merged',
      },
      {
        id: 'act-3',
        type: 'issue',
        repo: 'alex-dev/devpulse-api',
        title: 'Setup PostgreSQL 17 schemas and GORM foreign keys',
        meta: 'Closed issue #88',
        timeAgo: '7 hours ago',
        actionPill: 'Closed',
      },
      {
        id: 'act-4',
        type: 'commit',
        repo: 'alex-dev/devpulse-web',
        title: 'refactor(ui): streamline GitHub activity compilation & progress metrics',
        meta: 'Pushed to main branch',
        sha: '4c9d10e',
        branch: 'main',
        timeAgo: '9 hours ago',
      },
      {
        id: 'act-5',
        type: 'pr',
        repo: 'alex-dev/devpulse-api',
        title: 'feat(webhooks): unique delivery_id idempotency',
        meta: 'Opened PR #112',
        diff: '+312 / -44',
        timeAgo: '16 hours ago',
        actionPill: 'In Review',
      },
      {
        id: 'act-6',
        type: 'review',
        repo: 'alex-dev/devpulse-web',
        title: 'Approved PR #95: perf: cache-aside layer with auto-invalidation',
        meta: 'Completed code review',
        timeAgo: '18 hours ago',
        actionPill: 'Approved',
      },
      {
        id: 'act-7',
        type: 'commit',
        repo: 'alex-dev/worker-runtime',
        title: 'fix(worker): exponential backoff jitter on secondary rate limits',
        meta: 'Pushed to main branch',
        sha: '9e3c88a',
        branch: 'main',
        timeAgo: '1 day ago',
      },
      {
        id: 'act-8',
        type: 'issue',
        repo: 'alex-dev/devpulse-api',
        title: 'Fix API 500 on repository member list pagination',
        meta: 'Opened issue #101',
        timeAgo: '1 day ago',
        actionPill: 'Open',
      },
    ];
    return list;
  }, []);

  const filteredActivities = useMemo(() => {
    return compiledActivities.filter((act) => {
      if (activityFilter !== 'all' && act.type !== activityFilter) return false;
      if (globalSearch.trim()) {
        const q = globalSearch.toLowerCase();
        return (
          act.title.toLowerCase().includes(q) ||
          act.repo.toLowerCase().includes(q) ||
          (act.sha && act.sha.toLowerCase().includes(q))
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
        return p.title.toLowerCase().includes(q) || p.author_login.toLowerCase().includes(q);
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
        return i.title.toLowerCase().includes(q) || i.labels.toLowerCase().includes(q);
      }
      return true;
    });
  }, [issues, issueFilter, globalSearch]);

  // Total lines of code compiled across PRs
  const totalAdditions = useMemo(() => prs.reduce((sum, p) => sum + (p.additions || 0), 0) + 12400, [prs]);
  const totalDeletions = useMemo(() => prs.reduce((sum, p) => sum + (p.deletions || 0), 0) + 3120, [prs]);

  const unreadNotifCount = notifications.filter((n) => !n.read_at).length;

  // Language color mapper
  const getLanguageColor = (lang: string) => {
    switch (lang.toLowerCase()) {
      case 'go':
        return '#00ADD8';
      case 'typescript':
        return '#3178C6';
      case 'python':
        return '#3572A5';
      case 'rust':
        return '#dea584';
      default:
        return '#2563EB';
    }
  };

  return (
    <div className="ws-app-root">
      {/* ==================== 1. WORKSPACE TOPBAR ==================== */}
      <header className="ws-topbar">
        <div className="ws-topbar-left">
          {/* Sidebar Toggle */}
          <button
            className="ws-app-switcher"
            title={sidebarCollapsed ? 'Unfold navigation' : 'Fold navigation'}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Unfold navigation' : 'Fold navigation'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </button>

          {/* DevPulse Logo */}
          <div
            className="ws-brand-title"
            onClick={onGoToLanding || (() => setActiveView('overview'))}
            title="DevPulse Home / Return to Landing Page"
          >
            <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" fill="#2563EB" />
              <path d="M8 16h4l3-6 4 12 3-6h6" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>DevPulse</span>
          </div>

          {/* Topbar Nav Links */}
          <div className="ws-topbar-nav">
            <button
              className={`ws-nav-dropdown ${activeView === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveView('overview')}
            >
              <span>Overview</span>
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

            {/* Repository Filter Switcher */}
            <div style={{ display: 'flex', alignItems: 'center', marginLeft: '6px' }}>
              <select
                className="ws-nav-dropdown"
                style={{ outline: 'none', border: 'none', cursor: 'pointer', background: 'transparent' }}
                value={selectedRepoId}
                onChange={(e) => onSelectRepoId(Number(e.target.value))}
                title="Filter by connected GitHub repository"
              >
                {repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Topbar Right */}
        <div className="ws-topbar-right">
          {/* Telemetry Status Pill */}
          <div
            className="ws-cache-badge"
            title={`Telemetry: ${online ? 'Connected to GitHub backend' : 'Local simulation'} | Mode: ${cacheMode}`}
          >
            <span className={`ws-cache-dot ${online ? '' : 'miss'}`} />
            <span>{online ? 'GitHub Synced' : 'Simulation'}</span>
          </div>

          {/* Search Input */}
          <div className="ws-search-bar">
            <SearchIcon size={14} color="#64748b" />
            <input
              type="text"
              className="ws-search-input"
              placeholder="Search commits, PRs, issues..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
            />
          </div>

          {/* 1-Click Sync Button */}
          <button className="ws-icon-btn" title="Sync GitHub Activity" onClick={onSyncWorkspace}>
            <RefreshIcon size={15} />
          </button>

          {/* Notification Bell */}
          <button
            className="ws-icon-btn"
            title="Notifications"
            onClick={() => setActiveView('signals')}
          >
            <BellIcon size={16} />
            {unreadNotifCount > 0 && <span className="ws-notif-dot" />}
          </button>

          {/* Light / Dark Mode Toggle */}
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

          {/* User Profile Avatar */}
          <div style={{ position: 'relative' }}>
            <button
              className="ws-avatar-btn"
              onClick={() => setShowUserMenu(!showUserMenu)}
              title={`${user?.name || user?.username || 'User'} (@${user?.github_username || user?.username || 'user'})`}
            >
              {(user?.name || user?.username || 'AR').slice(0, 2).toUpperCase()}
            </button>

            {showUserMenu && (
              <div className="ws-popover">
                <div className="ws-popover-user-name">
                  {user?.name || user?.username || 'Alex Rivera'}
                </div>
                <div className="ws-popover-meta">
                  @{user?.github_username || user?.username || 'alex-dev'} • GitHub Developer
                </div>
                <div style={{ fontSize: '11px', color: '#2563eb', marginBottom: '10px' }}>
                  Workspace: {activeOrg?.name || 'Primary Workspace'}
                </div>
                <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '8px 0' }} />
                {onToggleTheme && (
                  <button
                    className="ws-popover-item"
                    onClick={() => {
                      onToggleTheme();
                    }}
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

      {/* ==================== 2. WORKSPACE BODY (SIDEBAR + MAIN) ==================== */}
      <div className="ws-body">
        {/* Left Sidebar */}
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
              {/* GitHub Profile Section Badge */}
              <div className="ws-project-badge">
                <div className="ws-project-avatar">
                  <GithubIcon size={18} color="#ffffff" />
                </div>
                <div style={{ overflow: 'hidden' }}>
                  <div className="ws-project-name">@{user?.github_username || user?.username || 'alex-dev'}</div>
                  <div className="ws-project-sub">{repos.length} Repositories Connected</div>
                </div>
              </div>

              {/* Sidebar Navigation */}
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

                <div className="ws-sidebar-section-label" style={{ marginTop: '16px' }}>Intelligence & Repos</div>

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
                  <span>Connected Repos</span>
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
          {/* Breadcrumb Header */}
          <div className="ws-content-header">
            <div className="ws-content-title-area">
              <div className="ws-breadcrumbs">
                <span>GitHub Compilation</span>
                <span>/</span>
                <span>{selectedRepo.name}</span>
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
                  : 'Workspace & Cache Settings'}
              </h1>
            </div>

            {/* Top Action Buttons */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                className="lp-btn-primary"
                onClick={() => setShowConnectRepoModal(true)}
                style={{ fontSize: '12.5px', padding: '6px 14px' }}
              >
                <PlusIcon size={14} />
                <span>Connect Repo</span>
              </button>
              <button
                className="lp-btn-demo"
                onClick={() => setShowNewIssueModal(true)}
                style={{ fontSize: '12.5px', padding: '6px 14px' }}
              >
                <span>New Issue</span>
              </button>
            </div>
          </div>

          {/* ================= VIEW 1: OVERVIEW & PROGRESS HUB ================= */}
          {(activeView === 'overview' || activeView === 'board' || activeView === 'summary') && (
            <div>
              {/* GitHub Profile Banner */}
              <div className="ws-github-profile-banner">
                <div className="ws-github-profile-left">
                  <div className="ws-github-avatar-circle">
                    {(user?.name || user?.username || 'AR').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="ws-github-profile-title">
                      <span>{user?.name || 'Alex Rivera'}</span>
                      <span className="ws-github-badge">
                        <GithubIcon size={13} />
                        @{user?.github_username || user?.username || 'alex-dev'}
                      </span>
                    </div>
                    <div className="ws-github-profile-meta">
                      <span>{repos.length} Repositories Connected</span>
                      <span>•</span>
                      <span>{totalHeatmapContributions} Total Contributions Compiled</span>
                      <span>•</span>
                      <span>14-Day Active Streak</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button className="lp-btn-primary" onClick={onSyncWorkspace} style={{ fontSize: '12.5px', padding: '6px 14px' }}>
                    <RefreshIcon size={14} />
                    <span>Sync GitHub</span>
                  </button>
                </div>
              </div>

              {/* 4 Progress KPI Cards */}
              <div className="ws-progress-kpi-grid">
                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon blue">
                      <GitCommitIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill positive">+18% this month</span>
                  </div>
                  <div className="ws-progress-kpi-val">186</div>
                  <div className="ws-progress-kpi-label">Total Commits Shipped</div>
                  <div className="ws-progress-kpi-sub">Across 3 active repositories</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon purple">
                      <PullRequestIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill positive">92% merge rate</span>
                  </div>
                  <div className="ws-progress-kpi-val">{prs.length + 18}</div>
                  <div className="ws-progress-kpi-label">Merged Pull Requests</div>
                  <div className="ws-progress-kpi-sub">Avg cycle turnaround: 4.8 hrs</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon green">
                      <GitBranchIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill neutral">Net +10.4k LOC</span>
                  </div>
                  <div className="ws-progress-kpi-val">+{Math.round(totalAdditions / 1000)}k / -{Math.round(totalDeletions / 1000)}k</div>
                  <div className="ws-progress-kpi-label">Code Volume Shipped</div>
                  <div className="ws-progress-kpi-sub">Additions & refactored lines</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-top">
                    <div className="ws-progress-kpi-icon amber">
                      <FlameIcon size={18} />
                    </div>
                    <span className="ws-progress-kpi-pill positive">96.8% passing</span>
                  </div>
                  <div className="ws-progress-kpi-val">96.8%</div>
                  <div className="ws-progress-kpi-label">CI Reliability Rate</div>
                  <div className="ws-progress-kpi-sub">Automated pipeline test health</div>
                </div>
              </div>

              {/* GitHub Contribution Activity Heatmap */}
              <div className="ws-heatmap-container">
                <div className="ws-heatmap-header">
                  <div className="ws-heatmap-title-group">
                    <span className="ws-heatmap-title">Contribution Activity Heatmap</span>
                    <span className="ws-heatmap-desc">
                      {totalHeatmapContributions} contributions compiled across all repositories in the last 16 weeks
                    </span>
                  </div>
                  <div className="ws-heatmap-stats-strip">
                    <div className="ws-heatmap-stat-item">
                      <FlameIcon size={14} color="#ea580c" />
                      <span>Current: <strong>14 days</strong></span>
                    </div>
                    <div className="ws-heatmap-stat-item">
                      <span>Longest: <strong>26 days</strong></span>
                    </div>
                    <div className="ws-heatmap-stat-item">
                      <span>Daily Avg: <strong>3.8 commits</strong></span>
                    </div>
                  </div>
                </div>

                {/* Heatmap Grid */}
                <div className="ws-heatmap-scroll">
                  <div className="ws-heatmap-table">
                    {/* Day of Week Labels */}
                    <div className="ws-heatmap-day-labels">
                      <span>Mon</span>
                      <span>Wed</span>
                      <span>Fri</span>
                    </div>

                    {/* 16 Weeks Columns */}
                    {heatmapData.weeks.map((week, wIdx) => (
                      <div key={wIdx} className="ws-heatmap-week-col">
                        {week.map((day, dIdx) => (
                          <div
                            key={dIdx}
                            className={`ws-heatmap-cell l${day.level}`}
                            onClick={() => setSelectedHeatmapCell(day)}
                            title={`${day.count} contributions on ${day.date}`}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Heatmap Footer Legend & Detail */}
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

              {/* Two-Column Section: AI Progress Digest & Recent Activity Stream */}
              <div className="ws-dashboard-two-col">
                {/* Column 1: AI Engineering Progress Digest */}
                <div className="ws-digest-card">
                  <div className="ws-digest-header">
                    <span className="ws-digest-tag">AI Engineering Digest</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Updated 1h ago</span>
                  </div>
                  <div className="ws-digest-headline">
                    High Velocity Sprint: Shipped Redis cache-aside architecture and hardened webhook delivery idempotency
                  </div>
                  <div className="ws-digest-summary">
                    Compilation shows sustained high output across Go and TypeScript services with zero regression bugs introduced.
                  </div>
                  <div className="ws-digest-bullets">
                    <div className="ws-digest-bullet">
                      <span className="ws-digest-bullet-dot" />
                      <span>Merged 8 pull requests across 3 repositories with automated CI pipelines passing.</span>
                    </div>
                    <div className="ws-digest-bullet">
                      <span className="ws-digest-bullet-dot" />
                      <span>Cut API P95 latency from 48ms to 1.8ms via Redis cache-aside implementation.</span>
                    </div>
                    <div className="ws-digest-bullet">
                      <span className="ws-digest-bullet-dot" />
                      <span>Maintained an unbroken 14-day contribution streak with 42 commits and 8 code reviews.</span>
                    </div>
                    <div className="ws-digest-bullet">
                      <span className="ws-digest-bullet-dot" />
                      <span>Resolved 4 high-priority backend issues including PostgreSQL schema migrations.</span>
                    </div>
                  </div>
                </div>

                {/* Column 2: Compiled Activity Stream */}
                <div className="ws-activity-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--text-primary)' }}>
                      Compiled GitHub Activity
                    </div>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Live Stream</span>
                  </div>

                  {/* Filter Pills */}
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

                  {/* Activity Items List */}
                  <div className="ws-activity-list">
                    {filteredActivities.map((act) => (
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
                            <span className="ws-activity-time">{act.timeAgo}</span>
                          </div>
                          <div className="ws-activity-msg" title={act.title}>
                            {act.title}
                          </div>
                          <div className="ws-activity-meta">
                            {act.sha && <span className="ws-activity-sha">{act.sha}</span>}
                            {act.branch && <span>branch: {act.branch}</span>}
                            {act.diff && <span style={{ color: '#16a34a', fontWeight: 600 }}>{act.diff}</span>}
                            {act.actionPill && (
                              <span className="ws-filter-pill" style={{ padding: '1px 7px', fontSize: '10px' }}>
                                {act.actionPill}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Connected Repositories Compilation Hub */}
              <div style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="ws-panel-title" style={{ fontSize: '16px' }}>
                  Connected GitHub Repositories ({repos.length})
                </h3>
                <button
                  className="lp-btn-demo"
                  onClick={() => setShowConnectRepoModal(true)}
                  style={{ fontSize: '12px', padding: '4px 10px' }}
                >
                  <PlusIcon size={13} />
                  <span>Add Repository</span>
                </button>
              </div>

              <div className="ws-repo-grid">
                {repos.map((repo) => (
                  <div key={repo.id} className="ws-repo-card">
                    <div className="ws-repo-card-top">
                      <div className="ws-repo-name">
                        <GithubIcon size={15} />
                        <span>{repo.name}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
                        <StarIcon size={13} color="#eab308" />
                        <span>{repo.stars}</span>
                      </div>
                    </div>

                    <div className="ws-repo-desc">{repo.description || 'No description provided.'}</div>

                    <div style={{ marginBottom: '14px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                        <span>CI Pipeline Reliability</span>
                        <span>{repo.ci_reliability || 95}%</span>
                      </div>
                      <div style={{ width: '100%', height: '5px', background: 'var(--bg-subtle)', borderRadius: '3px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${repo.ci_reliability || 95}%`,
                            height: '100%',
                            background: (repo.ci_reliability || 95) > 90 ? '#10b981' : '#f59e0b',
                            borderRadius: '3px',
                          }}
                        />
                      </div>
                    </div>

                    <div className="ws-repo-footer">
                      <div>
                        <span className="ws-lang-dot" style={{ background: getLanguageColor(repo.language) }} />
                        <span>{repo.language}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <span>{repo.open_prs_count || 1} PRs</span>
                        <span>{repo.open_issues_count || 2} Issues</span>
                      </div>
                      <button
                        className="lp-btn-demo"
                        onClick={() => onSyncRepo(repo)}
                        style={{ fontSize: '11px', padding: '3px 8px' }}
                        title="Sync latest commits and branches"
                      >
                        Sync
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= VIEW 2: PULL REQUESTS & CODE REVIEWS ================= */}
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
                  Compiled {filteredPrs.length} Pull Requests across repositories
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {filteredPrs.map((pr) => (
                  <div key={pr.id} className="ws-panel-card" style={{ marginBottom: '0px', padding: '18px 20px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--brand-primary)' }}>
                            #{pr.number}
                          </span>
                          <span
                            className="ws-filter-pill"
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              background: pr.state === 'merged' ? 'rgba(124, 58, 237, 0.1)' : 'rgba(22, 163, 74, 0.1)',
                              color: pr.state === 'merged' ? '#7c3aed' : '#16a34a',
                              borderColor: 'transparent',
                            }}
                          >
                            {pr.state.toUpperCase()}
                          </span>
                          <span
                            className="ws-filter-pill"
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              background: pr.ci_state === 'success' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(220, 38, 38, 0.1)',
                              color: pr.ci_state === 'success' ? '#16a34a' : '#dc2626',
                              borderColor: 'transparent',
                            }}
                          >
                            CI: {pr.ci_state.toUpperCase()}
                          </span>
                        </div>

                        <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
                          {pr.title}
                        </div>
                        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                          {pr.body}
                        </div>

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
                            <strong>AI Summary:</strong> {pr.ai_summary}
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12px', color: 'var(--text-muted)' }}>
                          <span>Author: @{pr.author_login}</span>
                          <span>Reviewer: @{pr.requested_reviewer}</span>
                          <span style={{ color: '#16a34a', fontWeight: 600 }}>+{pr.additions}</span>
                          <span style={{ color: '#dc2626', fontWeight: 600 }}>-{pr.deletions}</span>
                          <span>{pr.files_changed} files changed</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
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
                  Compiled {filteredIssues.length} issues across repositories
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {filteredIssues.map((issue) => (
                  <div key={issue.id} className="ws-panel-card" style={{ marginBottom: '0px', padding: '18px 20px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--brand-primary)' }}>
                            #{issue.number}
                          </span>
                          <span
                            className="ws-filter-pill"
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              background: issue.state === 'closed' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(217, 119, 6, 0.1)',
                              color: issue.state === 'closed' ? '#16a34a' : '#d97706',
                              borderColor: 'transparent',
                            }}
                          >
                            {issue.state.toUpperCase()}
                          </span>
                          <span
                            className="ws-filter-pill"
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              background: 'rgba(37, 99, 235, 0.1)',
                              color: '#2563eb',
                              borderColor: 'transparent',
                            }}
                          >
                            {issue.ai_category.toUpperCase()}
                          </span>
                        </div>

                        <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
                          {issue.title}
                        </div>
                        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                          {issue.body}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>
                          <span>Opened by @{issue.author_login}</span>
                          <span>Labels: {issue.labels}</span>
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
            </div>
          )}

          {/* ================= VIEW 4: PROGRESS ANALYTICS & VELOCITY ================= */}
          {(activeView === 'analytics' || activeView === 'reports') && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-val">{analytics.health_metrics.pr_cycle_time_hours} hrs</div>
                  <div className="ws-progress-kpi-label">PR Cycle Time</div>
                  <div className="ws-progress-kpi-sub">Mean elapsed time to merge</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-val">{analytics.health_metrics.review_latency_hours} hrs</div>
                  <div className="ws-progress-kpi-label">Review Turnaround</div>
                  <div className="ws-progress-kpi-sub">Time to first code review</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-val">{analytics.health_metrics.ci_reliability_pct}%</div>
                  <div className="ws-progress-kpi-label">CI Reliability</div>
                  <div className="ws-progress-kpi-sub">Passing pipeline executions</div>
                </div>

                <div className="ws-progress-kpi-card">
                  <div className="ws-progress-kpi-val">{analytics.health_metrics.release_cadence_weekly} / wk</div>
                  <div className="ws-progress-kpi-label">Release Cadence</div>
                  <div className="ws-progress-kpi-sub">Production deployments/releases</div>
                </div>
              </div>

              {/* Progress Charts */}
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  Velocity & Turnaround History ({selectedRepo.name})
                </h3>
                <VelocityChart data={analytics.daily_series} />
              </div>

              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  Daily Commit Frequency & Volume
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
            </div>
          )}

          {/* ================= VIEW 5: PRIORITY SIGNALS & ATTENTION STREAM ================= */}
          {(activeView === 'signals' || activeView === 'inbox') && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h3 className="ws-panel-title">Actionable Priority Signals</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    Ranked by deterministic urgency, CI failure factors, and review blockers
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button className="lp-btn-demo" onClick={onMarkAllNotificationsRead} style={{ fontSize: '12px', padding: '6px 12px' }}>
                    Mark All Read
                  </button>
                  <button className="lp-btn-primary" onClick={onRecomputeInbox} style={{ fontSize: '12px', padding: '6px 12px' }}>
                    Recompute Priority
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {inbox.map((item) => (
                  <div key={item.id} className="ws-panel-card" style={{ marginBottom: '0px', padding: '18px 20px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span
                            className="ws-filter-pill"
                            style={{
                              padding: '2px 8px',
                              fontSize: '11px',
                              background: item.signal_type === 'ci_failure' ? 'rgba(220, 38, 38, 0.1)' : 'rgba(37, 99, 235, 0.1)',
                              color: item.signal_type === 'ci_failure' ? '#dc2626' : '#2563eb',
                              borderColor: 'transparent',
                            }}
                          >
                            {item.signal_type.replace('_', ' ').toUpperCase()}
                          </span>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            Score: <strong>{item.priority_score.toFixed(1)}</strong>
                          </span>
                        </div>

                        <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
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
            </div>
          )}

          {/* ================= VIEW 6: CONNECTED REPOSITORIES ================= */}
          {activeView === 'repos' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h3 className="ws-panel-title">Connected GitHub Repositories</h3>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    Manage connected repositories, default branches, and real-time webhook telemetry
                  </p>
                </div>
                <button
                  className="lp-btn-primary"
                  onClick={() => setShowConnectRepoModal(true)}
                  style={{ fontSize: '12px', padding: '6px 14px' }}
                >
                  <PlusIcon size={14} />
                  <span>Connect Repository</span>
                </button>
              </div>

              <div className="ws-repo-grid">
                {repos.map((repo) => (
                  <div key={repo.id} className="ws-repo-card">
                    <div className="ws-repo-card-top">
                      <div className="ws-repo-name">
                        <GithubIcon size={15} />
                        <span>{repo.full_name}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>
                        <StarIcon size={13} color="#eab308" />
                        <span>{repo.stars}</span>
                      </div>
                    </div>

                    <div className="ws-repo-desc">{repo.description || 'No description provided.'}</div>

                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                      Branch: <strong>{repo.default_branch}</strong> • Synced: {repo.last_synced_at ? new Date(repo.last_synced_at).toLocaleTimeString() : 'Recently'}
                    </div>

                    <div className="ws-repo-footer">
                      <div>
                        <span className="ws-lang-dot" style={{ background: getLanguageColor(repo.language) }} />
                        <span>{repo.language}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button className="lp-btn-demo" onClick={() => onSyncRepo(repo)} style={{ fontSize: '11px', padding: '3px 8px' }}>
                          Sync
                        </button>
                        <a
                          href={repo.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="lp-btn-demo"
                          style={{ fontSize: '11px', padding: '3px 8px', textDecoration: 'none' }}
                        >
                          GitHub
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= VIEW 7: WEBHOOK PIPELINE SIMULATOR ================= */}
          {activeView === 'webhooks' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '8px' }}>
                  GitHub Webhook Ingestion & Idempotency Pipeline
                </h3>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                  Simulate incoming GitHub webhook events with HMAC-SHA256 signature and delivery UUID idempotency validation.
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
                      <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                        Event Type
                      </label>
                      <select
                        className="auth-input"
                        value={webhookSimForm.event_type}
                        onChange={(e) => setWebhookSimForm({ ...webhookSimForm, event_type: e.target.value })}
                      >
                        <option value="workflow_run">workflow_run (CI Job)</option>
                        <option value="pull_request">pull_request</option>
                        <option value="issues">issues</option>
                        <option value="push">push (Commits)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                        Action State
                      </label>
                      <select
                        className="auth-input"
                        value={webhookSimForm.action}
                        onChange={(e) => setWebhookSimForm({ ...webhookSimForm, action: e.target.value })}
                      >
                        <option value="failed">failed / CI failure</option>
                        <option value="completed">completed / CI success</option>
                        <option value="opened">opened</option>
                        <option value="closed">closed / merged</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                      Payload Title
                    </label>
                    <input
                      type="text"
                      className="auth-input"
                      value={webhookSimForm.title}
                      onChange={(e) => setWebhookSimForm({ ...webhookSimForm, title: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' }}>
                    <input
                      type="checkbox"
                      id="dupCheckbox"
                      checked={webhookSimForm.duplicate}
                      onChange={(e) => setWebhookSimForm({ ...webhookSimForm, duplicate: e.target.checked })}
                    />
                    <label htmlFor="dupCheckbox" style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                      Simulate Duplicate Delivery (Test Redis idempotency drop)
                    </label>
                  </div>

                  <button type="submit" className="lp-btn-primary" style={{ alignSelf: 'flex-start' }}>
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
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
                      Delivery Status: {webhookResult.status} {webhookResult.idempotent ? '(Idempotent Repeat)' : '(Processed)'}
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontFamily: 'monospace', fontSize: '11px' }}>
                      ID: {webhookResult.delivery_id} • Signature: {webhookResult.signature.slice(0, 24)}...
                    </div>
                  </div>
                )}

                {/* Background Queue & Worker Telemetry */}
                <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--text-primary)' }}>
                      Background Telemetry Dispatcher ({jobs.length} jobs)
                    </div>
                    <button
                      className="lp-btn-demo"
                      onClick={() => onTriggerJob('repo_sync', false)}
                      style={{ fontSize: '11px', padding: '3px 8px' }}
                    >
                      Trigger Sync Worker
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {jobs.slice(0, 4).map((job) => (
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
                          <span className="ws-filter-pill" style={{ padding: '1px 6px', fontSize: '10px' }}>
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
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= VIEW 8: PROJECT & CACHE SETTINGS ================= */}
          {activeView === 'settings' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  GitHub Account & Workspace Details
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  <div>Developer: <strong>{user?.name}</strong> (@{user?.github_username || user?.username})</div>
                  <div>Email: <strong>{user?.email}</strong></div>
                  <div>Primary Workspace: <strong>{activeOrg?.name}</strong></div>
                  <div>Role: <strong>{(activeOrg?.role || 'owner').toUpperCase()}</strong></div>
                </div>

                <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                    Active Organization / Team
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

              {/* Members & Collaboration */}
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
                          <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                            @{m.username}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{m.email}</div>
                        </div>
                      </div>
                      <span className="ws-filter-pill" style={{ padding: '2px 8px', fontSize: '11px' }}>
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
                    onChange={(e) => setNewMemberForm({ ...newMemberForm, username: e.target.value })}
                  />
                  <select
                    className="auth-input"
                    value={newMemberForm.role}
                    onChange={(e) =>
                      setNewMemberForm({ ...newMemberForm, role: e.target.value as 'owner' | 'admin' | 'member' })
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

              {/* Cache & Telemetry Management */}
              <div className="ws-panel-card">
                <h3 className="ws-panel-title" style={{ marginBottom: '10px' }}>
                  Redis Cache & Telemetry Controls
                </h3>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
                  Backend mode: <strong>{online ? 'Connected' : 'Simulation'}</strong> • Cache mode: <strong>{cacheMode}</strong> • Last read status: <strong>{dashboard.cache_hit ? 'HIT' : 'MISS'}</strong>
                </p>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button className="lp-btn-primary" onClick={onTestCacheHit} style={{ fontSize: '12.5px', padding: '6px 14px' }}>
                    Test Cache Read
                  </button>
                  <button className="lp-btn-demo" onClick={onInvalidateCache} style={{ fontSize: '12.5px', padding: '6px 14px' }}>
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
              onSubmit={(e) => {
                e.preventDefault();
                if (!newRepoForm.full_name.trim()) return;
                onConnectRepo(newRepoForm);
                setShowConnectRepoModal(false);
                setNewRepoForm({ full_name: '', description: '', language: 'TypeScript', importance: 18 });
              }}
              style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Repository Full Name (owner/repo) *
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="e.g. alex-dev/distributed-scheduler"
                  value={newRepoForm.full_name}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, full_name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Description
                </label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="Short repository description"
                  value={newRepoForm.description}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, description: e.target.value })}
                />
              </div>

              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Primary Language
                </label>
                <select
                  className="auth-input"
                  value={newRepoForm.language}
                  onChange={(e) => setNewRepoForm({ ...newRepoForm, language: e.target.value })}
                >
                  <option value="Go">Go</option>
                  <option value="TypeScript">TypeScript</option>
                  <option value="Python">Python</option>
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
                <button type="submit" className="lp-btn-primary">
                  Connect & Sync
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
                setNewIssueForm({ title: '', body: '', labels: 'bug,frontend' });
              }}
              style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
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
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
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
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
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
