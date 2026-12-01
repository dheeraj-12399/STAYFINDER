import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { formatINR } from '../../lib/api';
import type {
  AnalyticsDatePreset,
  AnalyticsFilterState,
  AnalyticsGranularity,
  CustomReportDataset,
} from '../../types/admin';

interface AnalyticsFilterBarProps {
  filter: AnalyticsFilterState;
  onChange: (next: AnalyticsFilterState) => void;
  neighborhoods: string[];
  categories: string[];
  loading?: boolean;
  onRefresh: () => void;
  exportDataset?: CustomReportDataset;
  onExportCsv?: (dataset: CustomReportDataset) => void;
  exportingCsv?: boolean;
  showSearch?: boolean;
  showDimensions?: boolean;
  showGranularity?: boolean;
}

const PRESET_OPTIONS: Array<{ value: AnalyticsDatePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: '90d', label: 'Last 90 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_year', label: 'This Year' },
  { value: 'custom', label: 'Custom Range' },
];

export function AnalyticsFilterBar({
  filter,
  onChange,
  neighborhoods,
  categories,
  loading,
  onRefresh,
  exportDataset,
  onExportCsv,
  exportingCsv,
  showSearch = false,
  showDimensions = true,
  showGranularity = true,
}: AnalyticsFilterBarProps) {
  return (
    <div className="sf-glass rounded-2xl p-4 space-y-3 sf-print-hide">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Date preset"
            value={filter.preset}
            onChange={(e) =>
              onChange({ ...filter, preset: e.target.value as AnalyticsDatePreset })
            }
            className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
          >
            {PRESET_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          {filter.preset === 'custom' && (
            <>
              <input
                type="date"
                aria-label="Date from"
                value={filter.dateFrom}
                onChange={(e) => onChange({ ...filter, dateFrom: e.target.value })}
                className="rounded-xl border border-white/15 bg-[#03102B]/90 px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
              <span className="text-xs text-[#9BB5DB]">to</span>
              <input
                type="date"
                aria-label="Date to"
                value={filter.dateTo}
                onChange={(e) => onChange({ ...filter, dateTo: e.target.value })}
                className="rounded-xl border border-white/15 bg-[#03102B]/90 px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </>
          )}

          {showGranularity && (
            <select
              aria-label="Granularity"
              value={filter.granularity}
              onChange={(e) =>
                onChange({ ...filter, granularity: e.target.value as AnalyticsGranularity })
              }
              className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="quarter">Quarterly</option>
              <option value="year">Yearly</option>
            </select>
          )}

          {showDimensions && (
            <>
              <select
                aria-label="Neighborhood filter"
                value={filter.neighborhood}
                onChange={(e) => onChange({ ...filter, neighborhood: e.target.value })}
                className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="all">All Vizag Areas</option>
                {neighborhoods.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>

              <select
                aria-label="Category filter"
                value={filter.category}
                onChange={(e) => onChange({ ...filter, category: e.target.value })}
                className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Booking mode filter"
                value={filter.bookingMode}
                onChange={(e) => onChange({ ...filter, bookingMode: e.target.value })}
                className="rounded-xl border border-white/15 bg-[#03102B]/90 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="all">All Booking Modes</option>
                <option value="instant">Instant Booking</option>
                <option value="owner_approval">Owner Approval</option>
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200 hover:border-cyan-400/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {exportDataset && onExportCsv && (
            <button
              type="button"
              disabled={exportingCsv}
              onClick={() => onExportCsv(exportDataset)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exportingCsv ? 'Exporting...' : 'CSV Export'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
        {showSearch ? (
          <div className="relative w-64">
            <Search className="h-3.5 w-3.5 text-[#9BB5DB] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filter.q}
              onChange={(e) => onChange({ ...filter, q: e.target.value })}
              placeholder="Filter table records..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 pl-8 pr-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
        ) : (
          <div />
        )}

        <label className="inline-flex items-center gap-2 text-[11px] text-[#B9C9E5] cursor-pointer">
          <input
            type="checkbox"
            checked={filter.compare}
            onChange={(e) => onChange({ ...filter, compare: e.target.checked })}
            className="rounded border-cyan-400/40 bg-[#03102B] text-cyan-400"
          />
          <span>Compare vs prior period</span>
        </label>
      </div>
    </div>
  );
}

interface KpiStatCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  deltaPct?: number | null;
  accentClass?: string;
}

export function KpiStatCard({
  label,
  value,
  subtext,
  deltaPct,
  accentClass = 'text-white',
}: KpiStatCardProps) {
  const positive = typeof deltaPct === 'number' && deltaPct >= 0;
  return (
    <div className="sf-glass rounded-2xl p-4 space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium text-[#9BB5DB]">{label}</span>
        {typeof deltaPct === 'number' && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
              positive
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
            }`}
          >
            {positive ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {positive ? '+' : ''}
            {deltaPct}%
          </span>
        )}
      </div>
      <div className={`font-display text-2xl font-bold tabular-nums ${accentClass}`}>{value}</div>
      {subtext && <div className="text-[11px] text-[#9BB5DB] leading-snug">{subtext}</div>}
    </div>
  );
}

export interface TrendBarDatum {
  label: string;
  primary: number;
  secondary?: number;
}

export function SvgBarTrendChart({
  title,
  subtitle,
  data,
  primaryLabel,
  secondaryLabel,
  formatPrimary = (n) => String(n),
  formatSecondary = (n) => String(n),
}: {
  title: string;
  subtitle?: string;
  data: TrendBarDatum[];
  primaryLabel: string;
  secondaryLabel?: string;
  formatPrimary?: (v: number) => string;
  formatSecondary?: (v: number) => string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(1, ...data.map((d) => d.primary));
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="sf-glass rounded-3xl p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-white">{title}</h3>
          {subtitle && <p className="text-[11px] text-[#9BB5DB]">{subtitle}</p>}
        </div>
        {hovered ? (
          <div className="rounded-xl border border-cyan-400/35 bg-[#03102B]/90 px-3 py-1 text-[11px] text-white tabular-nums">
            <span className="text-cyan-200 font-semibold">{hovered.label}:</span>{' '}
            <span>{primaryLabel}: {formatPrimary(hovered.primary)}</span>
            {secondaryLabel && hovered.secondary !== undefined && (
              <span className="text-[#9BB5DB] ml-2">
                · {secondaryLabel}: {formatSecondary(hovered.secondary)}
              </span>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-[#9BB5DB]">{data.length} buckets</div>
        )}
      </div>

      {data.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#9BB5DB]">
          No recorded activity in the selected window.
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-end gap-1.5 h-44 pt-4 px-1 border-b border-white/10">
            {data.map((pt, idx) => {
              const pct = Math.max(4, Math.round((pt.primary / maxVal) * 100));
              const active = hoveredIdx === idx;
              return (
                <button
                  key={`${pt.label}-${idx}`}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  aria-label={`${pt.label}: ${formatPrimary(pt.primary)}`}
                  className="flex-1 h-full flex flex-col items-center justify-end group focus:outline-none"
                >
                  <div
                    style={{ height: `${pct}%` }}
                    className={`w-full max-w-[34px] rounded-t-md transition-all ${
                      active
                        ? 'bg-[#00D9FF] shadow-[0_0_14px_rgba(0,217,255,0.6)]'
                        : 'bg-gradient-to-t from-[#0066FF] to-[#00C8FF] opacity-85 group-hover:opacity-100'
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#9BB5DB] font-mono">
            <span>{data[0]?.label}</span>
            {data.length > 2 && <span>{data[Math.floor(data.length / 2)]?.label}</span>}
            <span>{data[data.length - 1]?.label}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function DistributionListCard({
  title,
  items,
  emptyText = 'No records in selected range.',
}: {
  title: string;
  items: Array<{ label: string; count: number; amount?: number; sublabel?: string }>;
  emptyText?: string;
}) {
  const maxCount = Math.max(1, ...items.map((i) => i.count || i.amount || 0));
  return (
    <div className="sf-glass rounded-3xl p-5 space-y-3">
      <h3 className="font-display text-sm font-bold text-white">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-[#9BB5DB] py-4">{emptyText}</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const metric = item.count > 0 ? item.count : item.amount || 0;
            const widthPct = Math.max(4, Math.round((metric / maxCount) * 100));
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-white truncate">{item.label}</span>
                  <span className="text-[#B9C9E5] tabular-nums shrink-0">
                    {item.count.toLocaleString('en-IN')}
                    {item.amount !== undefined ? ` · ${formatINR(item.amount)}` : ''}
                    {item.sublabel ? ` (${item.sublabel})` : ''}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    style={{ width: `${widthPct}%` }}
                    className="h-full rounded-full bg-gradient-to-r from-[#087BFF] to-[#00D9FF]"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const DOW_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function BookingHeatmapGrid({
  cells,
}: {
  cells: Array<{ dow: number; hour: number; count: number }>;
}) {
  const lookup = new Map<string, number>();
  let max = 1;
  for (const c of cells) {
    lookup.set(`${c.dow}-${c.hour}`, c.count);
    if (c.count > max) max = c.count;
  }

  return (
    <div className="sf-glass rounded-3xl p-5 space-y-3 overflow-x-auto">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display text-sm font-bold text-white">
            7 × 24 Booking Demand Heatmap (IST / Asia-Kolkata)
          </h3>
          <p className="text-[11px] text-[#9BB5DB]">
            Darker cyan cells show peak Visakhapatnam guest booking hours.
          </p>
        </div>
      </div>

      <div className="min-w-[640px] space-y-1">
        <div className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 text-[9px] text-[#9BB5DB] font-mono">
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="text-center">
              {h % 3 === 0 ? `${String(h).padStart(2, '0')}` : ''}
            </div>
          ))}
        </div>

        {DOW_LABELS.map((dayName, dow) => (
          <div key={dayName} className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 items-center">
            <div className="text-[10px] font-semibold text-[#C7D7F2]">{dayName}</div>
            {Array.from({ length: 24 }, (_, hour) => {
              const cnt = lookup.get(`${dow}-${hour}`) || 0;
              const ratio = cnt / max;
              const bg =
                cnt === 0
                  ? 'bg-white/5'
                  : ratio < 0.25
                    ? 'bg-cyan-500/25'
                    : ratio < 0.6
                      ? 'bg-cyan-500/55'
                      : 'bg-[#00D9FF]';
              return (
                <div
                  key={hour}
                  title={`${dayName} ${String(hour).padStart(2, '0')}:00 IST — ${cnt} bookings`}
                  className={`h-4 rounded ${bg} border border-white/5`}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
