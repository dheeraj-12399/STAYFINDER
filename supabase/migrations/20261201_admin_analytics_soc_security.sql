-- StayFinder Phase 6/7 Security Hardening, Admin Analytics & SOC Additive Migration
-- Strict policy: 100% additive, idempotent, zero destructive operations, preserves all existing tables and data.

-- 1. Additive security tracking columns on public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS tokens_revoked_before timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_ip text,
  ADD COLUMN IF NOT EXISTS last_login_provider text,
  ADD COLUMN IF NOT EXISTS failed_login_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mfa_enrolled_at timestamptz,
  ADD COLUMN IF NOT EXISTS risk_score numeric NOT NULL DEFAULT 0;

-- 2. Additive non-PII analytics telemetry columns on public.analytics_events
ALTER TABLE public.analytics_events
  ADD COLUMN IF NOT EXISTS device_type text,
  ADD COLUMN IF NOT EXISTS referrer_domain text;

-- 3. Additive payment idempotency support on public.payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency_unique
  ON public.payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'idx_payments_one_successful_per_booking'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.payments
      WHERE payment_status IN ('paid', 'successful')
      GROUP BY booking_id
      HAVING COUNT(*) > 1
    ) THEN
      CREATE UNIQUE INDEX idx_payments_one_successful_per_booking
        ON public.payments (booking_id)
        WHERE payment_status IN ('paid', 'successful');
    END IF;
  END IF;
END
$$;

-- 4. Additive hash column for tamper-evident audit logs
ALTER TABLE public.admin_audit_logs
  ADD COLUMN IF NOT EXISTS entry_hash text;

-- 5. Enforce DB-level immutability on public.admin_audit_logs (append-only)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'StayFinder admin_audit_logs table is strictly append-only; UPDATE and DELETE are prohibited.';
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_prevent_admin_audit_log_mutation'
  ) THEN
    CREATE TRIGGER trg_prevent_admin_audit_log_mutation
      BEFORE UPDATE OR DELETE ON public.admin_audit_logs
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_audit_log_mutation();
  END IF;
END
$$;

-- 6. Security Operations Center (SOC) Events & Incident Triage Table
CREATE TABLE IF NOT EXISTS public.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  severity text NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  category text NOT NULL,
  event_type text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'investigating', 'resolved', 'dismissed')),
  source text NOT NULL DEFAULT 'backend',
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  target_entity_type text,
  target_entity_id text,
  ip_address text,
  request_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  investigation_notes text,
  resolved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

-- 7. Saved Custom Reports Table (Admin Workspace)
CREATE TABLE IF NOT EXISTS public.admin_saved_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  report_type text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

-- 8. Row Level Security (Deny all anon/authenticated direct access; server uses privileged pool)
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_saved_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.security_events FROM anon, authenticated;
REVOKE ALL ON TABLE public.admin_saved_reports FROM anon, authenticated;

DO $$
DECLARE
  t text;
  pol text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'security_events',
    'admin_saved_reports',
    'error_events',
    'analytics_events',
    'admin_audit_logs',
    'admin_users',
    'moderation_logs'
  ])
  LOOP
    pol := 'stayfinder_deny_client_' || t;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = pol
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
          pol,
          t
        );
      END IF;
    END IF;
  END LOOP;
END
$$;

-- 9. Composite Performance Indexes for Analytics & SOC
CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created
  ON public.analytics_events (event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_session_created
  ON public.analytics_events (session_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_created_status
  ON public.bookings (created_at DESC, booking_status);

CREATE INDEX IF NOT EXISTS idx_bookings_customer_created
  ON public.bookings (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_owner_created
  ON public.bookings (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_paid_status
  ON public.payments (paid_at DESC, payment_status);

CREATE INDEX IF NOT EXISTS idx_reviews_created_rating
  ON public.reviews (created_at DESC, rating);

CREATE INDEX IF NOT EXISTS idx_security_events_status_sev_created
  ON public.security_events (status, severity, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_events_cat_created
  ON public.security_events (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_error_events_created_source
  ON public.error_events (created_at DESC, source);
