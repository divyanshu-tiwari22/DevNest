import React, { useState, useEffect } from 'react';
import type { User } from '../api/devnest';
import {
  ZapIcon,
  InboxIcon,
  PullRequestIcon,
  WebhookIcon,
  WorkerIcon,
  ShieldIcon,
  ArrowRightIcon,
  LogOutIcon,
  SunIcon,
  MoonIcon,
  GitCommitIcon,
  GithubIcon,
  ReportsIcon,
  FlameIcon,
  CodeIcon,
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

const DEVNEST_REPO_URL = 'https://github.com/divyanshu-tiwari22/DevNest';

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

  const showcaseCapabilities = [
    {
      step: '01',
      module: 'github/sync_service.py',
      title: 'Live GitHub REST & Local Git Ingestion',
      detail: 'Pulls real repositories, commit history, diff stats, pull requests, issues, and CI workflow status.',
      badge: 'Active Sync',
    },
    {
      step: '02',
      module: 'github/webhook_service.py',
      title: 'HMAC-SHA256 Webhook Pipeline',
      detail: 'Verifies X-Hub-Signature-256 signatures and enforces X-GitHub-Delivery idempotency.',
      badge: 'Verified',
    },
    {
      step: '03',
      module: 'intelligence/worker.py',
      title: 'Priority Signal & Streak Scoring',
      detail: 'Ranks attention signals deterministically and aggregates 16-week heatmaps and daily cadence.',
      badge: 'Worker Pool',
    },
    {
      step: '04',
      module: 'core/cache.py',
      title: 'Sub-Millisecond Cache-Aside Layer',
      detail: 'Caches per-user /dashboard telemetry in Redis with prefix invalidation on every repository mutation.',
      badge: 'Redis 7',
    },
  ];

  const previewHeatmapLevels = [
    [0, 1, 2, 1, 0, 2, 3],
    [1, 3, 2, 0, 1, 1, 2],
    [0, 2, 4, 3, 2, 1, 0],
    [1, 1, 2, 3, 4, 2, 1],
    [0, 2, 1, 2, 3, 3, 2],
    [2, 3, 4, 2, 1, 2, 1],
    [1, 2, 2, 3, 4, 3, 2],
    [0, 1, 3, 4, 3, 2, 1],
  ];

  return (
    <div className="landing-root">
      {/* Top Navbar: Folds into a floating rounded capsule on scroll */}
      <header className={`lp-navbar-outer ${scrolled ? 'scrolled' : ''}`}>
        <div className={`lp-navbar-inner ${scrolled ? 'capsule' : ''}`}>
          <div className="lp-logo" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <svg className="lp-logo-glyph" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" className="dn-logo-rect" />
              <path
                d="M8 16h4l3-6 4 12 3-6h6"
                className="dn-logo-pulse"
                stroke="#ffffff"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="lp-brand-name">
              {scrolled ? <span className="lp-brand-folded">DN</span> : 'DevNest'}
            </span>
          </div>

          <nav className="lp-nav-links">
            <a href="#activity-preview" className="lp-nav-link">
              <span>{scrolled ? 'Hub' : 'Activity Hub'}</span>
              <span className="lp-nav-indicator" />
            </a>
            <a href="#features" className="lp-nav-link">
              <span>Architecture</span>
              <span className="lp-nav-indicator" />
            </a>
            <a href="#telemetry-stats" className="lp-nav-link">
              <span>Telemetry</span>
              <span className="lp-nav-indicator" />
            </a>
            <a
              href={DEVNEST_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="lp-nav-link"
            >
              <span>{scrolled ? 'GitHub' : 'DevNest Repo'}</span>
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {!scrolled && (
                  <button className="lp-btn-demo" onClick={() => onGoToAuth('login')}>
                    Sign in
                  </button>
                )}
                <button className="lp-btn-primary" onClick={() => onGoToAuth('register')}>
                  {scrolled ? 'Start' : 'Get DevNest Free'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
                <button className="lp-btn-demo" onClick={onOpenWorkspace} title="Open Workspace">
                  <span>Workspace</span>
                  <ArrowRightIcon size={13} />
                </button>
                <button
                  className="ws-avatar-btn"
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  title={`${user?.name || user?.username || 'User'} (@${user?.github_username || user?.username || 'user'})`}
                >
                  {(user?.name || user?.username || 'U').slice(0, 2).toUpperCase()}
                </button>

                {showUserMenu && (
                  <div className="ws-popover" style={{ top: '44px', right: 0 }}>
                    <div className="ws-popover-user-name">
                      {user?.name || user?.username || 'Developer'}
                    </div>
                    <div className="ws-popover-meta">
                      @{user?.github_username || user?.username || 'user'} {user?.email ? `• ${user.email}` : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px' }}>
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
                      <GitCommitIcon size={14} />
                      <span>Go to Activity Hub</span>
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
          Compile your GitHub activity and{' '}
          <span className="lp-hero-title-highlight">analyze engineering progress</span>
        </h1>
        <p className="lp-hero-subtitle">
          DevNest unifies commits, pull requests, issue triage, contribution streaks, and webhook telemetry across all of your repositories in one focused workspace.
        </p>

        <div className="lp-hero-actions">
          {!isAuthenticated ? (
            <button className="lp-btn-hero-primary" onClick={() => onGoToAuth('register')}>
              <span>Connect Your GitHub</span>
              <ArrowRightIcon size={16} />
            </button>
          ) : (
            <button className="lp-btn-hero-primary" onClick={onOpenWorkspace}>
              <span>Open Activity Hub</span>
              <ArrowRightIcon size={16} />
            </button>
          )}
          <a
            href={DEVNEST_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="lp-btn-hero-demo"
            style={{ textDecoration: 'none' }}
          >
            <GithubIcon size={16} />
            <span>DevNest Repository</span>
          </a>
        </div>

        {/* Showcase Window: GitHub Activity Compilation Hub (Zero Jira / Kanban elements) */}
        <div className="lp-preview-window" id="activity-preview">
          <div className="lp-preview-chrome">
            <div className="lp-chrome-dots">
              <span className="lp-chrome-dot red" />
              <span className="lp-chrome-dot yellow" />
              <span className="lp-chrome-dot green" />
            </div>
            <div className="lp-chrome-url">app.devnest.dev/workspace/overview</div>
            <div style={{ width: '40px' }} />
          </div>

          <div className="lp-showcase-body">
            <div className="lp-showcase-header">
              <div className="lp-showcase-title-group">
                <GithubIcon size={18} className="lp-showcase-icon" />
                <h3 className="lp-showcase-title">GitHub Activity & Telemetry Compilation</h3>
              </div>
              <div className="lp-showcase-pills">
                <span className="lp-showcase-pill active">Activity Stream</span>
                <span className="lp-showcase-pill">Pull Requests</span>
                <span className="lp-showcase-pill">All Repositories</span>
                <span className="lp-showcase-pill">Webhooks</span>
              </div>
            </div>

            {/* 4 Architectural Highlights */}
            <div className="lp-showcase-metrics-grid">
              <div className="lp-showcase-metric-card">
                <div className="lp-showcase-metric-top">
                  <span className="lp-showcase-metric-label">Commits & Diffs</span>
                  <GitCommitIcon size={15} className="lp-showcase-icon" />
                </div>
                <div className="lp-showcase-metric-value">GitHub + Local Git</div>
                <div className="lp-showcase-metric-sub">SHA tracking, branches, additions & deletions</div>
              </div>

              <div className="lp-showcase-metric-card">
                <div className="lp-showcase-metric-top">
                  <span className="lp-showcase-metric-label">Pull Requests</span>
                  <PullRequestIcon size={15} className="lp-showcase-icon" />
                </div>
                <div className="lp-showcase-metric-value">Cycle Time & CI</div>
                <div className="lp-showcase-metric-sub">Merge rate, review turnaround & workflow status</div>
              </div>

              <div className="lp-showcase-metric-card">
                <div className="lp-showcase-metric-top">
                  <span className="lp-showcase-metric-label">Cadence & Streaks</span>
                  <FlameIcon size={15} className="lp-showcase-icon" />
                </div>
                <div className="lp-showcase-metric-value">16-Week Heatmap</div>
                <div className="lp-showcase-metric-sub">Current streak, longest streak & daily average</div>
              </div>

              <div className="lp-showcase-metric-card">
                <div className="lp-showcase-metric-top">
                  <span className="lp-showcase-metric-label">Storage & Cache</span>
                  <ZapIcon size={15} className="lp-showcase-icon" />
                </div>
                <div className="lp-showcase-metric-value">SQLAlchemy 2 + Redis</div>
                <div className="lp-showcase-metric-sub">16-table relational store with 60s cache-aside</div>
              </div>
            </div>

            {/* Two-Column Showcase Panel */}
            <div className="lp-showcase-split">
              <div className="lp-showcase-panel">
                <div className="lp-showcase-panel-head">
                  <span>Contribution Matrix & Language Telemetry</span>
                  <span className="lp-showcase-panel-badge">Preview Layout</span>
                </div>
                <div className="lp-showcase-heatmap-row">
                  {previewHeatmapLevels.map((col, cIdx) => (
                    <div key={cIdx} className="lp-showcase-heatmap-col">
                      {col.map((lvl, rIdx) => (
                        <span key={rIdx} className={`ws-heatmap-cell l${lvl}`} />
                      ))}
                    </div>
                  ))}
                </div>
                <div className="lp-showcase-stack-row">
                  <span className="ws-tag-chip">Python 3.11</span>
                  <span className="ws-tag-chip">FastAPI</span>
                  <span className="ws-tag-chip">PostgreSQL 17</span>
                  <span className="ws-tag-chip">Redis 7</span>
                  <span className="ws-tag-chip">React 19</span>
                </div>
              </div>

              <div className="lp-showcase-panel">
                <div className="lp-showcase-panel-head">
                  <span>Ingestion & Scoring Modules</span>
                  <span className="lp-showcase-panel-badge">backend/app/</span>
                </div>
                <div className="lp-showcase-pipeline-list">
                  {showcaseCapabilities.map((item) => (
                    <div key={item.step} className="lp-showcase-pipeline-item">
                      <span className="lp-showcase-step">{item.step}</span>
                      <div className="lp-showcase-pipeline-copy">
                        <div className="lp-showcase-pipeline-title">
                          <span>{item.title}</span>
                          <span className="lp-showcase-module-tag">{item.module}</span>
                        </div>
                        <div className="lp-showcase-pipeline-desc">{item.detail}</div>
                      </div>
                    </div>
                  ))}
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
          <h2 className="lp-section-title">Built for individual GitHub clarity</h2>
          <p className="lp-section-subtitle">
            Eliminate context-switching across disjointed repository tabs, logs, and notifications. DevNest compiles your GitHub footprint into a live telemetry command center.
          </p>
        </div>

        <div className="lp-features-grid">
          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <GithubIcon size={22} />
            </div>
            <h3 className="lp-feature-title">GitHub Activity Compilation</h3>
            <p className="lp-feature-desc">
              Import repositories from your GitHub profile or connect individual repos by URL to unify commits, code diffs, branches, pull requests, and issues.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <InboxIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Attention Inbox Intelligence</h3>
            <p className="lp-feature-desc">
              Deterministic priority scoring surfaces CI failures, open code reviews, and aging bugs automatically with snooze and resolve workflows.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <ZapIcon size={22} />
            </div>
            <h3 className="lp-feature-title">High-Speed Redis Cache-Aside</h3>
            <p className="lp-feature-desc">
              Aggregated dashboard reads cached in Redis 7 (with in-memory fallback) and automatically invalidated on repository sync or webhook mutations.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <WebhookIcon size={22} />
            </div>
            <h3 className="lp-feature-title">GitHub Webhook Pipeline</h3>
            <p className="lp-feature-desc">
              HMAC-SHA256 X-Hub-Signature-256 verification and X-GitHub-Delivery idempotency protect against duplicate or replayed GitHub webhook events.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <WorkerIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Resilient AsyncIO Worker Pool</h3>
            <p className="lp-feature-desc">
              Asynchronous job queue with exponential backoff retries (2^attempts seconds) and dead-letter queue retry controls for external API recovery.
            </p>
          </div>

          <div className="lp-feature-card">
            <div className="lp-feature-icon-wrap">
              <ShieldIcon size={22} />
            </div>
            <h3 className="lp-feature-title">Multi-Tenant Workspace RBAC</h3>
            <p className="lp-feature-desc">
              JWT authentication paired with Owner, Admin, and Member organization membership checks across repositories, issues, and analytics.
            </p>
          </div>
        </div>
      </section>

      {/* Stats Strip */}
      <section className="lp-stats-strip" id="telemetry-stats">
        <div className="lp-stats-inner">
          <div>
            <div className="lp-stat-number">16</div>
            <div className="lp-stat-label">Relational Tables</div>
          </div>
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
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="lp-cta-section">
        <div className="lp-cta-box">
          <h2 className="lp-cta-title">Track real progress across every repository</h2>
          <p className="lp-cta-desc">
            Create an account, enter your GitHub handle or repository URL, and inspect real commits, PR turnaround, and priority signals immediately.
          </p>
          <div className="lp-cta-actions">
            {!isAuthenticated ? (
              <>
                <button className="lp-btn-cta-light" onClick={() => onGoToAuth('register')}>
                  Get DevNest Free
                </button>
                <a
                  href={DEVNEST_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="lp-btn-cta-ghost"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <CodeIcon size={16} />
                  <span>Explore Source on GitHub</span>
                </a>
              </>
            ) : (
              <>
                <button className="lp-btn-cta-light" onClick={onOpenWorkspace}>
                  Open Workspace
                </button>
                <a
                  href={DEVNEST_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="lp-btn-cta-ghost"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <ReportsIcon size={16} />
                  <span>DevNest on GitHub</span>
                </a>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="lp-footer">
        <div style={{ display: 'flex', justifyContent: 'center', gap: '20px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <a href="#activity-preview" style={{ color: 'inherit', textDecoration: 'none' }}>Activity Hub</a>
          <a href="#features" style={{ color: 'inherit', textDecoration: 'none' }}>Architecture</a>
          <a href="#telemetry-stats" style={{ color: 'inherit', textDecoration: 'none' }}>Telemetry</a>
          <a href={DEVNEST_REPO_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--text-primary)', textDecoration: 'none', fontWeight: 600 }}>
            github.com/divyanshu-tiwari22/DevNest
          </a>
        </div>
        <p style={{ margin: 0 }}>
          DevNest Platform • Built with Python 3.11, FastAPI, SQLAlchemy 2, PostgreSQL 17, Redis 7, and React
        </p>
      </footer>
    </div>
  );
};
