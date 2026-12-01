const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{7,18}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function validateEmail(value: unknown): string | null {
  if (typeof value !== 'string') return 'Please enter a valid email address.';
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160 || !EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  return null;
}

export function validateFullName(value: unknown): string | null {
  if (typeof value !== 'string') return 'Full name is required.';
  const trimmed = value.trim();
  if (trimmed.length < 2) return 'Full name must be at least 2 characters.';
  if (trimmed.length > 120) return 'Full name must be 120 characters or fewer.';
  return null;
}

export function validateOptionalPhone(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return 'Invalid phone number format.';
  const trimmed = value.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (!PHONE_REGEX.test(trimmed) || digits.length < 10 || digits.length > 15) {
    return 'Enter a valid 10 to 15 digit phone number (e.g. +91 98765 43210).';
  }
  return null;
}

export function validateIsoDateRange(checkIn: unknown, checkOut: unknown): string | null {
  if (typeof checkIn !== 'string' || typeof checkOut !== 'string') {
    return 'Check-in and check-out dates are required.';
  }
  if (!ISO_DATE_REGEX.test(checkIn) || !ISO_DATE_REGEX.test(checkOut)) {
    return 'Dates must use YYYY-MM-DD format.';
  }
  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Invalid check-in or check-out date.';
  }
  if (end <= start) {
    return 'Check-out date must be after check-in date.';
  }
  return null;
}
