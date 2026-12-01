import { Compass, Home, Lock, Search, ShieldAlert } from 'lucide-react';

interface StatusPageProps {
  onGoHome: () => void;
  onExplore: () => void;
  onSignIn?: () => void;
  title?: string;
  description?: string;
}

export function NotFoundView({
  onGoHome,
  onExplore,
  title = 'Page or Stay Not Found',
  description = 'The Visakhapatnam listing or page you requested could not be found. It may have been moved, unpublished, or the URL may be incorrect.',
}: StatusPageProps) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 pb-28 md:pb-16">
      <div className="sf-glass-glow rounded-3xl p-8 sm:p-10 text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-cyan-400/45 bg-cyan-500/15 text-[#00D9FF]">
          <Compass className="h-8 w-8" />
        </div>
        <div className="inline-block rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs font-bold text-cyan-200">
          404 · Route Not Found
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">{title}</h1>
        <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">{description}</p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onExplore}
            className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-semibold text-white"
          >
            <Search className="h-4 w-4" />
            <span>Explore Visakhapatnam Stays</span>
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-5 py-3 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/40 hover:text-white"
          >
            <Home className="h-4 w-4 text-cyan-300" />
            <span>Return Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function UnauthorizedView({ onGoHome, onSignIn }: StatusPageProps) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 pb-28 md:pb-16">
      <div className="sf-glass-glow rounded-3xl p-8 sm:p-10 text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-amber-400/45 bg-amber-500/15 text-amber-300">
          <Lock className="h-8 w-8" />
        </div>
        <div className="inline-block rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-bold text-amber-200">
          401 · Sign In Required
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Your session has expired</h1>
        <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
          Sign in again to continue managing your Visakhapatnam stays, bookings, and messages securely.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="sf-cta-gradient rounded-full px-6 py-3 text-xs font-semibold text-white"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={onGoHome}
            className="rounded-full border border-white/15 bg-white/5 px-5 py-3 text-xs font-semibold text-[#D5E6FF]"
          >
            Return Home
          </button>
        </div>
      </div>
    </div>
  );
}

export function ForbiddenView({ onGoHome, onExplore }: StatusPageProps) {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 pb-28 md:pb-16">
      <div className="sf-glass-glow rounded-3xl p-8 sm:p-10 text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-rose-400/45 bg-rose-500/15 text-rose-300">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <div className="inline-block rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1 font-mono text-xs font-bold text-rose-200">
          403 · Access Restricted
        </div>
        <h1 className="font-display text-2xl font-bold text-white">
          Permission required for this area
        </h1>
        <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
          Your current account does not have authorization for this StayFinder workspace.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onExplore}
            className="sf-cta-gradient rounded-full px-6 py-3 text-xs font-semibold text-white"
          >
            Explore Stays
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="rounded-full border border-white/15 bg-white/5 px-5 py-3 text-xs font-semibold text-[#D5E6FF]"
          >
            Return Home
          </button>
        </div>
      </div>
    </div>
  );
}
