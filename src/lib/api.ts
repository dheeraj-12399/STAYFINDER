import { auth } from './firebase';

let memoryToken: string | null = null;
let interactiveAuthInFlight = false;
let unauthorizedHandler: ((code?: string) => void) | null = null;

export function setInteractiveAuthInFlight(active: boolean): void {
  interactiveAuthInFlight = active;
}

export function isInteractiveAuthInFlight(): boolean {
  return interactiveAuthInFlight;
}

export function setUnauthorizedHandler(handler: ((code?: string) => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  requestId?: string;
  fieldErrors?: Record<string, string>;
  constructor(
    message: string,
    status: number,
    code?: string,
    requestId?: string,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fieldErrors = fieldErrors;
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  let token = getAuthToken();
  if (auth.currentUser) {
    try {
      token = await auth.currentUser.getIdToken();
      memoryToken = token;
    } catch {
      // Fallback to in-memory token if Firebase token retrieval fails transiently
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'StayFinder',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((options?.headers as Record<string, string>) || {}),
  };

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15_000);
  if (options?.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  try {
    const res = await fetch(url, {
      credentials: 'include',
      ...options,
      signal: controller.signal,
      headers,
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requestId?: string;
      fieldErrors?: Record<string, string>;
    };
    if (!res.ok) {
      if (
        res.status === 401 &&
        token &&
        !url.startsWith('/api/auth/session') &&
        !url.startsWith('/api/auth/google') &&
        unauthorizedHandler
      ) {
        unauthorizedHandler(data.code);
      }
      if (res.status === 429) {
        const retryAfter = res.headers.get('Retry-After');
        const msg =
          data.error ||
          (retryAfter
            ? `Too many requests. Please wait ${retryAfter}s and try again.`
            : 'Too many requests. Please slow down and try again.');
        throw new ApiError(msg, res.status, data.code, data.requestId, data.fieldErrors);
      }
      throw new ApiError(
        data.error || `Request failed (${res.status})`,
        res.status,
        data.code,
        data.requestId,
        data.fieldErrors
      );
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check your connection and try again.', 408, 'TIMEOUT');
    }
    throw new ApiError(
      'Unable to reach StayFinder servers. Please check your connection and retry.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatShortDate(isoOrDate: string): string {
  if (!isoOrDate) return 'Select Date';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
