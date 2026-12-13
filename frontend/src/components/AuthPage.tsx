import React, { useState, useMemo, useEffect } from 'react';
import { SunIcon, MoonIcon, EyeIcon, EyeOffIcon, CheckIcon, CloseIcon } from './Icons';
import {
  type AuthMode,
  type AuthFieldName,
  type AuthFormValues,
  getPasswordCriteria,
  validateAuthForm,
  validateLoginField,
  validateRegisterField,
  validateForgotPasswordField,
  validateResetPasswordField,
} from '../utils/authValidation';

interface AuthPageProps {
  initialMode: AuthMode;
  initialResetToken?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onModeChange?: (mode: AuthMode) => void;
  onLogin: (credentials: { username: string; password: string }) => Promise<void>;
  onRegister: (data: {
    email: string;
    username: string;
    name: string;
    github_username?: string;
    password: string;
    confirm_password?: string;
  }) => Promise<void>;
  onRequestPasswordReset?: (email: string) => Promise<{
    message: string;
    delivery_mode?: string;
  }>;
  onVerifyResetToken?: (token: string) => Promise<{
    valid: boolean;
    expires_at?: string;
  }>;
  onResetPassword?: (data: {
    token: string;
    password: string;
    confirm_password: string;
  }) => Promise<{ message: string }>;
  onBackToLanding?: () => void;
}

