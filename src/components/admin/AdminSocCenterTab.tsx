import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserX,
  X,
} from 'lucide-react';
import { isStepUpError } from './AdminMfaGateModal';
import {
  fetchSocEvents,
  fetchSocOverview,
  revokeAdminUserSessionsApi,
  updateAdminSecurityPolicyApi,
  updateSocEventApi,
} from '../../lib/adminApi';
import type {
  AdminSecurityPolicy,
  SecurityEventRecord,
  SecurityIncidentStatus,
  SocOverviewData,
} from '../../types/admin';
import type { PaginationMeta } from '../../types/stayfinder';

interface AdminSocCenterTabProps {
  isSuperAdmin: boolean;
  sessionMfaVerified: boolean;
  onNotifyToast: (msg: string) => void;
  onRequestStepUp: (retryAction: () => Promise<void>) => void;
}

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'border-rose-400/60 bg-rose-500/25 text-rose-100',
  high: 'border-amber-400/50 bg-amber-500/20 text-amber-100',
  medium: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-100',
  low: 'border-slate-400/35 bg-slate-500/15 text-slate-200',
  info: 'border-white/15 bg-white/5 text-[#B9C9E5]',
};

const STATUS_BADGE: Record<string, string> = {
  new: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
  investigating: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  resolved: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  dismissed: 'border-white/20 bg-white/10 text-slate-300',
};

