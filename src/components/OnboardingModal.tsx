import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Compass,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { UserRole } from '../types/stayfinder';

interface OnboardingModalProps {
  open: boolean;
  role: UserRole;
  userName?: string;
  onComplete: () => void;
  onClose: () => void;
  onActionNavigate: (target: 'explore' | 'bookings' | 'owner') => void;
}

const CUSTOMER_STEPS = [
  {
    icon: Compass,
    title: 'Search Verified Visakhapatnam Stays',
    description:
      'Filter PGs, hostels, rooms, flats, and apartments across MVP Colony, Rushikonda, Madhurawada, Beach Road, and more.',
    tip: 'Only admin-verified properties appear in public search results.',
  },
  {
    icon: ShieldCheck,
    title: 'Instant 15-Min Holds or Owner Approval',
    description:
      'Instant stays reserve inventory for 15 minutes while you complete checkout. Approval-based stays let hosts confirm within 24 hours.',
    tip: 'Your INR breakdown always separates base rent, service fee, GST, and deposit.',
  },
  {
    icon: CalendarCheck,
    title: 'Manage Bookings, Receipts & Host Chat',
    description:
      'Track hold timers, download itemized INR receipts, message hosts directly, or cancel unpaid holds anytime from My Bookings.',
    tip: 'Save searches in Explore to jump back into your favorite Vizag filters in one click.',
  },
];

const OWNER_STEPS = [
  {
    icon: Building2,
    title: 'Create & Configure Your Property',
    description:
      'Add your Visakhapatnam neighborhood, amenities, house rules, security deposit, and choose Instant or Owner Approval booking mode.',
    tip: 'You can save drafts anytime and return before submitting for review.',
  },
  {
    icon: Camera,
    title: 'Add Room Inventory & Real Photos',
    description:
      'Configure room types, occupancy, monthly or nightly pricing, and upload verified JPEG/PNG/WebP photos to StayFinder cloud storage.',
    tip: 'Set a clear cover photo and at least one room type before submitting.',
  },
  {
    icon: CheckCircle2,
    title: 'Verify Email & Go Live After Admin Review',
    description:
      'Ensure your email address is verified, then click Submit for Approval. Once verified by StayFinder moderation, guests can book immediately.',
    tip: 'Respond to guest approval requests and messages right inside your Owner Portal.',
  },
];

export function OnboardingModal({
  open,
  role,
  userName,
  onComplete,
  onClose,
  onActionNavigate,
}: OnboardingModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  if (!open) return null;

  const isOwner = role === 'owner';
  const steps = isOwner ? OWNER_STEPS : CUSTOMER_STEPS;
  const current = steps[stepIndex] || steps[0];
  const Icon = current.icon;
  const isLast = stepIndex === steps.length - 1;

  const handleFinish = (goToTarget?: 'explore' | 'owner') => {
    setStepIndex(0);
    onComplete();
    if (goToTarget) {
      onActionNavigate(goToTarget);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="relative w-full max-w-lg rounded-3xl sf-glass-glow p-6 sm:p-7 space-y-5">
        <button
          type="button"
          aria-label="Skip onboarding guide"
          onClick={() => {
            setStepIndex(0);
            onComplete();
            onClose();
          }}
          className="absolute right-4 top-4 h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-1 pr-8">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {isOwner ? 'Property Owner Quickstart' : 'Welcome to StayFinder'}
              {userName ? ` · ${userName.split(' ')[0]}` : ''}
            </span>
          </div>
          <h2 id="onboarding-title" className="font-display text-xl sm:text-2xl font-bold text-white">
            {current.title}
          </h2>
        </div>

        <div className="rounded-2xl border border-cyan-400/25 bg-[#03102B]/80 p-5 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-[#00D9FF]">
              <Icon className="h-5 w-5" />
            </div>
            <p className="text-xs sm:text-sm text-[#D5E6FF] leading-relaxed">
              {current.description}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] text-cyan-200">
            Tip: {current.tip}
          </div>
        </div>

        {/* Progress dots */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {steps.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Step ${idx + 1}`}
                onClick={() => setStepIndex(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIndex ? 'w-7 bg-[#00D9FF]' : 'w-2 bg-white/25 hover:bg-white/40'
                }`}
              />
            ))}
            <span className="ml-1 text-[11px] text-[#9BB5DB] tabular-nums">
              {stepIndex + 1} / {steps.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleFinish()}
            className="text-xs font-medium text-[#9BB5DB] hover:text-white"
          >
            Skip guide
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-[#D5E6FF] disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          {!isLast ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
              className="sf-cta-gradient inline-flex items-center gap-1.5 rounded-full px-6 py-2.5 text-xs font-semibold text-white"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleFinish(isOwner ? 'owner' : 'explore')}
              className="sf-cta-gradient inline-flex items-center gap-1.5 rounded-full px-6 py-2.5 text-xs font-semibold text-white"
            >
              <span>{isOwner ? 'Go to Owner Portal' : 'Explore Stays'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
