import { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Moon,
  RefreshCw,
  Sun,
  Waves,
  Wind,
} from 'lucide-react';
import type { CoastalWeather } from '../types/stayfinder';
import { apiRequest } from '../lib/api';

interface VizagWeatherWidgetProps {
  area: string;
  theme?: 'dark' | 'light';
}

function WeatherConditionIcon({
  code,
  isDay,
}: {
  code: number;
  isDay: boolean;
}) {
  if (code === 0) {
    return isDay ? (
      <Sun className="h-6 w-6 text-amber-300 drop-shadow-[0_0_10px_rgba(252,211,77,0.55)]" />
    ) : (
      <Moon className="h-6 w-6 text-cyan-200 drop-shadow-[0_0_10px_rgba(0,217,255,0.45)]" />
    );
  }
  if (code === 1 || code === 2) {
    return (
      <CloudSun className="h-6 w-6 text-[#00D9FF] drop-shadow-[0_0_10px_rgba(0,217,255,0.45)]" />
    );
  }
  if (code === 3) {
    return <Cloud className="h-6 w-6 text-sky-200" />;
  }
  if (code === 45 || code === 48) {
    return <CloudFog className="h-6 w-6 text-cyan-200" />;
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className="h-6 w-6 text-[#00D9FF]" />;
  }
  if (code >= 95) {
    return <CloudLightning className="h-6 w-6 text-violet-300" />;
  }
  return <CloudSun className="h-6 w-6 text-[#00D9FF]" />;
}

export function VizagWeatherWidget({ area, theme = 'dark' }: VizagWeatherWidgetProps) {
  const [weather, setWeather] = useState<CoastalWeather | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchWeather = useCallback(
    async (force = false) => {
      if (force) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('area', area || 'Visakhapatnam');
        if (force) params.set('refresh', '1');
        const res = await apiRequest<{ weather: CoastalWeather }>(
          `/api/weather?${params.toString()}`
        );
        setWeather(res.weather);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Weather unavailable');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [area]
  );

  useEffect(() => {
    fetchWeather(false);
  }, [fetchWeather]);

  const cardSurface =
    theme === 'dark'
      ? 'sf-glass border-cyan-400/35 text-white'
      : 'bg-[#071B3B]/90 backdrop-blur-xl border border-cyan-400/40 text-white shadow-xl';

  if (loading && !weather) {
    return (
      <div
        aria-label="Loading Visakhapatnam coastal weather"
        className={`w-full sm:w-[272px] rounded-2xl p-3.5 ${cardSurface}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1.5 flex-1">
            <div className="h-3 w-28 rounded bg-white/15 animate-pulse" />
            <div className="h-6 w-20 rounded bg-white/20 animate-pulse" />
          </div>
          <div className="h-10 w-10 rounded-xl bg-cyan-400/15 animate-pulse" />
        </div>
        <div className="mt-2.5 h-3 w-44 rounded bg-white/10 animate-pulse" />
      </div>
    );
  }

  if (error && !weather) {
    return (
      <div className={`w-full sm:w-[272px] rounded-2xl p-3.5 ${cardSurface}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold text-cyan-300 flex items-center gap-1.5">
              <Waves className="h-3.5 w-3.5" />
              <span>Vizag Coastal Weather</span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#B9C9E5]">
              Live conditions unavailable
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchWeather(true)}
            className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!weather) return null;

  return (
    <div
      aria-label={`Current weather in ${weather.area}, Visakhapatnam`}
      className={`w-full sm:w-[278px] rounded-2xl p-3.5 transition-all ${cardSurface}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Waves className="h-3.5 w-3.5 text-[#00D9FF] shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide text-cyan-200 truncate">
            {weather.area === 'Visakhapatnam'
              ? 'Visakhapatnam Coast'
              : `${weather.area} Coast`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => fetchWeather(true)}
          aria-label="Refresh Visakhapatnam weather"
          title="Refresh coastal weather"
          className="flex h-6 w-6 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-cyan-200 hover:border-cyan-300/60 hover:text-white transition-colors"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <span className="font-display text-[28px] font-bold leading-none text-white tabular-nums">
            {weather.temperatureC}°C
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {weather.condition}
            </div>
            <div className="text-[11px] text-[#B9C9E5] truncate">
              {weather.coastalNote}
            </div>
          </div>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-[#03102B]/70">
          <WeatherConditionIcon code={weather.weatherCode} isDay={weather.isDay} />
        </div>
      </div>

      <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-[#C6D8F4] tabular-nums">
        <span className="inline-flex items-center gap-1" title="Coastal wind speed">
          <Wind className="h-3 w-3 text-[#00D9FF]" />
          {weather.windKmh} km/h
        </span>
        <span className="inline-flex items-center gap-1" title="Relative humidity">
          <Droplets className="h-3 w-3 text-[#00D9FF]" />
          {weather.humidity}% RH
        </span>
        <span className="text-[#9BB5DB]">Feels {weather.feelsLikeC}°</span>
      </div>
    </div>
  );
}
