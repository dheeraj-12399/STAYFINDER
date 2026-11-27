import { useRef } from 'react';
import {
  BedDouble,
  Building,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gem,
  Home,
  Hotel,
  House,
  Users,
} from 'lucide-react';
import { ACCOMMODATION_CATEGORIES, type AccommodationCategory } from '../types/stayfinder';

interface CategoryCarouselProps {
  selectedCategory: string;
  onSelectCategory: (category: AccommodationCategory) => void;
}

const CATEGORY_META: Record<
  AccommodationCategory,
  { image: string; icon: typeof Home }
> = {
  PGs: {
    image: '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
    icon: BedDouble,
  },
  Hostels: {
    image: '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
    icon: Hotel,
  },
  Rooms: {
    image: '/src/assets/images/stay_studio_loft_1795456433821.jpg',
    icon: BedDouble,
  },
  'Shared Rooms': {
    image: '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
    icon: Users,
  },
  Flats: {
    image: '/src/assets/images/owner_modern_villa_1795456434263.jpg',
    icon: Home,
  },
  Apartments: {
    image: '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
    icon: Building2,
  },
  'Studio Apartments': {
    image: '/src/assets/images/stay_studio_loft_1795456433821.jpg',
    icon: Gem,
  },
  'Co-living': {
    image: '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
    icon: Users,
  },
  'Guest Houses': {
    image: '/src/assets/images/stay_beach_guesthouse_1795456433614.jpg',
    icon: House,
  },
  'Short Stays': {
    image: '/src/assets/images/vizag_coastal_hero_1795456434288.jpg',
    icon: Clock,
  },
};

export function CategoryCarousel({ selectedCategory, onSelectCategory }: CategoryCarouselProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (dir: -1 | 1) => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  return (
    <section className="relative z-10 mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 mt-4 lg:mt-6">
      <div className="text-center mb-3">
        <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
          <span className="text-[#00D9FF]">Explore</span> Accommodation Categories
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm text-[#B8C7E0]">
          Find your perfect stay, your way.
        </p>
      </div>

      <div className="relative flex items-center">
        {/* Left Arrow */}
        <button
          type="button"
          aria-label="Scroll categories left"
          onClick={() => scrollByAmount(-1)}
          className="hidden sm:flex absolute -left-2 z-20 h-9 w-9 items-center justify-center rounded-full border border-cyan-400/35 bg-[#061A3E]/85 text-cyan-200 hover:border-cyan-300 hover:text-white shadow-lg transition-all"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {/* Horizontal 10-card strip */}
        <div
          ref={scrollRef}
          className="sf-no-scrollbar flex items-stretch gap-3 overflow-x-auto scroll-smooth px-1 sm:px-9 py-1.5 w-full"
        >
          {ACCOMMODATION_CATEGORIES.map((category) => {
            const meta = CATEGORY_META[category];
            const Icon = meta?.icon || Building;
            const isSelected = selectedCategory === category;

            return (
              <button
                key={category}
                type="button"
                onClick={() => onSelectCategory(category)}
                className={`group relative flex-shrink-0 w-[108px] sm:w-[114px] lg:w-[calc((100%-108px)/10)] min-w-[104px] h-[108px] rounded-2xl overflow-hidden border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  isSelected
                    ? 'border-[#00D9FF] shadow-[0_0_24px_rgba(0,217,255,0.45)] -translate-y-0.5'
                    : 'border-cyan-400/35 hover:border-cyan-300/80 hover:shadow-[0_0_20px_rgba(8,123,255,0.35)] hover:-translate-y-0.5'
                }`}
              >
                <img
                  src={meta.image}
                  alt={category}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#020E26] via-[#041536]/55 to-transparent" />
                <div className="absolute inset-x-0 bottom-2.5 flex flex-col items-center px-1.5 text-center">
                  <div className="mb-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-cyan-300/40 bg-[#041432]/85 text-white shadow-[0_0_12px_rgba(0,217,255,0.3)] group-hover:border-cyan-300">
                    <Icon className="h-3.5 w-3.5 text-cyan-200" />
                  </div>
                  <span className="text-[11px] font-semibold leading-tight text-white line-clamp-2">
                    {category}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Arrow */}
        <button
          type="button"
          aria-label="Scroll categories right"
          onClick={() => scrollByAmount(1)}
          className="hidden sm:flex absolute -right-2 z-20 h-9 w-9 items-center justify-center rounded-full border border-cyan-400/35 bg-[#061A3E]/85 text-cyan-200 hover:border-cyan-300 hover:text-white shadow-lg transition-all"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
