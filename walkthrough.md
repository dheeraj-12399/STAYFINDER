# Security Summary

StayFinder enforces layered server-side, database, and UI security controls across customer bookings, owner operations, Firebase Authentication + TOTP 2FA, the 14-workspace Admin Analytics Command Center, and the Security Operations Center (SOC):

- **Authentication, Revocation & Role Enforcement**: Protected Express endpoints verify Firebase ID tokens (`firebase-admin` in `server/firebaseAdmin.ts`), hydrate authoritative `role`, `account_status`, and `admin_users` allowlist status from Supabase PostgreSQL `public.users`, block `suspended` or `deleted` accounts (`403 ACCOUNT_SUSPENDED` / `ACCOUNT_DELETED`), and reject any token issued before `public.users.tokens_revoked_before` (`401 TOKEN_REVOKED`) alongside Firebase `revokeRefreshTokens(uid)`.
- **Admin TOTP 2FA & Step-Up Reauthentication (`requireAdmin` / `requireStepUpAuth`)**: Administrators can enroll TOTP authenticators (`TotpMultiFactorGenerator`), sign in via Firebase MFA challenge resolvers (`AuthModal.tsx`), and enforce optional strict MFA (`enforceMfaStrict`, protected against Super Admin self-lockout). Destructive and sensitive administrative endpoints (`PATCH /api/admin/users/:id/status`, `POST /api/admin/users/:id/revoke-sessions`, `PATCH /api/admin/soc/events/:id`, `PATCH /api/admin/security-settings`, `POST /api/admin/system/prune-telemetry`, `GET /api/admin/analytics/export`, `POST /api/admin/bookings/:id/intervene`, `PATCH /api/admin/payments/:id/refund`, `PATCH /api/admin/settings`, and `/api/admin/team*`) verify a fresh Firebase `auth_time` within the configured `stepUpWindowMinutes` (`5–60`, default `15` min), returning `403 STEP_UP_REAUTH_REQUIRED` when stale.
- **Transactional Marketplace & Payment Integrity**:
  - Owner cover image URLs pass SSRF validation (`validateCoverUrlInput`) blocking non-HTTPS external schemes, embedded credentials, loopback/RFC1918 IPs, and cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`).
  - Unpaid booking hold spam is throttled server-side (`>= 5` active unpaid holds per customer blocked).
  - Checkout requests transmit per-attempt `Idempotency-Key` headers backed by partial unique DB indexes (`idx_payments_idempotency_unique`, `idx_payments_one_successful_per_booking`) and strict refund eligibility/underflow guards.
  - Messaging inputs enforce strict character bounds (`<= 2000` chars).
- **HTTP Hardening, Rate Limiting & CSV Injection Safety**: Strict CORS origin allowlist (`403 CORS_FORBIDDEN`), CSRF guard on mutating requests, `415 UNSUPPORTED_MEDIA_TYPE` for non-JSON API mutations, production CSP (`frame-ancestors 'self'`, `form-action 'self'`, reCAPTCHA support), progressive strike-based sliding-window rate limiters recording high-signal `security_events`, formula-safe CSV exports (`sanitizeCsvCell`), and SHA-256 hash-chained `public.admin_audit_logs`.
- **Database Row Level Security (RLS) & Bounded Telemetry Retention**: Additive SQL migration (`supabase/migrations/20261201_admin_analytics_soc_security.sql`) + startup `ensureSecurityAndAnalyticsSchema()` create non-destructive tables/indexes with strict service-role RLS boundaries and Super Admin bounded telemetry pruning (`180d` analytics, `90d` errors, `365d` low/medium resolved SOC events).

## PoC Verification

- **Static Typecheck (`npm run lint` -> `tsc --noEmit`)**: Passed (`exit code 0`, 0 errors across frontend, Express server, and shared modules).
- **Production Bundle & Secret Leakage Check (`vite build` + `dist/` inspection)**: Production client build succeeded cleanly; scanning `dist/` and `src/` confirmed zero server-only credentials (`SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `FIREBASE_SERVICE_ACCOUNT_JSON`, or hardcoded `AIzaSy...` / `sk_live_...` secrets) leaked into client output, and zero `dangerouslySetInnerHTML`, `eval(`, or `new Function` sinks exist in `src/` or `server/`.
- **Automated Unit & Live Express HTTP Suite (`npm test` -> `STAYFINDER_NO_LISTEN=1 tsx --test tests/*.test.ts`)**: Passed `14` test cases / `21` assertions (`0` failures, `3.84s`):
  - Spreadsheet CSV formula injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`, quotes).
  - SSRF URL validation blocking `http://`, protocol-relative URLs, embedded credentials, `localhost`, `127.0.0.1`, RFC1918 CIDRs, and `169.254.169.254`.
  - Deterministic analytics date windowing and delta calculation (`resolveAnalyticsWindow`, `computeDeltaPercent`).
  - Middleware enforcement (`requireStepUpAuth`, `requireAdmin`, `requireVerifiedEmail`, progressive `createRateLimiter` headers, non-spoofable `extractClientIp`, redaction masks, password policy checks).
  - Ephemeral live HTTP Express app checks: security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `X-Request-Id`), CORS rejection (`403 CORS_FORBIDDEN`) & Render origin allowance (`https://stayfinder-1rsh.onrender.com`), `415 UNSUPPORTED_MEDIA_TYPE` on `text/plain` `POST`, `401 UNAUTHENTICATED` across all `/api/admin/analytics/*`, `/api/admin/reports`, `/api/admin/soc/*`, and `/api/admin/mfa/status` routes, and JSON `404 API_NOT_FOUND`.

## Honest Phase S Compliance Matrix

| Control Area | Status | Notes |
| --- | --- | --- |
| Code Security Hardening (SSRF, Hold Cap, Payment Idempotency, Refunds, Session Cutoff, Message Bounds, CSV Formula Safety) | **PASS** | Implemented in server services and verified via `tsc --noEmit` and unit tests. |
| Express HTTP Security (CSP, CORS, CSRF header check, `415`, Rate Limits, `401`/`403` Auth Gates) | **PASS** | Verified against live ephemeral Express instance in `tests/admin-analytics-and-soc.test.ts`. |
| Admin Analytics 14 Workspaces + Saved Reports + Print/CSV + Privacy Retention Disclosure | **PASS** | Implemented end-to-end across SQL queries, API routes, frontend dashboards, and Privacy Policy UI. |
| Client Secret Exposure & Dangerous Sinks Scan | **PASS** | Verified via `dist/` grep and `src/` + `server/` sink scan; `npm audit` skipped cleanly as `bun.lock` is used (`package-lock.json` absent). |
| Step-Up Reauthentication (`requireStepUpAuth`) & Admin MFA Modal Flow | **PARTIAL** | Server middleware + unit tests + UI enrollment/step-up modals verified; interactive Firebase Identity Platform TOTP browser login requires live Firebase project TOTP configuration. |
| Live Supabase PostgreSQL Migration, Query Execution, RLS Posture & Storage Upload | **NOT CONFIGURED** | Sandbox `.env` does not contain `DATABASE_URL`, `SUPABASE_URL`, or `SUPABASE_SERVICE_ROLE_KEY`; additive migration and startup DDL are ready to apply in deployed Supabase environment. |
