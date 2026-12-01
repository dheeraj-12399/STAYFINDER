import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarCheck,
  CreditCard,
  FileSpreadsheet,
  Filter,
  Flame,
  HeartPulse,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  MapPin,
  Megaphone,
  Menu,
  MessageSquareWarning,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  claimAdminBootstrapApi,
  fetchAdminBootstrapStatus,
  fetchAdminMfaStatus,
} from '../lib/adminApi';
import type {
  AdminBootstrapStatus,
  AdminMfaStatus,
  AdminSectionTab,
} from '../types/admin';
import type { UserProfile } from '../types/stayfinder';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminVerificationTab } from './admin/AdminVerificationTab';
import { AdminPropertiesTab } from './admin/AdminPropertiesTab';
import { AdminUsersTab } from './admin/AdminUsersTab';
import { AdminBookingsTab } from './admin/AdminBookingsTab';
import { AdminPaymentsTab } from './admin/AdminPaymentsTab';
import { AdminReviewsTab } from './admin/AdminReviewsTab';
import { AdminSupportTab } from './admin/AdminSupportTab';
import { AdminNotificationsTab } from './admin/AdminNotificationsTab';
import { AdminAuditLogsTab } from './admin/AdminAuditLogsTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';
import { AdminAnalyticsWorkspaces } from './admin/AdminAnalyticsWorkspaces';
import { AdminSocCenterTab } from './admin/AdminSocCenterTab';
import { AdminSystemHealthTab } from './admin/AdminSystemHealthTab';
import {
  AdminMfaEnrollModal,
  AdminStepUpReauthModal,
} from './admin/AdminMfaGateModal';

interface AdminDashboardProps {
  user: UserProfile | null;
  categories: string[];
  neighborhoods: string[];
  onOpenAuth: (role?: 'customer' | 'owner') => void;
  onUserUpdated: (user: UserProfile) => void;
  onDataChanged: () => void;
  onNotifyToast: (msg: string) => void;
}

const ADMIN_NAV_GROUPS: Array<{
  title: string;
  items: Array<{
    id: AdminSectionTab;
    label: string;
    icon: typeof LayoutDashboard;
  }>;
}> = [
  {
    title: 'Marketplace Operations',
    items: [
      { id: 'overview', label: 'Ops Overview', icon: LayoutDashboard },
      { id: 'verification', label: 'Verification Queue', icon: ShieldCheck },
      { id: 'properties', label: 'Properties', icon: Building2 },
      { id: 'users', label: 'Users & Sessions', icon: Users },
      { id: 'bookings', label: 'Bookings', icon: CalendarCheck },
      { id: 'payments', label: 'Payments & Refunds', icon: CreditCard },
      { id: 'reviews', label: 'Reviews', icon: MessageSquareWarning },
      { id: 'support', label: 'Support Tickets', icon: LifeBuoy },
      { id: 'notifications', label: 'Announcements', icon: Megaphone },
    ],
  },
  {
    title: 'Analytics & BI Command',
    items: [
      { id: 'analytics_executive', label: 'Executive KPIs', icon: BarChart3 },
      { id: 'analytics_revenue', label: 'Revenue & Finance', icon: IndianRupee },
      { id: 'analytics_bookings', label: 'Occupancy & Heatmap', icon: CalendarCheck },
      { id: 'analytics_customers', label: 'Customer Intel', icon: Users },
      { id: 'analytics_owners', label: 'Host Performance', icon: UserCheck },
      { id: 'analytics_properties', label: 'Property Intel', icon: Building2 },
      { id: 'analytics_market', label: 'Vizag Market & Areas', icon: MapPin },
      { id: 'analytics_funnel', label: 'Conversion Funnel', icon: Filter },
      { id: 'analytics_growth', label: 'Growth & Cohorts', icon: TrendingUp },
      { id: 'analytics_activity', label: 'Live Stream', icon: Flame },
      { id: 'analytics_fraud', label: 'Fraud & Risk Signals', icon: ShieldAlert },
      { id: 'custom_reports', label: 'Saved Reports & CSV', icon: FileSpreadsheet },
    ],
  },
  {
    title: 'Security & Platform Health',
    items: [
      { id: 'soc', label: 'Security Ops (SOC)', icon: ShieldAlert },
      { id: 'system_health', label: 'System Health & Logs', icon: HeartPulse },
      { id: 'audit', label: 'Immutable Audit Trail', icon: ScrollText },
      { id: 'settings', label: 'Settings & Catalog', icon: Settings },
    ],
  },
];

