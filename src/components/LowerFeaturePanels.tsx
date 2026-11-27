import {
  ArrowRight,
  BadgeIndianRupee,
  CalendarCheck,
  Headphones,
  LayoutGrid,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

interface LowerFeaturePanelsProps {
  onExploreAreas: () => void;
  onStartListing: () => void;
  onSelectBenefitInfo: () => void;
}

const BENEFITS = [
  { label: 'Verified Properties', icon: ShieldCheck },
  { label: 'Transparent Pricing', icon: BadgeIndianRupee },
  { label: 'Multiple Choices', icon: LayoutGrid },
  { label: 'Easy Booking', icon: CalendarCheck },
  { label: 'Dedicated Support', icon: Headphones },
];

export function LowerFeaturePanels({
  onExploreAreas,
  onStartListing,
  onSelectBenefitInfo,
}: LowerFeaturePanelsProps) {
  return (
    <section className="relative z-10 mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 mt-4 pb-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* PANEL 1 — DISCOVER VIZAG */}
        <div className="lg:col-span-4 sf-glass rounded-[22px] overflow-hidden relative min-h-[178px] flex items-center border border-cyan-400/30">
          {/* Right coastal photo blended cleanly */}
          <div className="absolute inset-y-0 right-0 w-[56%] overflow-hidden">
            <img
              src="/src/assets/images/vizag_aerial_beach_1795456434057.jpg"
              alt="Visakhapatnam Beach Road Aerial View"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#06183A] via-[#06183A]/55 to-transparent" />
          </div>

          <div className="relative z-10 p-5 w-[64%]">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400/20 border border-amber-300/50 text-amber-300">
                <MapPin className="h-3.5 w-3.5" />
              </span>
              <h3 className="font-display text-lg font-bold text-white">Discover Vizag</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#B9C9E5]">
              From the serene beaches to bustling neighborhoods, find your ideal stay in Visakhapatnam.
            </p>
            <button
              type="button"
              onClick={onExploreAreas}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-cyan-400/60 bg-[#05183B]/80 px-4 py-1.5 text-xs font-semibold text-white hover:border-cyan-300 hover:bg-cyan-500/20 shadow-[0_0_16px_rgba(0,217,255,0.22)] transition-all"
            >
              <span>Explore Areas</span>
              <ArrowRight className="h-3.5 w-3.5 text-cyan-300" />
            </button>
          </div>
        </div>

        {/* PANEL 2 — WHY STAYFINDER? */}
        <div className="lg:col-span-4 sf-glass rounded-[22px] p-5 flex flex-col justify-center border border-cyan-400/25">
          <h3 className="font-display text-lg font-bold text-white mb-3.5">
            Why StayFinder?
          </h3>
          <div className="grid grid-cols-5 gap-2">
            {BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={onSelectBenefitInfo}
                  className="group rounded-2xl border border-cyan-400/20 bg-[#041434]/70 px-1.5 py-3 flex flex-col items-center text-center hover:border-cyan-300/60 hover:bg-[#071F4D]/80 transition-all"
                >
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-cyan-400/45 bg-cyan-500/10 text-[#00D9FF] shadow-[0_0_14px_rgba(0,217,255,0.25)] group-hover:scale-105 transition-transform">
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="text-[10.5px] font-medium leading-tight text-[#D5E4FA]">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* PANEL 3 — YOUR PROPERTY DESERVES MORE VISIBILITY */}
        <div className="lg:col-span-4 sf-glass rounded-[22px] overflow-hidden relative min-h-[192px] flex items-center border border-cyan-400/30">
          {/* Right modern villa photo blended cleanly */}
          <div className="absolute inset-y-0 right-0 w-[52%] overflow-hidden">
            <img
              src="/src/assets/images/owner_modern_villa_1795456434263.jpg"
              alt="Modern architectural residence at twilight"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#06183A] via-[#06183A]/60 to-transparent" />
          </div>

          <div className="relative z-10 p-5 w-[64%]">
            <h3 className="font-display text-lg font-bold leading-snug text-white">
              Your Property Deserves More Visibility.
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#B9C9E5]">
              List your property and reach thousands of potential guests.
            </p>
            <button
              type="button"
              onClick={onStartListing}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full sf-cta-gradient px-4 py-2 text-xs font-semibold text-white transition-all active:scale-[0.98]"
            >
              <span>Start Listing</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
