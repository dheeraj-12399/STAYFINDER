const TRUSTED_PRODUCTION_HOSTS = new Set(['stayfinder-1rsh.onrender.com']);

export function isTrustedOrigin(
  origin: string,
  expectedHost: string | undefined,
  extraAllowedCsv: string = process.env.ALLOWED_ORIGINS || ''
): boolean {
  try {
    const parsed = new URL(origin);
    if (expectedHost && parsed.host === expectedHost) {
      return true;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return true;
    }
    if (parsed.protocol === 'https:' && hostname.endsWith('.run.app')) {
      return true;
    }
    if (parsed.protocol === 'https:' && TRUSTED_PRODUCTION_HOSTS.has(hostname)) {
      return true;
    }
    const extraAllowed = extraAllowedCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraAllowed.some((allowed) => origin === allowed || parsed.host === allowed)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