const ANALYTICS_TABS = new Set<AdminSectionTab>([
  'analytics_executive',
  'analytics_revenue',
  'analytics_bookings',
  'analytics_customers',
  'analytics_owners',
  'analytics_properties',
  'analytics_market',
  'analytics_funnel',
  'analytics_growth',
  'analytics_activity',
  'analytics_fraud',
  'custom_reports',
]);

export function AdminDashboard({
  user,
  categories,
  neighborhoods,
  onOpenAuth,
  onUserUpdated,
  onDataChanged,
  onNotifyToast,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSectionTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [bootstrapStatus, setBootstrapStatus] = useState<AdminBootstrapStatus | null>(null);
  const [checkingBootstrap, setCheckingBootstrap] = useState(false);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [claimingBootstrap, setClaimingBootstrap] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const [mfaStatus, setMfaStatus] = useState<AdminMfaStatus | null>(null);
  const [mfaEnrollOpen, setMfaEnrollOpen] = useState(false);
  const [stepUpRetry, setStepUpRetry] = useState<(() => Promise<void>) | null>(null);

  const checkBootstrap = useCallback(async () => {
    if (!user || user.isAdmin) {
      setBootstrapStatus(null);
      return;
    }
    setCheckingBootstrap(true);
    try {
      const status = await fetchAdminBootstrapStatus();
      setBootstrapStatus(status);
    } catch {
      setBootstrapStatus(null);
    } finally {
      setCheckingBootstrap(false);
    }
  }, [user]);

  const loadMfaStatus = useCallback(async () => {
    if (!user?.isAdmin) {
      setMfaStatus(null);
      return;
    }
    try {
      const st = await fetchAdminMfaStatus();
      setMfaStatus(st);
    } catch {
      setMfaStatus(null);
    }
  }, [user]);

  useEffect(() => {
    void checkBootstrap();
    void loadMfaStatus();
  }, [checkBootstrap, loadMfaStatus]);

  const requestStepUp = useCallback((retryFn: () => Promise<void>) => {
    setStepUpRetry(() => retryFn);
  }, []);

  const handleClaimBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootstrapError(null);
    setClaimingBootstrap(true);
    try {
      const res = await claimAdminBootstrapApi(bootstrapSecret.trim());
      setBootstrapSecret('');
      onUserUpdated(res.user);
      onNotifyToast('Initial Platform Super Admin initialized.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to claim initial administrator access.';
      setBootstrapError(msg);
    } finally {
      setClaimingBootstrap(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="sf-glass-glow rounded-3xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-cyan-400/50 bg-cyan-500/15 text-[#00D9FF]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            StayFinder Administrator Console
          </h1>
          <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
            Sign in with your verified administrator account to access platform governance, property
            verification, 14-workspace analytics, and SOC security controls.
          </p>
          <button
            type="button"
            onClick={() => onOpenAuth('customer')}
            className="sf-cta-gradient rounded-full px-7 py-3 text-sm font-semibold text-white"
          >
            Sign In to Continue
          </button>
        </div>
      </div>
    );
  }

  if (!user.isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="sf-glass-glow rounded-3xl p-8 space-y-5">
          {checkingBootstrap ? (
            <div className="py-8 text-center text-xs text-[#9BB5DB]">
              Verifying administrator permissions...
            </div>
          ) : bootstrapStatus?.canBootstrap ? (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/50 bg-cyan-500/15 text-[#00D9FF]">
                  <KeyRound className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-bold text-white">
                    Initialize Platform Super Admin
                  </h1>
                  <p className="text-xs text-[#B9C9E5]">
                    One-time founder setup for <strong>{user.email}</strong>
                  </p>
                </div>
              </div>
              <p className="text-xs text-[#B9C9E5] leading-relaxed">
                No active administrators exist yet. Enter your server-configured{' '}
                <code className="text-cyan-200">ADMIN_BOOTSTRAP_SECRET</code> to promote this verified
                account as the initial Super Admin. Once claimed, bootstrap permanently locks.
              </p>
              {bootstrapError && (
                <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-3 text-xs text-rose-200">
                  {bootstrapError}
                </div>
              )}
              <form onSubmit={handleClaimBootstrap} className="space-y-3">
                <input
                  type="password"
                  required
                  value={bootstrapSecret}
                  onChange={(e) => setBootstrapSecret(e.target.value)}
                  placeholder="Enter ADMIN_BOOTSTRAP_SECRET..."
                  className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={claimingBootstrap || !bootstrapSecret.trim()}
                  className="w-full sf-cta-gradient rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {claimingBootstrap ? 'Initializing...' : 'Claim Super Admin Access'}
                </button>
              </form>
            </>
          ) : (
            <div className="text-center space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-rose-400/50 bg-rose-500/15 text-rose-300">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <h1 className="font-display text-2xl font-bold text-white">
                403 · Administrator Access Restricted
              </h1>
              <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
                Signed in as <strong>{user.email}</strong>. This account is not authorized on the
                StayFinder administrator allowlist.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const strictMfaBlocked = Boolean(
    mfaStatus?.strictPolicyEnabled && !mfaStatus.sessionMfaVerified
  );
  const currentTabLabel =
    ADMIN_NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === section)?.label || 'Overview';

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12">
      {/* Header */}
      <div className="mb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sf-print-hide">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
              <ShieldCheck className="h-4 w-4" />
              <span>
                {user.isSuperAdmin ? 'Super Admin Governance' : 'Platform Admin Operations'}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              StayFinder Admin Command Center
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-[#081C44]/85 px-3 py-2 text-xs font-semibold text-white"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span>{currentTabLabel}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mfaStatus?.sessionMfaVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>2FA Session Verified</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setMfaEnrollOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>
                {mfaStatus?.mfaEnrolledInDb ? 'Manage / Verify 2FA' : 'Enroll Admin 2FA'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => requestStepUp(async () => void loadMfaStatus())}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/50"
            title="Refresh recent authentication timestamp for sensitive operations"
          >
            <Activity className="h-3.5 w-3.5 text-cyan-300" />
            <span>
              Step-Up:{' '}
              {mfaStatus && mfaStatus.stepUpValidSecondsRemaining > 0
                ? `${Math.ceil(mfaStatus.stepUpValidSecondsRemaining / 60)}m left`
                : 'Required on action'}
            </span>
          </button>

          <div className="rounded-2xl border border-cyan-400/30 bg-[#081C44]/75 px-3.5 py-2 text-xs text-[#D5E6FF]">
            <strong className="text-white">{user.name}</strong> ({user.email})
          </div>
        </div>
      </div>

      {/* Strict MFA Enforcement Lockout Banner */}
      {strictMfaBlocked && (
        <div className="mb-6 sf-glass-glow rounded-3xl border border-amber-400/50 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-400/50 bg-amber-500/20 text-amber-300">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Strict Admin Two-Factor Authentication Is Active
              </h2>
              <p className="text-xs text-[#D5E6FF] mt-1 leading-relaxed">
                Your session does not carry a verified second factor claim. Enroll an authenticator
                app below (or sign out and back in using your 6-digit TOTP code) to unlock Admin
                routes.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMfaEnrollOpen(true)}
              className="sf-cta-gradient rounded-xl px-4 py-2.5 text-xs font-semibold text-white"
            >
              Enroll TOTP Authenticator
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar Navigation (Grouped, Mobile Collapsible) */}
        <aside
          className={`lg:col-span-3 sf-glass rounded-3xl p-3 space-y-4 sf-print-hide ${
            mobileNavOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9BB5DB]">
                {group.title}
              </div>
              <div className="flex flex-col gap-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`flex items-center gap-2.5 rounded-2xl px-3.5 py-2 text-xs font-semibold text-left transition-all ${
                        active
                          ? 'sf-cta-gradient text-white shadow-lg'
                          : 'text-[#C7D7F2] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        {/* Active Workspace Panel */}
        <section className="lg:col-span-9 min-w-0">
          {!strictMfaBlocked && (
            <>
              {section === 'overview' && <AdminOverviewTab onNavigateSection={setSection} />}
              {ANALYTICS_TABS.has(section) && (
                <AdminAnalyticsWorkspaces
                  section={section}
                  neighborhoods={neighborhoods}
                  categories={categories}
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                  onNavigateSection={setSection}
                />
              )}
              {section === 'soc' && (
                <AdminSocCenterTab
                  isSuperAdmin={Boolean(user.isSuperAdmin)}
                  sessionMfaVerified={Boolean(mfaStatus?.sessionMfaVerified)}
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                />
              )}
              {section === 'system_health' && (
                <AdminSystemHealthTab
                  isSuperAdmin={Boolean(user.isSuperAdmin)}
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                />
              )}
              {section === 'verification' && (
                <AdminVerificationTab
                  onNotifyToast={onNotifyToast}
                  onDataChanged={onDataChanged}
                />
              )}
              {section === 'properties' && (
                <AdminPropertiesTab
                  categories={categories}
                  neighborhoods={neighborhoods}
                  onNotifyToast={onNotifyToast}
                  onDataChanged={onDataChanged}
                />
              )}
              {section === 'users' && (
                <AdminUsersTab
                  currentAdminUserId={user.id}
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                />
              )}
              {section === 'bookings' && (
                <AdminBookingsTab
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                  onDataChanged={onDataChanged}
                />
              )}
              {section === 'payments' && (
                <AdminPaymentsTab
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                />
              )}
              {section === 'reviews' && (
                <AdminReviewsTab onNotifyToast={onNotifyToast} onDataChanged={onDataChanged} />
              )}
              {section === 'support' && <AdminSupportTab onNotifyToast={onNotifyToast} />}
              {section === 'notifications' && (
                <AdminNotificationsTab
                  neighborhoods={neighborhoods}
                  onNotifyToast={onNotifyToast}
                />
              )}
              {section === 'audit' && <AdminAuditLogsTab onNotifyToast={onNotifyToast} />}
              {section === 'settings' && (
                <AdminSettingsTab
                  currentUserId={user.id}
                  isSuperAdmin={Boolean(user.isSuperAdmin)}
                  onNotifyToast={onNotifyToast}
                  onRequestStepUp={requestStepUp}
                  onDataChanged={onDataChanged}
                />
              )}
            </>
          )}
        </section>
      </div>

      {/* Admin TOTP MFA Enrollment Modal */}
      <AdminMfaEnrollModal
        open={mfaEnrollOpen}
        userEmail={user.email}
        onClose={() => setMfaEnrollOpen(false)}
        onEnrolled={async () => {
          await loadMfaStatus();
        }}
        onRequireStepUp={() => {
          setMfaEnrollOpen(false);
          requestStepUp(async () => {
            setMfaEnrollOpen(true);
          });
        }}
        onNotifyToast={onNotifyToast}
      />

      {/* Step-Up Reauthentication Modal */}
      <AdminStepUpReauthModal
        open={Boolean(stepUpRetry)}
        authProvider={user.authProvider}
        userEmail={user.email}
        onClose={() => setStepUpRetry(null)}
        onSuccess={async () => {
          const fn = stepUpRetry;
          setStepUpRetry(null);
          await loadMfaStatus();
          if (fn) {
            await fn();
          }
        }}
        onUserUpdated={onUserUpdated}
        onNotifyToast={onNotifyToast}
      />
    </div>
  );
}
