import { getPool, getStorageBucketName, query } from '../db.ts';

let schemaReadyPromise: Promise<void> | null = null;

const PRIVATE_TABLES_DENY_ALL = [
  'users',
  'favorites',
  'saved_searches',
  'bookings',
  'inventory_holds',
  'payments',
  'booking_receipts',
  'notifications',
  'messages',
  'admin_users',
  'property_moderation_history',
  'admin_audit_logs',
  'support_tickets',
  'support_ticket_messages',
  'platform_settings',
  'analytics_events',
  'error_events',
] as const;

export async function ensureProductionSchema(): Promise<void> {
  if (!getPool()) return;
  if (schemaReadyPromise) return schemaReadyPromise;

  schemaReadyPromise = (async () => {
    // 1. Additive lifecycle, consent & onboarding columns on public.users
    await query(`
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
        ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz,
        ADD COLUMN IF NOT EXISTS privacy_accepted_at timestamptz,
        ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;
    `);

    // 2. Additive telemetry & error tracking tables (zero PII)
    await query(`
      CREATE TABLE IF NOT EXISTS public.analytics_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_name text NOT NULL,
        user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
        user_role text,
        session_key text,
        area text,
        category text,
        property_id uuid,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created
        ON public.analytics_events (event_name, created_at DESC);

      CREATE TABLE IF NOT EXISTS public.error_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        request_id text,
        source text NOT NULL DEFAULT 'server',
        route text NOT NULL,
        method text NOT NULL DEFAULT 'GET',
        status_code integer NOT NULL DEFAULT 500,
        error_code text NOT NULL DEFAULT 'INTERNAL_ERROR',
        message text NOT NULL,
        user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_error_events_created
        ON public.error_events (created_at DESC);
    `);

    // 3. Idempotent RLS hardening across public schema tables
    // All StayFinder server queries use Express DATABASE_URL (postgres) or SUPABASE_SERVICE_ROLE_KEY,
    // which bypass RLS. Enabling RLS + least-privilege policies prevents direct anon/authenticated
    // PostgREST reads or writes to private/admin/PII tables.
    for (const tbl of PRIVATE_TABLES_DENY_ALL) {
      await query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = '${tbl}'
          ) THEN
            EXECUTE 'ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY';
          END IF;
        END $$;
      `);
    }

    // Public catalog tables: read-only published & verified filtering for anon/authenticated
    await query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'properties') THEN
          ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_published_properties ON public.properties;
          CREATE POLICY stayfinder_public_read_published_properties
            ON public.properties
            FOR SELECT
            TO anon, authenticated
            USING (listing_status = 'published' AND verification_status = 'verified');
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'rooms') THEN
          ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_published_rooms ON public.rooms;
          CREATE POLICY stayfinder_public_read_published_rooms
            ON public.rooms
            FOR SELECT
            TO anon, authenticated
            USING (
              EXISTS (
                SELECT 1 FROM public.properties p
                WHERE p.id = rooms.property_id
                  AND p.listing_status = 'published'
                  AND p.verification_status = 'verified'
              )
            );
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'property_images') THEN
          ALTER TABLE public.property_images ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_published_property_images ON public.property_images;
          CREATE POLICY stayfinder_public_read_published_property_images
            ON public.property_images
            FOR SELECT
            TO anon, authenticated
            USING (
              EXISTS (
                SELECT 1 FROM public.properties p
                WHERE p.id = property_images.property_id
                  AND p.listing_status = 'published'
                  AND p.verification_status = 'verified'
              )
            );
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'room_images') THEN
          ALTER TABLE public.room_images ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_published_room_images ON public.room_images;
          CREATE POLICY stayfinder_public_read_published_room_images
            ON public.room_images
            FOR SELECT
            TO anon, authenticated
            USING (
              EXISTS (
                SELECT 1 FROM public.rooms r
                JOIN public.properties p ON p.id = r.property_id
                WHERE r.id = room_images.room_id
                  AND p.listing_status = 'published'
                  AND p.verification_status = 'verified'
              )
            );
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'reviews') THEN
          ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_visible_reviews ON public.reviews;
          CREATE POLICY stayfinder_public_read_visible_reviews
            ON public.reviews
            FOR SELECT
            TO anon, authenticated
            USING (
              COALESCE(is_hidden, false) = false
              AND EXISTS (
                SELECT 1 FROM public.properties p
                WHERE p.id = reviews.property_id
                  AND p.listing_status = 'published'
                  AND p.verification_status = 'verified'
              )
            );
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'property_categories') THEN
          ALTER TABLE public.property_categories ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_categories ON public.property_categories;
          CREATE POLICY stayfinder_public_read_categories
            ON public.property_categories
            FOR SELECT
            TO anon, authenticated
            USING (true);
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'neighborhoods') THEN
          ALTER TABLE public.neighborhoods ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS stayfinder_public_read_neighborhoods ON public.neighborhoods;
          CREATE POLICY stayfinder_public_read_neighborhoods
            ON public.neighborhoods
            FOR SELECT
            TO anon, authenticated
            USING (true);
        END IF;
      END $$;
    `);

    // 4. Storage bucket read policy (if permitted by DB role; uploads stay strictly server-side via service_role)
    const bucket = getStorageBucketName().replace(/'/g, "''");
    await query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
          BEGIN
            DROP POLICY IF EXISTS stayfinder_public_read_storage_images ON storage.objects;
            CREATE POLICY stayfinder_public_read_storage_images
              ON storage.objects
              FOR SELECT
              TO anon, authenticated
              USING (bucket_id = '${bucket}');
          EXCEPTION
            WHEN insufficient_privilege THEN
              NULL;
          END;
        END IF;
      END $$;
    `);
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });

  return schemaReadyPromise;
}

export interface DatabaseSecurityPosture {
  databaseSizeBytes: number;
  databaseSizePretty: string;
  tablesWithRlsEnabled: number;
  tablesWithRlsDisabled: string[];
  publicTableCount: number;
  policiesCount: number;
  storageBucket: {
    name: string;
    exists: boolean;
    isPublic: boolean | null;
    fileSizeLimitBytes: number | null;
    allowedMimeTypes: string[] | null;
  };
  storagePoliciesCount: number;
}

export async function auditDatabaseSecurityAndBackupPosture(): Promise<DatabaseSecurityPosture | null> {
  if (!getPool()) return null;

  const bucketName = getStorageBucketName();

  const [sizeRes, rlsRes, policyRes, bucketRes, storagePolicyRes] = await Promise.all([
    query<{ size_bytes: string; size_pretty: string }>(`
      SELECT pg_database_size(current_database())::text AS size_bytes,
             pg_size_pretty(pg_database_size(current_database())) AS size_pretty
    `),
    query<{ tablename: string; rowsecurity: boolean }>(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename
    `),
    query<{ cnt: string }>(`
      SELECT COUNT(*)::text AS cnt
      FROM pg_policies
      WHERE schemaname = 'public'
    `),
    query<{
      name: string;
      public: boolean;
      file_size_limit: number | null;
      allowed_mime_types: string[] | null;
    }>(
      `SELECT name, public, file_size_limit, allowed_mime_types
       FROM storage.buckets
       WHERE name = $1
       LIMIT 1`,
      [bucketName]
    ).catch(() => ({ rows: [] })),
    query<{ cnt: string }>(`
      SELECT COUNT(*)::text AS cnt
      FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
    `).catch(() => ({ rows: [{ cnt: '0' }] })),
  ]);

  const tablesWithRlsDisabled = rlsRes.rows
    .filter((r) => !r.rowsecurity)
    .map((r) => r.tablename);

  const bucketRow = bucketRes.rows[0];

  return {
    databaseSizeBytes: Number(sizeRes.rows[0]?.size_bytes || 0),
    databaseSizePretty: sizeRes.rows[0]?.size_pretty || '0 bytes',
    tablesWithRlsEnabled: rlsRes.rows.filter((r) => r.rowsecurity).length,
    tablesWithRlsDisabled,
    publicTableCount: rlsRes.rows.length,
    policiesCount: Number(policyRes.rows[0]?.cnt || 0),
    storageBucket: {
      name: bucketName,
      exists: Boolean(bucketRow),
      isPublic: bucketRow ? Boolean(bucketRow.public) : null,
      fileSizeLimitBytes: bucketRow?.file_size_limit ?? null,
      allowedMimeTypes: bucketRow?.allowed_mime_types ?? null,
    },
    storagePoliciesCount: Number(storagePolicyRes.rows[0]?.cnt || 0),
  };
}
