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
  BoardIcon,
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
  ChevronDownIcon,
  ChevronRightIcon,
  PriorityIcon,
  TaskIcon,
  BugIcon,
  PullRequestIcon,
  CheckIcon,
  CloseIcon,
  UserIcon,
  SunIcon,
  MoonIcon,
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
  | 'summary'
  | 'board'
  | 'inbox'
  | 'issues'
  | 'code'
  | 'webhooks'
  | 'reports'
  | 'workers'
  | 'settings';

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
  tasks,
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
  onCreateTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onTriggerJob,
  onRetryJob,
  onAddMember,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
}) => {
  const [activeView, setActiveView] = useState<WorkspaceView>('board');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showConnectRepoModal, setShowConnectRepoModal] = useState<boolean>(false);
  const [showUserMenu, setShowUserMenu] = useState<boolean>(false);

  // Global "+ Create" Form state
  const [createType, setCreateType] = useState<'bug' | 'task' | 'story'>('task');
  const [createTitle, setCreateTitle] = useState<string>('');
  const [createDesc, setCreateDesc] = useState<string>('');
  const [createPriority, setCreatePriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('high');
  const [createLabels, setCreateLabels] = useState<string>('frontend,ui');

  // Kanban Board Quick Filters
  const [boardFilter, setBoardFilter] = useState<'all' | 'my' | 'ci_failures' | 'high_priority'>('all');
  const [boardSearch, setBoardSearch] = useState<string>('');

  // Inbox & Issues Filters
  const [inboxSignalFilter, setInboxSignalFilter] = useState<string>('all');
  const [inboxStatusFilter, setInboxStatusFilter] = useState<string>('active');
  const [expandedInboxId, setExpandedInboxId] = useState<number | null>(1);
  const [issueSearch, setIssueSearch] = useState<string>('');

  // Connect Repo Form
  const [newRepoForm, setNewRepoForm] = useState({
    full_name: '',
    description: '',
    language: 'TypeScript',
    importance: 18,
  });

  // Webhook Simulator Form
  const [webhookSimForm, setWebhookSimForm] = useState({
    event_type: 'workflow_run',
    action: 'failed',
    title: 'CI Pipeline: integration-tests failed on main',
    duplicate: false,
  });

  // Member Form
  const [newMemberForm, setNewMemberForm] = useState({
    username: '',
    role: 'member' as 'owner' | 'admin' | 'member',
  });

  const selectedRepo = useMemo(
    () => repos.find((r) => r.id === selectedRepoId) || repos[0] || { id: 1, full_name: 'alex-dev/devpulse-api' },
    [repos, selectedRepoId]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read_at).length,
    [notifications]
  );

  // Filtered Kanban Cards
  const kanbanItems = useMemo(() => {
    interface KanbanCard {
      id: string;
      rawId: number;
      type: 'task' | 'issue' | 'pr';
      key: string;
      title: string;
      status: 'todo' | 'in_progress' | 'in_review' | 'done';
      priority: 'low' | 'medium' | 'high' | 'urgent';
      assignee: string;
      tag: string;
      score?: number;
      ciState?: 'success' | 'failure' | 'pending';
    }

    const cards: KanbanCard[] = [];

    // Map Tasks
    tasks.forEach((t) => {
      let st: 'todo' | 'in_progress' | 'in_review' | 'done' = 'todo';
      if (t.status === 'in_progress') st = 'in_progress';
      else if (t.status === 'blocked') st = 'in_review';
      else if (t.status === 'done') st = 'done';

      cards.push({
        id: `task-${t.id}`,
        rawId: t.id,
        type: 'task',
        key: `DP-${100 + t.id}`,
        title: t.title,
        status: st,
        priority: t.priority,
        assignee: (user?.name || user?.username || 'AR').slice(0, 2).toUpperCase(),
        tag: 'task',
      });
    });

    // Map Issues
    issues.forEach((iss) => {
      let st: 'todo' | 'in_progress' | 'in_review' | 'done' = 'todo';
      if (iss.state === 'closed') {
        st = 'done';
      } else if (iss.ai_priority === 'P0') {
        st = 'in_progress';
      }

      cards.push({
        id: `issue-${iss.id}`,
        rawId: iss.id,
        type: 'issue',
        key: `ISSUE-${iss.number}`,
        title: iss.title,
        status: st,
        priority: iss.ai_priority === 'P0' ? 'urgent' : iss.ai_priority === 'P1' ? 'high' : 'medium',
        assignee: (iss.author_login || 'DEV').slice(0, 2).toUpperCase(),
        tag: iss.ai_category || 'bug',
      });
    });

    // Map Pull Requests
    prs.forEach((pr) => {
      let st: 'todo' | 'in_progress' | 'in_review' | 'done' = 'in_review';
      if (pr.state === 'merged' || pr.state === 'closed') {
        st = 'done';
      }

      cards.push({
        id: `pr-${pr.id}`,
        rawId: pr.id,
        type: 'pr',
        key: `PR-${pr.number}`,
        title: pr.title,
        status: st,
        priority: pr.ci_state === 'failure' ? 'urgent' : 'high',
        assignee: (pr.author_login || 'DEV').slice(0, 2).toUpperCase(),
        tag: pr.ci_state === 'failure' ? 'CI Failing' : 'CI Passing',
        ciState: pr.ci_state,
      });
    });

    // Apply Quick Filters
    const myInitials = (user?.name || user?.username || 'AR').slice(0, 2).toUpperCase();
    return cards.filter((c) => {
      if (boardFilter === 'my' && c.assignee !== myInitials) {
        return false;
      }
      if (boardFilter === 'ci_failures' && c.ciState !== 'failure') {
        return false;
      }
      if (boardFilter === 'high_priority' && c.priority !== 'high' && c.priority !== 'urgent') {
        return false;
      }
      if (boardSearch.trim()) {
        const q = boardSearch.toLowerCase();
        return c.title.toLowerCase().includes(q) || c.key.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q);
      }
      return true;
    });
  }, [tasks, issues, prs, user, boardFilter, boardSearch]);

  const getTagClass = (tag: string) => {
    const t = (tag || '').toLowerCase();
    if (t.includes('bug') || t.includes('fail') || t.includes('urg') || t.includes('err') || t.includes('crit')) return 'tag-red';
    if (t.includes('review') || t.includes('warn') || t.includes('sec') || t.includes('pend') || t.includes('prog')) return 'tag-yellow';
    if (t.includes('done') || t.includes('pass') || t.includes('resolv') || t.includes('clos') || t.includes('merge')) return 'tag-green';
    return '';
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim()) return;

    if (createType === 'bug') {
      onCreateIssue({
        title: createTitle,
        body: createDesc,
        labels: createLabels || 'bug,triage',
      });
    } else {
      onCreateTask({
        title: createTitle,
        description: createDesc,
        priority: createPriority,
        due_at: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      });
    }

    setCreateTitle('');
    setCreateDesc('');
    setShowCreateModal(false);
  };

  const handleConnectRepoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoForm.full_name.trim()) return;
    onConnectRepo(newRepoForm);
    setNewRepoForm({ full_name: '', description: '', language: 'TypeScript', importance: 18 });
    setShowConnectRepoModal(false);
  };

  return (
    <div className="ws-app-root">
      {/* ==================== 1. WORKSPACE TOPBAR ==================== */}
      <header className="ws-topbar">
        <div className="ws-topbar-left">
          {/* Grid Section: Fold & Unfold Menu */}
          <button
            className="ws-app-switcher"
            title={sidebarCollapsed ? "Unfold sidebar menu" : "Fold sidebar menu"}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? "Unfold sidebar menu" : "Fold sidebar menu"}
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
            onClick={onGoToLanding || (() => setActiveView('board'))}
            title="DevPulse Home / Return to Landing Page"
          >
            <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" fill="#2563EB" />
              <path d="M8 16h4l3-6 4 12 3-6h6" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>DevPulse</span>
          </div>

          {/* Navigation Dropdowns */}
          <div className="ws-topbar-nav">
            <button className="ws-nav-dropdown" onClick={() => setActiveView('summary')}>
              <span>Work</span>
              <ChevronDownIcon size={12} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <select
                className="ws-nav-dropdown"
                style={{ outline: 'none', border: 'none', cursor: 'pointer', background: 'transparent' }}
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
            <button className="ws-nav-dropdown" onClick={() => setActiveView('inbox')}>
              <span>Inbox</span>
              {inbox.filter((i) => i.status === 'unread').length > 0 && (
                <span className="ws-menu-badge red" style={{ marginLeft: '4px' }}>
                  {inbox.filter((i) => i.status === 'unread').length}
                </span>
              )}
            </button>
            <button className="ws-nav-dropdown" onClick={() => setActiveView('reports')}>
              <span>Analytics</span>
              <ChevronDownIcon size={12} />
            </button>

            {/* Blue "+ Create" Button */}
            <button className="ws-btn-create" onClick={() => setShowCreateModal(true)}>
              <PlusIcon size={14} />
              <span>Create</span>
            </button>
          </div>
        </div>

        {/* Topbar Right */}
        <div className="ws-topbar-right">
          {/* Status & Redis Cache Badge */}
          <div
            className="ws-cache-badge"
            title={`Backend: ${online ? 'Connected' : 'Simulation'} | Cache Mode: ${cacheMode} | Last: ${dashboard.cache_hit ? 'HIT' : 'MISS'}`}
          >
            <span className={`ws-cache-dot ${online && dashboard.cache_hit ? '' : 'miss'}`} />
            <span>{online ? (dashboard.cache_hit ? 'Redis HIT' : 'Cache MISS') : 'Offline Mode'}</span>
            <button className="ws-btn-top-action" onClick={onTestCacheHit} title="Test cache read">
              Test
            </button>
            <button className="ws-btn-top-action" onClick={onInvalidateCache} title="Invalidate keys">
              Purge
            </button>
          </div>

          {/* Search Input */}
          <div className="ws-search-bar">
            <SearchIcon size={14} color="#64748b" />
            <input
              type="text"
              className="ws-search-input"
              placeholder="Search workspace ( / )"
              value={boardSearch}
              onChange={(e) => setBoardSearch(e.target.value)}
            />
          </div>

          {/* Refresh / Sync Button */}
          <button className="ws-icon-btn" title="Sync Workspace" onClick={onSyncWorkspace}>
            <RefreshIcon size={15} />
          </button>

          {/* Notification Bell */}
          <button
            className="ws-icon-btn"
            title="Notifications"
            onClick={() => setActiveView('settings')}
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

          {/* User Profile Avatar & Dropdown */}
          <div style={{ position: 'relative' }}>
            <button
              className="ws-avatar-btn"
              onClick={() => setShowUserMenu(!showUserMenu)}
              title={`${user?.name || user?.username || 'User'} (@${user?.username || 'user'})`}
            >
              {(user?.name || user?.username || 'AR').slice(0, 2).toUpperCase()}
            </button>

            {showUserMenu && (
              <div className="ws-popover">
                <div className="ws-popover-user-name">
                  {user?.name || user?.username || 'Alex Rivera'}
                </div>
                <div className="ws-popover-meta">
                  @{user?.username || 'alex-dev'} • {(activeOrg?.role || 'owner').toUpperCase()}
                </div>
                <div style={{ fontSize: '11px', color: '#2563eb', marginBottom: '10px' }}>
                  Workspace: {activeOrg?.name || 'Engineering'}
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
                  <BoardIcon size={14} />
                  <span>Landing Page</span>
                </button>
                <button
                  className="ws-popover-item danger"
                  onClick={() => {
                    setShowUserMenu(false);
                    onLogout();
                  }}
                >
                  <LogOutIcon size={15} />
                  <span>Log out</span>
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
                className={`ws-icon-nav-btn ${activeView === 'board' ? 'active' : ''}`}
                onClick={() => setActiveView('board')}
                title="Kanban Board"
              >
                <BoardIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'inbox' ? 'active' : ''}`}
                onClick={() => setActiveView('inbox')}
                title="Attention Inbox"
              >
                <InboxIcon size={18} />
                {inbox.filter((i) => i.status === 'unread').length > 0 && (
                  <span className="ws-collapsed-dot" />
                )}
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'issues' ? 'active' : ''}`}
                onClick={() => setActiveView('issues')}
                title="Backlog & Issues"
              >
                <TaskIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'code' ? 'active' : ''}`}
                onClick={() => setActiveView('code')}
                title="Code & PRs"
              >
                <CodeIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'webhooks' ? 'active' : ''}`}
                onClick={() => setActiveView('webhooks')}
                title="Webhooks Simulator"
              >
                <WebhookIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'reports' ? 'active' : ''}`}
                onClick={() => setActiveView('reports')}
                title="Reports & Velocity"
              >
                <ReportsIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'workers' ? 'active' : ''}`}
                onClick={() => setActiveView('workers')}
                title="Worker Queue"
              >
                <WorkerIcon size={18} />
              </button>

              <button
                className={`ws-icon-nav-btn ${activeView === 'settings' ? 'active' : ''}`}
                onClick={() => setActiveView('settings')}
                title="Project Settings"
              >
                <SettingsIcon size={18} />
              </button>
            </div>
          ) : (
            <>
              {/* Project Badge */}
              <div className="ws-project-badge">
                <div className="ws-project-avatar">DP</div>
                <div style={{ overflow: 'hidden' }}>
                  <div className="ws-project-name">{activeOrg.name}</div>
                  <div className="ws-project-sub">Software Workspace</div>
                </div>
              </div>

              {/* Sidebar Navigation */}
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div className="ws-sidebar-section-label">Planning</div>

                <button
                  className={`ws-menu-item ${activeView === 'board' ? 'active' : ''}`}
                  onClick={() => setActiveView('board')}
                >
                  <BoardIcon size={16} />
                  <span>Kanban Board</span>
                  <span className="ws-menu-badge">{kanbanItems.length}</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'inbox' ? 'active' : ''}`}
                  onClick={() => setActiveView('inbox')}
                >
                  <InboxIcon size={16} />
                  <span>Attention Inbox</span>
                  {inbox.filter((i) => i.status === 'unread').length > 0 && (
                    <span className="ws-menu-badge red">
                      {inbox.filter((i) => i.status === 'unread').length}
                    </span>
                  )}
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'issues' ? 'active' : ''}`}
                  onClick={() => setActiveView('issues')}
                >
                  <TaskIcon size={16} />
                  <span>Backlog & Issues</span>
                  <span className="ws-menu-badge">{issues.length}</span>
                </button>

                <div className="ws-sidebar-section-label" style={{ marginTop: '16px' }}>Development</div>

                <button
                  className={`ws-menu-item ${activeView === 'code' ? 'active' : ''}`}
                  onClick={() => setActiveView('code')}
                >
                  <CodeIcon size={16} />
                  <span>Code & PRs</span>
                  <span className="ws-menu-badge">{prs.length}</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'webhooks' ? 'active' : ''}`}
                  onClick={() => setActiveView('webhooks')}
                >
                  <WebhookIcon size={16} />
                  <span>Webhooks Simulator</span>
                </button>

                <div className="ws-sidebar-section-label" style={{ marginTop: '16px' }}>Operations</div>

                <button
                  className={`ws-menu-item ${activeView === 'reports' ? 'active' : ''}`}
                  onClick={() => setActiveView('reports')}
                >
                  <ReportsIcon size={16} />
                  <span>Reports & Velocity</span>
                </button>

                <button
                  className={`ws-menu-item ${activeView === 'workers' ? 'active' : ''}`}
                  onClick={() => setActiveView('workers')}
                >
                  <WorkerIcon size={16} />
                  <span>Worker Queue</span>
                  <span className="ws-menu-badge">{jobs.length}</span>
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

          {/* Sidebar Collapse Toggle */}
          <button
            className="ws-sidebar-toggle-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title={sidebarCollapsed ? 'Unfold sidebar' : 'Fold sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronRightIcon size={16} />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ChevronRightIcon size={16} style={{ transform: 'rotate(180deg)' }} />
                <span>Fold menu</span>
              </div>
            )}
          </button>
        </aside>

        {/* ==================== 3. MAIN WORKSPACE CONTENT ==================== */}
        <main className="ws-content">
          {/* Breadcrumb Header */}
          <div className="ws-content-header">
            <div className="ws-content-title-area">
              <div className="ws-breadcrumbs">
                <span>Projects</span>
                <span>/</span>
                <span>{activeOrg.name}</span>
                <span>/</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  {activeView === 'board'
                    ? 'Kanban Board'
                    : activeView === 'inbox'
                    ? 'Developer Attention Inbox'
                    : activeView === 'issues'
                    ? 'Backlog & Issues'
                    : activeView === 'code'
                    ? 'Code & Pull Requests'
                    : activeView === 'webhooks'
                    ? 'GitHub Webhooks & Idempotency'
                    : activeView === 'reports'
                    ? 'Engineering Velocity & Reports'
                    : activeView === 'workers'
                    ? 'Background Worker Pool & DLQ'
                    : 'Project Settings & RBAC'}
                </span>
              </div>
              <h1 className="ws-page-title">
                {activeView === 'board'
                  ? 'Active Sprint Board'
                  : activeView === 'inbox'
                  ? 'Developer Attention Inbox'
                  : activeView === 'issues'
                  ? 'Repository Issues & Backlog'
                  : activeView === 'code'
                  ? 'Code Repositories & Pull Requests'
                  : activeView === 'webhooks'
                  ? 'GitHub Webhook Delivery Simulator'
                  : activeView === 'reports'
                  ? 'Engineering Velocity & Cycle Analytics'
                  : activeView === 'workers'
                  ? 'Resilient Worker Pool & DLQ'
                  : 'Workspace Governance & RBAC'}
              </h1>
            </div>

            {/* Quick Action Buttons */}
            <div style={{ display: 'flex', gap: '8px' }}>
              {activeView === 'board' && (
                <button className="lp-btn-primary" onClick={() => setShowCreateModal(true)}>
                  <PlusIcon size={14} />
                  <span>Create Item</span>
                </button>
              )}
              {activeView === 'inbox' && (
                <button className="lp-btn-demo" onClick={onRecomputeInbox}>
                  <RefreshIcon size={14} />
                  <span>Recompute Priority</span>
                </button>
              )}
              {activeView === 'code' && (
                <button className="lp-btn-primary" onClick={() => setShowConnectRepoModal(true)}>
                  <PlusIcon size={14} />
                  <span>Connect Repository</span>
                </button>
              )}
            </div>
          </div>

          {/* ================= VIEW: KANBAN BOARD ================= */}
          {activeView === 'board' && (
            <div>
              {/* Quick Filters */}
              <div className="ws-filter-bar">
                <div className="ws-filter-group">
                  <button
                    className={`ws-filter-pill ${boardFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setBoardFilter('all')}
                  >
                    All Issues
                  </button>
                  <button
                    className={`ws-filter-pill ${boardFilter === 'my' ? 'active' : ''}`}
                    onClick={() => setBoardFilter('my')}
                  >
                    Only My Issues
                  </button>
                  <button
                    className={`ws-filter-pill ${boardFilter === 'ci_failures' ? 'active' : ''}`}
                    onClick={() => setBoardFilter('ci_failures')}
                  >
                    CI Failures
                  </button>
                  <button
                    className={`ws-filter-pill ${boardFilter === 'high_priority' ? 'active' : ''}`}
                    onClick={() => setBoardFilter('high_priority')}
                  >
                    High Priority
                  </button>
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Showing {kanbanItems.length} active items
                </div>
              </div>

              {/* 4-Column Board Track */}
              <div className="ws-columns-track">
                {/* Column 1: TO DO */}
                <div className="ws-column">
                  <div className="ws-column-header">
                    <span className="ws-column-title">TO DO</span>
                    <span className="ws-column-count">
                      {kanbanItems.filter((i) => i.status === 'todo').length}
                    </span>
                  </div>
                  <div className="ws-card-list">
                    {kanbanItems
                      .filter((i) => i.status === 'todo')
                      .map((card) => (
                        <div
                          key={card.id}
                          className="ws-card"
                          onClick={() => {
                            if (card.type === 'task') {
                              const t = tasks.find((x) => x.id === card.rawId);
                              if (t) onUpdateTaskStatus(t, 'in_progress');
                            }
                          }}
                          title="Click to advance to IN PROGRESS"
                        >
                          <div className="ws-card-top">
                            <span className="ws-card-key">{card.key}</span>
                            <span className="ws-card-type-icon">
                              {card.type === 'issue' ? (
                                <BugIcon size={14} color="#dc2626" />
                              ) : card.type === 'pr' ? (
                                <PullRequestIcon size={14} color="#d97706" />
                              ) : (
                                <TaskIcon size={14} color="#64748b" />
                              )}
                            </span>
                          </div>
                          <div className="ws-card-title">{card.title}</div>
                          <div className="ws-card-footer">
                            <div className="ws-card-meta-left">
                              <PriorityIcon priority={card.priority} />
                              <span className={`ws-tag-chip ${getTagClass(card.tag)}`}>{card.tag}</span>
                            </div>
                            <div
                              className="ws-card-avatar"
                              title={`Assignee: ${card.assignee}`}
                            >
                              {card.assignee}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Column 2: IN PROGRESS */}
                <div className="ws-column">
                  <div className="ws-column-header">
                    <span className="ws-column-title">IN PROGRESS</span>
                    <span className="ws-column-count">
                      {kanbanItems.filter((i) => i.status === 'in_progress').length}
                    </span>
                  </div>
                  <div className="ws-card-list">
                    {kanbanItems
                      .filter((i) => i.status === 'in_progress')
                      .map((card) => (
                        <div
                          key={card.id}
                          className="ws-card"
                          style={{ borderColor: 'rgba(37, 99, 235, 0.3)' }}
                          onClick={() => {
                            if (card.type === 'task') {
                              const t = tasks.find((x) => x.id === card.rawId);
                              if (t) onUpdateTaskStatus(t, 'blocked');
                            }
                          }}
                          title="Click to advance to IN REVIEW"
                        >
                          <div className="ws-card-top">
                            <span className="ws-card-key">{card.key}</span>
                            <span className="ws-card-type-icon">
                              {card.type === 'issue' ? (
                                <BugIcon size={14} color="#dc2626" />
                              ) : card.type === 'pr' ? (
                                <PullRequestIcon size={14} color="#d97706" />
                              ) : (
                                <TaskIcon size={14} color="#64748b" />
                              )}
                            </span>
                          </div>
                          <div className="ws-card-title">{card.title}</div>
                          <div className="ws-card-footer">
                            <div className="ws-card-meta-left">
                              <PriorityIcon priority={card.priority} />
                              <span className={`ws-tag-chip ${getTagClass(card.tag)}`}>{card.tag}</span>
                            </div>
                            <div
                              className="ws-card-avatar"
                              title={`Assignee: ${card.assignee}`}
                            >
                              {card.assignee}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Column 3: IN REVIEW / CI */}
                <div className="ws-column">
                  <div className="ws-column-header">
                    <span className="ws-column-title">IN REVIEW</span>
                    <span className="ws-column-count">
                      {kanbanItems.filter((i) => i.status === 'in_review').length}
                    </span>
                  </div>
                  <div className="ws-card-list">
                    {kanbanItems
                      .filter((i) => i.status === 'in_review')
                      .map((card) => (
                        <div
                          key={card.id}
                          className="ws-card"
                          onClick={() => {
                            if (card.type === 'task') {
                              const t = tasks.find((x) => x.id === card.rawId);
                              if (t) onUpdateTaskStatus(t, 'done');
                            }
                          }}
                          title="Click to mark as DONE"
                        >
                          <div className="ws-card-top">
                            <span className="ws-card-key">{card.key}</span>
                            <span className="ws-card-type-icon">
                              {card.type === 'pr' ? (
                                <PullRequestIcon size={14} color="#d97706" />
                              ) : (
                                <TaskIcon size={14} color="#64748b" />
                              )}
                            </span>
                          </div>
                          <div className="ws-card-title">{card.title}</div>
                          <div className="ws-card-footer">
                            <div className="ws-card-meta-left">
                              <PriorityIcon priority={card.priority} />
                              <span className={`ws-tag-chip ${card.ciState === 'failure' ? 'tag-red' : getTagClass(card.tag)}`}>
                                {card.tag}
                              </span>
                            </div>
                            <div
                              className="ws-card-avatar"
                              title={`Assignee: ${card.assignee}`}
                            >
                              {card.assignee}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Column 4: DONE */}
                <div className="ws-column">
                  <div className="ws-column-header">
                    <span className="ws-column-title">DONE</span>
                    <span className="ws-column-count">
                      {kanbanItems.filter((i) => i.status === 'done').length}
                    </span>
                  </div>
                  <div className="ws-card-list">
                    {kanbanItems
                      .filter((i) => i.status === 'done')
                      .map((card) => (
                        <div key={card.id} className="ws-card" style={{ opacity: 0.85 }}>
                          <div className="ws-card-top">
                            <span className="ws-card-key" style={{ textDecoration: 'line-through' }}>
                              {card.key}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <CheckIcon size={14} color="#16a34a" />
                              {card.type === 'task' && (
                                <button
                                  type="button"
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#dc2626',
                                    cursor: 'pointer',
                                    padding: '0 2px',
                                  }}
                                  title="Delete task"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteTask(card.rawId);
                                  }}
                                >
                                  <TrashIcon size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="ws-card-title" style={{ textDecoration: 'line-through', color: '#64748b' }}>
                            {card.title}
                          </div>
                          <div className="ws-card-footer">
                            <div className="ws-card-meta-left">
                              <PriorityIcon priority={card.priority} />
                              <span className={`ws-tag-chip ${getTagClass(card.tag)}`}>
                                {card.tag}
                              </span>
                            </div>
                            <div
                              className="ws-card-avatar"
                              title={`Assignee: ${card.assignee}`}
                            >
                              {card.assignee}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= VIEW: ATTENTION INBOX ================= */}
          {activeView === 'inbox' && (
            <div>
              <div className="ws-filter-bar">
                <div className="ws-filter-group">
                  <button
                    className={`ws-filter-pill ${inboxStatusFilter === 'active' ? 'active' : ''}`}
                    onClick={() => setInboxStatusFilter('active')}
                  >
                    Active Signals
                  </button>
                  <button
                    className={`ws-filter-pill ${inboxStatusFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setInboxStatusFilter('all')}
                  >
                    All Signals
                  </button>
                  <button
                    className={`ws-filter-pill ${inboxStatusFilter === 'snoozed' ? 'active' : ''}`}
                    onClick={() => setInboxStatusFilter('snoozed')}
                  >
                    Snoozed
                  </button>
                  <button
                    className={`ws-filter-pill ${inboxStatusFilter === 'resolved' ? 'active' : ''}`}
                    onClick={() => setInboxStatusFilter('resolved')}
                  >
                    Resolved
                  </button>
                </div>

                <div className="ws-filter-group">
                  {(['all', 'ci_failure', 'pr_needs_review', 'old_issue'] as const).map((sig) => (
                    <button
                      key={sig}
                      className={`ws-filter-pill ${inboxSignalFilter === sig ? 'active' : ''}`}
                      onClick={() => setInboxSignalFilter(sig)}
                    >
                      {sig === 'all' ? 'All Signals' : sig.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {inbox
                  .filter((item) => {
                    if (inboxSignalFilter !== 'all' && item.signal_type !== inboxSignalFilter) return false;
                    if (inboxStatusFilter === 'active') return item.status !== 'resolved';
                    if (inboxStatusFilter !== 'all') return item.status === inboxStatusFilter;
                    return true;
                  })
                  .map((item) => (
                    <div
                      key={item.id}
                      className="ws-panel-card"
                      style={{
                        padding: '18px 22px',
                        cursor: 'pointer',
                        borderColor: item.status === 'unread' ? 'rgba(37, 99, 235, 0.25)' : 'var(--border-subtle)',
                        background: item.status === 'unread' ? '#ffffff' : '#fafafa',
                      }}
                      onClick={() => setExpandedInboxId(expandedInboxId === item.id ? null : item.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span
                            className="ws-score-pill"
                            style={{
                              background: item.priority_score >= 100 ? '#fee2e2' : '#fef3c7',
                              color: item.priority_score >= 100 ? '#dc2626' : '#d97706',
                              fontSize: '12px',
                              padding: '3px 10px',
                            }}
                          >
                            Score {item.priority_score}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                            {item.signal_type}
                          </span>
                          <span className={`ws-tag-chip`}>{item.status}</span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                          {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>

                      <div style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>
                        {item.title}
                      </div>

                      <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
                        {item.subtitle || item.explanation}
                      </div>

                      {expandedInboxId === item.id && (
                        <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--border-subtle)', display: 'flex', gap: '8px' }}>
                          <button
                            className="lp-btn-primary"
                            style={{ padding: '6px 14px', fontSize: '12px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onInboxAction(item, 'resolve');
                            }}
                          >
                            Resolve Signal
                          </button>
                          <button
                            className="lp-btn-demo"
                            style={{ padding: '6px 14px', fontSize: '12px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onInboxAction(item, 'snooze');
                            }}
                          >
                            Snooze 4 Hours
                          </button>
                          <button
                            className="lp-btn-demo"
                            style={{ padding: '6px 14px', fontSize: '12px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onInboxAction(item, item.status === 'read' ? 'unread' : 'read');
                            }}
                          >
                            Mark {item.status === 'read' ? 'Unread' : 'Read'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* ================= VIEW: ISSUES & BACKLOG ================= */}
          {activeView === 'issues' && (
            <div>
              <div className="ws-filter-bar">
                <div className="ws-search-bar" style={{ width: '320px' }}>
                  <SearchIcon size={14} color="#64748b" />
                  <input
                    type="text"
                    className="ws-search-input"
                    placeholder="Filter issues by title or label..."
                    value={issueSearch}
                    onChange={(e) => setIssueSearch(e.target.value)}
                  />
                </div>
                <button className="lp-btn-primary" onClick={() => setShowCreateModal(true)}>
                  <PlusIcon size={14} />
                  <span>New Issue</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {issues
                  .filter((i) => !issueSearch.trim() || i.title.toLowerCase().includes(issueSearch.toLowerCase()))
                  .map((issue) => (
                    <div
                      key={issue.id}
                      className="ws-panel-card"
                      style={{
                        padding: '16px 20px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        <button
                          style={{
                            border: 'none',
                            background: issue.state === 'closed' ? '#16a34a' : '#f1f5f9',
                            color: issue.state === 'closed' ? '#ffffff' : '#64748b',
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          onClick={() => onToggleIssueState(issue)}
                          title={`Click to mark as ${issue.state === 'open' ? 'closed' : 'open'}`}
                        >
                          <CheckIcon size={12} />
                        </button>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>
                              #{issue.number}
                            </span>
                            <span
                              style={{
                                fontSize: '14px',
                                fontWeight: 600,
                                color: issue.state === 'closed' ? '#94a3b8' : '#0f172a',
                                textDecoration: issue.state === 'closed' ? 'line-through' : 'none',
                              }}
                            >
                              {issue.title}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b' }}>
                            <div
                              className="ws-card-avatar"
                              style={{
                                width: '20px',
                                height: '20px',
                                fontSize: '9px',
                              }}
                              title={`Author: @${issue.author_login}`}
                            >
                              {(issue.author_login || 'DEV').slice(0, 2).toUpperCase()}
                            </div>
                            <span>@{issue.author_login}</span>
                            <span>•</span>
                            <span className={`ws-tag-chip ${getTagClass(issue.ai_category || 'general')}`}>
                              {issue.ai_category || 'general'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <PriorityIcon priority={issue.ai_priority === 'P0' ? 'urgent' : issue.ai_priority === 'P1' ? 'high' : 'medium'} />
                        <span className={`ws-tag-chip ${issue.state === 'open' ? 'tag-yellow' : 'tag-green'}`}>
                          {issue.state}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* ================= VIEW: CODE & PRS ================= */}
          {activeView === 'code' && (
            <div>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <CodeIcon size={20} color="#2563eb" />
                    <div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
                        {selectedRepo.full_name}
                      </div>
                      <div style={{ fontSize: '13px', color: '#64748b' }}>
                        {selectedRepo.description || 'Monitored repository branch main'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <select
                      className="auth-input"
                      style={{ padding: '6px 12px', fontSize: '13px' }}
                      value={selectedRepoId}
                      onChange={(e) => onSelectRepoId(Number(e.target.value))}
                    >
                      {repos.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.full_name}
                        </option>
                      ))}
                    </select>
                    <button className="lp-btn-demo" onClick={() => onSyncRepo(selectedRepo)}>
                      <RefreshIcon size={14} />
                      <span>Sync</span>
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {prs.map((pr) => (
                  <div
                    key={pr.id}
                    className="ws-panel-card"
                    style={{
                      padding: '16px 20px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <PullRequestIcon size={18} color="#2563eb" />
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', marginBottom: '4px' }}>
                          #{pr.number} {pr.title}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#64748b' }}>
                          <span className="ws-tag-chip">+{pr.additions} -{pr.deletions}</span>
                          <span>•</span>
                          <span className="ws-tag-chip">{pr.files_changed} files</span>
                          <span>by @{pr.author_login}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        className={`ws-tag-chip ${pr.ci_state === 'failure' ? 'tag-red' : 'tag-green'}`}
                      >
                        {pr.ci_state === 'failure' ? 'CI Failed' : 'CI Passed'}
                      </span>
                      <span className="ws-tag-chip">{pr.state}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= VIEW: WEBHOOKS SIMULATOR ================= */}
          {activeView === 'webhooks' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card">
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  Simulate GitHub Webhook Event
                </h3>
                <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '20px' }}>
                  Test HMAC-SHA256 signature verification and delivery ID idempotency. Duplicate events will be safely ignored.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSimulateWebhook(webhookSimForm);
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                    <div className="auth-field">
                      <label className="auth-label">Event Type</label>
                      <select
                        className="auth-input"
                        value={webhookSimForm.event_type}
                        onChange={(e) => setWebhookSimForm({ ...webhookSimForm, event_type: e.target.value })}
                      >
                        <option value="workflow_run">workflow_run</option>
                        <option value="pull_request">pull_request</option>
                        <option value="issues">issues</option>
                        <option value="push">push</option>
                      </select>
                    </div>

                    <div className="auth-field">
                      <label className="auth-label">Action</label>
                      <input
                        type="text"
                        className="auth-input"
                        value={webhookSimForm.action}
                        onChange={(e) => setWebhookSimForm({ ...webhookSimForm, action: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label">Payload Title / Detail</label>
                    <input
                      type="text"
                      className="auth-input"
                      value={webhookSimForm.title}
                      onChange={(e) => setWebhookSimForm({ ...webhookSimForm, title: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="checkbox"
                      id="dupCheck"
                      checked={webhookSimForm.duplicate}
                      onChange={(e) => setWebhookSimForm({ ...webhookSimForm, duplicate: e.target.checked })}
                    />
                    <label htmlFor="dupCheck" style={{ fontSize: '13px', color: '#475569', cursor: 'pointer' }}>
                      Re-send same delivery ID (Test idempotency guard)
                    </label>
                  </div>

                  <button type="submit" className="lp-btn-primary" style={{ alignSelf: 'flex-start' }}>
                    Dispatch Webhook Event
                  </button>
                </form>
              </div>

              {webhookResult && (
                <div
                  className="ws-panel-card"
                  style={{
                    background: webhookResult.idempotent ? '#fffbeb' : '#f0fdf4',
                    borderColor: webhookResult.idempotent ? '#fde68a' : '#bbf7d0',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a', marginBottom: '8px' }}>
                    {webhookResult.idempotent ? 'Idempotency Filter Triggered' : 'Webhook Verified & Accepted'}
                  </div>
                  <div style={{ fontSize: '13px', color: '#334155', marginBottom: '8px' }}>
                    {webhookResult.message}
                  </div>
                  <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#64748b' }}>
                    Delivery ID: {webhookResult.delivery_id}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW: REPORTS & VELOCITY ================= */}
          {activeView === 'reports' && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px', marginBottom: '24px' }}>
                <div className="ws-panel-card" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    Sprint Velocity
                  </div>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#2563eb', marginTop: '6px' }}>
                    38 pts
                  </div>
                </div>
                <div className="ws-panel-card" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    Cycle Time
                  </div>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#16a34a', marginTop: '6px' }}>
                    1.8 days
                  </div>
                </div>
                <div className="ws-panel-card" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    CI Reliability
                  </div>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a', marginTop: '6px' }}>
                    96.5%
                  </div>
                </div>
                <div className="ws-panel-card" style={{ padding: '20px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    Cache Hit Rate
                  </div>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a', marginTop: '6px' }}>
                    94.2%
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                <div className="ws-panel-card">
                  <h3 className="ws-panel-title">PR Cycle & Review Velocity Trend</h3>
                  <VelocityChart data={analytics.daily_series} />
                </div>
                <div className="ws-panel-card">
                  <h3 className="ws-panel-title">Commit Activity & CI Health</h3>
                  <CommitsBarChart data={analytics.daily_series} />
                </div>
              </div>

              {inbox.length > 0 && (
                <div className="ws-panel-card" style={{ marginTop: '20px' }}>
                  <h3 className="ws-panel-title">Signal Priority Factor Breakdown (#{inbox[0].id})</h3>
                  <PriorityBreakdownBar item={inbox[0]} />
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW: WORKERS & DLQ ================= */}
          {activeView === 'workers' && (
            <div>
              <div className="ws-filter-bar">
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="lp-btn-primary"
                    onClick={() => onTriggerJob('github.process_event', false)}
                  >
                    <span>Trigger Worker Job</span>
                  </button>
                  <button
                    className="lp-btn-demo"
                    onClick={() => onTriggerJob('github.process_event', true)}
                  >
                    <span>Simulate 429 Failure & Backoff</span>
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="ws-panel-card"
                    style={{
                      padding: '16px 20px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      borderColor: job.status === 'dead_letter' ? '#fecdd3' : 'var(--border-subtle)',
                      background: job.status === 'dead_letter' ? '#fff1f2' : '#ffffff',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                          #{job.id} {job.job_type}
                        </span>
                        <span
                          className={`ws-tag-chip ${
                            job.status === 'completed'
                              ? 'tag-green'
                              : job.status === 'dead_letter'
                              ? 'tag-red'
                              : 'tag-yellow'
                          }`}
                        >
                          {job.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>
                        Attempts: {job.attempts} / {job.max_attempts}
                        {job.error && <span style={{ color: '#dc2626', marginLeft: '10px' }}>{job.error}</span>}
                      </div>
                    </div>

                    {job.status === 'dead_letter' && (
                      <button className="lp-btn-demo" onClick={() => onRetryJob(job)}>
                        <RefreshIcon size={14} />
                        <span>Retry DLQ Job</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= VIEW: SETTINGS & RBAC ================= */}
          {activeView === 'settings' && (
            <div style={{ maxWidth: '800px' }}>
              <div className="ws-panel-card" style={{ marginBottom: '20px' }}>
                <h3 className="ws-panel-title" style={{ marginBottom: '14px' }}>
                  Workspace Members & Roles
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
                        background: '#f8fafc',
                        borderRadius: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <UserIcon size={16} color="#64748b" />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>
                            @{m.username}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{m.email}</div>
                        </div>
                      </div>
                      <span
                        className="ws-tag-chip"
                        style={{
                          background: m.role === 'owner' ? '#eff6ff' : m.role === 'admin' ? '#f5f3ff' : '#f1f5f9',
                          color: m.role === 'owner' ? '#2563eb' : m.role === 'admin' ? '#7c3aed' : '#475569',
                          textTransform: 'uppercase',
                          fontWeight: 700,
                        }}
                      >
                        {m.role}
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
                    placeholder="New member username"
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
                    Add Member
                  </button>
                </form>
              </div>

              {/* In-App Notifications */}
              <div className="ws-panel-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <h3 className="ws-panel-title">Workspace Notifications</h3>
                  <button className="lp-btn-demo" style={{ fontSize: '12px', padding: '4px 10px' }} onClick={onMarkAllNotificationsRead}>
                    Mark All Read
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => onMarkNotificationRead(n.id)}
                      title="Click to mark as read"
                      style={{
                        padding: '12px 14px',
                        background: n.read_at ? '#f8fafc' : '#eff6ff',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: '13px', color: '#0f172a' }}>{n.title}</div>
                      <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>{n.message}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= VIEW: SUMMARY ================= */}
          {activeView === 'summary' && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '24px' }}>
                <div className="ws-panel-card">
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>ACTIVE WORKSPACE</div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                    {activeOrg?.name || 'DevPulse Engineering'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#2563eb', marginTop: '4px' }}>
                    Role: {(activeOrg?.role || 'owner').toUpperCase()}
                  </div>
                </div>

                <div className="ws-panel-card">
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>TOTAL ISSUES & TASKS</div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                    {issues.length + tasks.length} Items
                  </div>
                  <div style={{ fontSize: '12px', color: '#16a34a', marginTop: '4px' }}>
                    {tasks.filter((t) => t.status === 'done').length} Completed
                  </div>
                </div>

                <div className="ws-panel-card">
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>INBOX SIGNALS</div>
                  <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                    {inbox.length} Total
                  </div>
                  <div style={{ fontSize: '12px', color: '#dc2626', marginTop: '4px' }}>
                    {inbox.filter((i) => i.status === 'unread').length} Unread
                  </div>
                </div>
              </div>

              <div className="ws-panel-card">
                <h3 className="ws-panel-title">Connected Repositories</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
                  {repos.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        padding: '12px 14px',
                        background: '#f8fafc',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{r.full_name}</div>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>Language: {r.language}</div>
                      </div>
                      <span className="ws-tag-chip tag-green">
                        Active Sync
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ==================== 4. CREATE MODAL ==================== */}
      {showCreateModal && (
        <div className="ws-modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="ws-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="ws-modal-header">
              <h2 className="ws-modal-title">Create Item</h2>
              <button
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                onClick={() => setShowCreateModal(false)}
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit}>
              <div className="ws-modal-body">
                <div className="auth-field">
                  <label className="auth-label">Issue Type</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    <button
                      type="button"
                      className={`auth-tab-btn ${createType === 'task' ? 'active' : ''}`}
                      onClick={() => setCreateType('task')}
                    >
                      Task
                    </button>
                    <button
                      type="button"
                      className={`auth-tab-btn ${createType === 'bug' ? 'active' : ''}`}
                      onClick={() => setCreateType('bug')}
                    >
                      Bug
                    </button>
                    <button
                      type="button"
                      className={`auth-tab-btn ${createType === 'story' ? 'active' : ''}`}
                      onClick={() => setCreateType('story')}
                    >
                      Story
                    </button>
                  </div>
                </div>

                <div className="auth-field">
                  <label className="auth-label">Summary / Title *</label>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="e.g. Implement webhook signature verification"
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="auth-field">
                  <label className="auth-label">Description</label>
                  <textarea
                    className="auth-input"
                    rows={3}
                    placeholder="Provide details and acceptance criteria..."
                    value={createDesc}
                    onChange={(e) => setCreateDesc(e.target.value)}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="auth-field">
                    <label className="auth-label">Priority</label>
                    <select
                      className="auth-input"
                      value={createPriority}
                      onChange={(e) =>
                        setCreatePriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent (P0)</option>
                    </select>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label">Labels</label>
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="frontend,ui"
                      value={createLabels}
                      onChange={(e) => setCreateLabels(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="ws-modal-footer">
                <button
                  type="button"
                  className="lp-btn-ghost"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="lp-btn-primary">
                  Create Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== 5. CONNECT REPO MODAL ==================== */}
      {showConnectRepoModal && (
        <div className="ws-modal-backdrop" onClick={() => setShowConnectRepoModal(false)}>
          <div className="ws-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="ws-modal-header">
              <h2 className="ws-modal-title">Connect GitHub Repository</h2>
              <button
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
                onClick={() => setShowConnectRepoModal(false)}
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <form onSubmit={handleConnectRepoSubmit}>
              <div className="ws-modal-body">
                <div className="auth-field">
                  <label className="auth-label">Full Name (owner/repo) *</label>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="e.g. acme-org/backend-service"
                    value={newRepoForm.full_name}
                    onChange={(e) => setNewRepoForm({ ...newRepoForm, full_name: e.target.value })}
                    required
                  />
                </div>

                <div className="auth-field">
                  <label className="auth-label">Description</label>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Core API and background workers"
                    value={newRepoForm.description}
                    onChange={(e) => setNewRepoForm({ ...newRepoForm, description: e.target.value })}
                  />
                </div>

                <div className="auth-field">
                  <label className="auth-label">Primary Language</label>
                  <select
                    className="auth-input"
                    value={newRepoForm.language}
                    onChange={(e) => setNewRepoForm({ ...newRepoForm, language: e.target.value })}
                  >
                    <option value="Go">Go</option>
                    <option value="TypeScript">TypeScript</option>
                    <option value="Python">Python</option>
                    <option value="Rust">Rust</option>
                  </select>
                </div>
              </div>

              <div className="ws-modal-footer">
                <button
                  type="button"
                  className="lp-btn-ghost"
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
    </div>
  );
};
