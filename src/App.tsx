import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowRight,
  ChevronDown,
  MapPin,
  Play,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  VIZAG_AREAS,
  type AppNotification,
  type BookingRecord,
  type MessageItem,
  type PlatformStats,
  type Property,
  type RoomInventory,
  type SavedSearch,
  type UserProfile,
  type UserRole,
  type VizagArea,
} from './types/stayfinder';
import { ApiError, apiRequest, setAuthToken } from './lib/api';
import { auth, testFirestoreConnection } from './lib/firebase';
import {
  cancelBookingInFirestore,
  computeStatsFromFirestore,
  createSavedSearchInFirestore,
  deleteSavedSearchInFirestore,
  fetchPublishedPropertiesFromFirestore,
  fetchUserPrivateDataFromFirestore,
  filterAndSortProperties,
  isFirebaseSessionActive,
  isInteractiveAuthInFlight,
  markNotificationsReadInFirestore,
  migrateCatalogToFirestoreIfEmpty,
  payBookingInFirestore,
  sendMessageInFirestore,
  syncFirebaseUserToFirestore,
  toggleFavoriteInFirestore,
  updateFirestoreUserProfile,
} from './lib/firestoreDb';
import { SplashReveal } from './components/SplashReveal';
import { FloatingDecor } from './components/FloatingDecor';
import { Navbar, type ActiveTab } from './components/Navbar';
import { SearchBar, type SearchFilters } from './components/SearchBar';
import { CategoryCarousel } from './components/CategoryCarousel';
import { LowerFeaturePanels } from './components/LowerFeaturePanels';
import { PropertyCard } from './components/PropertyCard';
import { PropertyDetailsView } from './components/PropertyDetailsView';
import { BookingModal } from './components/BookingModal';
import { ExploreView } from './components/ExploreView';
import { DiscoverVizagView } from './components/DiscoverVizagView';
import { AccountAndBookingsView } from './components/AccountAndBookingsView';
import { OwnerPortalView } from './components/OwnerPortalView';
import { AuthModal } from './components/AuthModal';
import { TourModal } from './components/TourModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { VizagWeatherWidget } from './components/VizagWeatherWidget';

