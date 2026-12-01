# StayFinder Backup & Disaster Recovery Runbook

## 1. Architecture Covered
- **Primary Relational Database**: Supabase PostgreSQL (`public.*` tables across `users`, `properties`, `rooms`, `bookings`, `payments`, `receipts`, `reviews`, `favorites`, `saved_searches`, `messages`, `notifications`, `support_tickets`, `analytics_events`, `error_events`, `security_events`, `admin_saved_reports`, `admin_audit_logs`, `admin_users`, `platform_settings`).
- **Object Storage**: Supabase Storage bucket `stayfinder-images` (property photos, room photos, profile avatars).
- **Identity Provider**: Firebase Authentication (Google Sign-In, Email/Password, and TOTP Multi-Factor Authentication mapped via `public.users.firebase_uid`, with `mfa_enrolled` and `tokens_revoked_before` revocation state persisted in Postgres).

## 2. Recovery Objectives (Target SLAs)
- **Database RPO (Recovery Point Objective)**:
  - *Supabase Free / Base Tier*: Up to 24 hours (daily automated snapshots where enabled) or manual `pg_dump` schedule.
  - *Recommended Production Upgrade (Supabase Pro + PITR)*: <= 5 minutes via Point-in-Time Recovery (WAL archiving).
- **Database RTO (Recovery Time Objective)**: <= 60 minutes for snapshot or PITR restore.
- **Storage RPO / RTO**: Bucket versioning / periodic mirror export to secondary object storage.

## 3. Backup & Restoration Verification Checklist (Operator Console Steps)
1. **Verify Automated Daily Backups in Supabase Dashboard**:
   - Navigate to **Supabase Dashboard -> Project -> Database -> Backups**.
   - Confirm daily automated backups are active and inspect the latest successful snapshot timestamp.
   - For real customer transactions at scale, enable **Point-in-Time Recovery (PITR)** on Supabase Pro.
2. **Manual Logical Snapshot (`pg_dump`) Before Risky Operations**:
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "stayfinder_$(date +%Y%m%d_%H%M%S).dump"
   ```
3. **Storage Bucket (`stayfinder-images`) Export**:
   - Use Supabase Storage API / CLI or an R2/GCS sync script on a weekly cron to mirror all objects in `stayfinder-images`.
4. **Quarterly Recovery Drill (Non-Production Target)**:
   - Restore the latest snapshot to a staging Supabase project or isolated Postgres instance.
   - Verify row counts on `public.users`, `public.properties`, `public.rooms`, `public.bookings`, `public.payments`, `public.receipts`, `public.security_events`, and `public.admin_audit_logs`.
   - Confirm `/api/health`, `/api/properties`, and `/api/admin/system/health` pass against the restored database before switching traffic.

## 4. Incident Recovery & Security Containment Procedure
1. **Activate Maintenance Notice**: Put platform into maintenance mode via Admin Command Center (`Settings & Catalog -> Platform Maintenance Banner`).
2. **Containment & Credential Rotation**:
   - Immediately revoke any affected user or admin sessions using **Users & Sessions -> Revoke Sessions** (`POST /api/admin/users/:id/revoke-sessions` to stamp `tokens_revoked_before` and revoke Firebase refresh tokens).
   - Rotate compromised environment secrets (`SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, Firebase Admin service account key, `ADMIN_BOOTSTRAP_SECRET`) in hosting environment variables.
3. **Database Restoration**:
   - Restore PostgreSQL from the clean PITR timestamp or most recent verified daily snapshot.
4. **Post-Restore Schema & Security Integrity Checks**:
   - Express startup automatically runs `ensurePhase5Schema()`, `ensureProductionSchema()`, and `ensureSecurityAndAnalyticsSchema()`.
   - Verify RLS policies, security settings (`enforceMfaStrict`), and `admin_audit_logs` hash chain continuity via `GET /api/admin/security-posture` and `GET /api/admin/soc/overview`.
5. **Re-enable Traffic**: Clear Maintenance Mode once `/api/health` and booking/payment checkout verification pass.
