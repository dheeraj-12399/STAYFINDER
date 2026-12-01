import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import type { PublicPlatformConfig } from '../lib/adminApi';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  publicConfig: PublicPlatformConfig | null;
  onBack: () => void;
  onNavigateOther: (target: 'privacy' | 'terms') => void;
  onOpenAccount?: () => void;
}

export function LegalPagesView({
  mode,
  publicConfig,
  onBack,
  onNavigateOther,
  onOpenAccount,
}: LegalPageProps) {
  const supportEmail = publicConfig?.supportContact?.email || 'support@stayfinder.in';
  const supportPhone = publicConfig?.supportContact?.phone || '+91 891 270 4400';
  const officeAddress =
    publicConfig?.supportContact?.office || 'Sector 4, MVP Colony, Visakhapatnam 530017';
  const holdMinutes = publicConfig?.holdMinutes ?? 15;
  const serviceFeePercent = publicConfig?.serviceFeePercent ?? 3;
  const gstPercent = publicConfig?.gstPercent ?? 18;
  const approvalWindow = publicConfig?.bookingPolicies?.ownerApprovalWindowHours ?? 24;

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 pt-4 pb-28 md:pb-16 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/40 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-cyan-300" />
          <span>Back to StayFinder</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateOther(mode === 'privacy' ? 'terms' : 'privacy')}
            className="rounded-full border border-cyan-400/35 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
          >
            {mode === 'privacy' ? 'View Terms & Conditions' : 'View Privacy Policy'}
          </button>
        </div>
      </div>

      <div className="sf-glass-glow rounded-3xl p-6 sm:p-10 space-y-6">
        <div className="space-y-2 border-b border-white/10 pb-5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-300">
            {mode === 'privacy' ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            <span>StayFinder Visakhapatnam · Legal &amp; Platform Governance</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {mode === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
          </h1>
          <p className="text-xs text-[#9BB5DB]">
            Last updated: December 2026 · Jurisdiction: Visakhapatnam, Andhra Pradesh, India
          </p>
        </div>

        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs text-amber-100 leading-relaxed">
          <strong className="font-semibold">Founder Legal Notice:</strong> This policy reflects
          StayFinder&apos;s live technical architecture and platform settings. Before commercial launch,
          confirm registered company entity name, grievance officer name under India&apos;s DPDP Act,
          2023, and exact refund SLA timelines with legal counsel.
        </div>

        {mode === 'privacy' ? (
          <div className="space-y-5 text-xs sm:text-sm text-[#D0E0F7] leading-relaxed">
            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                1. Information We Collect
              </h2>
              <p>
                When you register or sign in via Google or Email/Password (powered by Firebase
                Authentication), StayFinder stores your profile record in our Supabase PostgreSQL
                database: your full name, email address, optional phone number, account role (Guest
                or Property Owner), email verification status, and optional profile avatar stored in
                Supabase Storage (<code className="text-cyan-200">stayfinder-images</code>).
              </p>
              <p>
                We also store your saved stays, saved search alerts, room booking requests,
                payment references/receipts, guest-host messages, reviews, and support tickets.
                Property Owners additionally submit property details, room inventory, and listing
                photos.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                2. Service Providers &amp; Infrastructure
              </h2>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Firebase Authentication (Google LLC):</strong> Handles Google Sign-In,
                  email/password sign-in, password reset links, and verification emails.
                </li>
                <li>
                  <strong>Supabase PostgreSQL &amp; Storage:</strong> Stores marketplace records,
                  booking holds, receipts, and uploaded property/avatar images behind server-side
                  authorization and Row Level Security.
                </li>
                <li>
                  <strong>Open-Meteo API:</strong> Receives only Visakhapatnam neighborhood
                  coordinates (never user personal data) to display coastal weather.
                </li>
              </ul>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                3. Cookies, Local Storage &amp; Consent-Gated Analytics
              </h2>
              <p>
                Essential browser storage is used for authentication session hydration, theme
                preference, and your cookie choice. Optional funnel analytics (page views, search
                filters, booking progression) are recorded in StayFinder&apos;s database without PII
                only when you opt in via the Cookie Preferences banner.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                4. Data Retention, Telemetry Logs &amp; Self-Serve Account Deletion
              </h2>
              <p>
                StayFinder retains operational telemetry strictly on bounded schedules configured by
                platform administrators (defaults: up to 180 days for opt-in analytics events, 90
                days for redacted error telemetry, and 365 days for resolved security triage events).
                Administrator access supports TOTP two-factor authentication, step-up
                reauthentication, tamper-evident audit logging, and immediate session token
                revocation.
              </p>
              <p>
                You can permanently delete your StayFinder account at any time from{' '}
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="text-cyan-300 underline hover:text-white"
                >
                  Account &rarr; Personal Details &amp; Security
                </button>
                . Deleting your account immediately cancels pending unpaid holds, removes saved
                stays, saved searches, notifications, and stored profile avatars, revokes active
                authentication tokens, and anonymizes your personal identifiers while retaining
                statutory payment/receipt ledger integrity where required by law.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                5. Grievance &amp; Privacy Contact
              </h2>
              <p>
                Email: <span className="text-cyan-200">{supportEmail}</span> · Phone:{' '}
                <span className="text-cyan-200">{supportPhone}</span> · Office: {officeAddress}
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-5 text-xs sm:text-sm text-[#D0E0F7] leading-relaxed">
            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                1. Marketplace Role &amp; Eligibility
              </h2>
              <p>
                StayFinder connects guests seeking PGs, hostels, rooms, flats, and short stays in
                Visakhapatnam with verified property owners. You must provide accurate registration
                details and verify your email address before submitting listings or posting stay
                reviews.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                2. Booking Modes, Inventory Holds &amp; Owner Approval
              </h2>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Instant Bookings:</strong> Place a temporary room inventory hold for{' '}
                  {holdMinutes} minutes while payment is completed. Unpaid holds expire
                  automatically to release inventory.
                </li>
                <li>
                  <strong>Owner Approval Stays:</strong> Property owners have up to{' '}
                  {approvalWindow} hours to accept or decline a booking request before payment is
                  requested.
                </li>
              </ul>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                3. Pricing, Platform Service Fee, GST &amp; Security Deposits
              </h2>
              <p>
                All prices are displayed in Indian Rupees (INR). Booking totals include the room
                base rate, any refundable security deposit set by the property owner, a{' '}
                {serviceFeePercent}% platform service fee, and applicable GST ({gstPercent}% on
                taxable fee components).
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                4. Cancellations, Refunds &amp; Listing Verification
              </h2>
              <p>
                Pending holds and unconfirmed requests may be cancelled without charge. Confirmed
                bookings follow host cancellation and security deposit terms shown at checkout. All
                owner listings remain hidden from public discovery until reviewed and approved by
                StayFinder moderation administrators.
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-white">
                5. Account Suspension &amp; Acceptable Use
              </h2>
              <p>
                StayFinder reserves the right to suspend accounts, hide abusive reviews, or
                unpublish listings for fraudulent bookings, misrepresentation, harassment, or
                unauthorized access attempts. For disputes or support, contact{' '}
                <span className="text-cyan-200">{supportEmail}</span> ({officeAddress}).
              </p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
