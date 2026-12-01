import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowRight,
  Building2,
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
  type PaginationMeta,
  type PlatformStats,
  type Property,
  type RoomInventory,
  type SavedSearch,
  type UserProfile,
  type UserRole,
  type VizagArea,
} from './types/stayfinder';
import {
  ApiError,
  apiRequest,
  isInteractiveAuthInFlight,
  setAuthToken,
  setUnauthorizedHandler,
} from './lib/api';
import { auth } from './lib/firebase';
import { initGlobalErrorMonitoring } from './lib/monitoring';
import { trackAnalyticsEvent } from './lib/analytics';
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
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { TourModal } from './components/TourModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { VizagWeatherWidget } from './components/VizagWeatherWidget';
import { EmptyState } from './components/ui/EmptyState';
import { NotFoundView } from './components/StatusPages';
import { LegalPagesView } from './components/LegalPagesView';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { OnboardingModal } from './components/OnboardingModal';
import { fetchPublicPlatformConfig, type PublicPlatformConfig } from './lib/adminApi';

const DEFAULT_FILTERS: SearchFilters = {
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
};

interface ParsedRoute {
  tab: ActiveTab;
  propertyId: string | null;
}

function parseLocationToRoute(pathname: string, hash: string): ParsedRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath === '/admin' || hash === '#admin') {
    return { tab: 'admin', propertyId: null };
  }
  if (cleanPath === '/') return { tab: 'home', propertyId: null };
  if (cleanPath === '/explore') return { tab: 'explore', propertyId: null };
  if (cleanPath === '/discover') return { tab: 'discover', propertyId: null };
  if (cleanPath === '/saved') return { tab: 'saved', propertyId: null };
  if (cleanPath === '/bookings') return { tab: 'bookings', propertyId: null };
  if (cleanPath === '/profile') return { tab: 'profile', propertyId: null };
  if (cleanPath === '/owner') return { tab: 'owner', propertyId: null };
  if (cleanPath === '/privacy') return { tab: 'privacy', propertyId: null };
  if (cleanPath === '/terms') return { tab: 'terms', propertyId: null };
  const propMatch = cleanPath.match(/^\/property\/([^/]+)$/);
  if (propMatch && propMatch[1]) {
    return { tab: 'property', propertyId: decodeURIComponent(propMatch[1]) };
  }
  return { tab: 'not_found', propertyId: null };
}

function routeToPath(tab: ActiveTab, propertyId?: string | null): string {
  switch (tab) {
    case 'home':
      return '/';
    case 'explore':
      return '/explore';
    case 'discover':
      return '/discover';
    case 'saved':
      return '/saved';
    case 'bookings':
      return '/bookings';
    case 'profile':
      return '/profile';
    case 'owner':
      return '/owner';
    case 'admin':
      return '/admin';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    case 'property':
      return propertyId ? `/property/${encodeURIComponent(propertyId)}` : '/explore';
    case 'not_found':
    default:
      return '/not-found';
  }
}

function parseAuthActionFromSearch(search: string): {
  mode: 'resetPassword' | 'verifyEmail';
  oobCode: string;
} | null {
  try {
    const params = new URLSearchParams(search);
    const mode = params.get('mode');
    const oobCode = params.get('oobCode');
    if ((mode === 'resetPassword' || mode === 'verifyEmail') && oobCode) {
      return { mode, oobCode };
    }
  } catch {
    // ignore malformed query strings
  }
  return null;
}

