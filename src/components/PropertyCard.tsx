import { Heart, MapPin, Share2, ShieldCheck, Star, Zap, Clock } from 'lucide-react';
import type { Property } from '../types/stayfinder';
import { formatINR } from '../lib/api';

interface PropertyCardProps {
  property: Property;
  isFavorite: boolean;
  onToggleFavorite: (propertyId: string) => void;
  onOpenDetails: (property: Property) => void;
  onShare: (property: Property) => void;
}

export function PropertyCard({
  property,
  isFavorite,
  onToggleFavorite,
  onOpenDetails,
  onShare,
}: PropertyCardProps) {
  const totalAvailableUnits = property.rooms.reduce((sum, r) => sum + r.availableUnits, 0);

  return (
    <article className="group sf-glass rounded-3xl overflow-hidden flex flex-col border border-cyan-400/25 hover:border-cyan-300/60 transition-all duration-200 hover:-translate-y-0.5">
      {/* Image Header */}
      <div className="relative h-52 w-full overflow-hidden bg-[#03102B]">
        <img
          src={property.images[0]}
          alt={property.name}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#03102B]/90 via-[#03102B]/20 to-transparent" />

        {/* Top actions */}
        <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white bg-[#03102B]/80 backdrop-blur-md px-2.5 py-1 rounded-lg border border-cyan-400/30">
            {property.bookingMode === 'instant' ? (
              <>
                <Zap className="h-3 w-3 text-[#00D9FF]" />
                <span>Instant Book</span>
              </>
            ) : (
              <>
                <Clock className="h-3 w-3 text-amber-300" />
                <span>Owner Approval</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Share property"
              onClick={(e) => {
                e.stopPropagation();
                onShare(property);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#03102B]/75 backdrop-blur-md border border-white/15 text-white/90 hover:border-cyan-300 hover:text-cyan-300 transition-colors"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(property.id);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#03102B]/75 backdrop-blur-md border border-white/15 text-white hover:border-cyan-300 transition-colors"
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Bottom rating & area overlay */}
        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-white">
          <div className="flex items-center gap-1 font-medium text-cyan-200">
            <MapPin className="h-3.5 w-3.5 text-[#00D9FF]" />
            <span>{property.area}, Vizag</span>
          </div>
          <div className="flex items-center gap-1 font-semibold tabular-nums">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            <span>{property.rating.toFixed(1)}</span>
            <span className="text-[#9FB8DF] font-normal">({property.reviewCount})</span>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          {/* Clean unboxed metadata per Zero-Pill rules */}
          <div className="flex items-center gap-2 text-xs text-[#9BB5DB]">
            <span className="text-cyan-300 font-medium">{property.category}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Verified
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{totalAvailableUnits} units open</span>
          </div>

          <h3
            onClick={() => onOpenDetails(property)}
            className="mt-1.5 font-display text-lg font-bold text-white group-hover:text-cyan-200 cursor-pointer transition-colors line-clamp-1"
          >
            {property.name}
          </h3>

          <p className="mt-1 text-xs text-[#B9C9E5] line-clamp-2 leading-relaxed">
            {property.description}
          </p>

          <div className="mt-3 text-[11px] text-[#9BB5DB] truncate">
            {property.amenities.slice(0, 3).join(' · ')}
          </div>
        </div>

        <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-lg font-bold text-white tabular-nums">
              {formatINR(property.price)}
              <span className="text-xs font-normal text-[#9BB5DB]">
                /{property.billingUnit}
              </span>
            </div>
            <div className="text-[11px] text-[#9BB5DB]">
              Up to {property.maxGuests} guests
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenDetails(property)}
            className="rounded-xl sf-cta-gradient px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-all active:scale-[0.98]"
          >
            View Details
          </button>
        </div>
      </div>
    </article>
  );
}
