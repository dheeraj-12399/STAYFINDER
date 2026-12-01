import { useState } from 'react';
import {
  BellPlus,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type PaginationMeta,
  type Property,
} from '../types/stayfinder';
import type { SearchFilters } from './SearchBar';
import { PropertyCard } from './PropertyCard';
import { EmptyState } from './ui/EmptyState';
import { formatINR } from '../lib/api';

const AMENITY_FILTER_OPTIONS = [
  'High-Speed Wi-Fi',
  'Air Conditioning',
  '24/7 Power Backup',
  'Parking',
  'Sea View',
  'CCTV Security',
  'Kitchenette',
  'Meals Included',
];

interface ExploreViewProps {
  properties: Property[];
  loading: boolean;
  error: string | null;
  filters: SearchFilters;
  sortBy: string;
  bookingModeFilter: string;
  favoriteIds: string[];
  categories?: string[];
  neighborhoods?: string[];
  pagination?: PaginationMeta;
  onChangePage?: (page: number) => void;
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
  categories,
  neighborhoods,
  pagination,
  onChangePage,
  onChangeFilters,
  onChangeSort,
  onChangeBookingMode,
  onToggleFavorite,
  onOpenDetails,
  onShare,
  onSaveSearch,
  onRetry,
}: ExploreViewProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const areaOptions = Array.from(new Set([...(neighborhoods || []), ...VIZAG_AREAS]));
  const categoryOptions = Array.from(
    new Set([...(categories || []), ...ACCOMMODATION_CATEGORIES])
  );
  const selectedAmenities = filters.amenities || [];

  const resetAll = () => {
    onChangeFilters({
      area: 'Visakhapatnam',
      category: 'All Types',
      checkIn: '',
      checkOut: '',
      guests: 1,
      quantity: 1,
      minPrice: 0,
      maxBudget: 40000,
      minRating: 0,
      amenities: [],
      query: '',
    });
    onChangeBookingMode('all');
    onChangeSort('recommended');
    onChangePage?.(1);
  };

  const toggleAmenity = (amenity: string) => {
    const next = selectedAmenities.includes(amenity)
      ? selectedAmenities.filter((a) => a !== amenity)
      : [...selectedAmenities, amenity];
    onChangeFilters({ ...filters, amenities: next });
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
            Showing only approved, verified properties with live Supabase room availability.
            {pagination && !loading && !error && (
              <span className="ml-2 text-cyan-300 font-medium tabular-nums">
                ({pagination.total} {pagination.total === 1 ? 'stay' : 'stays'} found)
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
              showAdvanced
                ? 'border-cyan-300 bg-cyan-500/20 text-white'
                : 'border-white/15 bg-white/5 text-[#D5E3FA] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />
            <span>{showAdvanced ? 'Hide Filters' : 'Dates & More Filters'}</span>
          </button>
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
      <div className="sf-glass rounded-2xl p-4 mb-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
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
              {areaOptions.map((area) => (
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
              {categoryOptions.map((cat) => (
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
              Max Budget:{' '}
              <strong className="text-cyan-300 tabular-nums">
                {filters.maxBudget >= 40000 ? 'Any' : formatINR(filters.maxBudget)}
              </strong>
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
              <option value="most_reviewed">Most Reviewed</option>
            </select>
          </label>
        </div>

        {showAdvanced && (
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Check-in Date</span>
                <input
                  type="date"
                  value={filters.checkIn}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={(e) => onChangeFilters({ ...filters, checkIn: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Check-out Date</span>
                <input
                  type="date"
                  value={filters.checkOut}
                  min={filters.checkIn || new Date().toISOString().split('T')[0]}
                  onChange={(e) => onChangeFilters({ ...filters, checkOut: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Guests</span>
                <select
                  value={filters.guests}
                  onChange={(e) => onChangeFilters({ ...filters, guests: Number(e.target.value) })}
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                >
                  {[1, 2, 3, 4, 5, 6].map((g) => (
                    <option key={g} value={g}>
                      {g} {g === 1 ? 'Guest' : 'Guests'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Rooms / Units</span>
                <select
                  value={filters.quantity || 1}
                  onChange={(e) =>
                    onChangeFilters({ ...filters, quantity: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                >
                  {[1, 2, 3, 4, 5].map((q) => (
                    <option key={q} value={q}>
                      {q} {q === 1 ? 'Unit' : 'Units'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Min Price (INR)</span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={filters.minPrice || ''}
                  onChange={(e) =>
                    onChangeFilters({ ...filters, minPrice: Number(e.target.value) || 0 })
                  }
                  placeholder="0"
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#A2BBE0]">Minimum Rating</span>
                <select
                  value={filters.minRating || 0}
                  onChange={(e) =>
                    onChangeFilters({ ...filters, minRating: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-cyan-400/25 bg-[#03102B] px-3 py-2 text-xs text-white"
                >
                  <option value={0}>Any Rating</option>
                  <option value={3}>3.0+ Stars</option>
                  <option value={4}>4.0+ Stars</option>
                  <option value={4.5}>4.5+ Stars</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-[#A2BBE0] mr-1">Amenities:</span>
              {AMENITY_FILTER_OPTIONS.map((amenity) => {
                const active = selectedAmenities.includes(amenity);
                return (
                  <button
                    key={amenity}
                    type="button"
                    onClick={() => toggleAmenity(amenity)}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                      active
                        ? 'border-cyan-300 bg-cyan-500/20 text-cyan-200'
                        : 'border-white/15 bg-white/5 text-[#B9C9E5] hover:text-white'
                    }`}
                  >
                    {amenity}
                  </button>
                );
              })}
            </div>
          </div>
        )}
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
        <div className="max-w-lg mx-auto">
          <EmptyState
            icon={<SearchX className="h-6 w-6" />}
            title="No matching stays in Visakhapatnam"
            description="No verified, published listings matched your current filters in Supabase. Try clearing filters or checking back soon."
            actionLabel="Show All Vizag Stays"
            onAction={resetAll}
          />
        </div>
      ) : (
        <>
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

          {pagination && pagination.totalPages > 1 && onChangePage && (
            <div className="mt-8 flex items-center justify-center gap-3">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => onChangePage(pagination.page - 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Previous</span>
              </button>
              <span className="text-xs text-[#B9C9E5] tabular-nums">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => onChangePage(pagination.page + 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