const DEFAULT_FILTERS: SearchFilters = {
  area: 'Visakhapatnam',
  category: 'All Types',
  checkIn: '',
  checkOut: '',
  guests: 1,
  maxBudget: 40000,
  query: '',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Auth & User State
  const [user, setUser] = useState<UserProfile | null>(null);
  const currentUserRef = useRef<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultRole, setAuthDefaultRole] = useState<UserRole>('customer');

  useEffect(() => {
    currentUserRef.current = user;
  }, [user]);

  // Data State
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [allPublishedProperties, setAllPublishedProperties] = useState<Property[]>([]);
  const [featuredProperties, setFeaturedProperties] = useState<Property[]>([]);
  const [exploreProperties, setExploreProperties] = useState<Property[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);

  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [favoriteProperties, setFavoriteProperties] = useState<Property[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);

  // Search & Filter State
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [sortBy, setSortBy] = useState('recommended');
  const [bookingModeFilter, setBookingModeFilter] = useState('all');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [heroLocationOpen, setHeroLocationOpen] = useState(false);
  const heroLocRef = useRef<HTMLDivElement>(null);

  // Selected Property & Booking Modal
  const [selectedProperty, setSelectedProperty] = useState<Property | null>(null);
  const [bookingContext, setBookingContext] = useState<{
    property: Property;
    room: RoomInventory;
    checkIn: string;
    checkOut: string;
    guests: number;
    stayUnits: number;
  } | null>(null);

  // Tour Modal & Toast
  const [tourOpen, setTourOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (heroLocRef.current && !heroLocRef.current.contains(e.target as Node)) {
        setHeroLocationOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Load initial stats and featured properties (Firestore primary, Express read-only fallback)
  const loadPublicData = useCallback(async () => {
    try {
      const fsCatalog = await fetchPublishedPropertiesFromFirestore();
      if (fsCatalog.fromFirestore) {
        const fsStats = await computeStatsFromFirestore(fsCatalog.properties);
        setAllPublishedProperties(fsCatalog.properties);
        setStats(fsStats);
        setFeaturedProperties(filterAndSortProperties(fsCatalog.properties, { sort: 'rating' }));
        return;
      }
    } catch (err) {
      console.warn('Firestore public read fallback:', err);
    }

    try {
      const [statsRes, propsRes] = await Promise.all([
        apiRequest<PlatformStats>('/api/stats'),
        apiRequest<{ properties: Property[] }>('/api/properties?sort=rating'),
      ]);
      setAllPublishedProperties(propsRes.properties);
      setStats(statsRes);
      setFeaturedProperties(propsRes.properties);
    } catch (err) {
      console.error('Error loading public data:', err);
    }
  }, []);

  const loadUserPrivateData = useCallback(
    async (signedInUser: UserProfile | null) => {
      if (!signedInUser) {
        setFavoriteIds([]);
        setFavoriteProperties([]);
        setSavedSearches([]);
        setBookings([]);
        setNotifications([]);
        setMessages([]);
        return;
      }
      if (isFirebaseSessionActive()) {
        try {
          const fsPrivate = await fetchUserPrivateDataFromFirestore(
            signedInUser.id,
            allPublishedProperties
          );
          setFavoriteIds(fsPrivate.favoriteIds);
          setFavoriteProperties(fsPrivate.favoriteProperties);
          setSavedSearches(fsPrivate.savedSearches);
          setBookings(fsPrivate.bookings);
          setNotifications(fsPrivate.notifications);
          setMessages(fsPrivate.messages);
        } catch (err) {
          console.error('Error loading Firestore user data:', err);
        }
        return;
      }

      try {
        const [favRes, bkgRes, notifRes, msgRes] = await Promise.all([
          apiRequest<{
            favoriteIds: string[];
            properties: Property[];
            savedSearches: SavedSearch[];
          }>('/api/favorites'),
          apiRequest<{ bookings: BookingRecord[] }>('/api/bookings'),
          apiRequest<{ notifications: AppNotification[] }>('/api/notifications'),
          apiRequest<{ messages: MessageItem[] }>('/api/messages'),
        ]);
        setFavoriteIds(favRes.favoriteIds);
        setFavoriteProperties(favRes.properties);
        setSavedSearches(favRes.savedSearches);
        setBookings(bkgRes.bookings);
        setNotifications(notifRes.notifications);
        setMessages(msgRes.messages);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthToken(null);
          setUser(null);
          return;
        }
        console.error('Error loading user data:', err);
      }
    },
    [allPublishedProperties]
  );

  // Startup Firestore connectivity probe + Firebase Auth + session hydration
  useEffect(() => {
    void testFirestoreConnection();

    apiRequest<{ user: UserProfile | null }>('/api/auth/me')
      .then((res) => {
        if (res.user && !auth.currentUser) {
          setUser(res.user);
        }
      })
      .catch(() => {});

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (currentUserRef.current?.authProvider === 'google') {
          setUser(null);
        }
        return;
      }
      if (!fbUser.emailVerified) return;
      if (isInteractiveAuthInFlight() || currentUserRef.current?.firebaseUid === fbUser.uid) {
        return;
      }

      try {
        const idToken = await fbUser.getIdToken();
        const res = await apiRequest<{ user: UserProfile; token?: string }>('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ idToken }),
        });
        if (res.token) setAuthToken(res.token);
        const synced = await syncFirebaseUserToFirestore(res.user);
        setUser(synced);
        const migrated = await migrateCatalogToFirestoreIfEmpty();
        if (migrated.imported > 0) {
          await loadPublicData();
        }
      } catch (err) {
        console.error('Firebase auth hydration error:', err);
      }
    });

    return () => unsubscribe();
  }, [loadPublicData]);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  useEffect(() => {
    loadUserPrivateData(user);
  }, [user, loadUserPrivateData]);

  // Query Firestore (or fallback API) whenever Explore filters change
  const fetchExploreProperties = useCallback(
    async (f: SearchFilters, sort: string, mode: string) => {
      setExploreLoading(true);
      setExploreError(null);
      try {
        try {
          const fsCatalog = await fetchPublishedPropertiesFromFirestore();
          if (fsCatalog.fromFirestore) {
            const filtered = filterAndSortProperties(fsCatalog.properties, {
              area: f.area,
              category: f.category,
              q: f.query,
              guests: f.guests,
              maxBudget: f.maxBudget,
              bookingMode: mode,
              sort,
            });
            setExploreProperties(filtered);
            return;
          }
        } catch (fsErr) {
          console.warn('Explore Firestore query fallback:', fsErr);
        }

        const params = new URLSearchParams();
        if (f.area && f.area !== 'Visakhapatnam') params.set('area', f.area);
        if (f.category && f.category !== 'All Types') params.set('category', f.category);
        if (f.query.trim()) params.set('q', f.query.trim());
        if (f.guests > 1) params.set('guests', String(f.guests));
        if (f.maxBudget < 40000) params.set('maxBudget', String(f.maxBudget));
        if (mode !== 'all') params.set('bookingMode', mode);
        if (sort !== 'recommended') params.set('sort', sort);

        const res = await apiRequest<{ properties: Property[] }>(
          `/api/properties?${params.toString()}`
        );
        setExploreProperties(res.properties);
      } catch (err) {
        setExploreError(
          err instanceof Error ? err.message : 'Unable to fetch Visakhapatnam stays.'
        );
      } finally {
        setExploreLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchExploreProperties(filters, sortBy, bookingModeFilter);
  }, [filters, sortBy, bookingModeFilter, fetchExploreProperties]);

  // Handlers
  const handleNavigate = (tab: ActiveTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAuth = (role: UserRole = 'customer') => {
    setAuthDefaultRole(role);
    setAuthModalOpen(true);
  };

  const canAccessOwnerPortal = useCallback(
    (u: UserProfile | null) =>
      Boolean(
        u &&
          (u.role === 'owner' || u.email.toLowerCase() === 'dheerajchukka886@gmail.com')
      ),
    []
  );

  const handleToggleFavorite = async (propertyId: string) => {
    if (!user) {
      handleOpenAuth('customer');
      return;
    }
    try {
      if (isFirebaseSessionActive()) {
        const res = await toggleFavoriteInFirestore(user.id, propertyId);
        showToast(res.saved ? 'Saved to your Visakhapatnam shortlist.' : 'Removed from saved.');
        await loadUserPrivateData(user);
      } else {
        const res = await apiRequest<{ favoriteIds: string[]; saved: boolean }>(
          '/api/favorites/toggle',
          {
            method: 'POST',
            body: JSON.stringify({ propertyId }),
          }
        );
        setFavoriteIds(res.favoriteIds);
        showToast(res.saved ? 'Saved to your Visakhapatnam shortlist.' : 'Removed from saved.');
        await loadUserPrivateData(user);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update saved stays.');
    }
  };

  const handleShareProperty = async (prop: Property) => {
    const shareText = `${prop.name} in ${prop.area}, Visakhapatnam — ${prop.category} on StayFinder`;
    try {
      if (navigator.share) {
        await navigator.share({ title: prop.name, text: shareText });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        showToast('Property link details copied to clipboard.');
      }
    } catch {
      showToast('Share ready: ' + prop.name);
    }
  };

  const handleOpenProperty = (prop: Property) => {
    setSelectedProperty(prop);
    setActiveTab('property');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCategory = (cat: string) => {
    const next = { ...filters, category: cat };
    setFilters(next);
    setActiveTab('explore');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectArea = (area: string) => {
    const next = { ...filters, area };
    setFilters(next);
    setActiveTab('explore');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveSearch = async () => {
    if (!user) {
      handleOpenAuth('customer');
      return;
    }
    try {
      if (isFirebaseSessionActive()) {
        await createSavedSearchInFirestore(user.id, {
          area: filters.area,
          category: filters.category,
          maxBudget: filters.maxBudget,
          guests: filters.guests,
        });
      } else {
        await apiRequest('/api/saved-searches', {
          method: 'POST',
          body: JSON.stringify({
            area: filters.area,
            category: filters.category,
            maxBudget: filters.maxBudget,
            guests: filters.guests,
          }),
        });
      }
      showToast('Search alert saved to your Saved tab.');
      await loadUserPrivateData(user);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save search.');
    }
  };

  const handleLogout = async () => {
    await signOut(auth).catch(() => {});
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    if (activeTab === 'owner') setActiveTab('home');
    showToast('Signed out securely.');
  };

  return (
    <div
      className={`min-h-screen relative overflow-x-hidden transition-colors duration-300 ${
        theme === 'dark'
          ? 'bg-[#04132F] text-white'
          : 'bg-[#EEF4FC] text-slate-900'
      }`}
    >
      <SplashReveal />

      {/* Top Coastal Backdrop on Home */}
      {activeTab === 'home' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[920px] overflow-hidden z-0">
          <img
            src="/src/assets/images/vizag_coastal_hero_1795456434288.jpg"
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center scale-[1.02]"
          />
          {/* Carefully tuned midnight-navy gradient blend matching screenshot */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(3, 14, 38, 0.90) 0%, rgba(4, 19, 47, 0.72) 38%, rgba(4, 19, 47, 0.28) 70%, rgba(4, 19, 47, 0.42) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(2, 13, 36, 0.55) 0%, rgba(4, 19, 47, 0.08) 38%, rgba(4, 19, 47, 0.85) 78%, #04132F 100%)',
            }}
          />
        </div>
      )}

      {/* Subtle ambient background for inner pages */}
      {activeTab !== 'home' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(circle at 20% 10%, rgba(8, 123, 255, 0.16), transparent 45%), radial-gradient(circle at 85% 20%, rgba(0, 217, 255, 0.12), transparent 40%), #04132F'
                : 'radial-gradient(circle at 20% 10%, rgba(8, 123, 255, 0.10), transparent 45%), #EEF4FC',
          }}
        />
      )}

      {/* Floating 3D Geometric Coastal Accents on Home */}
      {activeTab === 'home' && <FloatingDecor />}

      {/* Persistent Top Floating Navbar */}
      <Navbar
        activeTab={activeTab}
        user={user}
        notifications={notifications}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onNavigate={handleNavigate}
        onSelectCategory={handleSelectCategory}
        onSelectArea={handleSelectArea}
        onOpenSearch={() => {
          if (window.innerWidth < 768) {
            setMobileSearchOpen(true);
          } else {
            handleNavigate('explore');
          }
        }}
        onOpenAuth={handleOpenAuth}
        onMarkNotificationsRead={async () => {
          if (isFirebaseSessionActive()) {
            await markNotificationsReadInFirestore(notifications);
          } else {
            await apiRequest('/api/notifications/read', { method: 'POST' });
          }
          await loadUserPrivateData(user);
        }}
        onLogout={handleLogout}
      />

      {/* MAIN CONTENT SWITCHER */}
      <main className="relative z-10">
        {activeTab === 'home' && (
          <>
            {/* HERO SECTION — PIXEL-MATCHED TO REFERENCE */}
            <section className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-1 sm:pt-3 pb-1 relative">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                {/* Hero Left Content */}
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="max-w-[590px]"
                >
                  {/* Location Selector */}
                  <div ref={heroLocRef} className="relative inline-block mb-1.5">
                    <button
                      type="button"
                      onClick={() => setHeroLocationOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D5E6FF] hover:text-cyan-300 transition-colors"
                    >
                      <MapPin className="h-4 w-4 text-[#00D9FF]" />
                      <span>
                        {filters.area === 'Visakhapatnam'
                          ? 'Visakhapatnam'
                          : `${filters.area}, Visakhapatnam`}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                    </button>

                    {heroLocationOpen && (
                      <div className="absolute left-0 top-full mt-2 w-60 rounded-2xl sf-glass-glow p-2 z-40">
                        <button
                          type="button"
                          onClick={() => {
                            setFilters({ ...filters, area: 'Visakhapatnam' });
                            setHeroLocationOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-cyan-200 hover:bg-cyan-400/15"
                        >
                          All Visakhapatnam
                        </button>
                        {VIZAG_AREAS.map((area) => (
                          <button
                            key={area}
                            type="button"
                            onClick={() => {
                              setHeroLocationOpen(false);
                              handleSelectArea(area);
                            }}
                            className="w-full text-left px-3 py-1.5 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15"
                          >
                            {area}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Hero Main Headline with Brush Script "Yours." + Flourish */}
                  <h1 className="font-display text-[36px] sm:text-[48px] lg:text-[52px] font-bold leading-[1.04] tracking-tight text-white">
                    Find a Place
                    <br />
                    That Feels Like{' '}
                    <span className="relative inline-block font-script font-bold text-[#00D9FF] text-[48px] sm:text-[60px] lg:text-[68px] leading-[0.85] tracking-normal pl-1 pr-2 drop-shadow-[0_0_24px_rgba(0,217,255,0.45)]">
                      Yours.
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 180 20"
                        className="absolute left-0 -bottom-2 w-full h-4"
                        fill="none"
                      >
                        <path
                          d="M4 13 C 52 5, 118 4, 174 11"
                          stroke="#00D9FF"
                          strokeWidth="3.2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </h1>

                  {/* Supporting Text */}
                  <p className="mt-2.5 max-w-[460px] text-[14px] sm:text-[15px] leading-relaxed text-[#D0E0F7]">
                    Discover PGs, hostels, rooms, apartments and stays across Visakhapatnam.
                  </p>

                  {/* Hero CTAs */}
                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleNavigate('explore')}
                      className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold text-white transition-all active:scale-[0.98]"
                    >
                      <span>Explore Stays</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setTourOpen(true)}
                      className="inline-flex items-center gap-2.5 text-sm font-medium text-white/95 hover:text-cyan-300 transition-colors"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-cyan-300/60 bg-[#071D46]/75 shadow-[0_0_16px_rgba(0,217,255,0.3)]">
                        <Play className="h-3.5 w-3.5 fill-white text-white ml-0.5" />
                      </span>
                      <span>Watch Tour</span>
                    </button>
                  </div>
                </motion.div>

                {/* Hero Right Atmospheric Script Accent + Mini Coastal Weather */}
                <div className="flex flex-col items-start lg:items-end justify-between gap-4 pt-1 lg:pt-2 lg:pr-8">
                  <div className="hidden lg:block font-script text-[28px] leading-tight text-white/90 -rotate-3 drop-shadow-[0_2px_16px_rgba(0,0,0,0.5)] select-none pointer-events-none">
                    Experience
                    <br />
                    <span className="pl-3">Vizag Better...</span>
                  </div>
                  <VizagWeatherWidget area={filters.area} theme={theme} />
                </div>
              </div>

              {/* WIDE GLASSMORPHISM SEARCH PANEL */}
              <div className="mt-4">
                <SearchBar
                  filters={filters}
                  onChange={setFilters}
                  onSubmit={(next) => {
                    setFilters(next);
                    handleNavigate('explore');
                  }}
                  mobileSheetOpen={mobileSearchOpen}
                  setMobileSheetOpen={setMobileSearchOpen}
                />
              </div>

              {/* TRUST INDICATOR PANEL (Backed by Real Backend Stats) */}
              {stats && stats.publishedProperties > 0 && (
                <div className="mt-3 lg:mt-0 lg:absolute lg:left-6 lg:top-[368px] z-20 flex justify-start">
                  <div className="sf-glass rounded-2xl px-3.5 py-2 inline-flex flex-col gap-0.5 border border-cyan-400/30">
                    <div className="text-[10px] font-medium text-[#B9C9E5]">
                      Trusted in Visakhapatnam
                    </div>
                    <div className="text-[11px] font-bold text-white tabular-nums">
                      {stats.publishedProperties} Verified Stays · {stats.totalReviews} Reviews
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <div className="flex -space-x-1.5">
                        {['AR', 'KV', 'MP', 'SN'].map((init, i) => (
                          <span
                            key={init + i}
                            className="flex h-6 w-6 items-center justify-center rounded-full ring-2 ring-[#04132F] bg-gradient-to-br from-[#087BFF] to-[#00D9FF] text-[9px] font-bold text-white"
                          >
                            {init}
                          </span>
                        ))}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white tabular-nums">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {stats.averageRating}/5
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* EXPLORE ACCOMMODATION CATEGORIES CAROUSEL */}
            <CategoryCarousel
              selectedCategory={filters.category}
              onSelectCategory={handleSelectCategory}
            />

            {/* THREE HORIZONTALLY ALIGNED LOWER FEATURE PANELS */}
            <LowerFeaturePanels
              onExploreAreas={() => handleNavigate('discover')}
              onStartListing={() => {
                if (canAccessOwnerPortal(user)) {
                  handleNavigate('owner');
                } else {
                  handleOpenAuth('owner');
                }
              }}
              onSelectBenefitInfo={() => handleNavigate('explore')}
            />

            {/* FEATURED PROPERTIES SECTION (BELOW THE INITIAL FOLD, BACKED BY REAL API) */}
            <section className="relative z-10 mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-16">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Approved &amp; Eligible Visakhapatnam Inventory</span>
                  </div>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-white">
                    Explore <span className="text-[#00D9FF]">Featured Stays</span>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleNavigate('explore')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-white transition-colors self-start sm:self-auto"
                >
                  <span>View All Visakhapatnam Stays</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {featuredProperties.length === 0 ? (
                <div className="sf-glass rounded-3xl p-10 text-center text-sm text-[#B9C9E5]">
                  Loading verified Visakhapatnam stays...
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {featuredProperties.slice(0, 6).map((prop) => (
                    <PropertyCard
                      key={prop.id}
                      property={prop}
                      isFavorite={favoriteIds.includes(prop.id)}
                      onToggleFavorite={handleToggleFavorite}
                      onOpenDetails={handleOpenProperty}
                      onShare={handleShareProperty}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'explore' && (
          <ExploreView
            properties={exploreProperties}
            loading={exploreLoading}
            error={exploreError}
            filters={filters}
            sortBy={sortBy}
            bookingModeFilter={bookingModeFilter}
            favoriteIds={favoriteIds}
            onChangeFilters={setFilters}
            onChangeSort={setSortBy}
            onChangeBookingMode={setBookingModeFilter}
            onToggleFavorite={handleToggleFavorite}
            onOpenDetails={handleOpenProperty}
            onShare={handleShareProperty}
            onSaveSearch={handleSaveSearch}
            onRetry={() => fetchExploreProperties(filters, sortBy, bookingModeFilter)}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverVizagView
            stats={stats}
            onSelectArea={(area: VizagArea) => handleSelectArea(area)}
          />
        )}

        {activeTab === 'property' && selectedProperty && (
          <PropertyDetailsView
            property={selectedProperty}
            user={user}
            isFavorite={favoriteIds.includes(selectedProperty.id)}
            initialCheckIn={filters.checkIn}
            initialCheckOut={filters.checkOut}
            initialGuests={filters.guests}
            onBack={() => handleNavigate('explore')}
            onToggleFavorite={handleToggleFavorite}
            onShare={handleShareProperty}
            onStartBooking={(property, room, checkIn, checkOut, guests, stayUnits) => {
              setBookingContext({
                property,
                room,
                checkIn,
                checkOut,
                guests,
                stayUnits,
              });
            }}
            onOpenAuth={handleOpenAuth}
            onNotifyToast={showToast}
          />
        )}

        {(activeTab === 'saved' || activeTab === 'bookings' || activeTab === 'profile') && (
          <AccountAndBookingsView
            mode={activeTab}
            user={user}
            favoriteProperties={favoriteProperties}
            favoriteIds={favoriteIds}
            savedSearches={savedSearches}
            bookings={bookings}
            notifications={notifications}
            messages={messages}
            onOpenAuth={handleOpenAuth}
            onToggleFavorite={handleToggleFavorite}
            onOpenDetails={handleOpenProperty}
            onShare={handleShareProperty}
            onRunSavedSearch={(srch) => {
              setFilters({
                ...filters,
                area: srch.area,
                category: srch.category,
                maxBudget: srch.maxBudget,
                guests: srch.guests,
              });
              handleNavigate('explore');
            }}
            onDeleteSavedSearch={async (id) => {
              if (isFirebaseSessionActive() && user) {
                await deleteSavedSearchInFirestore(user.id, id);
              } else {
                await apiRequest(`/api/saved-searches/${id}`, { method: 'DELETE' });
              }
              await loadUserPrivateData(user);
            }}
            onPayBooking={async (bookingId) => {
              if (isFirebaseSessionActive() && user) {
                await payBookingInFirestore(user.id, bookingId, 'UPI Instant');
              } else {
                await apiRequest(`/api/bookings/${bookingId}/pay`, {
                  method: 'POST',
                  body: JSON.stringify({ paymentMethod: 'UPI Instant' }),
                });
              }
              showToast('Payment verified and booking confirmed.');
              await Promise.all([loadUserPrivateData(user), loadPublicData()]);
            }}
            onCancelBooking={async (bookingId) => {
              if (isFirebaseSessionActive() && user) {
                await cancelBookingInFirestore(user.id, bookingId);
              } else {
                await apiRequest(`/api/bookings/${bookingId}/cancel`, { method: 'POST' });
              }
              showToast('Booking cancelled and inventory released.');
              await Promise.all([loadUserPrivateData(user), loadPublicData()]);
            }}
            onSendMessage={async (propertyId, bookingId, text) => {
              if (isFirebaseSessionActive() && user) {
                const matchedBooking = bookings.find((b) => b.id === bookingId);
                const matchedProp = allPublishedProperties.find((p) => p.id === propertyId);
                const ownerId =
                  matchedBooking?.ownerId || matchedProp?.ownerId || 'usr_owner_1';
                const customerId = matchedBooking?.customerId || user.id;
                await sendMessageInFirestore({
                  sender: user,
                  propertyId,
                  ownerId,
                  customerId,
                  bookingId,
                  text,
                });
              } else {
                await apiRequest('/api/messages', {
                  method: 'POST',
                  body: JSON.stringify({ propertyId, bookingId, text }),
                });
              }
              await loadUserPrivateData(user);
            }}
            onUpdateProfile={async (name, phone) => {
              if (isFirebaseSessionActive() && user) {
                await updateFirestoreUserProfile(user.id, name, phone);
                const initials =
                  name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((s) => s[0]?.toUpperCase() || '')
                    .join('') || user.avatarInitials;
                setUser({
                  ...user,
                  name: name.trim(),
                  phone: phone.trim(),
                  avatarInitials: initials,
                });
              } else {
                const res = await apiRequest<{ user: UserProfile }>('/api/account', {
                  method: 'PATCH',
                  body: JSON.stringify({ name, phone }),
                });
                setUser(res.user);
              }
              showToast('Account profile updated.');
            }}
            onLogout={handleLogout}
            onSwitchToOwnerPortal={() => {
              if (canAccessOwnerPortal(user)) {
                handleNavigate('owner');
              } else {
                handleOpenAuth('owner');
              }
            }}
          />
        )}

        {activeTab === 'owner' && (
          <OwnerPortalView
            user={user}
            onOpenAuth={handleOpenAuth}
            onPropertyPublished={() => {
              loadPublicData();
              fetchExploreProperties(filters, sortBy, bookingModeFilter);
            }}
            onNotifyToast={showToast}
          />
        )}
      </main>

      {/* Quiet Footer (Desktop) */}
      <footer className="hidden md:block border-t border-white/10 bg-[#020D24]/80 py-6 px-8 relative z-10">
        <div className="mx-auto max-w-[1340px] flex items-center justify-between text-xs text-[#9BB5DB]">
          <div>
            © {new Date().getFullYear()} StayFinder · Visakhapatnam, Andhra Pradesh, India
          </div>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => handleNavigate('discover')}
              className="hover:text-cyan-300"
            >
              Discover Vizag
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('explore')}
              className="hover:text-cyan-300"
            >
              Verified Stays
            </button>
            <button
              type="button"
              onClick={() =>
                canAccessOwnerPortal(user) ? handleNavigate('owner') : handleOpenAuth('owner')
              }
              className="hover:text-cyan-300"
            >
              Owner Portal
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Floating Bottom Navigation */}
      <MobileBottomNav activeTab={activeTab} onNavigate={handleNavigate} />

      {/* Modals */}
      <BookingModal
        open={Boolean(bookingContext)}
        property={bookingContext?.property || null}
        room={bookingContext?.room || null}
        checkIn={bookingContext?.checkIn || ''}
        checkOut={bookingContext?.checkOut || ''}
        guests={bookingContext?.guests || 1}
        stayUnits={bookingContext?.stayUnits || 1}
        user={user}
        onClose={() => setBookingContext(null)}
        onRequireAuth={() => handleOpenAuth('customer')}
        onBookingCompleted={() => {
          loadUserPrivateData(user);
          loadPublicData();
          fetchExploreProperties(filters, sortBy, bookingModeFilter);
        }}
        onViewBookings={() => handleNavigate('bookings')}
      />

      <AuthModal
        open={authModalOpen}
        defaultRole={authDefaultRole}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(signedInUser) => {
          currentUserRef.current = signedInUser;
          setUser(signedInUser);
          showToast(`Signed in as ${signedInUser.name}`);
          loadPublicData();
          fetchExploreProperties(filters, sortBy, bookingModeFilter);
          if (authDefaultRole === 'owner' && canAccessOwnerPortal(signedInUser)) {
            setActiveTab('owner');
          }
        }}
      />

      <TourModal
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onExplore={() => handleNavigate('explore')}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 rounded-2xl sf-glass-glow px-4 py-3 text-xs font-semibold text-white max-w-sm shadow-2xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
