# StayFinder Monitoring, Error Tracking & Operations Runbook

## 1. Health & Readiness Endpoints
- **`GET /api/health`**: Returns service status, timestamp, and PostgreSQL + Supabase Storage checks (`200` healthy / `503` degraded).
- **`GET /api/health/db`**: Lightweight `SELECT 1` PostgreSQL connectivity check.
- **`GET /api/health/supabase`**: Verifies `public.users` read connectivity via Supabase client.
- **`GET /api/admin/security-posture`** *(Admin + MFA-checked)*: Live inspection of PostgreSQL RLS status (`rlsEnabled`, `tablesWithRlsDisabled`), database size, and `stayfinder-images` storage bucket public/MIME/limit configuration.
- **`GET /api/admin/system/health`** *(Admin + MFA-checked)*: Live PostgreSQL pool saturation metrics, table sizes, 14-day error volume series, and top failing API routes.

## 2. Error Tracking & Correlation
- **Request Correlation (`X-Request-Id`)**: Every API request and JSON error response (`{ error, code, requestId }`) carries a unique UUID for cross-referencing client bug reports with server logs.
- **Server Error Capture (`server/services/monitoring.ts`)**: Unhandled route errors and 500s are redacted via `redactSensitiveData()` / `redactText()` and persisted to `public.error_events` (`source = 'server'`) while structured JSON logs are emitted to stdout/stderr.
- **Client Error Capture (`src/lib/monitoring.ts` -> `POST /api/errors/client`)**:
  - `FirestoreErrorBoundary` catches React rendering crashes and offers recovery controls (`Try Again`, `Go Home`).
  - `window.onerror` and `unhandledrejection` listeners capture uncaught browser exceptions (deduplicated within 10 seconds per fingerprint) and post redacted telemetry to `POST /api/errors/client` (`source = 'client'`, rate-limited per IP).

## 3. Consent-Gated Funnel Analytics
- **`POST /api/analytics/events`**: Accepts allowlisted funnel events (`page_view`, `search`, `filter_change`, `property_view`, `booking_start`, `booking_created`, `payment_completed`, `owner_listing_created`, `onboarding_completed`) without PII (`public.analytics_events`).
- **Consent Control**: Client emissions only trigger when the visitor chooses **Accept All** in the Privacy & Cookie Preferences banner (`localStorage` key `stayfinder_cookie_consent_v1`).

## 4. Rate Limiting, Security Telemetry & Incident Triage (SOC)
All mutating and sensitive routes enforce IP/user-scoped progressive rate limits with exponential strike cooldowns returning `429 RATE_LIMITED` (`Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`) and recording high-signal telemetry to `public.security_events`:
- Auth routes (`/api/auth/*`)
- Booking quotes, unpaid hold cap checks (`>= 5` unpaid holds blocked), & idempotent payments (`/api/bookings*`)
- Guest/owner messaging (`/api/messages`, `/api/owner/messages`)
- Image & avatar uploads + SSRF-safe HTTPS cover URL validation (`/api/owner/*/images`, `/api/owner/profile/avatar`)
- Reviews & support tickets (`/api/properties/:id/reviews`, `/api/support/tickets`)
- Account deletion (`/api/account/delete`)
- Client error & analytics ingestion (`/api/errors/client`, `/api/analytics/events`)
- Admin Analytics & SOC export/triage endpoints (`/api/admin/analytics/*`, `/api/admin/soc/*`)

### SOC Incident Triage Workflow
1. Open **Admin Command Center -> Security Ops (SOC)** (`GET /api/admin/soc/overview` and `GET /api/admin/soc/events`).
2. Filter by severity (`critical`, `high`, `medium`, `low`) or category (`auth_failure`, `rate_limit`, `idor_access`, `admin_security`, `booking_anomaly`).
3. Move incident to `investigating`, `resolved`, or `dismissed` with mandatory audit notes (`PATCH /api/admin/soc/events/:id` — requires fresh **Step-Up Reauthentication**).
4. If an account exhibits credential compromise, immediately trigger **Revoke Sessions** (`POST /api/admin/users/:id/revoke-sessions`), which stamps `public.users.tokens_revoked_before = NOW()`, invokes Firebase Admin `revokeRefreshTokens(uid)`, and writes a `security_events` + `admin_audit_logs` entry.

## 5. Admin TOTP 2FA & Step-Up Reauthentication Runbook
- **TOTP Authenticator Enrollment**: Admins enroll via **Admin Command Center -> Enroll Admin 2FA** (`TotpMultiFactorGenerator` via Firebase Auth). Ensure **Identity Platform / Multi-factor Authentication (TOTP)** is enabled in Firebase Console (`Authentication -> Sign-in method -> Multi-factor`).
- **Strict MFA Policy Guard**: Super Admins can toggle `enforceMfaStrict` in SOC Policy Controls (`PATCH /api/admin/security-settings`). The server prevents enabling strict enforcement unless the calling Super Admin's current ID token carries `firebase.sign_in_second_factor` (preventing accidental self-lockout).
- **Step-Up Window**: Sensitive actions (refunds, booking interventions, session revocation, user suspension, team allowlist updates, telemetry pruning, CSV exports, policy updates) require a Firebase `auth_time` within the configured `stepUpWindowMinutes` (`5–60`, default `15` min). Expired tokens receive `403 STEP_UP_REAUTH_REQUIRED` and trigger the inline reauthentication modal.

## 6. Tamper-Evident Audit Chain Verification & Telemetry Pruning
- **Hash-Chained Audit Log**: Every entry in `public.admin_audit_logs` records `prev_hash` and `entry_hash = SHA-256(prev_hash | payload_canonical)`. Verify chain continuity via read-only SQL:
  ```sql
  SELECT id, created_at, action, prev_hash, entry_hash
  FROM public.admin_audit_logs
  ORDER BY created_at DESC
  LIMIT 50;
  ```
- **Bounded Telemetry Pruning**: Super Admins can prune aged rows via **System Health & Logs -> Prune Expired Telemetry** (`POST /api/admin/system/prune-telemetry`, step-up protected), enforcing configurable retention windows (defaults: `180d` analytics, `90d` errors, `365d` low/medium resolved SOC events). Schedule a monthly Super Admin review or cron maintenance call after inspecting backups.
- **External Uptime Alerting**: Configure a synthetic monitor polling `GET /api/health` every 60 seconds with notifications to engineering/founder channels on consecutive non-200 responses.
