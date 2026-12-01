import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { formatApiError, redactSensitiveData, redactText } from '../server/utils/redaction';
import {
  isValidUuid,
  validateEmail,
  validateFullName,
  validateIsoDateRange,
  validateOptionalPhone,
} from '../server/utils/validation';
import {
  createRateLimiter,
  extractClientIp,
  requireVerifiedEmail,
} from '../server/middleware/auth';
import type { PasswordValidationStatus } from 'firebase/auth';
import {
  evaluateFirebasePasswordPolicy,
  getFirebasePolicyChecks,
  getPasswordStrengthChecks,
  validateEmailInput,
  validateOptionalPhoneInput,
  validateStrongPasswordInput,
} from '../src/lib/validation';
import { isBenignClientNoise } from '../src/lib/monitoring';
import { isTrustedOrigin } from '../server/utils/origins';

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

test('redaction masks bearer tokens, secrets, and DB URLs', () => {
  const raw =
    'Failed Bearer eyJhbGciOiJIUzI1NiJ9.secretPart.sig postgres://user:pass123@db.example.com:5432/app?key=AIzaSySecret12345';
  const cleaned = redactText(raw);
  assert.equal(cleaned.includes('secretPart'), false);
  assert.equal(cleaned.includes('pass123'), false);
  assert.equal(cleaned.includes('AIzaSySecret12345'), false);

  const redactedObj = redactSensitiveData({
    token: 'abc',
    password: 'my-password',
    nested: { authorization: 'Bearer topsecret', safeField: 'StayFinder' },
  }) as Record<string, unknown>;
  assert.equal(redactedObj.token, '[REDACTED]');
  assert.equal(redactedObj.password, '[REDACTED]');
  assert.equal((redactedObj.nested as Record<string, unknown>).authorization, '[REDACTED]');
  assert.equal((redactedObj.nested as Record<string, unknown>).safeField, 'StayFinder');

  const formatted = formatApiError({
    requestId: 'req-123',
    error: 'Validation failed',
    code: 'VALIDATION_ERROR',
    fieldErrors: { email: 'Invalid email' },
  });
  assert.equal(formatted.requestId, 'req-123');
  assert.equal(formatted.code, 'VALIDATION_ERROR');
  assert.deepEqual(formatted.fieldErrors, { email: 'Invalid email' });
});

test('server validation helpers validate UUIDs, names, emails, phones, and ISO date ranges', () => {
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);

  assert.equal(validateEmail('guest@stayfinder.in'), null);
  assert.notEqual(validateEmail('bad-email'), null);

  assert.equal(validateFullName('Aarav Rao'), null);
  assert.notEqual(validateFullName('A'), null);

  assert.equal(validateOptionalPhone('+91 98480 12345'), null);
  assert.equal(validateOptionalPhone(''), null);
  assert.notEqual(validateOptionalPhone('12'), null);

  assert.equal(validateIsoDateRange('2026-12-10', '2026-12-12'), null);
  assert.notEqual(validateIsoDateRange('2026-12-12', '2026-12-10'), null);
});

test('client password strength and form validation enforce requirements', () => {
  assert.equal(validateEmailInput('owner@vizag.in'), null);
  assert.notEqual(validateEmailInput('invalid'), null);
  assert.equal(validateOptionalPhoneInput('+91 9876543210'), null);
  assert.notEqual(validateOptionalPhoneInput('123'), null);

  assert.notEqual(validateStrongPasswordInput('weakpass'), null);
  assert.equal(validateStrongPasswordInput('VizagStay2026'), null);

  const checks = getPasswordStrengthChecks('VizagStay2026');
  assert.equal(checks.length, 4);
  assert.equal(checks.every((c) => c.met), true);
});

test('rate limiter enforces limit with Retry-After and X-RateLimit headers', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    keyPrefix: 'unit-test-limiter',
  });

  const makeReq = (ip: string): Request =>
    ({
      ip,
      requestId: 'req-rate-test',
      socket: { remoteAddress: ip },
      headers: {},
    }) as unknown as Request;

  let nextCount = 0;
  const next: NextFunction = () => {
    nextCount += 1;
  };

  const mock1 = createMockRes();
  limiter(makeReq('198.51.100.10'), mock1.res, next);
  assert.equal(nextCount, 1);
  assert.equal(mock1.getHeaders()['X-RateLimit-Limit'], '2');
  assert.equal(mock1.getHeaders()['X-RateLimit-Remaining'], '1');

  const mock2 = createMockRes();
  limiter(makeReq('198.51.100.10'), mock2.res, next);
  assert.equal(nextCount, 2);
  assert.equal(mock2.getHeaders()['X-RateLimit-Remaining'], '0');

  const mock3 = createMockRes();
  limiter(makeReq('198.51.100.10'), mock3.res, next);
  assert.equal(nextCount, 2);
  assert.equal(mock3.getStatus(), 429);
  assert.ok(Number(mock3.getHeaders()['Retry-After']) >= 1);
  assert.equal(mock3.getBody().code, 'RATE_LIMITED');
  assert.equal(mock3.getBody().requestId, 'req-rate-test');
});

