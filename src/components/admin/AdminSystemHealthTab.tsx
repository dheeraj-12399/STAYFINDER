import { useCallback, useEffect, useState } from 'react';
import {
  Database,
  HardDrive,
  HeartPulse,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import { isStepUpError } from './AdminMfaGateModal';
import { KpiStatCard, SvgBarTrendChart } from './AdminAnalyticsPrimitives';
import {
  fetchSystemHealthDiagnostics,
  triggerRetentionPruneApi,
} from '../../lib/adminApi';
import type { SystemHealthDiagnosticsData } from '../../types/admin';

interface AdminSystemHealthTabProps {
  isSuperAdmin: boolean;
  onNotifyToast: (msg: string) => void;
  onRequestStepUp: (retryAction: () => Promise<void>) => void;
}

export function AdminSystemHealthTab({
  isSuperAdmin,
  onNotifyToast,
  onRequestStepUp,
}: AdminSystemHealthTabProps) {
  const [data, setData] = useState<SystemHealthDiagnosticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [pruning, setPruning] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSystemHealthDiagnostics();
      setData(res);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load system health diagnostics.');
    } finally {
      setLoading(false);
    }
  }, [onNotifyToast]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const executePrune = async () => {
    setPruning(true);
    try {
      const res = await triggerRetentionPruneApi();
      onNotifyToast(
        `Pruned ${res.prunedAnalytics} analytics, ${res.prunedErrors} error, and ${res.prunedSecurityResolved} resolved SOC rows.`
      );
      await loadHealth();
    } catch (err) {
      if (isStepUpError(err)) {
        onRequestStepUp(() => executePrune());
      } else {
        onNotifyToast(err instanceof Error ? err.message : 'Unable to prune telemetry logs.');
      }
    } finally {
      setPruning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="sf-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <HeartPulse className="h-5 w-5 text-cyan-300" />
            <span>System Health &amp; Telemetry Diagnostics</span>
          </h2>
          <p className="text-xs text-[#9BB5DB]">
            PostgreSQL connection pool, Supabase Storage posture, 14-day error trends, and telemetry
            retention pruning.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadHealth()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 hover:border-cyan-400/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              disabled={pruning}
              onClick={() => void executePrune()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{pruning ? 'Pruning...' : 'Prune Expired Telemetry'}</span>
            </button>
          )}
        </div>
      </div>

      {loading && !data ? (
        <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
          Running PostgreSQL and runtime diagnostics...
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="PostgreSQL Status"
              value={data.databaseHealth.connected ? 'Connected' : 'Degraded'}
              subtext={`Query roundtrip: ${data.queryLatencyMs} ms`}
              accentClass={data.databaseHealth.connected ? 'text-emerald-300' : 'text-rose-300'}
            />
            <KpiStatCard
              label="Pool Connections"
              value={
                data.poolStats
                  ? `${data.poolStats.totalCount - data.poolStats.idleCount} / ${data.poolStats.totalCount}`
                  : 'N/A'
              }
              subtext={
                data.poolStats
                  ? `${data.poolStats.idleCount} idle · ${data.poolStats.waitingCount} waiting`
                  : 'Pool unavailable'
              }
            />
            <KpiStatCard
              label="Runtime Memory (RSS)"
              value={`${data.memoryMb.rss} MB`}
              subtext={`Heap ${data.memoryMb.heapUsed}/${data.memoryMb.heapTotal} MB · ${data.nodeVersion}`}
            />
            <KpiStatCard
              label="Errors (Last 24h)"
              value={data.telemetryCounts.errors24h}
              subtext={`${data.telemetryCounts.serverErrors24h} server (${data.telemetryCounts.server5xx24h} 5xx) · ${data.telemetryCounts.clientErrors24h} client`}
              accentClass={data.telemetryCounts.server5xx24h > 0 ? 'text-rose-300' : 'text-cyan-200'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
              <SvgBarTrendChart
                title="14-Day Error Volume (Server + Client)"
                subtitle="Telemetry captured in public.error_events"
                data={data.errorTrend14d.map((d) => ({
                  label: d.day.slice(5),
                  primary: d.serverCount + d.clientCount,
                  secondary: d.serverCount,
                }))}
                primaryLabel="Total Errors"
                secondaryLabel="Server Errors"
              />
            </div>

            <div className="lg:col-span-5 sf-glass rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Server className="h-4 w-4 text-cyan-300" />
                <span>Infrastructure &amp; Retention Summary</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2">
                  <span className="text-[#9BB5DB] flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-cyan-300" /> Database Size
                  </span>
                  <span className="text-white font-semibold tabular-nums">
                    {data.databasePosture?.databaseSizePretty || 'N/A'}
                  </span>
                </div>
                <div className="flex justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2">
                  <span className="text-[#9BB5DB] flex items-center gap-1.5">
                    <HardDrive className="h-3.5 w-3.5 text-cyan-300" /> Storage Bucket
                  </span>
                  <span className="text-white font-semibold">
                    {data.databasePosture?.storageBucket.name || 'stayfinder-images'} (
                    {data.databasePosture?.storageBucket.exists ? 'Ready' : 'Missing'})
                  </span>
                </div>
                <div className="flex justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2">
                  <span className="text-[#9BB5DB]">Analytics / SOC / Audit Rows</span>
                  <span className="text-white tabular-nums">
                    {data.telemetryCounts.analyticsRowsTotal} /{' '}
                    {data.telemetryCounts.securityEventsTotal} /{' '}
                    {data.telemetryCounts.auditLogsTotal}
                  </span>
                </div>
                <div className="flex justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2">
                  <span className="text-[#9BB5DB]">Retention Policy</span>
                  <span className="text-cyan-200 tabular-nums">
                    {data.retentionPolicy.analyticsDays}d analytics ·{' '}
                    {data.retentionPolicy.errorDays}d errors ·{' '}
                    {data.retentionPolicy.resolvedSecurityDays}d SOC
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="sf-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Top Error Routes (Last 7 Days)
            </h3>
            {data.topErrorRoutes.length === 0 ? (
              <p className="text-xs text-[#9BB5DB] py-4">No errors recorded in the last 7 days.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                    <tr>
                      <th className="px-3 py-2">Route</th>
                      <th className="px-3 py-2">Source</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Count</th>
                      <th className="px-3 py-2">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {data.topErrorRoutes.map((r, idx) => (
                      <tr key={`${r.route}-${idx}`} className="hover:bg-white/5">
                        <td className="px-3 py-2 font-mono text-cyan-200">{r.route}</td>
                        <td className="px-3 py-2 capitalize text-white">{r.source}</td>
                        <td className="px-3 py-2 tabular-nums text-amber-200">
                          {r.statusCode ?? '—'}
                        </td>
                        <td className="px-3 py-2 tabular-nums font-bold text-white">{r.count}</td>
                        <td className="px-3 py-2 text-[#9BB5DB]">
                          {new Date(r.lastSeen).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
