import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';

export function SplashReveal() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const alreadyPlayed = sessionStorage.getItem('stayfinder_splash_played');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (alreadyPlayed || reduced) return;

    setVisible(true);
    sessionStorage.setItem('stayfinder_splash_played', '1');
    const timer = window.setTimeout(() => setVisible(false), 1150);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#020D24]"
        >
          <div className="relative flex flex-col items-center gap-3">
            <motion.div
              initial={{ scale: 0.86, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-cyan-400/40 bg-[#06183A]/80 shadow-[0_0_50px_rgba(0,217,255,0.35)] overflow-hidden"
            >
              <svg viewBox="0 0 48 48" className="h-11 w-11" fill="none">
                <defs>
                  <linearGradient id="splashPinGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#00D9FF" />
                    <stop offset="100%" stopColor="#087BFF" />
                  </linearGradient>
                </defs>
                <path
                  d="M24 4C15.16 4 8 11.16 8 20c0 11.4 16 24 16 24s16-12.6 16-24c0-8.84-7.16-16-16-16Z"
                  fill="url(#splashPinGrad)"
                />
                <path
                  d="M17 21.5L24 15.5l7 6v7.5h-4.5v-4.5h-5V29H17v-7.5Z"
                  fill="#04132F"
                />
              </svg>
              <div
                className="absolute inset-0 bg-gradient-to-r from-transparent via-cyan-300/35 to-transparent"
                style={{ animation: 'sf-shimmer-sweep 1s ease-in-out forwards' }}
              />
            </motion.div>

            <motion.div
              initial={{ y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2, duration: 0.35 }}
              className="text-center"
            >
              <div className="font-display text-2xl font-bold tracking-wider text-white">
                STAYFINDER
              </div>
              <div className="mt-1 text-xs tracking-[0.25em] text-cyan-300">
                FIND · STAY · BELONG
              </div>
            </motion.div>

            <button
              type="button"
              onClick={() => setVisible(false)}
              className="mt-4 text-xs text-slate-400 hover:text-white transition-colors"
            >
              Skip
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
