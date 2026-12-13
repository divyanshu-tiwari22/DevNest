export type AuthMode = 'login' | 'register' | 'forgot-password' | 'reset-password';

export type AuthFieldName =
  | 'email'
  | 'name'
  | 'github_username'
  | 'username'
  | 'password'
  | 'confirmPassword'
  | 'resetToken';

export interface AuthFormValues {
  email: string;
  username: string;
  name: string;
  github_username: string;
  password: string;
  confirmPassword: string;
  resetToken: string;
}

export interface PasswordCriterion {
  id: string;
  label: string;
  met: boolean;
}

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const USERNAME_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|[._-](?=[a-zA-Z0-9])){2,29}$/;

const GITHUB_HANDLE_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

const FULL_NAME_REGEX = /^[\p{L}][\p{L}\s'.-]{1,79}$/u;

export function getPasswordCriteria(password: string): PasswordCriterion[] {
  return [
    {
      id: 'length',
      label: '8-72 characters',
      met: password.length >= 8 && password.length <= 72,
    },
    {
      id: 'uppercase',
      label: 'Uppercase letter',
      met: /[A-Z]/.test(password),
    },
    {
      id: 'lowercase',
      label: 'Lowercase letter',
      met: /[a-z]/.test(password),
    },
    {
      id: 'number',
      label: 'Number',
      met: /[0-9]/.test(password),
    },
    {
      id: 'special',
      label: 'Special character',
      met: /[^A-Za-z0-9\s]/.test(password),
    },
    {
      id: 'nospaces',
      label: 'No spaces',
      met: password.length > 0 && !/\s/.test(password),
    },
  ];
}

export function validateLoginField(
  field: 'username' | 'password',
  values: AuthFormValues
): string {
  if (field === 'username') {
    const raw = values.username.trim();
    if (!raw) {
      return 'Username or email is required.';
    }
    if (/\s/.test(raw)) {
      return 'Username or email must not contain spaces.';
    }
    if (raw.includes('@')) {
      if (raw.length > 254 || !EMAIL_REGEX.test(raw)) {
        return 'Enter a valid email address (e.g. developer@example.com).';
      }
      return '';
    }
    if (raw.length < 3 || raw.length > 30) {
      return 'Username must be between 3 and 30 characters.';
    }
    if (!USERNAME_REGEX.test(raw)) {
      return 'Username may only use letters, numbers, ".", "_", or "-" without leading/trailing punctuation.';
    }
    return '';
  }

  const pwd = values.password;
  if (!pwd) {
    return 'Password is required.';
  }
  if (pwd.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (pwd.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  return '';
}

export function validateRegisterField(
  field: AuthFieldName,
  values: AuthFormValues
): string {
  switch (field) {
    case 'email': {
      const email = values.email.trim();
      if (!email) {
        return 'Email address is required.';
      }
      if (email.length > 254 || !EMAIL_REGEX.test(email)) {
        return 'Enter a valid email address (e.g. developer@example.com).';
      }
      return '';
    }

    case 'name': {
      const name = values.name.trim();
      if (!name) {
        return 'Full name is required.';
      }
      if (name.length < 2 || name.length > 80) {
        return 'Full name must be between 2 and 80 characters.';
      }
      if (!FULL_NAME_REGEX.test(name)) {
        return 'Full name may only contain letters, spaces, periods, hyphens, and apostrophes.';
      }
      return '';
    }

    case 'github_username': {
      const gh = values.github_username.trim();
      if (!gh) {
        return '';
      }
      if (gh.length > 39 || !GITHUB_HANDLE_REGEX.test(gh)) {
        return 'GitHub handle may only use 1-39 alphanumeric characters or single hyphens.';
      }
      return '';
    }

    case 'username': {
      const username = values.username.trim();
      if (!username) {
        return 'Workspace username is required.';
      }
      if (/\s/.test(username)) {
        return 'Username cannot contain spaces.';
      }
      if (username.length < 3 || username.length > 30) {
        return 'Username must be between 3 and 30 characters.';
      }
      if (!USERNAME_REGEX.test(username)) {
        return 'Use letters, numbers, single ".", "_", or "-" and start/end with a letter or number.';
      }
      return '';
    }

    case 'password': {
      const pwd = values.password;
      if (!pwd) {
        return 'Password is required.';
      }
      if (/\s/.test(pwd)) {
        return 'Password must not contain spaces.';
      }
      if (pwd.length < 8) {
        return 'Password must be at least 8 characters long.';
      }
      if (pwd.length > 72) {
        return 'Password must not exceed 72 characters.';
      }
      if (!/[A-Z]/.test(pwd)) {
        return 'Include at least one uppercase letter (A-Z).';
      }
      if (!/[a-z]/.test(pwd)) {
        return 'Include at least one lowercase letter (a-z).';
      }
      if (!/[0-9]/.test(pwd)) {
        return 'Include at least one numeric digit (0-9).';
      }
      if (!/[^A-Za-z0-9\s]/.test(pwd)) {
        return 'Include at least one special character (e.g. !@#$%^&*).';
      }
      return '';
    }

    case 'confirmPassword': {
      const confirm = values.confirmPassword;
      if (!confirm) {
        return 'Please re-enter your password.';
      }
      if (confirm !== values.password) {
        return 'Passwords do not match.';
      }
      return '';
    }

    default:
      return '';
  }
}

export function validateForgotPasswordField(values: AuthFormValues): string {
  const email = values.email.trim();
  if (!email) {
    return 'Email address is required.';
  }
  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return 'Enter a valid email address (e.g. developer@example.com).';
  }
  return '';
}

export function validateResetPasswordField(
  field: 'resetToken' | 'password' | 'confirmPassword',
  values: AuthFormValues
): string {
  if (field === 'resetToken') {
    const token = values.resetToken.trim();
    if (!token) {
      return 'Reset token is required.';
    }
    if (/\s/.test(token)) {
      return 'Reset token must not contain spaces.';
    }
    if (token.length < 32 || token.length > 256) {
      return 'Enter the full reset token from your reset link.';
    }
    return '';
  }
  return validateRegisterField(field, values);
}

export function validateAuthForm(
  mode: AuthMode,
  values: AuthFormValues
): Partial<Record<AuthFieldName, string>> {
  const errors: Partial<Record<AuthFieldName, string>> = {};
  if (mode === 'login') {
    const uErr = validateLoginField('username', values);
    const pErr = validateLoginField('password', values);
    if (uErr) errors.username = uErr;
    if (pErr) errors.password = pErr;
    return errors;
  }

  if (mode === 'forgot-password') {
    const eErr = validateForgotPasswordField(values);
    if (eErr) errors.email = eErr;
    return errors;
  }

  if (mode === 'reset-password') {
    const tErr = validateResetPasswordField('resetToken', values);
    const pErr = validateResetPasswordField('password', values);
    const cErr = validateResetPasswordField('confirmPassword', values);
    if (tErr) errors.resetToken = tErr;
    if (pErr) errors.password = pErr;
    if (cErr) errors.confirmPassword = cErr;
    return errors;
  }

  const fields: AuthFieldName[] = [
    'email',
    'name',
    'github_username',
    'username',
    'password',
    'confirmPassword',
  ];
  for (const field of fields) {
    const err = validateRegisterField(field, values);
    if (err) errors[field] = err;
  }
  return errors;
}
