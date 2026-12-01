import { BedDouble, CheckCircle2, MapPin, ShieldAlert, Star, Users, X } from 'lucide-react';
import { formatINR } from '../../lib/api';
import type { OwnerPropertyRecord } from '../../types/stayfinder';
import { getOwnerPropertyStatusBadge } from './ownerStatusHelpers';

interface OwnerPropertyPreviewModalProps {
  property: OwnerPropertyRecord;
  onClose: () => void;
}

export function OwnerPropertyPreviewModal({
  property,
  onClose,
}: OwnerPropertyPreviewModalProps) {
  const statusBadge = getOwnerPropertyStatusBadge(
    property.listingStatus,
    property.verificationStatus
  );
  const heroImage =
    property.coverImageUrl ||
    property.images[0]?.imageUrl ||
    '/src/assets/images/owner_modern_villa_1795456434263.jpg';

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl sf-glass-glow overflow-hidden my-auto max-h-[92vh] overflow-y-auto">
        <div className="relative h-56 sm:h-72 bg-[#03102B]">
          <img
            src={heroImage}
            alt={property.title}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#04132F] via-[#04132F]/25 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 h-9 w-9 rounded-full bg-black/65 border border-white/20 flex items-center justify-center text-white hover:bg-black/85"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="absolute bottom-4 left-5 right-5 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span
                  className={`rounded-md border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.toneClass}`}
                >
                  {statusBadge.label}
                </span>
                <span className="rounded-md border border-white/20 bg-black/50 px-2.5 py-0.5 text-[11px] text-cyan-200">
                  {property.categoryName}
                </span>
              </div>
              <h2 className="font-display text-2xl font-bold text-white">
                {property.propertyName || property.title}
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-[#D5E6FF] mt-0.5">
                <MapPin className="h-3.5 w-3.5 text-[#00D9FF]" />
                <span>
                  {property.address}, {property.neighborhood}, {property.city}
                </span>
              </div>
            </div>

            {property.reviewCount > 0 && (
              <div className="inline-flex items-center gap-1 rounded-xl bg-black/60 border border-white/15 px-3 py-1.5 text-xs font-semibold text-white">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                <span>
                  {property.averageRating.toFixed(1)} ({property.reviewCount})
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {!(
            property.listingStatus === 'published' &&
            property.verificationStatus === 'verified'
          ) && (
            <div className="rounded-2xl border border-cyan-400/35 bg-cyan-500/10 p-3.5 flex items-start gap-2.5 text-xs text-cyan-100">
              <ShieldAlert className="h-4 w-4 text-cyan-300 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Owner Preview Mode:</span> {statusBadge.hint}
              </div>
            </div>
          )}

          {property.images.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {property.images.map((img) => (
                <img
                  key={img.id}
                  src={img.imageUrl}
                  alt={img.caption || property.title}
                  className="h-16 w-24 rounded-xl object-cover border border-white/15 shrink-0"
                />
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <h3 className="font-display text-sm font-bold text-white">About this Stay</h3>
            <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
              {property.description || 'No description added yet.'}
            </p>
          </div>

          {property.amenities.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-display text-sm font-bold text-white">Amenities</h3>
              <div className="flex flex-wrap gap-2">
                {property.amenities.map((a) => (
                  <span
                    key={a}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-white/5 px-2.5 py-1 text-xs text-[#D5E6FF]"
                  >
                    <CheckCircle2 className="h-3 w-3 text-[#00D9FF]" />
                    {a}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white">
              Available Room Configurations ({property.rooms.length})
            </h3>
            {property.rooms.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#03102B]/70 p-4 text-xs text-[#9BB5DB]">
                No room types added yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {property.rooms.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-white/15 bg-[#03102B]/75 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-white flex items-center gap-1.5">
                        <BedDouble className="h-4 w-4 text-cyan-300" />
                        {r.roomName}
                      </span>
                      <span className="font-bold text-sm text-[#00D9FF] tabular-nums">
                        {formatINR(r.discountPrice ?? r.pricePerNight)}/{r.billingUnit}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9BB5DB] flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" /> Max {r.capacity} guests
                      </span>
                      <span>{r.totalUnits} unit(s)</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {(property.rules.length > 0 || property.policies.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl border border-white/10 bg-[#03102B]/65 p-3.5 space-y-1.5">
                <div className="font-bold text-white">House Rules</div>
                <ul className="space-y-1 text-[#B9C9E5] list-disc list-inside">
                  {property.rules.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#03102B]/65 p-3.5 space-y-1.5">
                <div className="font-bold text-white">Policies &amp; Deposit</div>
                <div className="text-cyan-200 font-semibold tabular-nums">
                  Security Deposit: {formatINR(property.securityDeposit)}
                </div>
                <ul className="space-y-1 text-[#B9C9E5] list-disc list-inside">
                  {property.policies.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
