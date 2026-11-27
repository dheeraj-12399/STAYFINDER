import { CalendarCheck, Compass, Heart, Home, User } from 'lucide-react';
import type { ActiveTab } from './Navbar';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onNavigate: (tab: ActiveTab) => void;
}

const ITEMS: { id: ActiveTab; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'saved', label: 'Saved', icon: Heart },
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck },
  { id: 'profile', label: 'Profile', icon: User },
];

export function MobileBottomNav({ activeTab, onNavigate }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-cyan-400/25 bg-[#04132F]/90 backdrop-blur-xl px-2 flex items-center justify-around shadow-[0_-10px_30px_rgba(2,10,30,0.7)]"
    >
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          activeTab === item.id ||
          (item.id === 'explore' && (activeTab === 'discover' || activeTab === 'property'));

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            className="relative flex min-h-[44px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 transition-colors"
          >
            <Icon
              className={`h-5 w-5 transition-colors ${
                active ? 'text-[#00D9FF]' : 'text-[#9CB6DC]'
              }`}
            />
            <span
              className={`text-[10px] font-medium ${
                active ? 'text-white font-semibold' : 'text-[#9CB6DC]'
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