const INITIAL_FORM_VALUES: AuthFormValues = {
  email: '',
  username: '',
  name: '',
  github_username: '',
  password: '',
  confirmPassword: '',
  resetToken: '',
};

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  initialResetToken = '',
  theme = 'dark',
  onToggleTheme,
  onModeChange,
  onLogin,
  onRegister,
  onRequestPasswordReset,
  onVerifyResetToken,
  onResetPassword,
  onBackToLanding,
}) => {
  const [modeOverride, setModeOverride] = useState<AuthMode | null>(null);
  const mode: AuthMode = onModeChange ? initialMode : modeOverride ?? initialMode;

  const [formData, setFormData] = useState<AuthFormValues>(() => ({
    ...INITIAL_FORM_VALUES,
    resetToken: initialResetToken,
  }));
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [touched, setTouched] = useState<Partial<Record<AuthFieldName, boolean>>>({});
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [notice, setNotice] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const [forgotResult, setForgotResult] = useState<{
    email: string;
    message: string;
    deliveryMode: string;
  } | null>(null);

  const [resetSuccessMessage, setResetSuccessMessage] = useState<string>('');
  const [linkVerifyStatus, setLinkVerifyStatus] = useState<{
    token: string;
    state: 'valid' | 'invalid';
    message?: string;
  } | null>(null);

  const activeUrlToken = initialResetToken.trim();
  const isCheckingUrlToken =
    mode === 'reset-password' &&
    Boolean(activeUrlToken) &&
    Boolean(onVerifyResetToken) &&
    linkVerifyStatus?.token !== activeUrlToken;

  useEffect(() => {
    if (mode !== 'reset-password' || !activeUrlToken || !onVerifyResetToken) {
      return;
    }

    let cancelled = false;
    onVerifyResetToken(activeUrlToken)
      .then((res) => {
        if (cancelled) return;
        if (res.valid) {
          setLinkVerifyStatus({ token: activeUrlToken, state: 'valid' });
          setFormData((prev) =>
            prev.resetToken === activeUrlToken ? prev : { ...prev, resetToken: activeUrlToken }
          );
        } else {
          setLinkVerifyStatus({
            token: activeUrlToken,
            state: 'invalid',
            message: 'This password reset link is invalid or has expired. Request a new link below.',
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLinkVerifyStatus({
          token: activeUrlToken,
          state: 'invalid',
          message:
            err instanceof Error
              ? err.message
              : 'This password reset link is invalid or has expired. Request a new link below.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [mode, activeUrlToken, onVerifyResetToken]);

  const effectiveValues = useMemo<AuthFormValues>(
    () =>
      activeUrlToken && mode === 'reset-password' && !formData.resetToken
        ? { ...formData, resetToken: activeUrlToken }
        : formData,
    [formData, activeUrlToken, mode]
  );

  const allErrors = useMemo(
    () => validateAuthForm(mode, effectiveValues),
    [mode, effectiveValues]
  );
  const passwordCriteria = useMemo(
    () => getPasswordCriteria(effectiveValues.password),
    [effectiveValues.password]
  );

  const getVisibleError = (field: AuthFieldName): string => {
    if (!submitted && !touched[field]) {
      return '';
    }
    if (mode === 'login') {
      if (field === 'username' || field === 'password') {
        return validateLoginField(field, effectiveValues);
      }
      return '';
    }
    if (mode === 'forgot-password') {
      return field === 'email' ? validateForgotPasswordField(effectiveValues) : '';
    }
    if (mode === 'reset-password') {
      if (field === 'resetToken' || field === 'password' || field === 'confirmPassword') {
        return validateResetPasswordField(field, effectiveValues);
      }
      return '';
    }
    return validateRegisterField(field, effectiveValues);
  };

  const handleFieldChange = (field: AuthFieldName, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (error) setError('');
  };

  const handleFieldBlur = (field: AuthFieldName) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const switchMode = (nextMode: AuthMode, nextNotice = '') => {
    setError('');
    setNotice(nextNotice);
    setSubmitted(false);
    setTouched({});
    setShowPassword(false);
    setShowConfirmPassword(false);
    setForgotResult(null);
    setResetSuccessMessage('');
    setFormData((prev) => ({
      ...prev,
      email:
        nextMode === 'forgot-password' && !prev.email && prev.username.includes('@')
          ? prev.username.trim()
          : prev.email,
      password: '',
      confirmPassword: '',
      resetToken: nextMode === 'reset-password' ? prev.resetToken || activeUrlToken : '',
    }));

    if (onModeChange) {
      onModeChange(nextMode);
    } else {
      setModeOverride(nextMode);
    }
  };

  const hasConfirmInput = effectiveValues.confirmPassword.length > 0;
  const passwordsMatch =
    hasConfirmInput &&
    effectiveValues.password.length > 0 &&
    effectiveValues.confirmPassword === effectiveValues.password;

  const isPasswordRuleFlow = mode === 'register' || mode === 'reset-password';
  const urlTokenVerifiedValid =
    mode === 'reset-password' &&
    Boolean(activeUrlToken) &&
    linkVerifyStatus?.token === activeUrlToken &&
    linkVerifyStatus.state === 'valid';
  const urlTokenInvalid =
    mode === 'reset-password' &&
    Boolean(activeUrlToken) &&
    linkVerifyStatus?.token === activeUrlToken &&
    linkVerifyStatus.state === 'invalid';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitted(true);

    if (Object.keys(allErrors).length > 0) {
      setError('Please correct the highlighted fields before continuing.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await onLogin({
          username: effectiveValues.username.trim(),
          password: effectiveValues.password,
        });
      } else if (mode === 'register') {
        await onRegister({
          email: effectiveValues.email.trim(),
          username: effectiveValues.username.trim(),
          name: effectiveValues.name.trim(),
          github_username:
            effectiveValues.github_username.trim() || effectiveValues.username.trim(),
          password: effectiveValues.password,
          confirm_password: effectiveValues.confirmPassword,
        });
      } else if (mode === 'forgot-password') {
        if (!onRequestPasswordReset) {
          throw new Error('Password reset handler is unavailable.');
        }
        const cleanEmail = effectiveValues.email.trim();
        const res = await onRequestPasswordReset(cleanEmail);
        setForgotResult({
          email: cleanEmail,
          message: res.message,
          deliveryMode: res.delivery_mode || 'email',
        });
      } else if (mode === 'reset-password') {
        if (!onResetPassword) {
          throw new Error('Password reset handler is unavailable.');
        }
        const res = await onResetPassword({
          token: effectiveValues.resetToken.trim(),
          password: effectiveValues.password,
          confirm_password: effectiveValues.confirmPassword,
        });
        setResetSuccessMessage(res.message);
        setFormData((prev) => ({
          ...prev,
          password: '',
          confirmPassword: '',
          resetToken: '',
        }));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const emailErr = getVisibleError('email');
  const nameErr = getVisibleError('name');
  const githubErr = getVisibleError('github_username');
  const usernameErr = getVisibleError('username');
  const passwordErr = getVisibleError('password');
  const confirmErr = getVisibleError('confirmPassword');
  const resetTokenErr = getVisibleError('resetToken');

  const headerTitle =
    mode === 'login'
      ? 'Sign in to your workspace'
      : mode === 'register'
      ? 'Create developer account'
      : mode === 'forgot-password'
      ? 'Forgot your password?'
      : 'Set a new password';

  const headerSubtitle =
    mode === 'login' || mode === 'register'
      ? 'Compile your GitHub activity, pull requests, commit streaks, and engineering telemetry in one workspace'
      : mode === 'forgot-password'
      ? 'Enter your workspace email address and we will issue a single-use password reset link valid for 15 minutes.'
      : 'Choose a strong new password for your DevNest account. Reset tokens expire after 15 minutes and can only be used once.';

  return (
    <div className="auth-page-root">
      <div className="auth-card">
        {/* Top Control Bar with Back Navigation and Theme Toggle */}
        <div className="auth-top-bar">
          {mode === 'forgot-password' || mode === 'reset-password' ? (
            <button
              type="button"
              className="auth-back-simple-btn"
              onClick={() => switchMode('login')}
              title="Back to Sign in"
              aria-label="Back to Sign in"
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
              <span>Back to Sign in</span>
            </button>
          ) : onBackToLanding ? (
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
            title={onBackToLanding ? 'DevNest Home' : undefined}
          >
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect x="2" y="2" width="28" height="28" rx="8" className="dn-logo-rect" />
              <path
                d="M8 16h4l3-6 4 12 3-6h6"
                stroke="#ffffff"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="auth-brand-text">DevNest</span>
          </div>
          <h2 className="auth-title">{headerTitle}</h2>
          <p className="auth-subtitle">{headerSubtitle}</p>
        </div>

        {/* Segmented Tab Switcher for Sign in / Create account */}
        {(mode === 'login' || mode === 'register') && (
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab-btn ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
            >
              Sign in
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
            >
              Create account
            </button>
          </div>
        )}

        {notice && (
          <div className="auth-success-banner" role="status">
            {notice}
          </div>
        )}

        {error && (
          <div className="auth-error-banner" role="alert">
            {error}
          </div>
        )}

        {/* Forgot Password Confirmation State */}
        {mode === 'forgot-password' && forgotResult ? (
          <div className="auth-reset-panel">
            <div className="auth-info-banner" role="status">
              <p className="auth-banner-title">Reset instructions issued</p>
              <p className="auth-banner-text">
                {forgotResult.message} (Checked <strong>{forgotResult.email}</strong>)
              </p>
              {forgotResult.deliveryMode === 'console' && (
                <p className="auth-banner-note">
                  Local development mode (SMTP/Resend not configured): open the reset link or copy the reset token printed in the backend server terminal log.
                </p>
              )}
            </div>

            <button
              type="button"
              className="auth-submit-btn"
              onClick={() => switchMode('reset-password')}
            >
              Enter Reset Token & New Password
            </button>

            <div className="auth-footer-links">
              <button
                type="button"
                className="auth-link-btn"
                onClick={() => {
                  setForgotResult(null);
                  setSubmitted(false);
                }}
              >
                Use a different email
              </button>
              <button
                type="button"
                className="auth-link-btn"
                onClick={() => switchMode('login')}
              >
                Return to Sign in
              </button>
            </div>
          </div>
        ) : mode === 'reset-password' && resetSuccessMessage ? (
          <div className="auth-reset-panel">
            <div className="auth-success-banner" role="status">
              <p className="auth-banner-title">Password updated</p>
              <p className="auth-banner-text">{resetSuccessMessage}</p>
            </div>
            <button
              type="button"
              className="auth-submit-btn"
              onClick={() =>
                switchMode(
                  'login',
                  'Your password has been updated. Sign in with your new credentials.'
                )
              }
            >
              Continue to Sign in
            </button>
          </div>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {/* Email Field for Register or Forgot Password */}
            {(mode === 'register' || mode === 'forgot-password') && (
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-email">
                  Email address *
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  className={`auth-input ${emailErr ? 'invalid' : ''}`}
                  placeholder="developer@example.com"
                  value={effectiveValues.email}
                  onChange={(e) => handleFieldChange('email', e.target.value)}
                  onBlur={() => handleFieldBlur('email')}
                  aria-invalid={Boolean(emailErr)}
                />
                {emailErr && <span className="auth-field-error">{emailErr}</span>}
              </div>
            )}

            {/* Full Name + GitHub Handle for Registration */}
            {mode === 'register' && (
              <>
                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-name">
                    Full Name *
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    className={`auth-input ${nameErr ? 'invalid' : ''}`}
                    placeholder="e.g. Divyanshu Tiwari"
                    value={effectiveValues.name}
                    onChange={(e) => handleFieldChange('name', e.target.value)}
                    onBlur={() => handleFieldBlur('name')}
                    aria-invalid={Boolean(nameErr)}
                  />
                  {nameErr && <span className="auth-field-error">{nameErr}</span>}
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="auth-github">
                    GitHub Handle (optional, to import repositories)
                  </label>
                  <input
                    id="auth-github"
                    type="text"
                    autoComplete="off"
                    className={`auth-input ${githubErr ? 'invalid' : ''}`}
                    placeholder="e.g. divyanshu-tiwari22"
                    value={effectiveValues.github_username}
                    onChange={(e) => handleFieldChange('github_username', e.target.value)}
                    onBlur={() => handleFieldBlur('github_username')}
                    aria-invalid={Boolean(githubErr)}
                  />
                  {githubErr && <span className="auth-field-error">{githubErr}</span>}
                </div>
              </>
            )}

            {/* Username / Email Field for Login or Register */}
            {(mode === 'login' || mode === 'register') && (
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-username">
                  {mode === 'login' ? 'Username or Email *' : 'Workspace Username *'}
                </label>
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  className={`auth-input ${usernameErr ? 'invalid' : ''}`}
                  placeholder={
                    mode === 'login'
                      ? 'username or email@example.com'
                      : 'e.g. divyanshu-tiwari22'
                  }
                  value={effectiveValues.username}
                  onChange={(e) => handleFieldChange('username', e.target.value)}
                  onBlur={() => handleFieldBlur('username')}
                  aria-invalid={Boolean(usernameErr)}
                />
                {usernameErr && <span className="auth-field-error">{usernameErr}</span>}
              </div>
            )}

            {/* Reset Token Verification Banner & Input for Reset Password */}
            {mode === 'reset-password' && (
              <>
                {isCheckingUrlToken && (
                  <div className="auth-info-banner" role="status">
                    Verifying your password reset link...
                  </div>
                )}

                {urlTokenInvalid && linkVerifyStatus?.message && (
                  <div className="auth-error-banner" role="alert">
                    {linkVerifyStatus.message}
                  </div>
                )}

                {urlTokenVerifiedValid && (
                  <div className="auth-verified-pill" role="status">
                    <CheckIcon size={14} />
                    <span>Reset link verified (valid for single use)</span>
                  </div>
                )}

                {!urlTokenVerifiedValid && (
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="auth-reset-token">
                      Reset Token *
                    </label>
                    <input
                      id="auth-reset-token"
                      type="text"
                      autoComplete="off"
                      className={`auth-input ${resetTokenErr ? 'invalid' : ''}`}
                      placeholder="Paste reset token from your email or backend log"
                      value={effectiveValues.resetToken}
                      onChange={(e) => handleFieldChange('resetToken', e.target.value)}
                      onBlur={() => handleFieldBlur('resetToken')}
                      aria-invalid={Boolean(resetTokenErr)}
                    />
                    {resetTokenErr && <span className="auth-field-error">{resetTokenErr}</span>}
                  </div>
                )}
              </>
            )}

            {/* Password Field for Login, Register, or Reset Password */}
            {(mode === 'login' || isPasswordRuleFlow) && (
              <div className="auth-field">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="auth-password">
                    {mode === 'reset-password' ? 'New Password *' : 'Password *'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={() => switchMode('forgot-password')}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="auth-password-wrap">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className={`auth-input has-toggle ${passwordErr ? 'invalid' : ''}`}
                    placeholder={
                      mode === 'login'
                        ? 'Enter your password'
                        : 'Min 8 chars, upper, lower, number & symbol'
                    }
                    value={effectiveValues.password}
                    onChange={(e) => handleFieldChange('password', e.target.value)}
                    onBlur={() => handleFieldBlur('password')}
                    aria-invalid={Boolean(passwordErr)}
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                  </button>
                </div>
                {passwordErr && <span className="auth-field-error">{passwordErr}</span>}

                {isPasswordRuleFlow &&
                  (effectiveValues.password.length > 0 || touched.password || submitted) && (
                    <div className="auth-rules-grid" aria-live="polite">
                      {passwordCriteria.map((rule) => (
                        <div
                          key={rule.id}
                          className={`auth-rule-item ${rule.met ? 'met' : ''}`}
                        >
                          {rule.met ? <CheckIcon size={12} /> : <CloseIcon size={12} />}
                          <span>{rule.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            )}

            {/* Re-enter Password + Live Match Checker for Register & Reset Password */}
            {isPasswordRuleFlow && (
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-confirm-password">
                  {mode === 'reset-password' ? 'Re-enter New Password *' : 'Re-enter Password *'}
                </label>
                <div className="auth-password-wrap">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className={`auth-input has-toggle ${
                      hasConfirmInput
                        ? passwordsMatch
                          ? 'valid'
                          : 'invalid'
                        : confirmErr
                        ? 'invalid'
                        : ''
                    }`}
                    placeholder={
                      mode === 'reset-password'
                        ? 'Re-enter your new password'
                        : 'Re-enter your password'
                    }
                    value={effectiveValues.confirmPassword}
                    onChange={(e) => handleFieldChange('confirmPassword', e.target.value)}
                    onBlur={() => handleFieldBlur('confirmPassword')}
                    aria-invalid={Boolean((hasConfirmInput && !passwordsMatch) || confirmErr)}
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? 'Hide re-entered password'
                        : 'Show re-entered password'
                    }
                    aria-pressed={showConfirmPassword}
                    title={
                      showConfirmPassword
                        ? 'Hide re-entered password'
                        : 'Show re-entered password'
                    }
                  >
                    {showConfirmPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                  </button>
                </div>

                {hasConfirmInput ? (
                  <div
                    className={`auth-match-status ${passwordsMatch ? 'match' : 'mismatch'}`}
                    aria-live="polite"
                  >
                    {passwordsMatch ? <CheckIcon size={13} /> : <CloseIcon size={13} />}
                    <span>
                      {effectiveValues.password.length === 0
                        ? 'Enter the password above to check match.'
                        : passwordsMatch
                        ? 'Passwords match'
                        : 'Passwords do not match'}
                    </span>
                  </div>
                ) : (
                  confirmErr && <span className="auth-field-error">{confirmErr}</span>
                )}
              </div>
            )}

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={loading || isCheckingUrlToken}
            >
              {loading
                ? mode === 'forgot-password'
                  ? 'Sending instructions...'
                  : mode === 'reset-password'
                  ? 'Updating password...'
                  : 'Authenticating...'
                : mode === 'login'
                ? 'Continue'
                : mode === 'register'
                ? 'Create Workspace Account'
                : mode === 'forgot-password'
                ? 'Send Reset Instructions'
                : 'Update Password'}
            </button>

            {mode === 'forgot-password' && (
              <div className="auth-footer-links">
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() => switchMode('reset-password')}
                >
                  Already have a reset token?
                </button>
              </div>
            )}

            {mode === 'reset-password' && (
              <div className="auth-footer-links">
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() => switchMode('forgot-password')}
                >
                  Request a new reset link
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
