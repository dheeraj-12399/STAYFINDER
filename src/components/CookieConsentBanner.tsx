import { useState } from 'react';
import { Cookie, ShieldCheck } from 'lucide-react';
import { readCookieConsent, saveCookieConsent } from '../lib/analytics';

interface CookieConsentBannerProps {
  onOpenPrivacy: () => void;
}

export function CookieConsentBanner({ onOpenPrivacy }: CookieConsentBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => readCookieConsent() !== null);

  if (dismissed) return null;

  const choose = (allowAnalytics: boolean) => {
    saveCookieConsent(allowAnalytics);
    setDismissed(true);
  };

  return (
    <div
      role="region"
      aria-label="Cookie and analytics preferences"
      className="fixed bottom-16 md:bottom-5 left-3 right-3 sm:left-6 sm:right-auto sm:max-w-md z-40 rounded-2xl sf-glass-glow p-4 shadow-2xl border border-cyan-400/35"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-300">
          <Cookie className="h-4 w-4" />
        </div>
        <div className="space-y-2 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />
            <span>Privacy &amp; Cookie Preferences</span>
          </div>
          <p className="text-[11px] text-[#C4D6F2] leading-relaxed">
            StayFinder uses essential storage for sign-in and booking flows. Optional privacy-safe
            analytics help improve Visakhapatnam search performance.{' '}
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="text-cyan-300 underline hover:text-white"
            >
              Privacy Policy
            </button>
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => choose(true)}
              className="sf-cta-gradient rounded-xl px-3.5 py-1.5 text-[11px] font-semibold text-white"
            >
              Accept All
            </button>
            <button
              type="button"
              onClick={() => choose(false)}
              className="rounded-xl border border-white/20 bg-white/5 px-3.5 py-1.5 text-[11px] font-semibold text-[#D5E6FF] hover:border-cyan-400/40 hover:text-white"
            >
              Essential Only
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
