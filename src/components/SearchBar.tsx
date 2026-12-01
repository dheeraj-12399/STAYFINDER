import { useState, useRef, useEffect } from 'react';
import {
  Calendar,
  ChevronDown,
  Home,
  MapPin,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ACCOMMODATION_CATEGORIES, VIZAG_AREAS } from '../types/stayfinder';
import { formatINR, formatShortDate } from '../lib/api';

export interface SearchFilters {
  area: string;
  category: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  quantity?: number;
  minPrice?: number;
  maxBudget: number;
  minRating?: number;
  amenities?: string[];
  query: string;
}

interface SearchBarProps {
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
  onSubmit: (next: SearchFilters) => void;
  mobileSheetOpen: boolean;
  setMobileSheetOpen: (open: boolean) => void;
}

export function SearchBar({
  filters,
  onChange,
  onSubmit,
  mobileSheetOpen,
  setMobileSheetOpen,
}: SearchBarProps) {
  const [openField, setOpenField] = useState<'area' | 'category' | 'dates' | 'guests' | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpenField(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleDesktopSubmit = () => {
    if (filters.checkIn && filters.checkOut && filters.checkOut <= filters.checkIn) {
      setValidationError('Check-out date must be after check-in date.');
      setOpenField('dates');
      return;
    }
    setValidationError(null);
    setOpenField(null);
    onSubmit(filters);
  };

  return (
    <>
      {/* DESKTOP WIDE GLASSMORPHISM SEARCH BAR */}
      <div ref={panelRef} className="hidden md:block relative z-20 mx-auto w-full max-w-[1080px]">
        <div className="sf-glass-glow rounded-[24px] p-2 flex items-center">
          {/* 1. Location */}
          <div className="relative flex-[1.05] min-w-0">
            <button
              type="button"
              onClick={() => setOpenField(openField === 'area' ? null : 'area')}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left rounded-2xl hover:bg-white/5 transition-colors"
            >
              <MapPin className="h-[17px] w-[17px] text-[#7FB8FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#A2BBE0]">Location</div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-[13px] font-semibold text-white whitespace-nowrap">
                  <span className="truncate">{filters.area || 'Visakhapatnam'}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#8FB3E8] shrink-0" />
                </div>
              </div>
            </button>

            {openField === 'area' && (
              <div className="absolute left-0 top-full mt-3 w-64 rounded-2xl sf-glass-glow p-2 z-50">
                <button
                  type="button"
                  onClick={() => {
                    onChange({ ...filters, area: 'Visakhapatnam' });
                    setOpenField(null);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                    filters.area === 'Visakhapatnam'
                      ? 'bg-cyan-400/20 text-cyan-200'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  All Visakhapatnam
                </button>
                {VIZAG_AREAS.map((area) => (
                  <button
                    key={area}
                    type="button"
                    onClick={() => {
                      onChange({ ...filters, area });
                      setOpenField(null);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors ${
                      filters.area === area
                        ? 'bg-cyan-400/20 text-cyan-200 font-semibold'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    {area}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="h-9 w-px bg-cyan-300/20 shrink-0" />

          {/* 2. Accommodation */}
          <div className="relative flex-[1.05] min-w-0">
            <button
              type="button"
              onClick={() => setOpenField(openField === 'category' ? null : 'category')}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left rounded-2xl hover:bg-white/5 transition-colors"
            >
              <Home className="h-[17px] w-[17px] text-[#7FB8FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#A2BBE0]">Accommodation</div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-[13px] font-semibold text-white whitespace-nowrap">
                  <span className="truncate">{filters.category || 'All Types'}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#8FB3E8] shrink-0" />
                </div>
              </div>
            </button>

            {openField === 'category' && (
              <div className="absolute left-0 top-full mt-3 w-64 max-h-72 overflow-y-auto rounded-2xl sf-glass-glow p-2 z-50">
                <button
                  type="button"
                  onClick={() => {
                    onChange({ ...filters, category: 'All Types' });
                    setOpenField(null);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                    filters.category === 'All Types'
                      ? 'bg-cyan-400/20 text-cyan-200'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  All Types
                </button>
                {ACCOMMODATION_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      onChange({ ...filters, category: cat });
                      setOpenField(null);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors ${
                      filters.category === cat
                        ? 'bg-cyan-400/20 text-cyan-200 font-semibold'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="h-9 w-px bg-cyan-300/20 shrink-0" />

          {/* 3. Check In & 4. Check Out */}
          <div className="relative flex-[1.95] flex items-center min-w-0">
            <button
              type="button"
              onClick={() => setOpenField(openField === 'dates' ? null : 'dates')}
              className="flex-1 flex items-center gap-2 px-3 py-2 text-left rounded-2xl hover:bg-white/5 transition-colors min-w-0"
            >
              <Calendar className="h-[17px] w-[17px] text-[#7FB8FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#A2BBE0]">Check In</div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-[13px] font-semibold text-white whitespace-nowrap">
                  <span>{formatShortDate(filters.checkIn)}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#8FB3E8] shrink-0" />
                </div>
              </div>
            </button>

            <div className="h-9 w-px bg-cyan-300/20 shrink-0" />

            <button
              type="button"
              onClick={() => setOpenField(openField === 'dates' ? null : 'dates')}
              className="flex-1 flex items-center gap-2 px-3 py-2 text-left rounded-2xl hover:bg-white/5 transition-colors min-w-0"
            >
              <Calendar className="h-[17px] w-[17px] text-[#7FB8FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#A2BBE0]">Check Out</div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-[13px] font-semibold text-white whitespace-nowrap">
                  <span>{formatShortDate(filters.checkOut)}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#8FB3E8] shrink-0" />
                </div>
              </div>
            </button>

            {openField === 'dates' && (
              <div className="absolute left-0 top-full mt-3 w-80 rounded-2xl sf-glass-glow p-4 z-50">
                <div className="text-xs font-semibold text-cyan-200 mb-3">
                  Select Stay Dates
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-[#A2BBE0]">Check-in</span>
                    <input
                      type="date"
                      value={filters.checkIn}
                      min={new Date().toISOString().split('T')[0]}
                      onChange={(e) => {
                        setValidationError(null);
                        onChange({ ...filters, checkIn: e.target.value });
                      }}
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03112B] px-2.5 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#A2BBE0]">Check-out</span>
                    <input
                      type="date"
                      value={filters.checkOut}
                      min={filters.checkIn || new Date().toISOString().split('T')[0]}
                      onChange={(e) => {
                        setValidationError(null);
                        onChange({ ...filters, checkOut: e.target.value });
                      }}
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03112B] px-2.5 py-2 text-xs text-white focus:border-cyan-300 focus:outline-none"
                    />
                  </label>
                </div>
                {validationError && (
                  <p className="mt-2 text-[11px] text-rose-300">{validationError}</p>
                )}
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ ...filters, checkIn: '', checkOut: '' });
                      setValidationError(null);
                    }}
                    className="px-2.5 py-1 text-xs text-slate-300 hover:text-white"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenField(null)}
                    className="rounded-lg bg-cyan-500/20 border border-cyan-400/40 px-3 py-1 text-xs font-medium text-cyan-200"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="h-9 w-px bg-cyan-300/20 shrink-0" />

          {/* 5. Guests */}
          <div className="relative flex-[0.85] min-w-0">
            <button
              type="button"
              onClick={() => setOpenField(openField === 'guests' ? null : 'guests')}
              className="w-full flex items-center gap-2.5 px-4 py-2 text-left rounded-2xl hover:bg-white/5 transition-colors"
            >
              <Users className="h-[18px] w-[18px] text-[#7FB8FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#A2BBE0]">Guests</div>
                <div className="mt-0.5 flex items-center justify-between gap-1 text-[13px] font-semibold text-white truncate">
                  <span className="tabular-nums">
                    {filters.guests} {filters.guests === 1 ? 'Guest' : 'Guests'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#8FB3E8] shrink-0" />
                </div>
              </div>
            </button>

            {openField === 'guests' && (
              <div className="absolute right-0 top-full mt-3 w-64 rounded-2xl sf-glass-glow p-4 z-50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white">Guests / Occupancy</div>
                    <div className="text-[11px] text-[#9BB5DB]">Select people staying</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...filters, guests: Math.max(1, filters.guests - 1) })
                      }
                      className="h-7 w-7 rounded-full border border-cyan-400/40 bg-white/5 text-white hover:bg-cyan-400/20"
                    >
                      -
                    </button>
                    <span className="w-5 text-center text-sm font-semibold tabular-nums text-white">
                      {filters.guests}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...filters, guests: Math.min(6, filters.guests + 1) })
                      }
                      className="h-7 w-7 rounded-full border border-cyan-400/40 bg-white/5 text-white hover:bg-cyan-400/20"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 6. Search CTA Button */}
          <button
            type="button"
            onClick={handleDesktopSubmit}
            className="ml-2 shrink-0 sf-cta-gradient flex items-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-semibold text-white transition-all active:scale-[0.98]"
          >
            <Search className="h-4 w-4" />
            <span>Search</span>
          </button>
        </div>
      </div>

      {/* MOBILE COMPACT SEARCH TRIGGER */}
      <div className="md:hidden relative z-20 w-full">
        <button
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          className="w-full sf-glass-glow rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl sf-cta-gradient text-white shrink-0">
              <Search className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                {filters.area === 'Visakhapatnam' ? 'Search stays in Visakhapatnam' : filters.area}
              </div>
              <div className="text-xs text-[#A8C1E6] truncate">
                {filters.category} · {filters.guests} {filters.guests === 1 ? 'Guest' : 'Guests'} · Up to {formatINR(filters.maxBudget)}
              </div>
            </div>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/35 bg-white/5 text-cyan-300 shrink-0">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
        </button>
      </div>

      {/* MOBILE SEARCH BOTTOM SHEET */}
      <AnimatePresence>
        {mobileSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center"
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl md:rounded-3xl sf-glass-glow p-5 pb-8"
            >
              <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/25 md:hidden" />
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">
                    Search Visakhapatnam Stays
                  </h3>
                  <p className="text-xs text-[#9FB9DF]">
                    Filter verified PGs, hostels, rooms &amp; coastal stays
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(false)}
                  className="h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4">
                {/* Query */}
                <div>
                  <label className="text-xs font-medium text-[#A6BFE4]">Keyword or Property Name</label>
                  <input
                    type="text"
                    value={filters.query}
                    onChange={(e) => onChange({ ...filters, query: e.target.value })}
                    placeholder="e.g., Sea view, GITAM, RK Beach..."
                    className="mt-1.5 w-full rounded-xl border border-cyan-400/30 bg-[#03112B]/90 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-cyan-300 focus:outline-none"
                  />
                </div>

                {/* Location */}
                <div>
                  <label className="text-xs font-medium text-[#A6BFE4]">Location in Visakhapatnam</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {['Visakhapatnam', ...VIZAG_AREAS].map((area) => (
                      <button
                        key={area}
                        type="button"
                        onClick={() => onChange({ ...filters, area })}
                        className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition-colors ${
                          filters.area === area
                            ? 'border-cyan-300 bg-cyan-400/20 text-cyan-200'
                            : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {area === 'Visakhapatnam' ? 'All Vizag' : area}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category */}
                <div>
                  <label className="text-xs font-medium text-[#A6BFE4]">Accommodation Type</label>
                  <select
                    value={filters.category}
                    onChange={(e) => onChange({ ...filters, category: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-cyan-400/30 bg-[#03112B] px-3.5 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none"
                  >
                    <option value="All Types">All Types</option>
                    {ACCOMMODATION_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-[#A6BFE4]">Check-in</label>
                    <input
                      type="date"
                      value={filters.checkIn}
                      onChange={(e) => onChange({ ...filters, checkIn: e.target.value })}
                      className="mt-1.5 w-full rounded-xl border border-cyan-400/30 bg-[#03112B] px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[#A6BFE4]">Check-out</label>
                    <input
                      type="date"
                      value={filters.checkOut}
                      onChange={(e) => onChange({ ...filters, checkOut: e.target.value })}
                      className="mt-1.5 w-full rounded-xl border border-cyan-400/30 bg-[#03112B] px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {/* Guests & Budget */}
                <div className="grid grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="text-xs font-medium text-[#A6BFE4]">Guests</label>
                    <div className="mt-1.5 flex items-center justify-between rounded-xl border border-cyan-400/30 bg-[#03112B] px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...filters, guests: Math.max(1, filters.guests - 1) })
                        }
                        className="h-7 w-7 rounded-lg bg-white/10 text-white font-bold"
                      >
                        -
                      </button>
                      <span className="text-sm font-semibold tabular-nums text-white">
                        {filters.guests}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...filters, guests: Math.min(6, filters.guests + 1) })
                        }
                        className="h-7 w-7 rounded-lg bg-white/10 text-white font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[#A6BFE4]">
                      Max Budget: <span className="text-cyan-300 tabular-nums">{formatINR(filters.maxBudget)}</span>
                    </label>
                    <input
                      type="range"
                      min={1000}
                      max={40000}
                      step={500}
                      value={filters.maxBudget}
                      onChange={(e) => onChange({ ...filters, maxBudget: Number(e.target.value) })}
                      className="mt-3 w-full accent-[#00D9FF]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMobileSheetOpen(false);
                    onSubmit(filters);
                  }}
                  className="w-full sf-cta-gradient rounded-2xl py-3.5 text-sm font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Search className="h-4 w-4" />
                  <span>Search Stays</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
