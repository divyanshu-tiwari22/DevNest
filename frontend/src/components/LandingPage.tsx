import React, { useState, useEffect } from 'react';
import type { User } from '../api/devpulse';
import {
  ZapIcon,
  BoardIcon,
  InboxIcon,
  PullRequestIcon,
  BugIcon,
  TaskIcon,
  WebhookIcon,
  WorkerIcon,
  ShieldIcon,
  ArrowRightIcon,
  CheckIcon,
  PriorityIcon,
  LogOutIcon,
  SunIcon,
  MoonIcon,
} from './Icons';

interface LandingPageProps {
  user: User | null;
  isAuthenticated: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onGoToAuth: (mode: 'login' | 'register') => void;
  onOpenWorkspace: () => void;
  onLogout: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  isAuthenticated,
  theme = 'dark',
  onToggleTheme,
  onGoToAuth,
  onOpenWorkspace,
  onLogout,
}) => {
  const [showUserMenu, setShowUserMenu] = useState<boolean>(false);
  const [scrolled, setScrolled] = useState<boolean>(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="landing-root">
      {/* Top Navbar: Folds from full header into a floating rounded capsule on scroll (Resume Style) */}
      <header className={`lp-navbar-outer ${scrolled ? 'scrolled' : ''}`}>
        <div className={`lp-navbar-inner ${scrolled ? 'capsule' : ''}`}>
          <div className="lp-logo" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <svg className="lp-logo-glyph" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" fill="#2563EB" />
              <path d="M8 16h4l3-6 4 12 3-6h6" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="lp-brand-name">
              {scrolled ? (
                <span className="lp-brand-folded">DP</span>
              ) : (
                'DevPulse'
              )}
            </span>
          </div>

          <nav className="lp-nav-links">
            <a href="#features" className="lp-nav-link">
              <span>Features</span>
              <span className="lp-nav-indicator" />
            </a>
            <a href="#board-preview" className="lp-nav-link">
              <span>{scrolled ? 'Kanban' : 'Kanban Canvas'}</span>
              <span className="lp-nav-indicator" />
            </a>
            <a href="#inbox-intelligence" className="lp-nav-link">
              <span>{scrolled ? 'Inbox' : 'Attention Inbox'}</span>
              <span className="lp-nav-indicator" />
            </a>
            <a href="#github-integration" className="lp-nav-link">
              <span>Telemetry</span>
              <span className="lp-nav-indicator" />
            </a>
          </nav>

          <div className="lp-nav-right">
            {onToggleTheme && (
              <button
                type="button"
                className="ws-theme-toggle"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
              </button>
            )}

            {!isAuthenticated ? (
              <button className="lp-btn-primary" onClick={() => onGoToAuth('register')}>
                {scrolled ? 'Get Free' : 'Get DevPulse Free'}
              </button>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
                <button className="lp-btn-demo" onClick={onOpenWorkspace} title="Open Workspace">
                  <span>Workspace</span>
                  <ArrowRightIcon size={13} />
                </button>
                <button
                  className="ws-avatar-btn"
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  title={`${user?.name || user?.username || 'User'} (@${user?.username || 'user'})`}
                >
                  {(user?.name || user?.username || 'U').slice(0, 2).toUpperCase()}
                </button>

                {showUserMenu && (
                  <div className="ws-popover" style={{ top: '44px', right: 0 }}>
                    <div className="ws-popover-user-name">
                      {user?.name || user?.username || 'User'}
                    </div>
                    <div className="ws-popover-meta">
                      @{user?.username || 'user'} {user?.email ? `• ${user.email}` : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: '#2563eb', marginBottom: '8px' }}>
                      Active Workspace Account
                    </div>
                    <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '8px 0' }} />
                    <button
                      className="ws-popover-item"
                      onClick={() => {
                        setShowUserMenu(false);
                        onOpenWorkspace();
                      }}
                    >
                      <BoardIcon size={14} />
                      <span>Go to Dashboard</span>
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
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="lp-hero">
        <h1 className="lp-hero-title">
          Move fast, stay focused, and{' '}
          <span className="lp-hero-title-highlight">master your engineering signals</span>
        </h1>
        <p className="lp-hero-subtitle">
          DevPulse unites fluid Kanban workflows with real-time GitHub webhook intelligence, deterministic priority scoring, and distributed background worker telemetry.
        </p>

        <div className="lp-hero-actions">
          {!isAuthenticated ? (
            <button className="lp-btn-hero-primary" onClick={() => onGoToAuth('register')}>
              <span>Get DevPulse Free</span>
              <ArrowRightIcon size={16} />
            </button>
          ) : (
            <button className="lp-btn-hero-primary" onClick={onOpenWorkspace}>
              <span>Open Workspace</span>
              <ArrowRightIcon size={16} />
            </button>
          )}
        </div>

        {/* Live Interactive Board Preview */}
        {/* Showcase Board Picture (Non-clickable Mac Preview) */}
        <div className="lp-preview-window" id="board-preview">
          <div className="lp-preview-chrome">
            <div className="lp-chrome-dots">
              <span className="lp-chrome-dot red" />
              <span className="lp-chrome-dot yellow" />
              <span className="lp-chrome-dot green" />
            </div>
            <div className="lp-chrome-url">app.devpulse.io/workspaces/core-sprint</div>
            <div style={{ width: '40px' }} />
          </div>

          <div className="lp-board-canvas">
            <div className="lp-board-header">
              <div className="lp-board-title-group">
                <BoardIcon size={18} color="#2563eb" />
                <h3 className="lp-board-title">Sprint Board • Active Iteration</h3>
              </div>
              <div className="lp-board-pills">
                <span className="lp-board-pill active">All Issues</span>
                <span className="lp-board-pill">High Priority</span>
                <span className="lp-board-pill">CI Alerts</span>
              </div>
            </div>

            <div className="lp-columns-track">
              {/* Column 1: TO DO */}
              <div className="ws-column">
                <div className="ws-column-header">
                  <span className="ws-column-title">TO DO</span>
                  <span className="ws-column-count">2</span>
                </div>
                <div className="ws-card-list">
                  <div className="ws-card">
                    <div className="ws-card-top">
                      <span className="ws-card-key">DP-104</span>
                      <span className="ws-card-type-icon">
                        <TaskIcon size={14} color="#64748b" />
                      </span>
                    </div>
                    <div className="ws-card-title">
                      Migrate Redis RESP worker queues to Go goroutine dispatcher pool
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="high" />
                        <span className="ws-tag-chip">backend</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Alex Rivera">AR</div>
                    </div>
                  </div>

                  <div className="ws-card">
                    <div className="ws-card-top">
                      <span className="ws-card-key">DP-102</span>
                      <span className="ws-card-type-icon">
                        <BugIcon size={14} color="#dc2626" />
                      </span>
                    </div>
                    <div className="ws-card-title">
                      Security: Verify GitHub webhook HMAC-SHA256 signature
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="urgent" />
                        <span className="ws-tag-chip tag-yellow">security</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Sarah Davis">SD</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 2: IN PROGRESS */}
              <div className="ws-column">
                <div className="ws-column-header">
                  <span className="ws-column-title">IN PROGRESS</span>
                  <span className="ws-column-count">1</span>
                </div>
                <div className="ws-card-list">
                  <div className="ws-card">
                    <div className="ws-card-top">
                      <span className="ws-card-key">DP-101</span>
                      <span className="ws-card-type-icon">
                        <BugIcon size={14} color="#dc2626" />
                      </span>
                    </div>
                    <div className="ws-card-title">
                      Fix API 500 on repository member list pagination
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="urgent" />
                        <span className="ws-tag-chip tag-red">bug</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Alex Rivera">AR</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 3: IN REVIEW / CI */}
              <div className="ws-column">
                <div className="ws-column-header">
                  <span className="ws-column-title">IN REVIEW</span>
                  <span className="ws-column-count">2</span>
                </div>
                <div className="ws-card-list">
                  <div className="ws-card">
                    <div className="ws-card-top">
                      <span className="ws-card-key">DP-98</span>
                      <span className="ws-card-type-icon">
                        <PullRequestIcon size={14} color="#d97706" />
                      </span>
                    </div>
                    <div className="ws-card-title">
                      feat: Deterministic priority scoring algorithm with snooze
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="urgent" />
                        <span className="ws-tag-chip tag-red">CI Failed</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Maria Vance">MV</div>
                    </div>
                  </div>

                  <div className="ws-card">
                    <div className="ws-card-top">
                      <span className="ws-card-key">DP-95</span>
                      <span className="ws-card-type-icon">
                        <PullRequestIcon size={14} color="#d97706" />
                      </span>
                    </div>
                    <div className="ws-card-title">
                      perf: Cache-aside layer with auto-invalidation on webhook mutations
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="medium" />
                        <span className="ws-tag-chip tag-green">CI Passed</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Alan King">AK</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 4: DONE */}
              <div className="ws-column">
                <div className="ws-column-header">
                  <span className="ws-column-title">DONE</span>
                  <span className="ws-column-count">1</span>
                </div>
                <div className="ws-card-list">
                  <div className="ws-card" style={{ opacity: 0.85 }}>
                    <div className="ws-card-top">
                      <span className="ws-card-key" style={{ textDecoration: 'line-through' }}>DP-88</span>
                      <span className="ws-card-type-icon">
                        <CheckIcon size={14} color="#16a34a" />
                      </span>
                    </div>
                    <div className="ws-card-title" style={{ textDecoration: 'line-through', color: '#64748b' }}>
                      Setup PostgreSQL 17 schemas and GORM foreign keys
                    </div>
                    <div className="ws-card-footer">
                      <div className="ws-card-meta-left">
                        <PriorityIcon priority="low" />
                        <span className="ws-tag-chip tag-green">resolved</span>
                      </div>
                      <div className="ws-card-avatar" title="Assignee: Sarah Davis">SD</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="lp-features-section" id="features">
        <div className="lp-section-header">
          <span className="lp-section-badge">Platform Architecture</span>
          <h2 className="lp-section-title">Designed for developer velocity</h2>
          <p className="lp-section-subtitle">
            Eliminate context-switching across disjointed tabs, logs, and trackers. DevPulse consolidates your engineering signals into a unified, high-performance workspace.
          </p>
        </div>

        <div className="lp-features-grid">
          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <InboxIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Attention Inbox Intelligence</h3>
            <p className="lp-feature-desc">
              Deterministic priority scoring filters signal from noise across PR reviews, failing pipelines, and security bugs. Triage, snooze, or resolve in seconds.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <ZapIcon size={22} />
            </div>
            <h3 className="lp-feature-title">High-Speed Cache-Aside</h3>
            <p className="lp-feature-desc">
              Redis-backed dashboard aggregation delivering sub-millisecond responses. Real-time automatic cache invalidation ensures zero stale data.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <WebhookIcon size={22} />
            </div>
            <h3 className="lp-feature-title">GitHub Webhook Pipeline</h3>
            <p className="lp-feature-desc">
              HMAC-SHA256 signature verification with delivery ID idempotency protects against duplicate events and out-of-order transitions.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <BoardIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Kanban Boards & Backlog</h3>
            <p className="lp-feature-desc">
              Interactive 4-column boards with quick filters, priority badges, and instant status transitions across tasks, issues, and pull requests.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <WorkerIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Resilient Background Workers</h3>
            <p className="lp-feature-desc">
              Go goroutine worker pool with exponential backoff and dead-letter queue routing for graceful handling of rate limits and external failures.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <ShieldIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Multi-Tenant RBAC Governance</h3>
            <p className="lp-feature-desc">
              Enterprise role-based access control with granular permission checks across Owner, Admin, and Member roles for secure collaboration.
            </p>
          </div>
        </div>
      </section>

      {/* Stats Strip */}
      <section className="lp-stats-strip">
        <div className="lp-stats-inner">
          <div>
            <div className="lp-stat-number">&lt; 1ms</div>
            <div className="lp-stat-label">Cache Read Latency</div>
          </div>
          <div>
            <div className="lp-stat-number">100%</div>
            <div className="lp-stat-label">Webhook Idempotency</div>
          </div>
          <div>
            <div className="lp-stat-number">3x</div>
            <div className="lp-stat-label">Exponential Backoff</div>
          </div>
          <div>
            <div className="lp-stat-number">50k+</div>
            <div className="lp-stat-label">Daily Events Handled</div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="lp-cta-section">
        <div className="lp-cta-box">
          <h2 className="lp-cta-title">Upgrade your engineering operations today</h2>
          <p className="lp-cta-desc">
            Experience the unified engineering command center. Connect your repositories, organize sprints, and triage alerts with zero friction.
          </p>
          <div className="lp-cta-actions">
            {!isAuthenticated ? (
              <>
                <button className="lp-btn-cta-light" onClick={() => onGoToAuth('register')}>
                  Get DevPulse Free
                </button>
                <button className="lp-btn-cta-ghost" onClick={onOpenWorkspace}>
                  Open Workspace
                </button>
              </>
            ) : (
              <button className="lp-btn-cta-light" onClick={onOpenWorkspace}>
                Open Workspace
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="lp-footer">
        <p>DevPulse Platform • Built with Go 1.22, PostgreSQL 17, Redis and React</p>
      </footer>
    </div>
  );
};
