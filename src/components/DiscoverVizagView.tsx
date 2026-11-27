import { ArrowRight, Compass, MapPin } from 'lucide-react';
import { VIZAG_AREAS, type PlatformStats, type VizagArea } from '../types/stayfinder';

interface DiscoverVizagViewProps {
  stats: PlatformStats | null;
  onSelectArea: (area: VizagArea) => void;
}

const AREA_DETAILS: Record<
  VizagArea,
  { highlight: string; vibe: string; image: string }
> = {
  'Beach Road': {
    highlight: 'RK Beach, Lawsons Bay & Coastal Promenade',
    vibe: 'Oceanfront residences & scenic short stays',
    image: '/src/assets/images/vizag_coastal_hero_1795456434288.jpg',
  },
  Rushikonda: {
    highlight: 'Blue Flag Beach, GITAM & IT Hills',
    vibe: 'Studios & coastal lofts near surf & tech',
    image: '/src/assets/images/stay_studio_loft_1795456433821.jpg',
  },
  'MVP Colony': {
    highlight: 'Sector Parks, Cafes & Waltair Uplands',
    vibe: 'Student PGs, co-living & family apartments',
    image: '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
  },
  Madhurawada: {
    highlight: 'IT SEZ Corridor & Millennium Towers',
    vibe: 'Modern gated flats for tech teams',
    image: '/src/assets/images/owner_modern_villa_1795456434263.jpg',
  },
  Seethammadhara: {
    highlight: 'Kailasagiri Foothills & Central Green',
    vibe: 'Quiet hillside hostels & residential suites',
    image: '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
  },
  'Dwaraka Nagar': {
    highlight: 'RTC Complex, Shopping & Transit Hub',
    vibe: 'Executive private rooms & transit stays',
    image: '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
  },
  Akkayyapalem: {
    highlight: 'NH-16 Connectivity & Port Corridor',
    vibe: 'Accessible shared rooms & monthly PGs',
    image: '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
  },
  Gajuwaka: {
    highlight: 'Industrial Corridor, Steel Plant & Pharma Hub',
    vibe: 'Corporate guest houses & long stays',
    image: '/src/assets/images/stay_beach_guesthouse_1795456433614.jpg',
  },
};

export function DiscoverVizagView({ stats, onSelectArea }: DiscoverVizagViewProps) {
  return (
    <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14">
      <div className="relative overflow-hidden rounded-3xl border border-cyan-400/35 mb-8">
        <img
          src="/src/assets/images/vizag_aerial_beach_1795456434057.jpg"
          alt="Visakhapatnam Coastal Skyline"
          referrerPolicy="no-referrer"
          className="h-56 sm:h-64 w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#020D24]/95 via-[#04132F]/75 to-transparent flex items-center p-6 sm:p-10">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-300 mb-2">
              <Compass className="h-4 w-4" />
              <span>Visakhapatnam Neighborhood Guide</span>
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-white">
              Discover <span className="text-[#00D9FF]">Vizag</span> Neighborhoods
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
              Every neighborhood below connects directly to verified, active StayFinder inventory
              in Visakhapatnam, Andhra Pradesh.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {VIZAG_AREAS.map((area) => {
          const info = AREA_DETAILS[area];
          const count = stats?.areaCounts?.[area] ?? 0;

          return (
            <button
              key={area}
              type="button"
              onClick={() => onSelectArea(area)}
              className="group text-left sf-glass rounded-3xl overflow-hidden border border-cyan-400/25 hover:border-cyan-300/70 transition-all hover:-translate-y-0.5 flex flex-col"
            >
              <div className="relative h-40 w-full overflow-hidden">
                <img
                  src={info.image}
                  alt={area}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#04132F] via-[#04132F]/40 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-display text-base font-bold text-white">
                    <MapPin className="h-4 w-4 text-[#00D9FF]" />
                    <span>{area}</span>
                  </div>
                  <span className="text-xs font-semibold text-cyan-200 tabular-nums">
                    {count} {count === 1 ? 'stay' : 'stays'}
                  </span>
                </div>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-cyan-200">{info.highlight}</div>
                  <p className="mt-1 text-xs text-[#B9C9E5]">{info.vibe}</p>
                </div>
                <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-white group-hover:text-cyan-300">
                  <span>View Properties</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
