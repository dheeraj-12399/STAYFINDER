import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';

process.env.STAYFINDER_NO_LISTEN = '1';

import { requireAdmin, requireStepUpAuth } from '../server/middleware/auth.ts';
import { computeDeltaPercent, resolveAnalyticsWindow } from '../server/services/adminAnalytics.ts';
import { validateCoverUrlInput } from '../server/services/ownerPortal.ts';
import { sanitizeCsvCell } from '../server/services/securityCenter.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown = null;

  const res = {
    setHeader(key: string, value: string) {
      headers[key] = String(value);
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(body: unknown) {
      jsonBody = body;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getBody: () => jsonBody as Record<string, unknown>,
  };
}

test('sanitizeCsvCell neutralizes spreadsheet formula injection payloads', () => {
  assert.equal(sanitizeCsvCell('=cmd|"/C calc"!A0'), `"'=cmd|""/C calc""!A0"`);
  assert.equal(sanitizeCsvCell('+1+1'), `"'+1+1"`);
  assert.equal(sanitizeCsvCell('-2*3'), `"'-2*3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('\t=1+1'), `"'\t=1+1"`);
  assert.equal(sanitizeCsvCell('\r=1+1'), `"'\r=1+1"`);
  assert.equal(sanitizeCsvCell('Rushikonda "Bay" Villa'), `"Rushikonda ""Bay"" Villa"`);
  assert.equal(sanitizeCsvCell(null), `""`);
});

test('validateCoverUrlInput enforces SSRF, scheme, credential, and local path guards', () => {
  assert.equal(validateCoverUrlInput(undefined), undefined);
  assert.equal(validateCoverUrlInput(''), null);
  assert.equal(
    validateCoverUrlInput('/src/assets/stayfinder-beach.jpg'),
    '/src/assets/stayfinder-beach.jpg'
  );
  assert.equal(
    validateCoverUrlInput('https://demo.supabase.co/storage/v1/object/public/stayfinder-images/a.webp'),
    'https://demo.supabase.co/storage/v1/object/public/stayfinder-images/a.webp'
  );

  // Protocol-relative & injection paths
  assert.throws(() => validateCoverUrlInput('//evil.example/img.png'), {
    name: 'MarketplaceError',
  });
  // Insecure HTTP scheme
  assert.throws(() => validateCoverUrlInput('http://images.unsplash.com/photo.jpg'), {
    name: 'MarketplaceError',
  });
  // Embedded credentials
  assert.throws(() => validateCoverUrlInput('https://user:pass@images.unsplash.com/a.jpg'), {
    name: 'MarketplaceError',
  });
  // Loopback / RFC1918 / AWS/GCP metadata SSRF vectors
  for (const unsafeUrl of [
    'https://127.0.0.1/secret.png',
    'https://localhost/admin.png',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.12/internal.png',
    'https://192.168.1.10/router.png',
    'https://172.16.5.20/cluster.png',
    'https://metadata.google.internal/computeMetadata/v1/',
  ]) {
    assert.throws(() => validateCoverUrlInput(unsafeUrl), {
      name: 'MarketplaceError',
    });
  }
});

test('resolveAnalyticsWindow and computeDeltaPercent calculate deterministic windows and deltas', () => {
  const fixedNow = new Date('2026-06-15T10:00:00.000Z');
  const win7d = resolveAnalyticsWindow(
    { preset: '7d', neighborhood: 'Rushikonda', bookingMode: 'instant' },
    fixedNow
  );
  assert.equal(win7d.dateFromLabel, '2026-06-09');
  assert.equal(win7d.dateToLabel, '2026-06-15');
  assert.equal(win7d.daysSpan, 7);
  assert.equal(win7d.neighborhood, 'Rushikonda');
  assert.equal(win7d.bookingMode, 'instant');

  // Custom range with reversed dates auto-normalizes start <= end
  const winCustom = resolveAnalyticsWindow(
    { preset: 'custom', dateFrom: '2026-06-20', dateTo: '2026-06-10', compare: false },
    fixedNow
  );
  assert.equal(winCustom.dateFromLabel, '2026-06-10');
  assert.equal(winCustom.dateToLabel, '2026-06-20');
  assert.equal(winCustom.compare, false);

  assert.equal(computeDeltaPercent(150, 100), 50);
  assert.equal(computeDeltaPercent(75, 100), -25);
  assert.equal(computeDeltaPercent(50, 0), 100);
  assert.equal(computeDeltaPercent(0, 0), 0);
});

test('requireStepUpAuth enforces fresh Firebase auth_time window', async () => {
  const nowSec = Math.floor(Date.now() / 1000);

  // Missing claims -> 401 UNAUTHENTICATED
  const unauthMock = createMockRes();
  let nextCalled = false;
  await requireStepUpAuth(
    { requestId: 'req-step-1' } as unknown as Request,
    unauthMock.res,
    (() => {
      nextCalled = true;
    }) as NextFunction
  );
  assert.equal(nextCalled, false);
  assert.equal(unauthMock.getStatus(), 401);
  assert.equal(unauthMock.getBody().code, 'UNAUTHENTICATED');

  // Stale auth_time (2 hours old) -> 403 STEP_UP_REAUTH_REQUIRED
  const staleMock = createMockRes();
  nextCalled = false;
  await requireStepUpAuth(
    {
      requestId: 'req-step-2',
      firebaseClaims: { auth_time: nowSec - 7200 },
    } as unknown as Request,
    staleMock.res,
    (() => {
      nextCalled = true;
    }) as NextFunction
  );
  assert.equal(nextCalled, false);
  assert.equal(staleMock.getStatus(), 403);
  assert.equal(staleMock.getBody().code, 'STEP_UP_REAUTH_REQUIRED');

  // Fresh auth_time (60 seconds old) -> next()
  const freshMock = createMockRes();
  nextCalled = false;
  await requireStepUpAuth(
    {
      requestId: 'req-step-3',
      firebaseClaims: { auth_time: nowSec - 60 },
    } as unknown as Request,
    freshMock.res,
    (() => {
      nextCalled = true;
    }) as NextFunction
  );
  assert.equal(nextCalled, true);
});

test('requireAdmin blocks unauthenticated requests cleanly with 401 JSON', async () => {
  const mockRes = createMockRes();
  let nextCalled = false;
  await requireAdmin(
    {
      requestId: 'req-adm-unauth',
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request,
    mockRes.res,
    (() => {
      nextCalled = true;
    }) as NextFunction
  );
  assert.equal(nextCalled, false);
  assert.equal(mockRes.getStatus(), 401);
  assert.equal(mockRes.getBody().code, 'UNAUTHENTICATED');
});

test('live Express HTTP server enforces security headers, CORS, 415 Content-Type, 401 Admin Auth, and 404 JSON', async (t) => {
  process.env.STAYFINDER_NO_LISTEN = '1';
  const { createApp } = await import('../server.ts');
  const app = await createApp({ skipVite: true });
  let server: http.Server | null = null;
  let baseUrl = '';

  await t.test('boot ephemeral HTTP server', async () => {
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    server.keepAliveTimeout = 10;
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  t.after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  });

  await t.test('GET /api/health returns correlation and hardening headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.ok([200, 503].includes(res.status));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('x-request-id'));
  });

  await t.test('blocks untrusted CORS origin with 403 CORS_FORBIDDEN', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://malicious-attacker.example' },
    });
    assert.equal(res.status, 403);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.code, 'CORS_FORBIDDEN');
  });

  await t.test('allows configured Render origin via CORS', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://stayfinder-1rsh.onrender.com' },
    });
    assert.ok([200, 503].includes(res.status));
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://stayfinder-1rsh.onrender.com');
  });

  await t.test('rejects non-JSON mutating request with 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const res = await fetch(`${baseUrl}/api/analytics/events`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'StayFinder',
        'Content-Type': 'text/plain',
      },
      body: 'plain text payload',
    });
    assert.equal(res.status, 415);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.code, 'UNSUPPORTED_MEDIA_TYPE');
  });

  await t.test('rejects unauthenticated requests to Admin Analytics, Reports, SOC, and MFA routes', async () => {
    for (const route of [
      '/api/admin/me',
      '/api/admin/mfa/status',
      '/api/admin/analytics/executive',
      '/api/admin/analytics/revenue',
      '/api/admin/analytics/fraud',
      '/api/admin/reports',
      '/api/admin/soc/overview',
      '/api/admin/soc/events',
      '/api/admin/system/health',
    ]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated GET ${route}`);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.code, 'UNAUTHENTICATED');
    }
  });

  await t.test('returns JSON 404 API_NOT_FOUND for unknown API paths', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent-admin-route-xyz`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.code, 'API_NOT_FOUND');
    assert.ok(body.requestId);
  });
});
