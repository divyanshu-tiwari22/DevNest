import React, { useState } from 'react';
import { SunIcon, MoonIcon } from './Icons';

interface AuthPageProps {
  initialMode: 'login' | 'register';
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onLogin: (credentials: { username: string; password: string }) => Promise<void>;
  onRegister: (data: { email: string; username: string; name: string; password: string }) => Promise<void>;
  onBackToLanding?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  theme = 'dark',
  onToggleTheme,
  onLogin,
  onRegister,
  onBackToLanding,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);

  React.useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const [formData, setFormData] = useState({
    email: '',
    username: '',
    name: '',
    password: '',
  });
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await onLogin({
          username: formData.username || formData.email,
          password: formData.password,
        });
      } else {
        await onRegister({
          email: formData.email,
          username: formData.username,
          name: formData.name || formData.username,
          password: formData.password,
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page-root">
      <div className="auth-card">
        {/* Top Control Bar with Simple Arrow + Back and Theme Toggle */}
        <div className="auth-top-bar">
          {onBackToLanding ? (
            <button
              type="button"
              className="auth-back-simple-btn"
              onClick={onBackToLanding}
              title="Back to Landing Page"
              aria-label="Back to Landing Page"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
              <span>Back</span>
            </button>
          ) : (
            <div />
          )}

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
        </div>

        {/* Brand Header */}
        <div className="auth-header">
          <div
            className="auth-brand-logo"
            onClick={onBackToLanding}
            style={{ cursor: onBackToLanding ? 'pointer' : 'default' }}
            title={onBackToLanding ? 'DevPulse • Home' : undefined}
          >
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" fill="#2563EB" />
              <path d="M8 16h4l3-6 4 12 3-6h6" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="auth-brand-text">DevPulse</span>
          </div>
          <h2 className="auth-title">
            {mode === 'login' ? 'Sign in to your workspace' : 'Create developer account'}
          </h2>
          <p className="auth-subtitle">
            One unified account for boards, backlog, attention inbox, and repository telemetry
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Create account
          </button>
        </div>

        {error && <div className="auth-error-banner">{error}</div>}

        {/* Auth Form */}
        <form className="auth-form" onSubmit={handleSubmit}>
          {mode === 'register' && (
            <>
              <div className="auth-field">
                <label className="auth-label">Email address *</label>
                <input
                  type="email"
                  className="auth-input"
                  placeholder="developer@company.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  required
                />
              </div>

              <div className="auth-field">
                <label className="auth-label">Full Name</label>
                <input
                  type="text"
                  className="auth-input"
                  placeholder="e.g. Alex Rivera"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
            </>
          )}

          <div className="auth-field">
            <label className="auth-label">{mode === 'login' ? 'Username or Email *' : 'Username *'}</label>
            <input
              type="text"
              className="auth-input"
              placeholder={mode === 'login' ? 'alex-dev or alex@devpulse.dev' : 'alex-dev'}
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              required
            />
          </div>

          <div className="auth-field">
            <label className="auth-label">Password *</label>
            <input
              type="password"
              className="auth-input"
              placeholder="••••••••"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              required
            />
          </div>

          <button type="submit" className="auth-submit-btn" disabled={loading}>
            {loading ? 'Authenticating...' : mode === 'login' ? 'Continue' : 'Create Workspace Account'}
          </button>
        </form>
      </div>
    </div>
  );
};
