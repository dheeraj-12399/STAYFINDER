import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface DatabaseHealthStatus {
  provider: 'supabase-postgresql';
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
  storageBucket: string;
  storageConfigured: boolean;
  message: string;
}

export interface SupabaseConnectionReport {
  ok: boolean;
  status: 'CONNECTED' | 'FAILED';
  supabaseUrlConfigured: boolean;
  serverSecretConfigured: boolean;
  clientInitialized: boolean;
  usersQuerySuccessful: boolean;
  storageBucket: string;
  latencyMs?: number;
  message: string;
  issue?: string;
  fixSteps?: string[];
}

const DEFAULT_STORAGE_BUCKET = 'stayfinder-images';

let pgPool: Pool | null = null;
let supabaseAdmin: SupabaseClient | null = null;

function isUnsetOrPlaceholder(value?: string): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return (
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.includes('[YOUR-PASSWORD]') ||
    trimmed.includes('<YOUR_') ||
    trimmed === 'postgres://...' ||
    trimmed === 'postgresql://...'
  );
}

export function getStorageBucketName(): string {
  const configured = process.env.SUPABASE_STORAGE_BUCKET?.trim();
  return configured && !isUnsetOrPlaceholder(configured) ? configured : DEFAULT_STORAGE_BUCKET;
}

function getValidatedDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (isUnsetOrPlaceholder(raw)) return null;
  try {
    const parsed = new URL(raw!);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return null;
    }
    return raw!;
  } catch {
    return null;
  }
}

function resolveSslConfig(connectionString: string): boolean | { rejectUnauthorized: boolean; ca?: string } {
  let hostname = '';
  try {
    hostname = new URL(connectionString).hostname.toLowerCase();
  } catch {
    hostname = '';
  }

  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isLocalHost && process.env.PGSSLMODE === 'disable') {
    return false;
  }

  const customCa = process.env.DATABASE_SSL_CA?.trim();
  if (customCa) {
    return {
      rejectUnauthorized: true,
      ca: customCa.replace(/\\n/g, '\n'),
    };
  }

  return {
    rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
  };
}

export function getPool(): Pool | null {
  if (pgPool) return pgPool;

  const connectionString = getValidatedDatabaseUrl();
  if (!connectionString) return null;

  const maxConnections = Math.min(20, Math.max(1, Number(process.env.PG_POOL_MAX) || 10));

  pgPool = new Pool({
    connectionString,
    ssl: resolveSslConfig(connectionString),
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: false,
  });

  pgPool.on('error', (err) => {
    const code = (err as { code?: string })?.code || 'UNKNOWN';
    console.error(`PostgreSQL idle pool error (code=${code})`);
  });

  return pgPool;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getPool());
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  if (!pool) {
    throw new Error('Supabase PostgreSQL connection is not configured.');
  }
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  if (!pool) {
    throw new Error('Supabase PostgreSQL connection is not configured.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function getSupabaseAdminCredentials(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (isUnsetOrPlaceholder(url) || isUnsetOrPlaceholder(serviceRoleKey)) {
    return null;
  }
  try {
    const parsed = new URL(url!);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return { url: url!, serviceRoleKey: serviceRoleKey! };
  } catch {
    return null;
  }
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (supabaseAdmin) return supabaseAdmin;
  const creds = getSupabaseAdminCredentials();
  if (!creds) return null;

  supabaseAdmin = createClient(creds.url, creds.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return supabaseAdmin;
}

function sanitizeDatabaseError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case '28P01':
    case '28000':
      return 'Database authentication failed. Verify DATABASE_URL credentials.';
    case '3D000':
      return 'Target PostgreSQL database was not found.';
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Unable to resolve Supabase PostgreSQL host.';
    case 'ECONNREFUSED':
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
      return 'Unable to reach Supabase PostgreSQL server.';
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
      return 'TLS certificate verification failed for PostgreSQL connection.';
    default:
      return 'Unable to verify Supabase PostgreSQL connection.';
  }
}

export async function checkDatabaseHealth(): Promise<DatabaseHealthStatus> {
  const storageBucket = getStorageBucketName();
  const storageConfigured = Boolean(getSupabaseAdminCredentials());
  const pool = getPool();

  if (!pool) {
    return {
      provider: 'supabase-postgresql',
      configured: false,
      connected: false,
      storageBucket,
      storageConfigured,
      message: 'DATABASE_URL is not configured in server environment variables.',
    };
  }

  const startedAt = Date.now();
  try {
    await pool.query('SELECT 1 AS ok');
    return {
      provider: 'supabase-postgresql',
      configured: true,
      connected: true,
      latencyMs: Date.now() - startedAt,
      storageBucket,
      storageConfigured,
      message: 'Supabase PostgreSQL connection verified.',
    };
  } catch (err) {
    return {
      provider: 'supabase-postgresql',
      configured: true,
      connected: false,
      latencyMs: Date.now() - startedAt,
      storageBucket,
      storageConfigured,
      message: sanitizeDatabaseError(err),
    };
  }
}