export function AdminSocCenterTab({
  isSuperAdmin,
  sessionMfaVerified,
  onNotifyToast,
  onRequestStepUp,
}: AdminSocCenterTabProps) {
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<SocOverviewData | null>(null);
  const [events, setEvents] = useState<SecurityEventRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [severity, setSeverity] = useState('all');
  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const [triageTarget, setTriageTarget] = useState<SecurityEventRecord | null>(null);
  const [triageStatus, setTriageStatus] = useState<SecurityIncidentStatus>('investigating');
  const [triageNotes, setTriageNotes] = useState('');
  const [triageBusy, setTriageBusy] = useState(false);

  const [policyDraft, setPolicyDraft] = useState<AdminSecurityPolicy | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadSoc = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, ev] = await Promise.all([
        fetchSocOverview(days),
        fetchSocEvents({ severity, category, status: statusFilter, q, page, limit: 20 }),
      ]);
      setOverview(ov);
      setPolicyDraft(ov.securityPolicy);
      setEvents(ev.items);
      setPagination(ev.pagination);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load Security Operations Center.');
    } finally {
      setLoading(false);
    }
  }, [days, severity, category, statusFilter, q, page, onNotifyToast]);

  useEffect(() => {
    void loadSoc();
  }, [loadSoc]);

  const executeTriageSave = async () => {
    if (!triageTarget) return;
    setTriageBusy(true);
    try {
      await updateSocEventApi(triageTarget.id, {
        status: triageStatus,
        investigationNotes: triageNotes.trim() || undefined,
      });
      onNotifyToast(`Security incident marked ${triageStatus}.`);
      setTriageTarget(null);
      await loadSoc();
    } catch (err) {
      if (isStepUpError(err)) {
        onRequestStepUp(() => executeTriageSave());
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to update security incident.');
      }
    } finally {
      setTriageBusy(false);
    }
  };

  const executeRevokeSessions = async (userId: string, email: string) => {
    const run = async () => {
      try {
        const res = await revokeAdminUserSessionsApi(
          userId,
          'Revoked from Security Operations Center alert inspection'
        );
        onNotifyToast(
          `Sessions revoked for ${email} (Firebase=${res.firebaseRevoked ? 'revoked' : 'DB cutoff'}).`
        );
        await loadSoc();
      } catch (err) {
        if (isStepUpError(err)) {
          onRequestStepUp(() => run());
        } else {
          onNotifyToast(err instanceof Error ? err.message : 'Unable to revoke user sessions.');
        }
      }
    };
    await run();
  };

  const executePolicySave = async () => {
    if (!policyDraft) return;
    setSavingPolicy(true);
    try {
      const saved = await updateAdminSecurityPolicyApi(policyDraft);
      setPolicyDraft(saved);
      onNotifyToast('Platform security & retention policy saved.');
      await loadSoc();
    } catch (err) {
      if (isStepUpError(err)) {
        onRequestStepUp(() => executePolicySave());
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to update security policy.');
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const s = overview?.summary;
  const ap = overview?.accountPosture;
  const dp = overview?.databasePosture;

  return (
    <div className="space-y-6">
      {/* Header + Window */}
      <div className="sf-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-cyan-300" />
            <span>Security Operations Center (SOC)</span>
          </h2>
          <p className="text-xs text-[#9BB5DB]">
            Real-time security event triage, brute-force &amp; rate-limit signals, session revocation,
            and Super Admin MFA policies.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:outline-none"
          >
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>
          <button
            type="button"
            onClick={() => void loadSoc()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 hover:border-cyan-400/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Alert KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sf-glass rounded-2xl p-4">
          <div className="text-[11px] text-[#9BB5DB]">Open Critical / High</div>
          <div className="mt-1 font-display text-2xl font-bold text-rose-300 tabular-nums">
            {(s?.openCritical ?? 0) + (s?.openHigh ?? 0)}
          </div>
          <div className="text-[11px] text-[#9BB5DB] mt-1">
            {s?.openCritical ?? 0} critical · {s?.openHigh ?? 0} high
          </div>
        </div>
        <div className="sf-glass rounded-2xl p-4">
          <div className="text-[11px] text-[#9BB5DB]">24h Auth &amp; Rate Signals</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-200 tabular-nums">
            {(s?.failedAuth24h ?? 0) + (s?.rateLimits24h ?? 0)}
          </div>
          <div className="text-[11px] text-[#9BB5DB] mt-1">
            {s?.failedAuth24h ?? 0} auth · {s?.rateLimits24h ?? 0} throttled
          </div>
        </div>
        <div className="sf-glass rounded-2xl p-4">
          <div className="text-[11px] text-[#9BB5DB]">24h Forbidden / IDOR / CORS</div>
          <div className="mt-1 font-display text-2xl font-bold text-cyan-200 tabular-nums">
            {s?.idorOrForbidden24h ?? 0}
          </div>
          <div className="text-[11px] text-[#9BB5DB] mt-1">
            {s?.paymentAnomaliesWindow ?? 0} payment anomalies ({days}d)
          </div>
        </div>
        <div className="sf-glass rounded-2xl p-4">
          <div className="text-[11px] text-[#9BB5DB]">Admin 2FA Adoption</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-200 tabular-nums">
            {ap?.adminsMfaEnrolled ?? 0} / {ap?.adminsCount ?? 0}
          </div>
          <div className="text-[11px] text-[#9BB5DB] mt-1">
            {ap?.suspendedAccounts ?? 0} suspended · {ap?.revokedSessionsUsers ?? 0} token cutoffs
          </div>
        </div>
      </div>

      {/* Category Breakdown & DB Posture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 sf-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-300" />
            <span>Threat Signals by Category ({days}d)</span>
          </h3>
          {!overview?.eventsByCategory.length ? (
            <p className="text-xs text-[#9BB5DB] py-4">No security events recorded in window.</p>
          ) : (
            <div className="space-y-2">
              {overview.eventsByCategory.map((c) => (
                <div
                  key={c.category}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2 text-xs"
                >
                  <span className="font-mono text-cyan-200">{c.category}</span>
                  <span className="tabular-nums text-white">
                    {c.count} total ·{' '}
                    <span className={c.openCount > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                      {c.openCount} open
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 sf-glass rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Database className="h-4 w-4 text-cyan-300" />
            <span>Supabase PostgreSQL &amp; Storage RLS Posture</span>
          </h3>
          {!dp ? (
            <p className="text-xs text-[#9BB5DB]">Posture inspection unavailable.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-white/10 bg-[#03102B]/70 p-3">
                <div className="text-[11px] text-[#9BB5DB]">RLS Enabled Tables</div>
                <div className="font-bold text-white tabular-nums mt-0.5">
                  {dp.tablesWithRlsEnabled} / {dp.publicTableCount}
                </div>
                <div className="text-[10px] text-[#9BB5DB] mt-0.5">
                  {dp.policiesCount} active policies
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#03102B]/70 p-3">
                <div className="text-[11px] text-[#9BB5DB]">Storage Bucket</div>
                <div className="font-bold text-white truncate mt-0.5">{dp.storageBucket.name}</div>
                <div className="text-[10px] text-[#9BB5DB] mt-0.5">
                  {dp.storageBucket.exists
                    ? `${dp.storageBucket.isPublic ? 'Public read' : 'Private'} · ${dp.storagePoliciesCount} policies`
                    : 'Not verified'}
                </div>
              </div>
            </div>
          )}

          {overview?.restrictedAccounts && overview.restrictedAccounts.length > 0 && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="text-[11px] font-semibold text-[#C7D7F2]">
                Recent Suspended / Session-Revoked Accounts
              </div>
              {overview.restrictedAccounts.slice(0, 4).map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between text-[11px] rounded-xl border border-white/10 bg-black/25 px-3 py-1.5"
                >
                  <span className="truncate text-white">{acc.email}</span>
                  <span className="text-rose-200 shrink-0 ml-2">
                    {acc.accountStatus === 'suspended' ? 'Suspended' : 'Token Cutoff'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Security Event Feed */}
      <div className="sf-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 text-amber-300" />
            <span>Security Event Stream &amp; Incident Triage ({pagination.total})</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search IP, email, request ID..."
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-2.5 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="info">Info</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-2.5 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="investigating">Investigating</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-2.5 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="all">All Categories</option>
              <option value="auth_failure">Auth Failure</option>
              <option value="rate_limit">Rate Limit</option>
              <option value="idor_access">IDOR / Forbidden</option>
              <option value="csrf_cors">CSRF / CORS</option>
              <option value="payment_anomaly">Payment Anomaly</option>
              <option value="booking_fraud">Booking Abuse</option>
              <option value="admin_security">Admin Security</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
              <tr>
                <th className="px-3 py-2.5">Severity / Event</th>
                <th className="px-3 py-2.5">Details</th>
                <th className="px-3 py-2.5">Source / IP</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#9BB5DB]">
                    {loading ? 'Loading security events...' : 'No security incidents match filter.'}
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-white/5">
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          SEVERITY_BADGE[ev.severity] || SEVERITY_BADGE.info
                        }`}
                      >
                        {ev.severity}
                      </span>
                      <div className="font-mono text-[10px] text-cyan-200 mt-1">{ev.eventType}</div>
                    </td>
                    <td className="px-3 py-2.5 align-top max-w-md">
                      <div className="font-semibold text-white">{ev.title}</div>
                      <div className="text-[11px] text-[#B9C9E5] mt-0.5">{ev.description}</div>
                      {ev.investigationNotes && (
                        <div className="text-[10px] text-emerald-200 mt-1">
                          Note: {ev.investigationNotes}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top text-[11px] text-[#B9C9E5]">
                      <div>{ev.userEmail || ev.source}</div>
                      <div className="font-mono text-[10px] text-[#9BB5DB]">
                        {ev.ipAddress || 'n/a'} · {new Date(ev.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          STATUS_BADGE[ev.status] || STATUS_BADGE.new
                        }`}
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-top text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setTriageTarget(ev);
                            setTriageStatus(ev.status);
                            setTriageNotes(ev.investigationNotes || '');
                          }}
                          className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200"
                        >
                          Triage
                        </button>
                        {ev.userId && (
                          <button
                            type="button"
                            onClick={() =>
                              void executeRevokeSessions(ev.userId!, ev.userEmail || ev.userId!)
                            }
                            className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 inline-flex items-center gap-1"
                            title="Revoke active Firebase & StayFinder sessions"
                          >
                            <UserX className="h-3 w-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-[#9BB5DB]">
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Super Admin Security Policy Settings */}
      {policyDraft && (
        <div className="sf-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-cyan-300" />
                <span>Admin Security &amp; Log Retention Policy</span>
              </h3>
              <p className="text-[11px] text-[#9BB5DB]">
                Super Admin controls for Strict TOTP MFA gating, step-up reauth timeout, and log retention.
              </p>
            </div>
            {!isSuperAdmin && (
              <span className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200">
                Super Admin required to modify
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            <label className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3 space-y-1.5">
              <div className="text-[11px] font-semibold text-white">Strict Admin 2FA</div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin || (!sessionMfaVerified && !policyDraft.enforceMfaStrict)}
                  checked={policyDraft.enforceMfaStrict}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, enforceMfaStrict: e.target.checked })
                  }
                  className="rounded border-cyan-400/40 bg-[#03102B] text-cyan-400"
                />
                <span className="text-[11px] text-[#B9C9E5]">
                  {policyDraft.enforceMfaStrict ? 'Required' : 'Optional'}
                </span>
              </div>
              {!sessionMfaVerified && !policyDraft.enforceMfaStrict && (
                <div className="text-[10px] text-amber-300">
                  Sign in with 2FA first to prevent self-lockout.
                </div>
              )}
            </label>

            <label className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3 space-y-1">
              <span className="text-[11px] text-[#9BB5DB]">Step-Up Window (min)</span>
              <input
                type="number"
                min={5}
                max={60}
                disabled={!isSuperAdmin}
                value={policyDraft.stepUpWindowMinutes}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    stepUpWindowMinutes: Number(e.target.value) || 15,
                  })
                }
                className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white"
              />
            </label>

            <label className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3 space-y-1">
              <span className="text-[11px] text-[#9BB5DB]">Analytics Retention (d)</span>
              <input
                type="number"
                min={30}
                max={730}
                disabled={!isSuperAdmin}
                value={policyDraft.retentionDaysAnalytics}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    retentionDaysAnalytics: Number(e.target.value) || 180,
                  })
                }
                className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white"
              />
            </label>

            <label className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3 space-y-1">
              <span className="text-[11px] text-[#9BB5DB]">Error Log Retention (d)</span>
              <input
                type="number"
                min={14}
                max={365}
                disabled={!isSuperAdmin}
                value={policyDraft.retentionDaysErrors}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    retentionDaysErrors: Number(e.target.value) || 90,
                  })
                }
                className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white"
              />
            </label>

            <label className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-3 space-y-1">
              <span className="text-[11px] text-[#9BB5DB]">Resolved SOC Logs (d)</span>
              <input
                type="number"
                min={30}
                max={1095}
                disabled={!isSuperAdmin}
                value={policyDraft.retentionDaysSecurityResolved}
                onChange={(e) =>
                  setPolicyDraft({
                    ...policyDraft,
                    retentionDaysSecurityResolved: Number(e.target.value) || 365,
                  })
                }
                className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white"
              />
            </label>
          </div>

          {isSuperAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingPolicy}
                onClick={() => void executePolicySave()}
                className="sf-cta-gradient rounded-xl px-5 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{savingPolicy ? 'Saving Policy...' : 'Save Security Policy'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Incident Triage Modal */}
      {triageTarget && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Triage Security Event</h3>
              <button
                type="button"
                onClick={() => setTriageTarget(null)}
                className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#03102B]/80 p-3 text-xs space-y-1">
              <div className="font-semibold text-white">{triageTarget.title}</div>
              <div className="text-[#9BB5DB]">{triageTarget.description}</div>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[#B9C9E5]">Incident Status</span>
              <select
                value={triageStatus}
                onChange={(e) => setTriageStatus(e.target.value as SecurityIncidentStatus)}
                className="w-full rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-white"
              >
                <option value="new">New</option>
                <option value="investigating">Investigating</option>
                <option value="resolved">Resolved</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[#B9C9E5]">Investigation Notes</span>
              <textarea
                rows={3}
                value={triageNotes}
                onChange={(e) => setTriageNotes(e.target.value)}
                placeholder="Document containment or false-positive rationale..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B] p-3 text-white focus:border-cyan-400 focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTriageTarget(null)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={triageBusy}
                onClick={() => void executeTriageSave()}
                className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {triageBusy ? 'Saving...' : 'Save Triage'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