export default function App() {
  const initialRoute =
    typeof window !== 'undefined'
      ? parseLocationToRoute(window.location.pathname, window.location.hash)
      : { tab: 'home' as ActiveTab, propertyId: null };
  const initialAuthAction =
    typeof window !== 'undefined' ? parseAuthActionFromSearch(window.location.search) : null;

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
  const [deepLinkPropertyId, setDeepLinkPropertyId] = useState<string | null>(
    initialRoute.propertyId
  );
  const [deepLinkLoading, setDeepLinkLoading] = useState(false);
  const [deepLinkNotFound, setDeepLinkNotFound] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Auth & User State
  const [user, setUser] = useState<UserProfile | null>(null);
  const currentUserRef = useRef<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(() => Boolean(initialAuthAction));
  const [authDefaultRole, setAuthDefaultRole] = useState<UserRole>('customer');
  const [authActionMode, setAuthActionMode] = useState<'resetPassword' | 'verifyEmail' | null>(
    initialAuthAction?.mode || null
  );
  const [authActionCode, setAuthActionCode] = useState<string | null>(
    initialAuthAction?.oobCode || null
  );
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  useEffect(() => {
    currentUserRef.current = user;
  }, [user]);

  // Data State (Supabase PostgreSQL via /api/*)
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicPlatformConfig | null>(null);
  const [supabaseCategories, setSupabaseCategories] = useState<string[]>([]);
  const [supabaseNeighborhoods, setSupabaseNeighborhoods] = useState<string[]>([]);
  const [featuredProperties, setFeaturedProperties] = useState<Property[]>([]);
  const [publicLoading, setPublicLoading] = useState(true);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [exploreProperties, setExploreProperties] = useState<Property[]>([]);
  const [explorePagination, setExplorePagination] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [explorePage, setExplorePage] = useState(1);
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
    quantity: number;
    quote: {
      baseAmount: number;
      serviceFee: number;
      gstAmount: number;
      depositAmount: number;
      totalAmount: number;
      durationUnits: number;
    } | null;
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

  // Global client error monitoring + 401 session-expiry cleanup
  useEffect(() => {
    const cleanupMonitoring = initGlobalErrorMonitoring();
    setUnauthorizedHandler(() => {
      if (currentUserRef.current) {
        currentUserRef.current = null;
        void signOut(auth).catch(() => {});
        void fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'StayFinder' },
        }).catch(() => {});
        setAuthToken(null);
        setUser(null);
        setOnboardingOpen(false);
        setBookingContext(null);
        showToast('Your session expired. Please sign in again.');
      }
    });
    return () => {
      cleanupMonitoring();
      setUnauthorizedHandler(null);
    };
  }, [showToast]);

  // Sync browser back/forward and hash transitions across all routes
  useEffect(() => {
    const syncRouteFromLocation = () => {
      const parsed = parseLocationToRoute(window.location.pathname, window.location.hash);
      setActiveTab(parsed.tab);
      setDeepLinkPropertyId(parsed.propertyId);
      if (parsed.tab !== 'property') {
        setDeepLinkNotFound(false);
      }
    };
    window.addEventListener('hashchange', syncRouteFromLocation);
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromLocation);
      window.removeEventListener('popstate', syncRouteFromLocation);
    };
  }, []);

  // Track consent-gated page views
  useEffect(() => {
    trackAnalyticsEvent({
      eventName: 'page_view',
      metadata: { tab: activeTab },
    });
  }, [activeTab]);

  // Load initial stats, categories, neighborhoods, and featured properties from Supabase
  const loadPublicData = useCallback(async () => {
    setPublicLoading(true);
    setPublicError(null);
    try {
      const [statsRes, propsRes, catsRes, hoodsRes, cfgRes] = await Promise.all([
        apiRequest<PlatformStats>('/api/stats'),
        apiRequest<{ properties: Property[] }>('/api/properties?sort=rating&limit=6'),
        apiRequest<{ categories: Array<{ name: string }> }>('/api/categories').catch(() => ({
          categories: [],
        })),
        apiRequest<{ neighborhoods: Array<{ name: string }> }>('/api/neighborhoods').catch(() => ({
          neighborhoods: [],
        })),
        fetchPublicPlatformConfig().catch(() => null),
      ]);
      setStats(statsRes);
      setFeaturedProperties(propsRes.properties);
      setSupabaseCategories(catsRes.categories.map((c) => c.name));
      setSupabaseNeighborhoods(hoodsRes.neighborhoods.map((n) => n.name));
      if (cfgRes) {
        setPublicConfig(cfgRes);
      }
    } catch (err) {
      setPublicError(
        err instanceof Error
          ? err.message
          : 'Unable to reach StayFinder Supabase marketplace.'
      );
    } finally {
      setPublicLoading(false);
    }
  }, []);

  const loadUserPrivateData = useCallback(async (signedInUser: UserProfile | null) => {
    if (!signedInUser) {
      setFavoriteIds([]);
      setFavoriteProperties([]);
      setSavedSearches([]);
      setBookings([]);
      setNotifications([]);
      setMessages([]);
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
      console.error('Error loading user data from Supabase:', err);
    }
  }, []);

  // Firebase Auth listener + Supabase user session hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAuthToken(null);
        setUser(null);
        return;
      }
      if (isInteractiveAuthInFlight() || currentUserRef.current?.firebaseUid === fbUser.uid) {
        return;
      }

      try {
        const idToken = await fbUser.getIdToken();
        setAuthToken(idToken);
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({}),
        });
        setUser(res.user);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          currentUserRef.current = null;
          void signOut(auth).catch(() => {});
          void fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-Requested-With': 'StayFinder' },
          }).catch(() => {});
          setAuthToken(null);
          setUser(null);
          showToast(err.message);
          return;
        }
        console.error('Firebase auth hydration error:', err);
      }
    });

    return () => unsubscribe();
  }, [showToast]);

  useEffect(() => {
    void loadPublicData();
  }, [loadPublicData]);

  useEffect(() => {
    void loadUserPrivateData(user);
  }, [user, loadUserPrivateData]);

  // Query Supabase /api/properties whenever Explore filters, sort, mode, or page change
  const fetchExploreProperties = useCallback(
    async (f: SearchFilters, sort: string, mode: string, pageNum: number) => {
      setExploreLoading(true);
      setExploreError(null);
      try {
        const params = new URLSearchParams();
        if (f.area && f.area !== 'Visakhapatnam') params.set('neighborhood', f.area);
        if (f.category && f.category !== 'All Types') params.set('category', f.category);
        if (f.query.trim()) params.set('q', f.query.trim());
        if (f.checkIn && f.checkOut) {
          params.set('checkIn', f.checkIn);
          params.set('checkOut', f.checkOut);
        }
        if (f.guests > 1) params.set('guests', String(f.guests));
        if (f.quantity && f.quantity > 1) params.set('quantity', String(f.quantity));
        if (f.minPrice && f.minPrice > 0) params.set('minPrice', String(f.minPrice));
        if (f.maxBudget < 40000) params.set('maxPrice', String(f.maxBudget));
        if (f.minRating && f.minRating > 0) params.set('minRating', String(f.minRating));
        if (f.amenities && f.amenities.length > 0) {
          params.set('amenities', f.amenities.join(','));
        }
        if (mode !== 'all') params.set('bookingMode', mode);
        if (sort !== 'recommended') params.set('sort', sort);
        params.set('page', String(pageNum));
        params.set('limit', '12');

        const res = await apiRequest<{
          properties: Property[];
          pagination?: PaginationMeta;
        }>(`/api/properties?${params.toString()}`);
        setExploreProperties(res.properties);
        if (res.pagination) {
          setExplorePagination(res.pagination);
        }
      } catch (err) {
        setExploreError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch Visakhapatnam stays from Supabase.'
        );
      } finally {
        setExploreLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage);
  }, [filters, sortBy, bookingModeFilter, explorePage, fetchExploreProperties]);

  // Deep-linked /property/:id loader
  useEffect(() => {
    if (activeTab !== 'property' || !deepLinkPropertyId) return;
    if (selectedProperty?.id === deepLinkPropertyId) {
      setDeepLinkNotFound(false);
      return;
    }

    let cancelled = false;
    setDeepLinkLoading(true);
    setDeepLinkNotFound(false);
    apiRequest<{ property: Property }>(`/api/properties/${encodeURIComponent(deepLinkPropertyId)}`)
      .then((res) => {
        if (!cancelled) {
          setSelectedProperty(res.property);
          setDeepLinkNotFound(false);
          trackAnalyticsEvent({
            eventName: 'property_view',
            area: res.property.area,
            category: res.property.category,
            propertyId: res.property.id,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedProperty(null);
          setDeepLinkNotFound(true);
        }
      })
      .finally(() => {
        if (!cancelled) setDeepLinkLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, deepLinkPropertyId, selectedProperty?.id]);

  // Auto-open role-adapted onboarding once for new users who have not completed it
  useEffect(() => {
    if (!user || user.role === 'admin' || user.onboardingCompletedAt) return;
    if (authActionMode) return;
    try {
      const skipped = window.localStorage.getItem(`stayfinder_onboarding_skip_${user.id}`);
      if (!skipped) {
        setOnboardingOpen(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [user, authActionMode]);

  // Handlers
  const handleNavigate = useCallback((tab: ActiveTab, propertyId?: string | null) => {
    setActiveTab(tab);
    if (tab === 'property') {
      setDeepLinkPropertyId(propertyId || null);
      setDeepLinkNotFound(false);
    } else {
      setDeepLinkPropertyId(null);
      setDeepLinkNotFound(false);
    }
    const nextPath = routeToPath(tab, propertyId);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenAuth = (role: UserRole = 'customer') => {
    setAuthDefaultRole(role);
    setAuthModalOpen(true);
  };

  const handleCompleteOnboarding = useCallback(async () => {
    setOnboardingOpen(false);
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    try {
      window.localStorage.setItem(`stayfinder_onboarding_skip_${activeUser.id}`, '1');
    } catch {
      // ignore storage quota errors
    }
    trackAnalyticsEvent({
      eventName: 'onboarding_completed',
      metadata: { role: activeUser.role },
    });
    if (!activeUser.onboardingCompletedAt) {
      try {
        const res = await apiRequest<{ onboardingCompletedAt: string }>(
          '/api/account/onboarding-complete',
          { method: 'POST' }
        );
        setUser((prev) =>
          prev && prev.id === activeUser.id
            ? { ...prev, onboardingCompletedAt: res.onboardingCompletedAt }
            : prev
        );
      } catch {
        // non-blocking persistence fallback
      }
    }
  }, []);

  const canAccessOwnerPortal = useCallback(
    (u: UserProfile | null) =>
      Boolean(
        u &&
          u.role === 'owner' &&
          u.accountStatus !== 'suspended' &&
          u.accountStatus !== 'deleted'
      ),
    []
  );

  const handleToggleFavorite = async (propertyId: string) => {
    if (!user) {
      handleOpenAuth('customer');
      return;
    }
    try {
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
    trackAnalyticsEvent({
      eventName: 'property_view',
      area: prop.area,
      category: prop.category,
      propertyId: prop.id,
    });
    handleNavigate('property', prop.id);
  };

  const handleSelectCategory = (cat: string) => {
    setFilters({ ...filters, category: cat });
    setExplorePage(1);
    trackAnalyticsEvent({
      eventName: 'search',
      area: filters.area,
      category: cat,
    });
    handleNavigate('explore');
  };

  const handleSelectArea = (area: string) => {
    setFilters({ ...filters, area });
    setExplorePage(1);
    trackAnalyticsEvent({
      eventName: 'search',
      area,
      category: filters.category,
    });
    handleNavigate('explore');
  };

  const handleSaveSearch = async () => {
    if (!user) {
      handleOpenAuth('customer');
      return;
    }
    try {
      await apiRequest('/api/saved-searches', {
        method: 'POST',
        body: JSON.stringify({
          searchName: `${filters.area} · ${filters.category}`,
          area: filters.area,
          category: filters.category,
          maxBudget: filters.maxBudget,
          minPrice: filters.minPrice,
          minRating: filters.minRating,
          guests: filters.guests,
          quantity: filters.quantity,
          checkIn: filters.checkIn,
          checkOut: filters.checkOut,
          query: filters.query,
          amenities: filters.amenities,
          bookingMode: bookingModeFilter,
          sort: sortBy,
        }),
      });
      showToast('Search alert saved to your Saved tab.');
      await loadUserPrivateData(user);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save search.');
    }
  };

  const handleLogout = async () => {
    currentUserRef.current = null;
    await signOut(auth).catch(() => {});
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setFavoriteIds([]);
    setFavoriteProperties([]);
    setSavedSearches([]);
    setBookings([]);
    setNotifications([]);
    setMessages([]);
    setOnboardingOpen(false);
    setBookingContext(null);
    if (activeTab === 'owner' || activeTab === 'admin') {
      handleNavigate('home');
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', '/');
      }
    }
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
        onOpenOnboarding={() => setOnboardingOpen(true)}
        onMarkNotificationsRead={async () => {
          await apiRequest('/api/notifications/read', { method: 'POST' });
          await loadUserPrivateData(user);
        }}
        onLogout={handleLogout}
      />

      {/* MAIN CONTENT SWITCHER */}
      <main className="relative z-10">
        {publicConfig?.maintenanceMode?.enabled && (
          <div className="mx-auto max-w-[1340px] px-4 sm:px-6 lg:px-8 pt-2">
            <div className="rounded-2xl border border-amber-400/45 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100">
              <strong className="font-semibold">Notice:</strong>{' '}
              {publicConfig.maintenanceMode.message ||
                'Scheduled StayFinder platform maintenance is active.'}
            </div>
          </div>
        )}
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
                    setExplorePage(1);
                    trackAnalyticsEvent({
                      eventName: 'search',
                      area: next.area,
                      category: next.category,
                    });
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

              {publicLoading ? (
                <div className="sf-glass rounded-3xl p-10 text-center text-sm text-[#B9C9E5]">
                  Loading verified Visakhapatnam stays from Supabase...
                </div>
              ) : publicError ? (
                <div className="sf-glass rounded-3xl p-10 text-center space-y-3">
                  <p className="text-sm text-rose-300">{publicError}</p>
                  <button
                    type="button"
                    onClick={() => void loadPublicData()}
                    className="sf-cta-gradient rounded-full px-5 py-2 text-xs font-semibold text-white"
                  >
                    Retry Supabase Connection
                  </button>
                </div>
              ) : featuredProperties.length === 0 ? (
                <EmptyState
                  icon={<Building2 className="h-6 w-6" />}
                  title="No verified published stays available yet"
                  description="Verified property listings published in Supabase will appear here automatically."
                  actionLabel="Explore All Stays"
                  onAction={() => handleNavigate('explore')}
                />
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
            categories={supabaseCategories}
            neighborhoods={supabaseNeighborhoods}
            pagination={explorePagination}
            onChangePage={setExplorePage}
            onChangeFilters={(next) => {
              setFilters(next);
              setExplorePage(1);
            }}
            onChangeSort={(s) => {
              setSortBy(s);
              setExplorePage(1);
            }}
            onChangeBookingMode={(m) => {
              setBookingModeFilter(m);
              setExplorePage(1);
            }}
            onToggleFavorite={handleToggleFavorite}
            onOpenDetails={handleOpenProperty}
            onShare={handleShareProperty}
            onSaveSearch={handleSaveSearch}
            onRetry={() =>
              void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage)
            }
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverVizagView
            stats={stats}
            onSelectArea={(area: VizagArea) => handleSelectArea(area)}
          />
        )}

        {activeTab === 'property' && deepLinkLoading && !selectedProperty && (
          <div className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 pt-6 pb-24">
            <div className="sf-glass rounded-3xl h-[380px] animate-pulse bg-white/5" />
          </div>
        )}

        {activeTab === 'property' && deepLinkNotFound && !selectedProperty && (
          <NotFoundView
            title="Stay Listing Not Found"
            description="This Visakhapatnam property may have been unpublished or removed, or the listing link is invalid."
            onGoHome={() => handleNavigate('home')}
            onExplore={() => handleNavigate('explore')}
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
            initialQuantity={filters.quantity || 1}
            onBack={() => handleNavigate('explore')}
            onToggleFavorite={handleToggleFavorite}
            onShare={handleShareProperty}
            onStartBooking={(
              property,
              room,
              checkIn,
              checkOut,
              guests,
              stayUnits,
              quantity,
              quote
            ) => {
              trackAnalyticsEvent({
                eventName: 'booking_start',
                area: property.area,
                category: property.category,
                propertyId: property.id,
                metadata: {
                  bookingMode: property.bookingMode,
                  quantity,
                },
              });
              setBookingContext({
                property,
                room,
                checkIn,
                checkOut,
                guests,
                stayUnits,
                quantity,
                quote,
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
              const saved = (srch.filters || {}) as Record<string, unknown>;
              setFilters({
                ...DEFAULT_FILTERS,
                area: srch.area,
                category: srch.category,
                maxBudget: srch.maxBudget,
                guests: srch.guests,
                quantity: Number(saved.quantity) || 1,
                minPrice: Number(saved.minPrice) || 0,
                minRating: Number(saved.minRating) || 0,
                checkIn: typeof saved.checkIn === 'string' ? saved.checkIn : '',
                checkOut: typeof saved.checkOut === 'string' ? saved.checkOut : '',
                query: typeof saved.query === 'string' ? saved.query : '',
                amenities: Array.isArray(saved.amenities)
                  ? (saved.amenities as string[])
                  : [],
              });
              if (typeof saved.bookingMode === 'string') {
                setBookingModeFilter(saved.bookingMode);
              }
              if (typeof saved.sort === 'string') {
                setSortBy(saved.sort);
              }
              setExplorePage(1);
              handleNavigate('explore');
            }}
            onRenameSavedSearch={async (id, nextName) => {
              await apiRequest(`/api/saved-searches/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({ searchName: nextName }),
              });
              showToast('Saved search renamed.');
              await loadUserPrivateData(user);
            }}
            onDeleteSavedSearch={async (id) => {
              await apiRequest(`/api/saved-searches/${id}`, { method: 'DELETE' });
              await loadUserPrivateData(user);
            }}
            onPayBooking={async (bookingId) => {
              const idempKey =
                typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                  ? crypto.randomUUID()
                  : `pay-${bookingId}-${Date.now()}`;
              await apiRequest(`/api/bookings/${bookingId}/pay`, {
                method: 'POST',
                headers: { 'Idempotency-Key': idempKey },
                body: JSON.stringify({ paymentMethod: 'UPI Instant' }),
              });
              showToast('Payment verified and booking confirmed.');
              await Promise.all([loadUserPrivateData(user), loadPublicData()]);
            }}
            onCancelBooking={async (bookingId) => {
              await apiRequest(`/api/bookings/${bookingId}/cancel`, { method: 'POST' });
              showToast('Booking cancelled and inventory released.');
              await Promise.all([loadUserPrivateData(user), loadPublicData()]);
            }}
            onSendMessage={async (propertyId, bookingId, text) => {
              await apiRequest('/api/messages', {
                method: 'POST',
                body: JSON.stringify({ propertyId, bookingId, text }),
              });
              await loadUserPrivateData(user);
            }}
            onMarkSingleNotificationRead={async (notifId) => {
              await apiRequest(`/api/notifications/${notifId}/read`, { method: 'POST' });
              await loadUserPrivateData(user);
            }}
            onMarkAllNotificationsRead={async () => {
              await apiRequest('/api/notifications/read', { method: 'POST' });
              await loadUserPrivateData(user);
            }}
            onUpdateProfile={async (name, phone) => {
              const res = await apiRequest<{ user: UserProfile }>('/api/account', {
                method: 'PATCH',
                body: JSON.stringify({ name, phone }),
              });
              setUser(res.user);
              showToast('Account profile updated in Supabase.');
            }}
            onExploreStays={() => handleNavigate('explore')}
            onUserUpdated={(updated) => {
              currentUserRef.current = updated;
              setUser(updated);
            }}
            onAccountDeleted={() => {
              currentUserRef.current = null;
              setUser(null);
              handleNavigate('home');
            }}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onOpenPrivacy={() => handleNavigate('privacy')}
            onOpenTerms={() => handleNavigate('terms')}
            onNotifyToast={showToast}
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
            categories={supabaseCategories}
            neighborhoods={supabaseNeighborhoods}
            onOpenAuth={handleOpenAuth}
            onPropertyPublished={() => {
              void loadPublicData();
              void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage);
            }}
            onUserUpdated={(updated) => {
              currentUserRef.current = updated;
              setUser(updated);
            }}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onNotifyToast={showToast}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboard
            user={user}
            categories={supabaseCategories}
            neighborhoods={supabaseNeighborhoods}
            onOpenAuth={handleOpenAuth}
            onUserUpdated={(updated) => {
              currentUserRef.current = updated;
              setUser(updated);
            }}
            onDataChanged={() => {
              void loadPublicData();
              void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage);
            }}
            onNotifyToast={showToast}
          />
        )}

        {(activeTab === 'privacy' || activeTab === 'terms') && (
          <LegalPagesView
            mode={activeTab}
            publicConfig={publicConfig}
            onBack={() => handleNavigate('home')}
            onNavigateOther={(target) => handleNavigate(target)}
            onOpenAccount={() => handleNavigate('profile')}
          />
        )}

        {activeTab === 'not_found' && (
          <NotFoundView
            onGoHome={() => handleNavigate('home')}
            onExplore={() => handleNavigate('explore')}
          />
        )}
      </main>

      {/* Footer (Mobile + Desktop) */}
      <footer className="border-t border-white/10 bg-[#020D24]/80 pt-6 pb-24 md:py-6 px-4 sm:px-8 relative z-10">
        <div className="mx-auto max-w-[1340px] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#9BB5DB]">
          <div>
            © {new Date().getFullYear()} StayFinder · Visakhapatnam, Andhra Pradesh, India
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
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
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="hover:text-cyan-300"
            >
              Quick Guide
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('privacy')}
              className="hover:text-cyan-300"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('terms')}
              className="hover:text-cyan-300"
            >
              Terms &amp; Conditions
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
        quantity={bookingContext?.quantity || 1}
        quote={bookingContext?.quote || null}
        user={user}
        onClose={() => setBookingContext(null)}
        onRequireAuth={() => handleOpenAuth('customer')}
        onBookingCompleted={() => {
          void loadUserPrivateData(user);
          void loadPublicData();
          void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage);
        }}
        onViewBookings={() => handleNavigate('bookings')}
      />

      <AuthModal
        open={authModalOpen}
        defaultRole={authDefaultRole}
        actionMode={authActionMode}
        actionCode={authActionCode}
        onClearAction={() => {
          setAuthActionMode(null);
          setAuthActionCode(null);
          if (typeof window !== 'undefined' && window.location.search) {
            window.history.replaceState(null, '', window.location.pathname + window.location.hash);
          }
        }}
        onOpenPrivacy={() => {
          setAuthModalOpen(false);
          handleNavigate('privacy');
        }}
        onOpenTerms={() => {
          setAuthModalOpen(false);
          handleNavigate('terms');
        }}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(signedInUser) => {
          currentUserRef.current = signedInUser;
          setUser(signedInUser);
          showToast(`Signed in as ${signedInUser.name}`);
          void loadPublicData();
          void fetchExploreProperties(filters, sortBy, bookingModeFilter, explorePage);
          if (authDefaultRole === 'owner' && canAccessOwnerPortal(signedInUser)) {
            handleNavigate('owner');
          }
        }}
      />

      <TourModal
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onExplore={() => handleNavigate('explore')}
      />

      <OnboardingModal
        open={onboardingOpen}
        role={user?.role === 'owner' ? 'owner' : 'customer'}
        userName={user?.name}
        onComplete={() => void handleCompleteOnboarding()}
        onClose={() => setOnboardingOpen(false)}
        onActionNavigate={(target) => {
          if (target === 'owner' && !canAccessOwnerPortal(user)) {
            handleOpenAuth('owner');
            return;
          }
          handleNavigate(target);
        }}
      />

      <CookieConsentBanner onOpenPrivacy={() => handleNavigate('privacy')} />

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
