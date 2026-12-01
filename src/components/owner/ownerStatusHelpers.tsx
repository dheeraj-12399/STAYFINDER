import type { ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type {
  BookingStatus,
  OwnerListingStatus,
  OwnerVerificationStatus,
} from '../../types/stayfinder';

export interface PropertyStatusBadgeInfo {
  label: string;
  toneClass: string;
  hint: string;
}

export function getOwnerPropertyStatusBadge(
  listingStatus: OwnerListingStatus,
  verificationStatus: OwnerVerificationStatus
): PropertyStatusBadgeInfo {
  if (listingStatus === 'suspended') {
    return {
      label: 'Suspended',
      toneClass: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
      hint: 'Hidden from marketplace due to moderation suspension.',
    };
  }
  if (verificationStatus === 'rejected') {
    return {
      label: 'Rejected · Action Needed',
      toneClass: 'border-rose-400/50 bg-rose-500/15 text-rose-200',
      hint: 'Update property details and resubmit for admin approval.',
    };
  }
  if (listingStatus === 'draft') {
    return {
      label: 'Draft',
      toneClass: 'border-slate-400/40 bg-slate-500/20 text-slate-200',
      hint: 'Visible only to you until submitted for approval.',
    };
  }
  if (listingStatus === 'unpublished') {
    return {
      label: 'Paused',
      toneClass: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
      hint: 'Temporarily hidden from customer search; resume anytime.',
    };
  }
  if (verificationStatus === 'verified') {
    return {
      label: 'Published & Verified',
      toneClass: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
      hint: 'Live on the Visakhapatnam StayFinder marketplace.',
    };
  }
  return {
    label: 'Pending Admin Approval',
    toneClass: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
    hint: 'Submitted and awaiting platform verification before public listing.',
  };
}

export function getOwnerBookingStatusBadge(status: BookingStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'pending':
    case 'awaiting_owner':
    case 'requested':
      return {
        label: 'Awaiting Approval',
        toneClass: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
      };
    case 'payment_pending':
    case 'accepted':
      return {
        label: 'Awaiting Payment',
        toneClass: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
      };
    case 'confirmed':
      return {
        label: 'Confirmed',
        toneClass: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
      };
    case 'completed':
      return {
        label: 'Completed',
        toneClass: 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200',
      };
    case 'rejected':
      return {
        label: 'Declined',
        toneClass: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        toneClass: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
      };
    case 'expired':
      return {
        label: 'Hold Expired',
        toneClass: 'border-slate-400/40 bg-slate-500/20 text-slate-300',
      };
    default:
      return {
        label: String(status).replace('_', ' '),
        toneClass: 'border-white/20 bg-white/10 text-slate-200',
      };
  }
}

export const COMMON_PROPERTY_AMENITIES = [
  'High-Speed Wi-Fi',
  'Air Conditioning',
  '24/7 Power Backup',
  'CCTV Security',
  '24/7 Caretaker',
  'Meals Included',
  'Sea View',
  'Balcony',
  'Two-Wheeler Parking',
  'Car Parking',
  'Laundry Service',
  'RO Drinking Water',
  'Housekeeping',
  'Study Desk',
  'Kitchen Access',
  'Elevator',
];

export const COMMON_ROOM_AMENITIES = [
  'Attached Washroom',
  'Air Conditioning',
  'High-Speed Wi-Fi',
  'Smart TV',
  'Private Balcony',
  'Study Table & Chair',
  'Wardrobe',
  'Geyser / Hot Water',
  'Refrigerator',
  'Work-Friendly Lighting',
];

interface OwnerConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  loading?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function OwnerConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  loading = false,
  children,
  onConfirm,
  onCancel,
}: OwnerConfirmDialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl sf-glass-glow p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                destructive
                  ? 'border-rose-400/50 bg-rose-500/15 text-rose-300'
                  : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
            <h3 className="font-display text-base font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">{description}</p>
        {children}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity disabled:opacity-60 ${
              destructive
                ? 'bg-rose-600 hover:bg-rose-500 border border-rose-400/40'
                : 'sf-cta-gradient'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