function hasValidSupabaseUrl(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  if (isUnsetOrPlaceholder(url)) return false;
  try {
    const parsed = new URL(url!);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function hasServerSecret(): boolean {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return !isUnsetOrPlaceholder(serviceRoleKey);
}

function sanitizeSupabaseQueryError(err: unknown): {
  message: string;
  issue: string;
  fixSteps: string[];
} {
  const record =
    typeof err === 'object' && err !== null
      ? (err as { code?: unknown; status?: unknown; message?: unknown })
      : {};
  const code = typeof record.code === 'string' ? record.code : '';
  const status = typeof record.status === 'number' ? record.status : undefined;
  const rawMessage = typeof record.message === 'string' ? record.message.toLowerCase() : '';

  if (
    status === 401 ||
    status === 403 ||
    rawMessage.includes('invalid api key') ||
    rawMessage.includes('jwt') ||
    rawMessage.includes('permission denied')
  ) {
    return {
      message: 'Supabase authentication failed while querying public.users.',
      issue: 'SUPABASE_SERVICE_ROLE_KEY was rejected by Supabase or lacks schema access.',
      fixSteps: [
        'Verify that SUPABASE_SERVICE_ROLE_KEY in AI Studio Secrets matches the service_role (or secret) key from your Supabase project API settings.',
        'Ensure SUPABASE_URL points to the same Supabase project as SUPABASE_SERVICE_ROLE_KEY.',
        'Restart the server after updating secrets.',
      ],
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    rawMessage.includes('does not exist') ||
    rawMessage.includes('could not find the table')
  ) {
    return {
      message: 'Connected to Supabase project, but public.users could not be queried.',
      issue: 'Table public.users was not found or is not exposed in the Supabase API schema cache.',
      fixSteps: [
        'Confirm that table public.users with column id exists in your Supabase database.',
        'Reload the PostgREST schema cache in Supabase if the table was just created.',
      ],
    };
  }

  if (code === 'PGRST106' || rawMessage.includes('invalid schema')) {
    return {
      message: 'Connected to Supabase project, but the public schema is not exposed.',
      issue: 'Supabase API settings do not expose the public schema.',
      fixSteps: ['Ensure the public schema is included in Supabase API Exposed schemas settings.'],
    };
  }

  if (
    rawMessage.includes('fetch failed') ||
    rawMessage.includes('enotfound') ||
    rawMessage.includes('econnrefused') ||
    rawMessage.includes('etimedout') ||
    rawMessage.includes('certificate')
  ) {
    return {
      message: 'Unable to reach the configured Supabase server.',
      issue: 'Network, DNS, or URL reachability failure when connecting to SUPABASE_URL.',
      fixSteps: [
        'Verify SUPABASE_URL is an active https://<project-ref>.supabase.co URL.',
        'Check that your Supabase project is not paused.',
      ],
    };
  }

  return {
    message: 'Database query to public.users failed.',
    issue: code ? `Supabase returned error code ${code}.` : 'Unexpected error during Supabase query.',
    fixSteps: [
      'Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY belong to your active Supabase project.',
      'Confirm public.users exists and is readable with the service role key.',
    ],
  };
}

export async function checkSupabaseConnection(): Promise<SupabaseConnectionReport> {
  const storageBucket = getStorageBucketName();
  const supabaseUrlConfigured = hasValidSupabaseUrl();
  const serverSecretConfigured = hasServerSecret();

  if (!supabaseUrlConfigured || !serverSecretConfigured) {
    const missing: string[] = [];
    if (!supabaseUrlConfigured) missing.push('SUPABASE_URL');
    if (!serverSecretConfigured) missing.push('SUPABASE_SERVICE_ROLE_KEY');

    return {
      ok: false,
      status: 'FAILED',
      supabaseUrlConfigured,
      serverSecretConfigured,
      clientInitialized: false,
      usersQuerySuccessful: false,
      storageBucket,
      message: `Required Supabase environment variable(s) not accessible in server runtime: ${missing.join(', ')}.`,
      issue: `Missing or invalid ${missing.join(' and ')} in server process.env.`,
      fixSteps: [
        'Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are saved in Google AI Studio Secrets.',
        'Restart the preview/dev server after saving secrets so Node.js reloads process.env.',
      ],
    };
  }

  const client = getSupabaseAdminClient();
  if (!client) {
    return {
      ok: false,
      status: 'FAILED',
      supabaseUrlConfigured,
      serverSecretConfigured,
      clientInitialized: false,
      usersQuerySuccessful: false,
      storageBucket,
      message: 'Failed to initialize server-side Supabase client.',
      issue: 'Supabase client initialization returned null.',
      fixSteps: [
        'Check that SUPABASE_URL is a valid https:// URL and SUPABASE_SERVICE_ROLE_KEY is non-empty.',
      ],
    };
  }

  const startedAt = Date.now();
  try {
    const { error } = await client.schema('public').from('users').select('id').limit(1);
    const latencyMs = Date.now() - startedAt;

    if (error) {
      const mapped = sanitizeSupabaseQueryError(error);
      return {
        ok: false,
        status: 'FAILED',
        supabaseUrlConfigured: true,
        serverSecretConfigured: true,
        clientInitialized: true,
        usersQuerySuccessful: false,
        storageBucket,
        latencyMs,
        message: mapped.message,
        issue: mapped.issue,
        fixSteps: mapped.fixSteps,
      };
    }

    return {
      ok: true,
      status: 'CONNECTED',
      supabaseUrlConfigured: true,
      serverSecretConfigured: true,
      clientInitialized: true,
      usersQuerySuccessful: true,
      storageBucket,
      latencyMs,
      message: 'Supabase client initialized and read-only query to public.users succeeded.',
    };
  } catch (err) {
    const mapped = sanitizeSupabaseQueryError(err);
    return {
      ok: false,
      status: 'FAILED',
      supabaseUrlConfigured: true,
      serverSecretConfigured: true,
      clientInitialized: true,
      usersQuerySuccessful: false,
      storageBucket,
      latencyMs: Date.now() - startedAt,
      message: mapped.message,
      issue: mapped.issue,
      fixSteps: mapped.fixSteps,
    };
  }
}

export async function closeDatabaseConnections(): Promise<void> {
  if (pgPool) {
    const poolToClose = pgPool;
    pgPool = null;
    await poolToClose.end().catch(() => {});
  }
  supabaseAdmin = null;
}
