import type { PasswordValidationStatus } from 'firebase/auth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{7,18}$/;

export function validateEmailInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Email address is required.';
  if (trimmed.length > 160 || !EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function validateFullNameInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Full name is required.';
  if (trimmed.length < 2) return 'Full name must be at least 2 characters.';
  if (trimmed.length > 120) return 'Full name must be 120 characters or fewer.';
  return null;
}

export function validateOptionalPhoneInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (!PHONE_REGEX.test(trimmed) || digits.length < 10 || digits.length > 15) {
    return 'Enter a valid 10 to 15 digit phone number (e.g. +91 98765 43210).';
  }
  return null;
}

export function validateStrongPasswordInput(value: string): string | null {
  if (!value) return 'Password is required.';
  if (value.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(value)) return 'Include at least one uppercase letter.';
  if (!/[a-z]/.test(value)) return 'Include at least one lowercase letter.';
  if (!/[0-9]/.test(value)) return 'Include at least one number.';
  return null;
}

export function validateLoginPasswordInput(value: string): string | null {
  if (!value) return 'Password is required.';
  if (value.length < 6) return 'Password must be at least 6 characters.';
  return null;
}

export function getPasswordStrengthChecks(value: string) {
  return [
    { label: '8+ characters', met: value.length >= 8 },
    { label: 'Uppercase letter', met: /[A-Z]/.test(value) },
    { label: 'Lowercase letter', met: /[a-z]/.test(value) },
    { label: 'Number', met: /[0-9]/.test(value) },
  ];
}

export function evaluateFirebasePasswordPolicy(
  password: string,
  status: PasswordValidationStatus
): string | null {
  if (!password) return 'Password is required.';
  if (status.isValid) return null;

  const opts = status.passwordPolicy?.customStrengthOptions;
  if (status.meetsMinPasswordLength === false) {
    const minLen = opts?.minPasswordLength ?? 6;
    return `Password must be at least ${minLen} characters long.`;
  }
  if (status.meetsMaxPasswordLength === false) {
    const maxLen = opts?.maxPasswordLength ?? 4096;
    return `Password must be ${maxLen} characters or fewer.`;
  }
  if (status.containsUppercaseLetter === false) {
    return 'Include at least one uppercase letter.';
  }
  if (status.containsLowercaseLetter === false) {
    return 'Include at least one lowercase letter.';
  }
  if (status.containsNumericCharacter === false) {
    return 'Include at least one number.';
  }
  if (status.containsNonAlphanumericCharacter === false) {
    return 'Include at least one special character.';
  }
  return 'Password does not meet the configured Firebase security policy.';
}

export function getFirebasePolicyChecks(
  password: string,
  status: PasswordValidationStatus | null
): Array<{ label: string; met: boolean }> {
  const opts = status?.passwordPolicy?.customStrengthOptions;
  const minLen = opts?.minPasswordLength ?? 6;
  const checks: Array<{ label: string; met: boolean }> = [
    {
      label: `${minLen}+ characters`,
      met:
        status && status.meetsMinPasswordLength !== undefined
          ? status.meetsMinPasswordLength
          : password.length >= minLen,
    },
  ];

  if (opts?.containsUppercaseLetter) {
    checks.push({
      label: 'Uppercase letter',
      met:
        status?.containsUppercaseLetter !== undefined
          ? status.containsUppercaseLetter
          : /[A-Z]/.test(password),
    });
  }
  if (opts?.containsLowercaseLetter) {
    checks.push({
      label: 'Lowercase letter',
      met:
        status?.containsLowercaseLetter !== undefined
          ? status.containsLowercaseLetter
          : /[a-z]/.test(password),
    });
  }
  if (opts?.containsNumericCharacter) {
    checks.push({
      label: 'Number',
      met:
        status?.containsNumericCharacter !== undefined
          ? status.containsNumericCharacter
          : /[0-9]/.test(password),
    });
  }
  if (opts?.containsNonAlphanumericCharacter) {
    checks.push({
      label: 'Special character',
      met:
        status?.containsNonAlphanumericCharacter !== undefined
          ? status.containsNonAlphanumericCharacter
          : /[^A-Za-z0-9]/.test(password),
    });
  }

  return checks;
}
