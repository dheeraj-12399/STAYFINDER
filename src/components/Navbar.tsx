import { useState, useRef, useEffect } from 'react';
import {
  Bell,
  ChevronDown,
  LogOut,
  Moon,
  Search,
  Sun,
  User as UserIcon,
  CalendarCheck,
  Heart,
  Building2,
  ShieldCheck,
} from 'lucide-react';
import { VIZAG_AREAS, type AppNotification, type UserProfile } from '../types/stayfinder';

export type ActiveTab =
  | 'home'
  | 'explore'
  | 'discover'
  | 'saved'
  | 'bookings'
  | 'profile'
  | 'owner'
  | 'admin'
  | 'property'
  | 'privacy'
  | 'terms'
  | 'not_found';

interface NavbarProps {
  activeTab: ActiveTab;
  user: UserProfile | null;
  notifications: AppNotification[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (tab: ActiveTab) => void;
  onSelectCategory: (cat: string) => void;
  onSelectArea: (area: string) => void;
  onOpenSearch: () => void;
  onOpenAuth: (defaultRole?: 'customer' | 'owner') => void;
  onOpenOnboarding?: () => void;
  onMarkNotificationsRead: () => void;
  onLogout: () => void;
}

export function StayFinderLogo() {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <div className="relative flex h-9 w-9 items-center justify-center">
        <svg viewBox="0 0 44 44" className="h-9 w-9 drop-shadow-[0_0_12px_rgba(0,217,255,0.65)]" fill="none">
          <defs>
            <linearGradient id="sfLogoPin" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00E1FF" />
              <stop offset="55%" stopColor="#087BFF" />
              <stop offset="100%" stopColor="#5865F2" />
            </linearGradient>
          </defs>
          <path
            d="M22 3C13.72 3 7 9.72 7 18c0 10.2 15 22.5 15 22.5S37 28.2 37 18C37 9.72 30.28 3 22 3Z"
            fill="url(#sfLogoPin)"
          />
          <path
            d="M15.5 19.6L22 14.2l6.5 5.4v6.9h-4.2v-4.2h-4.6v4.2h-4.2v-6.9Z"
            fill="#04132F"
          />
          <circle cx="22" cy="18.2" r="1.4" fill="#00E1FF" />
        </svg>
      </div>
      <div className="leading-tight">
        <div className="font-display text-[19px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          StayFinder
        </div>
        <div className="text-[10px] tracking-[0.06em] text-slate-500 dark:text-[#9BB5DB] whitespace-nowrap">
          Find · Stay · Belong
        </div>
      </div>
    </div>
  );
}

