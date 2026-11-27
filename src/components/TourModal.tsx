import { MapPin, ShieldCheck, X, Zap } from 'lucide-react';

interface TourModalProps {
  open: boolean;
  onClose: () => void;
  onExplore: () => void;
}

export function TourModal({ open, onClose, onExplore }: TourModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-2xl rounded-3xl sf-glass-glow overflow-hidden">
        <button
          type="button"
          aria-label="Close tour"
          onClick={onClose}
          className="absolute right-4 top-4 z-20 h-9 w-9 rounded-full bg-[#020D24]/80 border border-white/20 flex items-center justify-center text-white hover:border-cyan-300"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="relative h-64 sm:h-72 overflow-hidden">
          <img
            src="/src/assets/images/vizag_coastal_hero_1795456434288.jpg"
            alt="Visakhapatnam Coastal Tour"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#04132F] via-[#04132F]/40 to-transparent flex items-end p-6">
            <div>
              <div className="text-xs font-semibold text-cyan-300">
                Experience Vizag Better · Interactive Tour
              </div>
              <h3 className="font-display text-2xl font-bold text-white">
                How StayFinder Works in Visakhapatnam
              </h3>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-4">
              <MapPin className="h-5 w-5 text-[#00D9FF] mb-2" />
              <div className="text-xs font-bold text-white">1. Pick Your Vizag Locality</div>
              <p className="mt-1 text-[11px] text-[#B9C9E5]">
                Browse Beach Road, Rushikonda, MVP Colony, Madhurawada, and 4 more neighborhoods.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-4">
              <ShieldCheck className="h-5 w-5 text-[#00D9FF] mb-2" />
              <div className="text-xs font-bold text-white">2. Verified Inventory Only</div>
              <p className="mt-1 text-[11px] text-[#B9C9E5]">
                Every PG, hostel, flat, and short stay shows live room counts and transparent INR pricing.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#03102B]/75 p-4">
              <Zap className="h-5 w-5 text-[#00D9FF] mb-2" />
              <div className="text-xs font-bold text-white">3. Hybrid Instant or Owner Flow</div>
              <p className="mt-1 text-[11px] text-[#B9C9E5]">
                Lock instant 15-minute holds with UPI/Card verification or submit owner-approved requests.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/15 px-5 py-2 text-xs font-semibold text-white"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExplore();
              }}
              className="sf-cta-gradient rounded-full px-6 py-2 text-xs font-semibold text-white"
            >
              Explore Stays Now →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
