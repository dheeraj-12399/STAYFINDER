import { getAuthToken } from './api';

let initialized = false;
const recentFingerprints = new Map<string, number>();

const BENIGN_NOISE_PATTERNS = [
  /websocket closed without opened/i,
  /failed to connect to websocket/i,
  /resizeobserver loop/i,
];

export function isBenignClientNoise(message: string): boolean {
  const trimmed = (message || '').trim();
  return BENIGN_NOISE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function reportClientError(params: {
  errorType: string;
  message: string;
  route?: string;
  metadata?: Record<string, unknown>;
}): void {
  if (typeof window === 'undefined') return;
  const route = params.route || window.location.pathname || '/';
  const cleanMessage = (params.message || 'Client error').slice(0, 350);
  if (isBenignClientNoise(cleanMessage)) {
    return;
  }
  const fingerprint = `${params.errorType}:${route}:${cleanMessage}`;
  const now = Date.now();
  const lastSent = recentFingerprints.get(fingerprint);
  if (lastSent && now - lastSent < 10_000) {
    return;
  }
  recentFingerprints.set(fingerprint, now);

  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'StayFinder',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  void fetch('/api/errors/client', {
    method: 'POST',
    credentials: 'include',
    headers,
    keepalive: true,
    body: JSON.stringify({
      route,
      errorType: params.errorType.slice(0, 64),
      message: cleanMessage,
      metadata: params.metadata || {},
    }),
  }).catch(() => {});
}

export function initGlobalErrorMonitoring(): () => void {
  if (initialized || typeof window === 'undefined') {
    return () => {};
  }
  initialized = true;

  const onError = (event: ErrorEvent) => {
    const msg = event.message || 'Uncaught window error';
    if (isBenignClientNoise(msg)) {
      return;
    }
    reportClientError({
      errorType: 'WINDOW_ERROR',
      message: msg,
      metadata: {
        filename: event.filename ? event.filename.split('/').slice(-2).join('/') : undefined,
        lineno: event.lineno,
        colno: event.colno,
      },
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    if (isBenignClientNoise(message)) {
      event.preventDefault();
      return;
    }
    reportClientError({
      errorType: 'UNHANDLED_REJECTION',
      message,
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    initialized = false;
  };
}