export function Navbar({
  activeTab,
  user,
  notifications,
  theme,
  onToggleTheme,
  onNavigate,
  onSelectCategory,
  onSelectArea,
  onOpenSearch,
  onOpenAuth,
  onOpenOnboarding,
  onMarkNotificationsRead,
  onLogout,
}: NavbarProps) {
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setDiscoverOpen(false);
        setAboutOpen(false);
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <header
      ref={navRef}
      className="sticky top-0 z-40 w-full px-3 sm:px-6 lg:px-10 pt-3 pb-2 transition-colors"
    >
      <div className="mx-auto max-w-[1380px] flex items-center justify-between gap-4">
        {/* Left: Brand Logo */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-xl p-1"
        >
          <StayFinderLogo />
        </button>

        {/* Center: Floating Glass Navigation Pill (Desktop) */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 rounded-full border border-cyan-400/25 bg-[#071A3E]/70 dark:bg-[#071A3E]/70 bg-white/85 backdrop-blur-xl px-2 py-1.5 shadow-[0_8px_30px_rgba(2,10,30,0.45)]"
        >
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-all ${
              activeTab === 'home'
                ? 'bg-gradient-to-r from-[#087BFF]/80 to-[#00B4FF]/60 text-white border border-cyan-300/60 shadow-[0_0_16px_rgba(0,217,255,0.45)]'
                : 'text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white'
            }`}
          >
            Home
          </button>

          {/* Discover Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDiscoverOpen((v) => !v);
                setAboutOpen(false);
              }}
              className={`flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors ${
                activeTab === 'discover'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white'
              }`}
            >
              <span>Discover</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>
            {discoverOpen && (
              <div className="absolute left-0 top-full mt-2 w-60 rounded-2xl sf-glass-glow p-2 z-50">
                <div className="px-3 py-1.5 text-[11px] font-medium text-cyan-300">
                  Visakhapatnam Neighborhoods
                </div>
                <div className="grid grid-cols-1 gap-0.5">
                  {VIZAG_AREAS.map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setDiscoverOpen(false);
                        onSelectArea(area);
                      }}
                      className="text-left px-3 py-2 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15 hover:text-cyan-300 transition-colors"
                    >
                      {area}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setDiscoverOpen(false);
                      onNavigate('discover');
                    }}
                    className="mt-1 border-t border-white/10 px-3 py-2 text-left text-xs font-semibold text-cyan-300 hover:bg-cyan-400/10 rounded-b-xl"
                  >
                    Explore All Vizag Areas →
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectCategory('PGs & Hostels')}
            className="px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white transition-colors"
          >
            PGs &amp; Hostels
          </button>

          <button
            type="button"
            onClick={() => onSelectCategory('Rooms')}
            className="px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white transition-colors"
          >
            Rooms
          </button>

          <button
            type="button"
            onClick={() => onSelectCategory('Apartments')}
            className="px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white transition-colors"
          >
            Apartments
          </button>

          <button
            type="button"
            onClick={() => onSelectCategory('Short Stays')}
            className="px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white transition-colors"
          >
            Short Stays
          </button>

          {/* About Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAboutOpen((v) => !v);
                setDiscoverOpen(false);
              }}
              className="flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap text-slate-700 dark:text-[#D5E3FA] hover:text-cyan-500 dark:hover:text-white transition-colors"
            >
              <span>About</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>
            {aboutOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl sf-glass-glow p-2 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setAboutOpen(false);
                    onNavigate('discover');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  Discover Visakhapatnam
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAboutOpen(false);
                    onNavigate('explore');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  Verified Stays Standard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAboutOpen(false);
                    onNavigate('terms');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  Terms &amp; Booking Policies
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAboutOpen(false);
                    onNavigate('privacy');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  Privacy Policy
                </button>
                {onOpenOnboarding && (
                  <button
                    type="button"
                    onClick={() => {
                      setAboutOpen(false);
                      onOpenOnboarding();
                    }}
                    className="mt-1 border-t border-white/10 w-full text-left px-3 py-2 rounded-b-xl text-xs font-semibold text-cyan-300 hover:bg-cyan-400/15"
                  >
                    StayFinder Quick Guide
                  </button>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Right: Utility Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            aria-label="Open search"
            onClick={onOpenSearch}
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-cyan-400/30 bg-[#081C44]/75 text-cyan-200 hover:border-cyan-300 hover:text-white transition-colors"
          >
            <Search className="h-4 w-4" />
          </button>

          {user && (
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setUserMenuOpen(false);
                  if (unreadCount > 0) onMarkNotificationsRead();
                }}
                className="relative flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-cyan-400/30 bg-[#081C44]/75 text-cyan-200 hover:border-cyan-300 hover:text-white transition-colors"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#00D9FF] px-1 text-[10px] font-bold text-[#020D24]">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 max-h-96 overflow-y-auto rounded-2xl sf-glass-glow p-3 z-50">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Notifications</span>
                    <span className="text-[11px] text-cyan-300">{notifications.length} updates</span>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No notifications yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className="rounded-xl border border-white/10 bg-white/5 p-2.5 text-left"
                        >
                          <div className="text-xs font-semibold text-cyan-200">{n.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-300 leading-relaxed">
                            {n.body}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Login / Profile Pill */}
          <div className="relative">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-[#081C44]/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white hover:border-cyan-300 transition-colors whitespace-nowrap"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#087BFF] to-[#00D9FF] text-[10px] font-bold text-white">
                  {user.avatarInitials}
                </span>
                <span className="hidden sm:inline max-w-[100px] truncate">{user.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-cyan-300" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('customer')}
                className="rounded-full border border-cyan-400/35 bg-[#071A3E]/80 px-3 sm:px-4 py-1.5 text-xs sm:text-[13px] font-medium text-white hover:border-cyan-300 transition-colors whitespace-nowrap"
              >
                Login
              </button>
            )}

            {userMenuOpen && user && (
              <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl sf-glass-glow p-2 z-50">
                <div className="border-b border-white/10 px-3 py-2 mb-1">
                  <div className="text-xs font-semibold text-white truncate">{user.name}</div>
                  <div className="text-[11px] text-cyan-300 truncate">
                    {user.isAdmin
                      ? 'Platform Admin'
                      : user.role === 'owner'
                        ? 'Property Owner'
                        : 'Guest Account'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onNavigate('bookings');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  <CalendarCheck className="h-3.5 w-3.5 text-cyan-300" />
                  <span>My Bookings</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onNavigate('saved');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  <Heart className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Saved Stays</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onNavigate('profile');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white/90 hover:bg-cyan-400/15"
                >
                  <UserIcon className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Account &amp; Messages</span>
                </button>
                {user.role === 'owner' && user.accountStatus !== 'suspended' && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigate('owner');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-cyan-300 hover:bg-cyan-400/15"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span>Owner Dashboard</span>
                  </button>
                )}
                {user.isAdmin && user.accountStatus !== 'suspended' && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigate('admin');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-amber-200 hover:bg-amber-400/15"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
                    <span>Admin Dashboard</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onLogout();
                  }}
                  className="mt-1 flex w-full items-center gap-2.5 rounded-xl border-t border-white/10 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/15"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>

          {user?.isAdmin && user.accountStatus !== 'suspended' && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-400/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Admin</span>
            </button>
          )}

          {/* Owner Portal Gradient Pill */}
          <button
            type="button"
            onClick={() => {
              if (user && user.role === 'owner' && user.accountStatus !== 'suspended') {
                onNavigate('owner');
              } else {
                onOpenAuth('owner');
              }
            }}
            className="rounded-full sf-cta-gradient px-3 sm:px-4 py-1.5 text-xs sm:text-[13px] font-semibold text-white whitespace-nowrap transition-all"
          >
            Owner Portal
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            aria-label="Toggle color theme"
            onClick={onToggleTheme}
            className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-cyan-400/30 bg-[#081C44]/75 text-cyan-200 hover:border-cyan-300 hover:text-white transition-colors"
          >
            {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
