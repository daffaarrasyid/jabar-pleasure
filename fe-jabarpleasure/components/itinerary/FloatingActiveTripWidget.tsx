'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Navigation, ChevronRight } from 'lucide-react';
import { getUserActiveTripKey } from '@/lib/auth';
import type { ActiveTripData } from '@/components/itinerary/ItineraryScreen';

export const ACTIVE_TRIP_UPDATED_EVENT = 'jp:active-trip-updated';
export const RESUME_ACTIVE_TRIP_EVENT = 'jp:resume-active-trip';

export function notifyActiveTripUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(ACTIVE_TRIP_UPDATED_EVENT));
}

const HIDDEN_SCREENS = new Set([
  'active-trip',
  'splash',
  'gateway',
  'login',
  'register',
  'register-success',
  'interest-selection',
]);

interface FloatingActiveTripWidgetProps {
  activeScreen?: string;
}

export default function FloatingActiveTripWidget({
  activeScreen,
}: FloatingActiveTripWidgetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [activeTrip, setActiveTrip] = useState<ActiveTripData | null>(null);

  const syncFromStorage = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(getUserActiveTripKey());
      if (!raw) {
        setActiveTrip(null);
        return;
      }
      const parsed = JSON.parse(raw) as ActiveTripData;
      if (parsed && parsed.status !== 'completed') {
        setActiveTrip(parsed);
      } else {
        setActiveTrip(null);
      }
    } catch {
      setActiveTrip(null);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    syncFromStorage();

    window.addEventListener('storage', syncFromStorage);
    window.addEventListener(ACTIVE_TRIP_UPDATED_EVENT, syncFromStorage);
    window.addEventListener('focus', syncFromStorage);

    return () => {
      window.removeEventListener('storage', syncFromStorage);
      window.removeEventListener(ACTIVE_TRIP_UPDATED_EVENT, syncFromStorage);
      window.removeEventListener('focus', syncFromStorage);
    };
  }, [syncFromStorage, pathname, activeScreen]);

  if (!activeTrip || activeTrip.status === 'completed') return null;
  if (activeScreen && HIDDEN_SCREENS.has(activeScreen)) return null;
  if (
    pathname &&
    (pathname.startsWith('/auth') ||
      pathname.startsWith('/admin') ||
      pathname.startsWith('/onboarding') ||
      pathname.includes('/timelapse'))
  ) {
    return null;
  }

  const totalStops = activeTrip.waypoints?.length || 0;
  const currentIdx = Math.min(activeTrip.currentStopIndex || 0, Math.max(0, totalStops - 1));
  const currentTarget = activeTrip.waypoints?.[currentIdx];
  const progressText =
    totalStops > 0
      ? `Tujuan ${Math.min((activeTrip.currentStopIndex || 0) + 1, totalStops)}/${totalStops}`
      : 'Berlangsung';

  const handleOpenActiveTrip = () => {
    if (pathname === '/rencana') {
      window.dispatchEvent(new Event(RESUME_ACTIVE_TRIP_EVENT));
    } else {
      router.push('/rencana?resume=1');
    }
  };

  return (
    <div className="absolute bottom-[82px] left-3.5 right-3.5 z-40 pointer-events-none select-none">
      <button
        type="button"
        onClick={handleOpenActiveTrip}
        aria-label="Kembali ke perjalanan yang sedang berlangsung"
        className="pointer-events-auto w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl bg-[#111827]/95 hover:bg-[#1E293B] active:scale-[0.985] backdrop-blur-md border border-white/15 shadow-[0_12px_28px_rgba(17,24,39,0.38)] flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative w-9 h-9 rounded-xl bg-[#4941EC] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[#4941EC]/40">
            <Navigation className="w-4 h-4 fill-white stroke-[1.5]" />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#60CE9F] opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#60CE9F] border-2 border-[#111827]" />
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold text-[#60CE9F] uppercase tracking-wide">
                Perjalanan Aktif
              </span>
              <span className="text-[10px] text-white/50">•</span>
              <span className="text-[10px] font-semibold text-white/80">
                {progressText}
              </span>
            </div>
            <p className="text-xs font-bold text-white truncate mt-0.5">
              {currentTarget?.name
                ? `Menuju ${currentTarget.name}`
                : activeTrip.title || 'Panduan Perjalanan'}
            </p>
          </div>
        </div>

        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 text-white text-[11px] font-semibold">
          <span>Buka</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </button>
    </div>
  );
}
