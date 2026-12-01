import { getPool, query } from '../db.ts';
import { redactSensitiveData, redactText } from '../utils/redaction.ts';

export async function captureServerError(params: {
  requestId?: string;
  route: string;
  method: string;
  statusCode: number;
  code?: string;
  message: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const safeMessage = redactText(params.message || 'Unhandled server error', 400);
  const safeRoute = redactText(params.route || '/', 180);
  const safeCode = (params.code || 'INTERNAL_ERROR').slice(0, 64);

  console.error(
    JSON.stringify({
      level: params.statusCode >= 500 ? 'error' : 'warn',
      source: 'server',
      requestId: params.requestId || null,
      method: params.method,
      route: safeRoute,
      statusCode: params.statusCode,
      code: safeCode,
      message: safeMessage,
      ts: new Date().toISOString(),
    })
  );

  if (!getPool()) return;

  try {
    await query(
      `INSERT INTO public.error_events (
         request_id, source, route, method, status_code, error_code, message, user_id, metadata
       )
       VALUES ($1, 'server', $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        params.requestId || null,
        safeRoute,
        (params.method || 'GET').slice(0, 16),
        params.statusCode,
        safeCode,
        safeMessage,
        params.userId || null,
        JSON.stringify(redactSensitiveData(params.metadata || {})),
      ]
    );
  } catch {
    // Non-blocking: monitoring failure must never crash request flow
  }
}

export async function captureClientError(params: {
  requestId?: string;
  route: string;
  errorType: string;
  message: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const safeMessage = redactText(params.message || 'Client runtime error', 400);
  if (
    /websocket closed without opened/i.test(safeMessage) ||
    /failed to connect to websocket/i.test(safeMessage)
  ) {
    return;
  }
  const safeRoute = redactText(params.route || '/', 180);
  const safeCode = redactText(params.errorType || 'CLIENT_ERROR', 64);

  console.warn(
    JSON.stringify({
      level: 'warn',
      source: 'client',
      requestId: params.requestId || null,
      route: safeRoute,
      code: safeCode,
      message: safeMessage,
      ts: new Date().toISOString(),
    })
  );

  if (!getPool()) return;

  try {
    await query(
      `INSERT INTO public.error_events (
         request_id, source, route, method, status_code, error_code, message, user_id, metadata
       )
       VALUES ($1, 'client', $2, 'CLIENT', 0, $3, $4, $5, $6::jsonb)`,
      [
        params.requestId || null,
        safeRoute,
        safeCode,
        safeMessage,
        params.userId || null,
        JSON.stringify(redactSensitiveData(params.metadata || {})),
      ]
    );
  } catch {
    // Non-blocking
  }
}
