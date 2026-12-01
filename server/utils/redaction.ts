const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|cookie|service_role|serviceRole|apiKey|api_key|privateKey|private_key|database_url|connectionString)/i;

const SECRET_VALUE_PATTERNS: Array<[RegExp, string]> = [
  [/postgres(?:ql)?:\/\/[^\s"'`]+/gi, 'postgres://[REDACTED]'],
  [/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]'],
  [/sb_secret_[A-Za-z0-9_-]+/g, '[SUPABASE_SECRET_REDACTED]'],
  [/AIza[0-9A-Za-z_-]{20,}/g, '[API_KEY_REDACTED]'],
];

export function redactText(input: string, maxLength = 500): string {
  let out = input;
  for (const [pattern, replacement] of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  // Strip Node/TS stack file paths if accidentally embedded
  out = out.replace(/\s+at\s+[^\n]+(\([^\n]+\))?/g, ' [stack_omitted]');
  return out.trim().slice(0, maxLength);
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 30);
    for (const [k, v] of entries) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value).slice(0, 120);
}

export interface ApiErrorPayload {
  error: string;
  code: string;
  requestId?: string;
  fieldErrors?: Record<string, string>;
}

export function formatApiError(params: {
  error: string;
  code?: string;
  requestId?: string;
  fieldErrors?: Record<string, string>;
}): ApiErrorPayload {
  const payload: ApiErrorPayload = {
    error: redactText(params.error, 300),
    code: params.code || 'INTERNAL_ERROR',
  };
  if (params.requestId) {
    payload.requestId = params.requestId;
  }
  if (params.fieldErrors && Object.keys(params.fieldErrors).length > 0) {
    payload.fieldErrors = params.fieldErrors;
  }
  return payload;
}
