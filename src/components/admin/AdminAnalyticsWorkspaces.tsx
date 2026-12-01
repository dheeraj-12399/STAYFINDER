import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  Download,
  Flame,
  Info,
  Play,
  Printer,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  createSavedReportApi,
  deleteSavedReportApi,
  downloadAnalyticsCsvExport,
  fetchBookingsAnalytics,
  fetchCustomersAnalytics,
  fetchExecutiveAnalytics,
  fetchFraudAnalytics,
  fetchFunnelAnalytics,
  fetchGrowthAnalytics,
  fetchLiveActivityAnalytics,
  fetchMarketAnalytics,
  fetchOwnersAnalytics,
  fetchPropertiesAnalytics,
  fetchRevenueAnalytics,
  fetchSavedReports,
  runCustomReportApi,
} from '../../lib/adminApi';
import { isStepUpError } from './AdminMfaGateModal';
import {
  AnalyticsFilterBar,
  BookingHeatmapGrid,
  DistributionListCard,
  KpiStatCard,
  SvgBarTrendChart,
} from './AdminAnalyticsPrimitives';
import type {
  AdminSavedReport,
  AdminSectionTab,
  AnalyticsFilterState,
  BookingOccupancyAnalyticsData,
  ConversionFunnelData,
  CustomReportDataset,
  CustomReportRunResult,
  CustomerIntelligenceData,
  ExecutiveAnalyticsData,
  FraudRiskAnalyticsData,
  GrowthCohortData,
  LiveActivityFeedData,
  MarketLocationData,
  OwnerIntelligenceData,
  PropertyIntelligenceData,
  RevenueAnalyticsData,
} from '../../types/admin';

interface AdminAnalyticsWorkspacesProps {
  section: AdminSectionTab;
  neighborhoods: string[];
  categories: string[];
  onNotifyToast: (msg: string) => void;
  onRequestStepUp: (retryAction: () => Promise<void>) => void;
  onNavigateSection: (tab: AdminSectionTab) => void;
}

const DEFAULT_FILTER: AnalyticsFilterState = {
  preset: '30d',
  dateFrom: '',
  dateTo: '',
  granularity: 'day',
  compare: true,
  neighborhood: 'all',
  category: 'all',
  bookingMode: 'all',
  q: '',
};

