import { BellPlus, RotateCcw, SearchX, SlidersHorizontal } from 'lucide-react';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type Property,
} from '../types/stayfinder';
import type { SearchFilters } from './SearchBar';
import { PropertyCard } from './PropertyCard';
import { formatINR } from '../lib/api';

interface ExploreViewProps {
  properties: Property[];
  loading: boolean;
  error: string | null;
  filters: SearchFilters;
  sortBy: string;
  bookingModeFilter: string;
  favoriteIds: string[];
  onChangeFilters: (next: SearchFilters) => void;
  onChangeSort: (sort: string) => void;
  onChangeBookingMode: (mode: string) => void;
  onToggleFavorite: (id: string) => void;
  onOpenDetails: (p: Property) => void;
  onShare: (p: Property) => void;
  onSaveSearch: () => void;
  onRetry: () => void;
}

export function ExploreView({
  properties,
  loading,
  error,
  filters,
  sortBy,
  bookingModeFilter,
  favoriteIds,
  onChangeFilters,
  onChangeSort,
  onChangeBookingMode,
  onToggleFavorite,
  onOpenDetails,
  onShare,
  onSaveSearch,
  onRetry,
}: ExploreViewProps) {
  const resetAll = () => {
    onChangeFilters({
      area: 'Visakhapatnam',
      category: 'All Types',
      checkIn: '',
      checkOut: '',
      guests: 1,
      maxBudget: 40000,
      query: '',
    });
    onChangeBookingMode('all');
    onChangeSort('recommended');
  };

  return (
    <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-14">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <div className="text-xs font-semibold text-cyan-300">
            Visakhapatnam Verified Marketplace
          </div>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-white">
            Explore Stays Across{' '}
            <span className="text-[#00D9FF]">
              {filters.area === 'Visakhapatnam' ? 'Visakhapatnam' : filters.area}
            </span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#B8C7E0]">
            Showing only approved, verified properties with active room inventory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSaveSearch}
            className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
          >
            <BellPlus className="h-3.5 w-3.5" />
            <span>Save Search Alert</span>
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-[#D5E3FA] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="sf-glass rounded-2xl p-4 mb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0]">Search Keyword</span>
          <input
            type="text"
            value={filters.query}
            onChange={(e) => onChangeFilters({ ...filters, query: e.target.value })}
            placeholder="Property, beach, IT park..."
            className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0]">Vizag Neighborhood</span>
          <select
            value={filters.area}
            onChange={(e) => onChangeFilters({ ...filters, area: e.target.value })}
            className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
          >
            <option value="Visakhapatnam">All Visakhapatnam</option>
            {VIZAG_AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0]">Accommodation</span>
          <select
            value={filters.category}
            onChange={(e) => onChangeFilters({ ...filters, category: e.target.value })}
            className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
          >
            <option value="All Types">All Types</option>
            <option value="PGs & Hostels">PGs &amp; Hostels</option>
            {ACCOMMODATION_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0]">Booking Mode</span>
          <select
            value={bookingModeFilter}
            onChange={(e) => onChangeBookingMode(e.target.value)}
            className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
          >
            <option value="all">All Workflows</option>
            <option value="instant">Instant Booking</option>
            <option value="owner_approval">Owner Approval</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0]">
            Max Budget: <strong className="text-cyan-300 tabular-nums">{formatINR(filters.maxBudget)}</strong>
          </span>
          <input
            type="range"
            min={1000}
            max={40000}
            step={500}
            value={filters.maxBudget}
            onChange={(e) =>
              onChangeFilters({ ...filters, maxBudget: Number(e.target.value) })
            }
            className="mt-2.5 w-full accent-[#00D9FF]"
          />
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-[#A2BBE0] flex items-center gap-1">
            <SlidersHorizontal className="h-3 w-3 text-cyan-300" /> Sort By
          </span>
          <select
            value={sortBy}
            onChange={(e) => onChangeSort(e.target.value)}
            className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
          >
            <option value="recommended">Recommended</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="rating">Highest Rated</option>
          </select>
        </label>
      </div>

      {/* Results State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="sf-glass rounded-3xl h-[360px] animate-pulse bg-white/5" />
          ))}
        </div>
      ) : error ? (
        <div className="sf-glass rounded-3xl p-10 text-center">
          <p className="text-sm text-rose-300 mb-3">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="sf-cta-gradient rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
          >
            Retry Query
          </button>
        </div>
      ) : properties.length === 0 ? (
        <div className="sf-glass rounded-3xl p-12 text-center max-w-lg mx-auto">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-cyan-400/40 bg-cyan-500/10 text-cyan-300">
            <SearchX className="h-6 w-6" />
          </div>
          <h3 className="font-display text-lg font-bold text-white">
            No matching stays in Visakhapatnam
          </h3>
          <p className="mt-1.5 text-xs text-[#B8C7E0]">
            Try raising your budget ceiling or resetting neighborhood and accommodation filters.
          </p>
          <button
            type="button"
            onClick={resetAll}
            className="mt-4 sf-cta-gradient rounded-full px-6 py-2.5 text-xs font-semibold text-white"
          >
            Show All Vizag Stays
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {properties.map((prop) => (
            <PropertyCard
              key={prop.id}
              property={prop}
              isFavorite={favoriteIds.includes(prop.id)}
              onToggleFavorite={onToggleFavorite}
              onOpenDetails={onOpenDetails}
              onShare={onShare}
            />
          ))}
        </div>
      )}
    </div>
  );
}