test('extractClientIp ignores spoofed x-forwarded-for headers and requireVerifiedEmail gates unverified users', () => {
  const req = {
    ip: '203.0.113.5',
    headers: { 'x-forwarded-for': '1.2.3.4' },
    socket: { remoteAddress: '203.0.113.5' },
  } as unknown as Request;
  assert.equal(extractClientIp(req), '203.0.113.5');

  const unverifiedMock = createMockRes();
  let passed = false;
  requireVerifiedEmail(
    {
      requestId: 'req-verify',
      authUser: { email_verified: false },
      firebaseClaims: { email_verified: false },
    } as unknown as Request,
    unverifiedMock.res,
    () => {
      passed = true;
    }
  );
  assert.equal(passed, false);
  assert.equal(unverifiedMock.getStatus(), 403);
  assert.equal(unverifiedMock.getBody().code, 'EMAIL_VERIFICATION_REQUIRED');

  const verifiedMock = createMockRes();
  requireVerifiedEmail(
    {
      requestId: 'req-verify-ok',
      authUser: { email_verified: true },
      firebaseClaims: { email_verified: true },
    } as unknown as Request,
    verifiedMock.res,
    () => {
      passed = true;
    }
  );
  assert.equal(passed, true);
});

test('isBenignClientNoise suppresses disabled-HMR WebSocket noise but keeps real errors', () => {
  assert.equal(isBenignClientNoise('WebSocket closed without opened.'), true);
  assert.equal(isBenignClientNoise('Failed to connect to WebSocket'), true);
  assert.equal(isBenignClientNoise('TypeError: Cannot read properties of undefined'), false);
});

test('evaluateFirebasePasswordPolicy and getFirebasePolicyChecks follow Firebase PasswordValidationStatus', () => {
  const min6Status: PasswordValidationStatus = {
    isValid: false,
    meetsMinPasswordLength: false,
    meetsMaxPasswordLength: true,
    passwordPolicy: {
      customStrengthOptions: {
        minPasswordLength: 6,
        maxPasswordLength: 4096,
      },
      enforcementState: 'ENFORCE',
      allowedNonAlphanumericCharacters: '',
      forceUpgradeOnSignin: false,
      schemaVersion: 1,
    } as unknown as PasswordValidationStatus['passwordPolicy'],
  };

  assert.equal(
    evaluateFirebasePasswordPolicy('123', min6Status),
    'Password must be at least 6 characters long.'
  );
  assert.equal(getFirebasePolicyChecks('123456', { ...min6Status, isValid: true, meetsMinPasswordLength: true })[0]?.label, '6+ characters');

  const strictStatus: PasswordValidationStatus = {
    isValid: false,
    meetsMinPasswordLength: true,
    meetsMaxPasswordLength: true,
    containsUppercaseLetter: true,
    containsLowercaseLetter: true,
    containsNumericCharacter: false,
    containsNonAlphanumericCharacter: false,
    passwordPolicy: {
      customStrengthOptions: {
        minPasswordLength: 10,
        maxPasswordLength: 64,
        containsUppercaseLetter: true,
        containsLowercaseLetter: true,
        containsNumericCharacter: true,
        containsNonAlphanumericCharacter: true,
      },
      enforcementState: 'ENFORCE',
      allowedNonAlphanumericCharacters: '!@#$',
      forceUpgradeOnSignin: false,
      schemaVersion: 1,
    } as unknown as PasswordValidationStatus['passwordPolicy'],
  };

  assert.equal(evaluateFirebasePasswordPolicy('Abcdefghij', strictStatus), 'Include at least one number.');
  const strictChecks = getFirebasePolicyChecks('Abcdefghij', strictStatus);
  assert.equal(strictChecks.length, 5);
  assert.equal(strictChecks.find((c) => c.label === 'Number')?.met, false);
  assert.equal(evaluateFirebasePasswordPolicy('Abcdefgh1!', { ...strictStatus, isValid: true }), null);
});

test('isTrustedOrigin supports stayfinder-1rsh.onrender.com over HTTPS and blocks untrusted origins', () => {
  assert.equal(isTrustedOrigin('https://stayfinder-1rsh.onrender.com', 'localhost:3000'), true);
  assert.equal(isTrustedOrigin('http://stayfinder-1rsh.onrender.com', 'localhost:3000'), false);
  assert.equal(isTrustedOrigin('https://ais-dev-example.asia-southeast1.run.app', 'localhost:3000'), true);
  assert.equal(isTrustedOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isTrustedOrigin('https://evil.example', 'localhost:3000'), false);
});
