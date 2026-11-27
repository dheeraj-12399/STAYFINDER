import { useEffect, useState } from 'react';

export function FloatingDecor() {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);

    if (mq.matches) return () => mq.removeEventListener('change', onChange);

    const handleMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const nx = (e.clientX / window.innerWidth - 0.5) * 16;
      const ny = (e.clientY / window.innerHeight - 0.5) * 12;
      setOffset({ x: nx, y: ny });
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      mq.removeEventListener('change', onChange);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none z-[1]"
    >
      {/* Curved glowing orbital arc matching reference hero */}
      <svg
        className="absolute left-0 top-10 w-full h-[540px] opacity-65"
        viewBox="0 0 1440 540"
        fill="none"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="sfArcGrad" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="#00D9FF" stopOpacity="0" />
            <stop offset="30%" stopColor="#00D9FF" stopOpacity="0.65" />
            <stop offset="60%" stopColor="#087BFF" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#00D9FF" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M-40 240 C 260 40, 560 75, 860 290"
          stroke="url(#sfArcGrad)"
          strokeWidth="1.4"
        />
        <path
          d="M 380 490 C 660 350, 1080 395, 1490 250"
          stroke="url(#sfArcGrad)"
          strokeWidth="1.2"
          opacity="0.55"
        />
      </svg>

      {/* Top center floating glowing glass sphere */}
      <div
        className="hidden md:block absolute top-[88px] left-[41.5%] w-12 h-12 rounded-full animate-sf-float"
        style={{
          transform: reducedMotion
            ? undefined
            : `translate3d(${offset.x * 0.6}px, ${offset.y * 0.6}px, 0)`,
          background:
            'radial-gradient(circle at 32% 28%, rgba(210, 248, 255, 0.85) 0%, rgba(0, 217, 255, 0.28) 38%, rgba(8, 123, 255, 0.14) 72%, rgba(4, 19, 47, 0.5) 100%)',
          border: '1px solid rgba(155, 240, 255, 0.55)',
          boxShadow: '0 0 28px rgba(0, 217, 255, 0.42), inset 0 0 14px rgba(255, 255, 255, 0.3)',
        }}
      />

      {/* Mid-hero small glowing glass cube */}
      <div
        className="hidden md:block absolute top-[324px] left-[55.5%] w-7 h-7 rounded-lg rotate-12 animate-sf-float-reverse"
        style={{
          transform: reducedMotion
            ? undefined
            : `translate3d(${offset.x * -0.5}px, ${offset.y * -0.5}px, 0) rotate(14deg)`,
          background:
            'linear-gradient(135deg, rgba(165, 242, 255, 0.42), rgba(8, 123, 255, 0.22))',
          border: '1px solid rgba(0, 217, 255, 0.72)',
          boxShadow: '0 0 22px rgba(0, 217, 255, 0.55)',
        }}
      />

      {/* Right edge tilted frosted glass cube */}
      <div
        className="hidden lg:block absolute top-[490px] right-[-10px] w-24 h-24 rounded-2xl rotate-[24deg] animate-sf-float"
        style={{
          transform: reducedMotion
            ? undefined
            : `translate3d(${offset.x * 0.8}px, ${offset.y * 0.8}px, 0) rotate(24deg)`,
          background:
            'linear-gradient(145deg, rgba(0, 217, 255, 0.22), rgba(8, 123, 255, 0.08))',
          border: '1.5px solid rgba(130, 232, 255, 0.55)',
          backdropFilter: 'blur(8px)',
          boxShadow: '0 0 36px rgba(0, 217, 255, 0.28), inset 0 0 18px rgba(255, 255, 255, 0.16)',
        }}
      />

      {/* Lower left mini cyan orb */}
      <div
        className="hidden md:block absolute bottom-[210px] left-[18px] w-5 h-5 rounded-full animate-sf-float-reverse"
        style={{
          background:
            'radial-gradient(circle at 30% 30%, #E0FAFF 0%, #00D9FF 45%, #0055FF 100%)',
          boxShadow: '0 0 18px rgba(0, 217, 255, 0.7)',
        }}
      />

      {/* Lower middle glass cube above Why StayFinder */}
      <div
        className="hidden lg:block absolute bottom-[188px] left-[57.5%] w-10 h-10 rounded-xl rotate-[32deg] animate-sf-float"
        style={{
          background:
            'linear-gradient(135deg, rgba(0, 217, 255, 0.24), rgba(101, 91, 255, 0.18))',
          border: '1px solid rgba(0, 217, 255, 0.6)',
          boxShadow: '0 0 22px rgba(8, 123, 255, 0.35)',
        }}
      />

      {/* Lower right sphere near Owner card */}
      <div
        className="hidden lg:block absolute bottom-[228px] right-[18px] w-9 h-9 rounded-full animate-sf-float-reverse"
        style={{
          background:
            'radial-gradient(circle at 30% 30%, rgba(220, 252, 255, 0.85) 0%, rgba(0, 217, 255, 0.35) 55%, rgba(8, 123, 255, 0.2) 100%)',
          border: '1px solid rgba(160, 240, 255, 0.6)',
          boxShadow: '0 0 24px rgba(0, 217, 255, 0.45)',
        }}
      />
    </div>
  );
}
