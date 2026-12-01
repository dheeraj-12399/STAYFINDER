import { getPool, withTransaction } from '../db.ts';

let schemaInitPromise: Promise<void> | null = null;

const DEFAULT_SETTINGS: Array<{ key: string; value: unknown; description: string }> = [
  {
    key: 'service_fee_percent',
    value: 3,
    description: 'Platform service fee percentage applied to booking base amount',
  },
  {
    key: 'gst_percent',
    value: 18,
    description: 'GST percentage applied to platform service fee',
  },
  {
    key: 'hold_minutes',
    value: 15,
    description: 'Inventory hold duration in minutes for instant and accepted bookings',
  },
  {
    key: 'min_nights',
    value: 1,
    description: 'Minimum stay duration in nights',
  },
  {
    key: 'max_nights',
    value: 365,
    description: 'Maximum stay duration in nights',
  },
  {
    key: 'maintenance_mode',
    value: {
      enabled: false,
      message: 'StayFinder Visakhapatnam is undergoing scheduled maintenance. Please check back shortly.',
    },
    description: 'Controls whether new bookings are paused for platform maintenance',
  },
  {
    key: 'featured_neighborhoods',
    value: ['Beach Road', 'Rushikonda', 'MVP Colony', 'Madhurawada'],
    description: 'Highlighted Visakhapatnam neighborhoods across discovery panels',
  },
  {
    key: 'support_contact',
    value: {
      email: 'support@stayfinder.in',
      phone: '+91 891 270 4400',
      office: 'Sector 4, MVP Colony, Visakhapatnam 530017',
    },
    description: 'Public Visakhapatnam support desk contact details',
  },
  {
    key: 'booking_policies',
    value: {
      instantHoldMinutes: 15,
      ownerApprovalWindowHours: 24,
      cancellationPolicy:
        'Pending holds can be cancelled free of charge. Confirmed bookings follow host cancellation and deposit terms.',
    },
    description: 'Platform booking and cancellation policy metadata',
  },
];

async function runPhase5Migrations(): Promise<void> {
  if (!getPool()) {
    return;
  }

  await withTransaction(async (client) => {
    // 1. Dedicated admin allowlist table (authoritative server-side RBAC)
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.admin_users (
        user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
        is_active boolean NOT NULL DEFAULT true,
        is_super_admin boolean NOT NULL DEFAULT false,
        notes text,
        created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);

    // 2. Additive moderation columns on existing public.properties (zero destructive alterations)
    await client.query(`
      ALTER TABLE public.properties
        ADD COLUMN IF NOT EXISTS rejection_reason text,
        ADD COLUMN IF NOT EXISTS suspension_reason text,
        ADD COLUMN IF NOT EXISTS moderation_notes text,
        ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS moderated_at timestamptz
    `);

    // 3. Additive suspension audit columns on existing public.users
    await client.query(`
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS suspended_reason text,
        ADD COLUMN IF NOT EXISTS suspended_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS suspended_at timestamptz
    `);

    // 4. Additive moderation columns on existing public.reviews (preserves rating and review_text)
    await client.query(`
      ALTER TABLE public.reviews
        ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS moderation_reason text,
        ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS moderated_at timestamptz
    `);

    // 5. Additive refund tracking columns on existing public.payments
    await client.query(`
      ALTER TABLE public.payments
        ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'none',
        ADD COLUMN IF NOT EXISTS refund_notes text,
        ADD COLUMN IF NOT EXISTS refunded_at timestamptz,
        ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL
    `);

    // 6. Property moderation history table
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.property_moderation_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
        admin_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
        action text NOT NULL,
        previous_verification_status text,
        new_verification_status text,
        previous_listing_status text,
        new_listing_status text,
        reason text,
        notes text,
        created_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_prop_mod_history_prop
      ON public.property_moderation_history (property_id, created_at DESC)
    `);

    // 7. Immutable admin audit logs (append-only)
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        admin_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
        admin_email text,
        action text NOT NULL,
        entity_type text NOT NULL,
        entity_id text,
        previous_state jsonb,
        new_state jsonb,
        reason text,
        correlation_id text,
        ip_address text,
        created_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_audit_created
      ON public.admin_audit_logs (created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_audit_entity
      ON public.admin_audit_logs (entity_type, entity_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_admin_audit_admin
      ON public.admin_audit_logs (admin_user_id, created_at DESC)
    `);

    // 8. Support tickets and messages
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.support_tickets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_number text UNIQUE NOT NULL,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
        property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
        category text NOT NULL DEFAULT 'general',
        subject text NOT NULL,
        description text NOT NULL,
        status text NOT NULL DEFAULT 'open'
          CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
        priority text NOT NULL DEFAULT 'medium'
          CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
        assigned_admin_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
        resolution_notes text,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
      ON public.support_tickets (status, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_support_tickets_user_created
      ON public.support_tickets (user_id, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
        sender_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        sender_role text NOT NULL CHECK (sender_role IN ('customer', 'owner', 'admin')),
        message_text text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_support_ticket_msgs_ticket
      ON public.support_ticket_messages (ticket_id, created_at ASC)
    `);

    // 9. Platform settings
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.platform_settings (
        key text PRIMARY KEY,
        value jsonb NOT NULL,
        description text,
        updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT NOW()
      )
    `);

    for (const item of DEFAULT_SETTINGS) {
      await client.query(
        `INSERT INTO public.platform_settings (key, value, description)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key) DO NOTHING`,
        [item.key, JSON.stringify(item.value), item.description]
      );
    }
  });
}

export async function ensurePhase5Schema(): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = runPhase5Migrations().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  return schemaInitPromise;
}