export function AdminAnalyticsWorkspaces({
  section,
  neighborhoods,
  categories,
  onNotifyToast,
  onRequestStepUp,
  onNavigateSection,
}: AdminAnalyticsWorkspacesProps) {
  const [filter, setFilter] = useState<AnalyticsFilterState>(DEFAULT_FILTER);
  const [loading, setLoading] = useState(true);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [execData, setExecData] = useState<ExecutiveAnalyticsData | null>(null);
  const [revData, setRevData] = useState<RevenueAnalyticsData | null>(null);
  const [bookData, setBookData] = useState<BookingOccupancyAnalyticsData | null>(null);
  const [custData, setCustData] = useState<CustomerIntelligenceData | null>(null);
  const [ownerData, setOwnerData] = useState<OwnerIntelligenceData | null>(null);
  const [propData, setPropData] = useState<PropertyIntelligenceData | null>(null);
  const [marketData, setMarketData] = useState<MarketLocationData | null>(null);
  const [funnelData, setFunnelData] = useState<ConversionFunnelData | null>(null);
  const [growthData, setGrowthData] = useState<GrowthCohortData | null>(null);
  const [activityData, setActivityData] = useState<LiveActivityFeedData | null>(null);
  const [fraudData, setFraudData] = useState<FraudRiskAnalyticsData | null>(null);

  // Live activity auto-poll
  const [autoPoll, setAutoPoll] = useState(true);

  // Custom Reports state
  const [savedReports, setSavedReports] = useState<AdminSavedReport[]>([]);
  const [reportDataset, setReportDataset] = useState<CustomReportDataset>('bookings');
  const [reportName, setReportName] = useState('');
  const [reportDesc, setReportDesc] = useState('');
  const [reportResult, setReportResult] = useState<CustomReportRunResult | null>(null);
  const [savingReport, setSavingReport] = useState(false);

  const triggerCsvExport = useCallback(
    async (dataset: CustomReportDataset) => {
      setExportingCsv(true);
      try {
        const { filename, csv } = await downloadAnalyticsCsvExport(dataset, filter);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        onNotifyToast(`Downloaded ${filename}.`);
      } catch (err) {
        if (isStepUpError(err)) {
          onRequestStepUp(() => triggerCsvExport(dataset));
        } else {
          onNotifyToast(err instanceof Error ? err.message : 'Unable to export CSV.');
        }
      } finally {
        setExportingCsv(false);
      }
    },
    [filter, onNotifyToast, onRequestStepUp]
  );

  const loadSectionData = useCallback(async () => {
    setLoading(true);
    try {
      switch (section) {
        case 'analytics_executive':
          setExecData(await fetchExecutiveAnalytics(filter));
          break;
        case 'analytics_revenue':
          setRevData(await fetchRevenueAnalytics(filter));
          break;
        case 'analytics_bookings':
          setBookData(await fetchBookingsAnalytics(filter));
          break;
        case 'analytics_customers':
          setCustData(await fetchCustomersAnalytics({ ...filter, limit: 25 }));
          break;
        case 'analytics_owners':
          setOwnerData(await fetchOwnersAnalytics({ ...filter, limit: 25 }));
          break;
        case 'analytics_properties':
          setPropData(await fetchPropertiesAnalytics({ ...filter, limit: 30 }));
          break;
        case 'analytics_market':
          setMarketData(await fetchMarketAnalytics(filter));
          break;
        case 'analytics_funnel':
          setFunnelData(await fetchFunnelAnalytics(filter));
          break;
        case 'analytics_growth':
          setGrowthData(await fetchGrowthAnalytics(filter));
          break;
        case 'analytics_activity':
          setActivityData(await fetchLiveActivityAnalytics(45));
          break;
        case 'analytics_fraud':
          setFraudData(await fetchFraudAnalytics(filter));
          break;
        case 'custom_reports': {
          const [reports, preview] = await Promise.all([
            fetchSavedReports(),
            runCustomReportApi({ dataset: reportDataset, filter: { ...filter, limit: 100 } }),
          ]);
          setSavedReports(reports);
          setReportResult(preview);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load analytics workspace.');
    } finally {
      setLoading(false);
    }
  }, [section, filter, reportDataset, onNotifyToast]);

  useEffect(() => {
    void loadSectionData();
  }, [loadSectionData]);

  useEffect(() => {
    if (section !== 'analytics_activity' || !autoPoll) return;
    const id = window.setInterval(() => {
      void fetchLiveActivityAnalytics(45)
        .then(setActivityData)
        .catch(() => {});
    }, 10_000);
    return () => window.clearInterval(id);
  }, [section, autoPoll]);

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reportName.trim().length < 3) {
      onNotifyToast('Enter a report name (at least 3 characters).');
      return;
    }
    setSavingReport(true);
    try {
      await createSavedReportApi({
        name: reportName.trim(),
        description: reportDesc.trim() || undefined,
        reportType: reportDataset,
        config: {
          preset: filter.preset,
          granularity: filter.granularity,
          neighborhood: filter.neighborhood,
          category: filter.category,
          bookingMode: filter.bookingMode,
        },
      });
      setReportName('');
      setReportDesc('');
      onNotifyToast('Custom report saved to StayFinder workspace.');
      setSavedReports(await fetchSavedReports());
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to save report.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleDeleteReport = async (id: string) => {
    try {
      await deleteSavedReportApi(id);
      setSavedReports((prev) => prev.filter((r) => r.id !== id));
      onNotifyToast('Saved report deleted.');
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to delete saved report.');
    }
  };

  const handleRunSavedReport = async (rep: AdminSavedReport) => {
    const ds = (['bookings', 'revenue', 'properties', 'customers', 'security'].includes(
      rep.reportType
    )
      ? rep.reportType
      : 'bookings') as CustomReportDataset;
    const cfg = (rep.config || {}) as Partial<AnalyticsFilterState>;
    const merged: AnalyticsFilterState = {
      ...filter,
      preset: cfg.preset || filter.preset,
      granularity: cfg.granularity || filter.granularity,
      neighborhood: cfg.neighborhood || 'all',
      category: cfg.category || 'all',
      bookingMode: cfg.bookingMode || 'all',
    };
    setReportDataset(ds);
    setFilter(merged);
    try {
      const res = await runCustomReportApi({ dataset: ds, filter: { ...merged, limit: 100 } });
      setReportResult(res);
      onNotifyToast(`Executed saved report "${rep.name}".`);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to run saved report.');
    }
  };

  const exportMap: Partial<Record<AdminSectionTab, CustomReportDataset>> = {
    analytics_executive: 'bookings',
    analytics_revenue: 'revenue',
    analytics_bookings: 'bookings',
    analytics_customers: 'customers',
    analytics_properties: 'properties',
    analytics_fraud: 'security',
    custom_reports: reportDataset,
  };

  return (
    <div className="space-y-6">
      {section !== 'analytics_activity' && (
        <AnalyticsFilterBar
          filter={filter}
          onChange={setFilter}
          neighborhoods={neighborhoods}
          categories={categories}
          loading={loading}
          onRefresh={() => void loadSectionData()}
          exportDataset={exportMap[section]}
          onExportCsv={(ds) => void triggerCsvExport(ds)}
          exportingCsv={exportingCsv}
          showSearch={
            section === 'analytics_customers' ||
            section === 'analytics_owners' ||
            section === 'analytics_properties'
          }
          showDimensions={
            section !== 'analytics_customers' &&
            section !== 'analytics_owners' &&
            section !== 'analytics_growth' &&
            section !== 'analytics_fraud'
          }
          showGranularity={
            section === 'analytics_executive' ||
            section === 'analytics_revenue' ||
            section === 'analytics_bookings'
          }
        />
      )}

      {/* 1. EXECUTIVE OVERVIEW ANALYTICS */}
      {section === 'analytics_executive' && execData && (
        <>
          <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-100 flex items-start gap-2.5">
            <Info className="h-4 w-4 text-cyan-300 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Live DB Window ({execData.window.dateFromLabel} → {execData.window.dateToLabel}):</span>{' '}
              {execData.dataAvailability.note}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Gross Booking Value"
              value={formatINR(execData.kpis.grossBookingValue.value)}
              deltaPct={filter.compare ? execData.kpis.grossBookingValue.deltaPct : null}
              subtext={`Avg Order ${formatINR(execData.kpis.avgBookingValue)} · ${execData.kpis.avgStayNights} nights`}
              accentClass="text-[#00D9FF]"
            />
            <KpiStatCard
              label="Platform Service Fee"
              value={formatINR(execData.kpis.platformServiceRevenue.value)}
              subtext={`GST Collected: ${formatINR(execData.kpis.platformServiceRevenue.gstCollected)}`}
              accentClass="text-emerald-300"
            />
            <KpiStatCard
              label="Confirmed Stays"
              value={execData.kpis.confirmedBookings.value}
              deltaPct={filter.compare ? execData.kpis.confirmedBookings.deltaPct : null}
              subtext={`${execData.kpis.totalBookings.value} total bookings · ${execData.kpis.cancellationRatePct}% cancel`}
            />
            <KpiStatCard
              label="Active Supply & Users"
              value={execData.kpis.publishedProperties}
              deltaPct={filter.compare ? execData.kpis.newUsers.deltaPct : null}
              subtext={`${execData.kpis.totalActiveUnits} units · ${execData.kpis.newUsers.value} new users`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
              <SvgBarTrendChart
                title="Gross Booking Value & Volume Trend"
                subtitle={`${execData.window.granularity} buckets across Visakhapatnam`}
                data={execData.trendSeries.map((pt) => ({
                  label: pt.period,
                  primary: pt.gbv,
                  secondary: pt.bookings,
                }))}
                primaryLabel="GBV"
                secondaryLabel="Bookings"
                formatPrimary={formatINR}
              />
            </div>
            <div className="lg:col-span-5">
              <DistributionListCard
                title="Top Vizag Neighborhoods"
                items={execData.neighborhoodPerformance.map((n) => ({
                  label: n.label,
                  count: n.bookings,
                  amount: n.revenue,
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Pending Verifications"
              value={execData.kpis.pendingVerifications}
              accentClass={execData.kpis.pendingVerifications > 0 ? 'text-amber-300' : 'text-white'}
            />
            <KpiStatCard label="Open Support Tickets" value={execData.kpis.openSupportTickets} />
            <KpiStatCard
              label="Open High/Crit SOC Alerts"
              value={execData.kpis.openHighSecurityAlerts}
              accentClass={execData.kpis.openHighSecurityAlerts > 0 ? 'text-rose-300' : 'text-emerald-300'}
            />
            <KpiStatCard
              label="Avg Platform Rating"
              value={`${execData.kpis.avgPlatformRating} ★`}
              subtext={`${execData.kpis.sessionsCount} tracked opt-in sessions`}
            />
          </div>
        </>
      )}

      {/* 2. REVENUE & FINANCIAL ANALYTICS */}
      {section === 'analytics_revenue' && revData && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Gross Booking Value"
              value={formatINR(revData.summary.grossBookingValue)}
              subtext={`${revData.summary.paidCount} settled payments`}
              accentClass="text-[#00D9FF]"
            />
            <KpiStatCard
              label="Platform Service Fee"
              value={formatINR(revData.summary.serviceFeeRevenue)}
              subtext={`GST: ${formatINR(revData.summary.gstCollected)}`}
              accentClass="text-emerald-300"
            />
            <KpiStatCard
              label="Total Refunded"
              value={formatINR(revData.summary.totalRefunded)}
              subtext={`${revData.summary.refundedCount} refunds · Pending: ${formatINR(revData.summary.pendingRefundValue)}`}
              accentClass="text-rose-300"
            />
            <KpiStatCard
              label="Est. Host Net Share"
              value={formatINR(revData.summary.netHostShareEstimate)}
              subtext={`Deposits Held: ${formatINR(revData.summary.depositsHeld)}`}
            />
          </div>

          <SvgBarTrendChart
            title="Revenue, Fees & Refunds Over Time"
            data={revData.trend.map((t) => ({
              label: t.period,
              primary: t.gbv,
              secondary: t.serviceFee,
            }))}
            primaryLabel="GBV"
            secondaryLabel="Platform Fee"
            formatPrimary={formatINR}
            formatSecondary={formatINR}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <DistributionListCard
              title="By Payment Method"
              items={revData.byMethod.map((m) => ({
                label: m.label,
                count: m.count,
                amount: m.amount,
              }))}
            />
            <DistributionListCard
              title="By Category"
              items={revData.byCategory.map((c) => ({
                label: c.label,
                count: c.bookings,
                amount: c.gbv,
              }))}
            />
            <DistributionListCard
              title="By Neighborhood"
              items={revData.byNeighborhood.map((n) => ({
                label: n.label,
                count: n.bookings,
                amount: n.gbv,
              }))}
            />
          </div>
        </>
      )}

      {/* 3. BOOKINGS & OCCUPANCY */}
      {section === 'analytics_bookings' && bookData && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Published Units"
              value={bookData.summary.totalUnits}
              subtext="Active verified inventory"
            />
            <KpiStatCard
              label="Booked Unit-Nights"
              value={bookData.summary.bookedUnitNights}
              accentClass="text-[#00D9FF]"
            />
            <KpiStatCard
              label="Window Occupancy Rate"
              value={`${bookData.summary.occupancyRatePct}%`}
              accentClass="text-emerald-300"
            />
            <KpiStatCard
              label="Avg Booking Lead Time"
              value={`${bookData.summary.avgBookingLeadDays} days`}
            />
          </div>

          <BookingHeatmapGrid cells={bookData.heatmap} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <DistributionListCard
              title="By Booking Status"
              items={bookData.byStatus.map((s) => ({
                label: s.label.replace(/_/g, ' '),
                count: s.count,
                amount: s.value,
              }))}
            />
            <DistributionListCard
              title="Booking Mode Split"
              items={bookData.byMode.map((m) => ({
                label: m.mode === 'instant' ? 'Instant Hold' : 'Owner Approval',
                count: m.count,
                amount: m.revenue,
                sublabel: `${m.confirmed} confirmed`,
              }))}
            />
            <DistributionListCard
              title="Stay Duration Distribution"
              items={bookData.stayLengthDistribution.map((d) => ({
                label: d.bucket,
                count: d.count,
              }))}
            />
          </div>
        </>
      )}

      {/* 4. CUSTOMER INTELLIGENCE */}
      {section === 'analytics_customers' && custData && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Total Guests"
              value={custData.summary.totalCustomers}
              subtext={`${custData.summary.newCustomersWindow} new in window`}
            />
            <KpiStatCard
              label="Verified Emails"
              value={custData.summary.verifiedCustomers}
              subtext={`${custData.summary.activeBookersWindow} active bookers`}
              accentClass="text-cyan-200"
            />
            <KpiStatCard
              label="Repeat Guest Rate"
              value={`${custData.summary.repeatCustomerRatePct}%`}
              subtext={`${custData.summary.repeatCustomers} repeat guests`}
              accentClass="text-emerald-300"
            />
            <KpiStatCard
              label="Saved Stays & Alerts"
              value={custData.summary.totalFavorites}
              subtext={`${custData.summary.totalSavedSearches} saved searches`}
            />
          </div>

          <div className="sf-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Top Guests by Confirmed Spend
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                  <tr>
                    <th className="px-3 py-2.5">Guest</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Bookings</th>
                    <th className="px-3 py-2.5">Confirmed</th>
                    <th className="px-3 py-2.5 text-right">Total Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {custData.topCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-white/5">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-white">{c.fullName}</div>
                        <div className="text-[11px] text-[#9BB5DB]">{c.email}</div>
                      </td>
                      <td className="px-3 py-2.5 capitalize text-[#D5E6FF]">{c.accountStatus}</td>
                      <td className="px-3 py-2.5 tabular-nums text-white">{c.bookingsCount}</td>
                      <td className="px-3 py-2.5 tabular-nums text-emerald-200">
                        {c.confirmedCount}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-cyan-200">
                        {formatINR(c.totalSpend)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 5. OWNER INTELLIGENCE */}
      {section === 'analytics_owners' && ownerData && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Total Property Owners"
              value={ownerData.summary.totalOwners}
              subtext={`${ownerData.summary.newOwnersWindow} joined in window`}
            />
            <KpiStatCard
              label="Owners w/ Live Stays"
              value={ownerData.summary.ownersWithPublished}
              accentClass="text-emerald-300"
            />
            <KpiStatCard
              label="Owner Window GBV"
              value={formatINR(ownerData.summary.totalOwnerGbvWindow)}
              accentClass="text-[#00D9FF]"
            />
            <KpiStatCard label="Leaderboard Rows" value={ownerData.owners.length} />
          </div>

          <div className="sf-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Host Performance Leaderboard
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                  <tr>
                    <th className="px-3 py-2.5">Owner</th>
                    <th className="px-3 py-2.5">Properties</th>
                    <th className="px-3 py-2.5">Bookings</th>
                    <th className="px-3 py-2.5">Confirm Rate</th>
                    <th className="px-3 py-2.5">Avg Rating</th>
                    <th className="px-3 py-2.5 text-right">Window GBV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {ownerData.owners.map((o) => (
                    <tr key={o.id} className="hover:bg-white/5">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-white">{o.fullName}</div>
                        <div className="text-[11px] text-[#9BB5DB]">{o.email}</div>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-white">
                        {o.publishedCount}/{o.propertiesCount} live
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-white">
                        {o.confirmedCount}/{o.bookingsCount}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-emerald-200">
                        {o.confirmationRatePct}%
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-amber-200">{o.avgRating} ★</td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#00D9FF]">
                        {formatINR(o.gbvWindow)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 6. PROPERTY INTELLIGENCE */}
      {section === 'analytics_properties' && propData && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <DistributionListCard
              title="Verification Pipeline Breakdown"
              items={propData.verificationBreakdown.map((v) => ({
                label: v.status,
                count: v.count,
              }))}
            />
            <div className="lg:col-span-2 sf-glass rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-white">
                Top Performing Stays (Views, Conversion &amp; Revenue)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                    <tr>
                      <th className="px-3 py-2">Property</th>
                      <th className="px-3 py-2">Area / Category</th>
                      <th className="px-3 py-2">Units</th>
                      <th className="px-3 py-2">Views</th>
                      <th className="px-3 py-2">Bookings</th>
                      <th className="px-3 py-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {propData.properties.map((p) => (
                      <tr key={p.id} className="hover:bg-white/5">
                        <td className="px-3 py-2">
                          <div className="font-semibold text-white">{p.name}</div>
                          <div className="text-[10px] text-[#9BB5DB]">
                            {p.listingStatus} · {p.verificationStatus}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[#D5E6FF]">
                          {p.neighborhood} · {p.category}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-white">{p.totalUnits}</td>
                        <td className="px-3 py-2 tabular-nums text-cyan-200">{p.viewsWindow}</td>
                        <td className="px-3 py-2 tabular-nums text-white">
                          {p.confirmedWindow}/{p.bookingsWindow} ({p.viewToBookPct}%)
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-[#00D9FF]">
                          {formatINR(p.revenueWindow)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 7. MARKET & LOCATION INTELLIGENCE */}
      {section === 'analytics_market' && marketData && (
        <>
          <div className="sf-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Visakhapatnam Neighborhood Supply &amp; Demand Matrix
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                  <tr>
                    <th className="px-3 py-2.5">Neighborhood</th>
                    <th className="px-3 py-2.5">Published Stays</th>
                    <th className="px-3 py-2.5">Units</th>
                    <th className="px-3 py-2.5">Avg Rate</th>
                    <th className="px-3 py-2.5">Bookings</th>
                    <th className="px-3 py-2.5">Avg Rating</th>
                    <th className="px-3 py-2.5 text-right">Window Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {marketData.neighborhoods.map((n) => (
                    <tr key={n.neighborhood} className="hover:bg-white/5">
                      <td className="px-3 py-2.5 font-semibold text-white">{n.neighborhood}</td>
                      <td className="px-3 py-2.5 tabular-nums text-cyan-200">
                        {n.publishedProperties}/{n.totalProperties}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-white">{n.totalUnits}</td>
                      <td className="px-3 py-2.5 tabular-nums text-white">
                        {formatINR(n.avgNightlyPrice)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-white">
                        {n.confirmedWindow}/{n.bookingsWindow}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-amber-200">{n.avgRating} ★</td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#00D9FF]">
                        {formatINR(n.revenueWindow)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <DistributionListCard
              title="Revenue & Supply by Category"
              items={marketData.categories.map((c) => ({
                label: c.category,
                count: c.bookings,
                amount: c.revenue,
                sublabel: `${c.properties} stays`,
              }))}
            />
            <DistributionListCard
              title="Opt-In Search Demand Signals"
              items={marketData.searchDemand.map((s) => ({
                label: `${s.area} · ${s.category}`,
                count: s.searches,
              }))}
              emptyText="No opt-in search telemetry recorded in window."
            />
          </div>
        </>
      )}

      {/* 8. CONVERSION FUNNEL */}
      {section === 'analytics_funnel' && funnelData && (
        <>
          <div className="sf-glass rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Guest Discovery-to-Confirmed Booking Funnel
                </h3>
                <p className="text-xs text-[#9BB5DB]">
                  {funnelData.authSignups} sign-ups · {funnelData.expiredAbandonedHolds} expired unpaid holds
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {funnelData.stages.map((st) => (
                <div key={st.stage} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{st.stage}</span>
                    <span className="tabular-nums text-[#D5E6FF]">
                      <strong className="text-white">{st.count.toLocaleString('en-IN')}</strong> ·{' '}
                      {st.pctOfTop}% of top · Step conv {st.stepConversionPct}%
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-white/10 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(2, Math.min(100, st.pctOfTop))}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-[#0066FF] to-[#00D9FF]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <DistributionListCard
              title="Telemetry Device Breakdown"
              items={funnelData.deviceBreakdown.map((d) => ({
                label: d.device,
                count: d.count,
              }))}
            />
            <DistributionListCard
              title="Top Traffic Referrers"
              items={funnelData.referrerBreakdown.map((r) => ({
                label: r.domain,
                count: r.count,
              }))}
            />
          </div>
        </>
      )}

      {/* 9. GROWTH & COHORT RETENTION */}
      {section === 'analytics_growth' && growthData && (
        <>
          <SvgBarTrendChart
            title="12-Month Platform Growth (Confirmed Bookings & GBV)"
            data={growthData.monthlyGrowth.map((m) => ({
              label: m.month,
              primary: m.gbv,
              secondary: m.confirmedBookings,
            }))}
            primaryLabel="GBV"
            secondaryLabel="Confirmed Bookings"
            formatPrimary={formatINR}
          />

          <div className="sf-glass rounded-3xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Monthly Guest Cohort Booking Retention (M0 → M3)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                  <tr>
                    <th className="px-3 py-2.5">Signup Cohort</th>
                    <th className="px-3 py-2.5">Guests</th>
                    <th className="px-3 py-2.5">Month 0 Booked</th>
                    <th className="px-3 py-2.5">Month 1 Retained</th>
                    <th className="px-3 py-2.5">Month 2 Retained</th>
                    <th className="px-3 py-2.5">Month 3 Retained</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 tabular-nums">
                  {growthData.cohorts.map((c) => (
                    <tr key={c.cohortMonth} className="hover:bg-white/5">
                      <td className="px-3 py-2.5 font-mono text-white">{c.cohortMonth}</td>
                      <td className="px-3 py-2.5 text-white">{c.cohortSize}</td>
                      <td className="px-3 py-2.5 text-cyan-200">
                        {c.m0Booked} ({c.m0Pct}%)
                      </td>
                      <td className="px-3 py-2.5 text-emerald-200">
                        {c.m1Retained} ({c.m1Pct}%)
                      </td>
                      <td className="px-3 py-2.5 text-emerald-200">
                        {c.m2Retained} ({c.m2Pct}%)
                      </td>
                      <td className="px-3 py-2.5 text-emerald-200">
                        {c.m3Retained} ({c.m3Pct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* 10. LIVE ACTIVITY STREAM */}
      {section === 'analytics_activity' && (
        <div className="space-y-4">
          <div className="sf-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Flame className="h-5 w-5 text-cyan-300" />
                <span>Live Platform Activity Stream</span>
              </h2>
              <p className="text-xs text-[#9BB5DB]">
                Real-time unified stream across Bookings, Payments, Admin Audit, Security Events, and Telemetry.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#D5E6FF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPoll}
                  onChange={(e) => setAutoPoll(e.target.checked)}
                  className="rounded border-cyan-400/40 bg-[#03102B] text-cyan-400"
                />
                <span>Auto-refresh (10s)</span>
              </label>
              <button
                type="button"
                onClick={() => void loadSectionData()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cyan-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="sf-glass rounded-3xl p-5 space-y-2.5">
            {!activityData?.items.length ? (
              <p className="text-xs text-[#9BB5DB] py-6 text-center">No recent events recorded.</p>
            ) : (
              activityData.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#03102B]/70 px-4 py-3 text-xs"
                >
                  <div className="flex items-start gap-3">
                    <span className="rounded-md border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-200 shrink-0">
                      {item.stream}
                    </span>
                    <div>
                      <div className="font-semibold text-white">{item.title}</div>
                      <div className="text-[11px] text-[#9BB5DB]">{item.detail}</div>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-[#9BB5DB] shrink-0">
                    {new Date(item.timestamp).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 11. FRAUD & RISK ANALYTICS */}
      {section === 'analytics_fraud' && fraudData && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiStatCard
              label="Serial Cancellers / Expired"
              value={fraudData.signals.serialCancellersCount}
              accentClass={
                fraudData.signals.serialCancellersCount > 0 ? 'text-amber-300' : 'text-emerald-300'
              }
            />
            <KpiStatCard
              label="Multi-Hold Spikes"
              value={fraudData.signals.activeHoldSpikesCount}
              subtext="Users with >= 2 active unpaid holds"
            />
            <KpiStatCard
              label="High-Refund Owners"
              value={fraudData.signals.highRefundOwnersCount}
            />
            <KpiStatCard
              label="Blocked Threat Signals"
              value={fraudData.signals.recentFraudEventsCount}
              accentClass={
                fraudData.signals.recentFraudEventsCount > 0 ? 'text-rose-300' : 'text-emerald-300'
              }
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="sf-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-300" />
                  <span>Repeat Cancellations &amp; Expired Holds</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateSection('users')}
                  className="text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  Open Users Moderation →
                </button>
              </div>
              {fraudData.serialCancellers.length === 0 ? (
                <p className="text-xs text-[#9BB5DB] py-4">No anomalous repeat cancellers detected.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {fraudData.serialCancellers.map((u) => (
                    <div
                      key={u.user_id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2"
                    >
                      <div>
                        <div className="font-semibold text-white">{u.full_name}</div>
                        <div className="text-[11px] text-[#9BB5DB]">{u.email}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-rose-200 font-semibold">
                          {u.cancelled_bookings} cancelled · {u.expired_bookings} expired
                        </div>
                        <div className="text-[10px] text-[#9BB5DB]">{u.total_bookings} total</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sf-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-300" />
                  <span>Recent Blocked Security Signals</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateSection('soc')}
                  className="text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  Open SOC Triage →
                </button>
              </div>
              {fraudData.recentBlockedSignals.length === 0 ? (
                <p className="text-xs text-[#9BB5DB] py-4">No blocked fraud/rate-limit events.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {fraudData.recentBlockedSignals.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2"
                    >
                      <div>
                        <div className="font-semibold text-white">{s.title}</div>
                        <div className="text-[10px] font-mono text-cyan-200">
                          {s.eventType} · {s.ipAddress || 'n/a'}
                        </div>
                      </div>
                      <span className="text-[10px] uppercase font-bold text-amber-200">
                        {s.severity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* 12. CUSTOM SAVED REPORTS & EXPORTS */}
      {section === 'custom_reports' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sf-print-hide">
            <form
              onSubmit={handleSaveReport}
              className="lg:col-span-5 sf-glass rounded-3xl p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <BookmarkPlus className="h-4 w-4 text-cyan-300" />
                <span>Report Builder &amp; Saved Presets</span>
              </h3>
              <label className="block space-y-1 text-xs">
                <span className="text-[#B9C9E5]">Dataset Source</span>
                <select
                  value={reportDataset}
                  onChange={(e) => setReportDataset(e.target.value as CustomReportDataset)}
                  className="w-full rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-white"
                >
                  <option value="bookings">Bookings Ledger</option>
                  <option value="revenue">Payments &amp; Revenue Ledger</option>
                  <option value="properties">Property Performance</option>
                  <option value="customers">Customer Accounts</option>
                  <option value="security">Security Events Feed</option>
                </select>
              </label>
              <input
                type="text"
                value={reportName}
                onChange={(e) => setReportName(e.target.value)}
                placeholder="Saved report title (e.g. Rushikonda 30d Bookings)"
                className="w-full rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder="Optional description..."
                className="w-full rounded-xl border border-white/15 bg-[#03102B] px-3 py-2 text-xs text-white"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingReport}
                  className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{savingReport ? 'Saving...' : 'Save Current Report'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={() => void triggerCsvExport(reportDataset)}
                  className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Step-Up CSV Export</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>
            </form>

            <div className="lg:col-span-7 sf-glass rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-cyan-300" />
                <span>Saved Admin Reports ({savedReports.length})</span>
              </h3>
              {savedReports.length === 0 ? (
                <p className="text-xs text-[#9BB5DB] py-6">
                  No saved custom reports yet. Configure filters above and save a preset.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {savedReports.map((rep) => (
                    <div
                      key={rep.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#03102B]/75 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{rep.name}</div>
                        <div className="text-[11px] text-[#9BB5DB] truncate">
                          Dataset: <span className="font-mono text-cyan-200">{rep.reportType}</span> · By{' '}
                          {rep.authorName}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRunSavedReport(rep)}
                          className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 inline-flex items-center gap-1"
                        >
                          <Play className="h-3 w-3" />
                          <span>Run</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteReport(rep.id)}
                          aria-label={`Delete ${rep.name}`}
                          className="rounded-lg border border-rose-400/35 bg-rose-500/15 p-1.5 text-rose-200"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {reportResult && (
            <div className="sf-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">
                  Report Preview: <span className="capitalize text-cyan-200">{reportResult.dataset}</span> (
                  {reportResult.rows.length} rows)
                </h3>
                <span className="text-[11px] text-[#9BB5DB]">
                  {reportResult.window.dateFromLabel} → {reportResult.window.dateToLabel}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#03102B]/90 text-[11px] uppercase text-[#9BB5DB] border-b border-white/10">
                    <tr>
                      {reportResult.columns.map((col) => (
                        <th key={col} className="px-3 py-2 whitespace-nowrap">
                          {col.replace(/_/g, ' ')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {reportResult.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={reportResult.columns.length}
                          className="px-4 py-8 text-center text-[#9BB5DB]"
                        >
                          No matching rows in selected window.
                        </td>
                      </tr>
                    ) : (
                      reportResult.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-white/5">
                          {reportResult.columns.map((col) => (
                            <td key={col} className="px-3 py-2 text-[#E5EEFF] whitespace-nowrap">
                              {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
