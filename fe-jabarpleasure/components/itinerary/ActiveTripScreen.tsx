'use client';

import React, { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  ArrowUp,
  Navigation,
  CheckCircle2,
  Check,
  AlertTriangle,
  LocateFixed,
  RefreshCw,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import AppHeader from '@/components/layout/AppHeader';
import BottomNav, { NavTabId } from '@/components/layout/BottomNav';
import GpsStatusAlert, {
  classifyGeolocationError,
  GpsErrorKind,
} from '@/components/common/GpsStatusAlert';
import { RouteWaypoint } from '@/components/itinerary/ItinerarySummaryScreen';
import { fetchRoadRoute } from '@/lib/routing';
import { submitDestinationCheckIn } from '@/lib/api';
import { useGpsPolicy } from '@/hooks/useGpsPolicy';

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceMeters(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
  }
  return `${Math.round(meters)} m`;
}

const ItineraryRouteMap = dynamic(
  () => import('@/components/itinerary/ItineraryRouteMap'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full aspect-[16/10] sm:aspect-[16/9] rounded-2xl bg-gray-100 flex items-center justify-center text-xs text-gray-400 animate-pulse border border-gray-200">
        Memuat peta navigasi rute jalan...
      </div>
    ),
  }
);

interface ActiveTripScreenProps {
  itineraryId?: number | string;
  strictGpsEnabled?: boolean;
  checkinRadiusMeters?: number;
  planTitle?: string;
  originName?: string;
  originLat?: number;
  originLng?: number;
  startTime?: string;
  waypoints?: RouteWaypoint[];
  initialStopIndex?: number;
  onProgressChange?: (stopIndex: number) => void;
  onBack?: () => void;
  onFinishTrip?: (visitedCount?: number) => void;
  onNotificationClick?: () => void;
  onWishlistClick?: () => void;
  onNavigateToHome?: () => void;
  onNavigateToMap?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToRiwayat?: () => void;
  wishlistCount?: number;
  className?: string;
}

const DEFAULT_WAYPOINTS: RouteWaypoint[] = [
  {
    id: 'tugu-kujang',
    name: 'Tugu Kujang',
    address: 'Jl. Raya Pajajaran',
    role: 'Destinasi pertama',
    orderNumber: 1,
    lat: -6.6009,
    lng: 106.8058,
  },
  {
    id: 'botani-square',
    name: 'Botani Square (Botas)',
    address: 'Jl. Raya Pajajaran',
    role: 'Destinasi kedua',
    orderNumber: 2,
    lat: -6.6022,
    lng: 106.8065,
  },
  {
    id: 'kebun-raya',
    name: 'Kebun Raya Bogor',
    address: 'Jl. Ir. H. Juanda No.13',
    role: 'Destinasi ketiga',
    orderNumber: 3,
    lat: -6.5976,
    lng: 106.7996,
  },
];

export default function ActiveTripScreen({
  itineraryId,
  strictGpsEnabled: strictGpsEnabledProp,
  checkinRadiusMeters: checkinRadiusMetersProp,
  planTitle = 'Sehari di Bogor',
  originName = 'Stasiun Bogor',
  originLat = -6.595,
  originLng = 106.7972,
  startTime,
  waypoints = DEFAULT_WAYPOINTS,
  initialStopIndex = 0,
  onProgressChange,
  onBack,
  onFinishTrip,
  onNotificationClick,
  onWishlistClick,
  onNavigateToHome,
  onNavigateToMap,
  onNavigateToProfile,
  onNavigateToRiwayat,
  wishlistCount = 0,
  className = '',
}: ActiveTripScreenProps) {
  // Current active destination index (0 = heading to stop 1, 1 = heading to stop 2, etc.)
  const { strictGpsEnabled: policyStrictGps, checkinRadiusMeters: policyRadius } = useGpsPolicy();
  const strictGpsEnabled = strictGpsEnabledProp ?? policyStrictGps;
  const checkinRadiusMeters = checkinRadiusMetersProp ?? policyRadius;

  const [currentStopIndex, setCurrentStopIndex] = useState(initialStopIndex || 0);
  const [showEarlyFinishDialog, setShowEarlyFinishDialog] = useState(false);
  const [showCheckInDialog, setShowCheckInDialog] = useState(false);

  // Strict GPS Live Geofence States
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [gpsErrorKind, setGpsErrorKind] = useState<GpsErrorKind | null>(null);
  const [isCheckingGps, setIsCheckingGps] = useState(false);
  const [isSubmittingCheckIn, setIsSubmittingCheckIn] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);

  // Waktu mulai riil berbasis jam aktual jika tidak dispesifikasikan
  const [realStartTime] = useState<string>(() => {
    if (startTime && startTime !== '11.30') return startTime;
    const now = new Date();
    return `${now.getHours().toString().padStart(2, '0')}.${now.getMinutes().toString().padStart(2, '0')} WIB`;
  });

  // Jarak dan estimasi waktu riil untuk leg yang sedang dituju
  const [legDistanceKm, setLegDistanceKm] = useState<number>(2.7);
  const [legDurationMinutes, setLegDurationMinutes] = useState<number>(10);

  const currentStop = waypoints[currentStopIndex] || waypoints[waypoints.length - 1];
  const isAllCompleted = currentStopIndex >= waypoints.length;

  const refreshLiveGps = useCallback(() => {
    if (!strictGpsEnabled || isAllCompleted) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsErrorKind('unsupported');
      setLiveCoords(null);
      return;
    }

    setIsCheckingGps(true);
    setCheckInError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLiveCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setGpsErrorKind(null);
        setIsCheckingGps(false);
      },
      (err) => {
        setGpsErrorKind(classifyGeolocationError(err));
        setIsCheckingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [strictGpsEnabled, isAllCompleted]);

  // Watch device GPS continuously when Strict GPS is enabled during an active trip
  useEffect(() => {
    if (!strictGpsEnabled || isAllCompleted) {
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGpsErrorKind('unsupported');
      return;
    }

    setIsCheckingGps(true);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLiveCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setGpsErrorKind(null);
        setIsCheckingGps(false);
      },
      (err) => {
        setGpsErrorKind(classifyGeolocationError(err));
        setIsCheckingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 3000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [strictGpsEnabled, isAllCompleted]);

  const stopLat = currentStop?.lat !== undefined && currentStop?.lat !== null ? Number(currentStop.lat) : NaN;
  const stopLng = currentStop?.lng !== undefined && currentStop?.lng !== null ? Number(currentStop.lng) : NaN;
  const liveDistanceMeters =
    strictGpsEnabled &&
    liveCoords &&
    Number.isFinite(stopLat) &&
    Number.isFinite(stopLng)
      ? haversineMeters(liveCoords.lat, liveCoords.lng, stopLat, stopLng)
      : null;

  const isWithinCheckInRadius =
    !strictGpsEnabled || (liveDistanceMeters !== null && liveDistanceMeters <= checkinRadiusMeters);

  // Hitung rute dan durasi riil untuk segmen yang sedang aktif
  useEffect(() => {
    if (currentStopIndex >= waypoints.length || !currentStop) return;

    let isCancelled = false;

    const startCoords: [number, number] =
      currentStopIndex === 0
        ? [originLat, originLng]
        : [
            waypoints[currentStopIndex - 1]?.lat || -6.595,
            waypoints[currentStopIndex - 1]?.lng || 106.7972,
          ];

    const endCoords: [number, number] = [
      currentStop.lat || -6.6009,
      currentStop.lng || 106.8058,
    ];

    fetchRoadRoute([startCoords, endCoords])
      .then((res) => {
        if (isCancelled) return;
        if (res.distanceKm > 0) setLegDistanceKm(res.distanceKm);
        if (res.durationMinutes > 0) setLegDurationMinutes(res.durationMinutes);
      })
      .catch((err) => {
        console.warn('Failed to calculate leg ETA from road route:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, [currentStopIndex, originLat, originLng, waypoints, currentStop]);

  const handleTabChange = (tab: NavTabId) => {
    if (tab === 'beranda') {
      onNavigateToHome?.();
    } else if (tab === 'peta') {
      onNavigateToMap?.();
    } else if (tab === 'profil') {
      onNavigateToProfile?.();
    } else if (tab === 'riwayat') {
      onNavigateToRiwayat?.();
    } else if (tab === 'rencana') {
      onBack?.();
    }
  };

  const handleOpenCheckIn = () => {
    setCheckInError(null);
    if (strictGpsEnabled) {
      if (gpsErrorKind) {
        return;
      }
      if (!liveCoords) {
        refreshLiveGps();
        setCheckInError('Menunggu koordinat GPS perangkat Anda. Mohon tunggu sebentar lalu coba lagi.');
        return;
      }
      if (liveDistanceMeters !== null && liveDistanceMeters > checkinRadiusMeters) {
        setCheckInError(
          `Posisi Anda masih ${formatDistanceMeters(liveDistanceMeters)} dari ${currentStop.name}. Dekati destinasi hingga dalam radius ${checkinRadiusMeters} m untuk check-in.`
        );
        return;
      }
    }
    setShowCheckInDialog(true);
  };

  const handleConfirmCheckIn = async () => {
    if (strictGpsEnabled) {
      if (!liveCoords) {
        setShowCheckInDialog(false);
        setCheckInError('Koordinat GPS perangkat tidak ditemukan. Aktifkan GPS lalu coba lagi.');
        return;
      }
      setIsSubmittingCheckIn(true);
      setCheckInError(null);
      try {
        const res = await submitDestinationCheckIn({
          destination_id: currentStop.id,
          itinerary_id: itineraryId ?? null,
          latitude: liveCoords.lat,
          longitude: liveCoords.lng,
          accuracy: liveCoords.accuracy ?? null,
        });
        if (!res.ok) {
          setShowCheckInDialog(false);
          setCheckInError(res.message);
          return;
        }
      } catch {
        setShowCheckInDialog(false);
        setCheckInError('Gagal memverifikasi radius check-in dengan server. Periksa koneksi Anda.');
        return;
      } finally {
        setIsSubmittingCheckIn(false);
      }
    }

    setShowCheckInDialog(false);
    setCheckInError(null);
    const nextIndex = currentStopIndex + 1;
    setCurrentStopIndex(nextIndex);
    onProgressChange?.(nextIndex);

    // Jika check-in di destinasi terakhir, otomatis tandai perjalanan selesai & simpan ke riwayat
    if (nextIndex >= waypoints.length) {
      onFinishTrip?.(waypoints.length);
    }
  };

  const handleConfirmEarlyFinish = () => {
    setShowEarlyFinishDialog(false);
    setCurrentStopIndex(waypoints.length);
    onFinishTrip?.(currentStopIndex);
  };

  return (
    <div
      className={`relative w-full h-full flex flex-col bg-[#F9FAFB] overflow-hidden ${className}`}
    >
      {/* 1. App Header */}
      <AppHeader
        wishlistCount={wishlistCount}
        onNotificationClick={onNotificationClick}
        onWishlistClick={onWishlistClick}
        className="shrink-0"
      />

      {/* 2. Scrollable Body Content */}
      <main className="flex-1 w-full overflow-y-auto overflow-x-hidden no-scrollbar px-5 pt-2 pb-28">
        {/* Header Row with Back Button */}
        <div className="flex items-start gap-2.5 mb-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali"
            className="p-1 -ml-1 text-gray-700 hover:text-gray-900 rounded-full hover:bg-gray-100 transition-colors mt-0.5 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-gray-900 tracking-tight">
              Perjalanan aktif
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              {planTitle} · Dimulai pukul {realStartTime}
            </p>
          </div>
        </div>

        {/* Status Badge & Visited Counter */}
        <div className="flex items-center justify-between mb-2">
          <span className="bg-[#D1FAE5] text-[#059669] text-xs font-semibold px-2.5 py-0.5 rounded-md">
            {isAllCompleted ? 'Selesai' : 'Sedang berlangsung'}
          </span>
          <span className="text-xs font-medium text-gray-500">
            {Math.min(currentStopIndex, waypoints.length)} dari {waypoints.length} dikunjungi
          </span>
        </div>

        {/* Progress Bar (Dynamic Segments) */}
        <div
          className="grid gap-2 mb-3.5 select-none"
          style={{ gridTemplateColumns: `repeat(${waypoints.length}, minmax(0, 1fr))` }}
        >
          {waypoints.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-colors ${
                currentStopIndex > i
                  ? 'bg-[#10B981]'
                  : currentStopIndex === i
                  ? 'bg-[#4941EC]'
                  : 'bg-[#E0E7FF]'
              }`}
            />
          ))}
        </div>

        {/* Real Leaflet WebGIS Map Component with Gray Visited Segments */}
        <div className="mb-3.5">
          <ItineraryRouteMap
            origin={{
              name: originName,
              lat: originLat,
              lng: originLng,
            }}
            waypoints={waypoints}
            activeStopIndex={currentStopIndex}
          />
        </div>

        {/* Turn-by-Turn Live Guidance Card (Hanya muncul saat perjalanan masih berlangsung) */}
        {!isAllCompleted && (
          <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-[0_2px_8px_rgba(0,0,0,0.02)] mb-3.5 flex flex-col gap-2.5 animate-in fade-in duration-200">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#4941EC] text-white flex items-center justify-center shrink-0 shadow-xs">
                <ArrowUp className="w-6 h-6 stroke-[2.8]" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm sm:text-base font-semibold text-gray-900 truncate">
                  Menuju {currentStop.name}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5 truncate">
                  {currentStop.address || `Menuju destinasi ke-${currentStopIndex + 1}`}
                </p>
              </div>
            </div>

            {/* Live Time, Distance, and Travel Mode from Real Road Route */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-semibold text-[#4941EC]">
                ±{legDurationMinutes} menit · {legDistanceKm} km
              </span>
              <span className="text-xs font-semibold text-gray-600">
                Berkendara
              </span>
            </div>

            <p className="text-[11px] text-gray-500 pt-1 border-t border-gray-100">
              {currentStopIndex === 0
                ? `Dari ${originName} · Ikuti rute jalan raya setempat.`
                : `Dari ${waypoints[currentStopIndex - 1]?.name || 'titik sebelumnya'} · Ikuti rute jalan raya setempat.`}
            </p>
          </div>
        )}

        {/* Waypoints Tracking List Card (Kontainer Rute Lokasi) */}
        <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-[0_2px_8px_rgba(0,0,0,0.02)] mb-3.5 flex flex-col gap-3">
          {/* Header Selesai Perjalanan (Disatukan dalam kontainer rute di atas destinasi pertama) */}
          {isAllCompleted && (
            <div className="pb-3 border-b border-gray-100 flex items-center gap-3 animate-in fade-in duration-200">
              <div className="w-11 h-11 rounded-xl bg-[#E6F8F0] border border-[#A7F3D0] flex items-center justify-center shrink-0">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="12" cy="12" r="10" fill="#10B981" fillOpacity="0.15" />
                  <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21" stroke="#10B981" strokeWidth="1.5" strokeLinecap="round" />
                  <path d="M8 12l2.5 2.5 5.5-5.5" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-gray-900 leading-tight">
                  Perjalanan Selesai!
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                  Semua {waypoints.length} destinasi telah dikunjungi dan otomatis tercatat di Riwayat.
                </p>
              </div>
            </div>
          )}

          {waypoints.map((stop, index) => {
            const isVisited = index < currentStopIndex;
            const isCurrent = index === currentStopIndex;

            return (
              <div
                key={stop.id}
                className="flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 transition-all ${
                      isVisited
                        ? 'bg-[#10B981] text-white shadow-2xs'
                        : isCurrent
                        ? 'bg-[#4941EC] text-white shadow-2xs'
                        : 'bg-[#D1FAE5] text-[#059669]'
                    }`}
                  >
                    {isVisited ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : (
                      stop.orderNumber || index + 1
                    )}
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                      {stop.name}
                    </h3>
                    <p
                      className={`text-[11px] mt-0.5 truncate ${
                        isVisited
                          ? 'text-[#10B981] font-semibold'
                          : isCurrent
                          ? 'text-[#4941EC] font-semibold'
                          : 'text-gray-500'
                      }`}
                    >
                      {isVisited
                        ? 'Sudah dikunjungi (rute abu-abu)'
                        : isCurrent
                        ? `${stop.role} · Sedang dituju`
                        : `${stop.role}`}
                    </p>
                  </div>
                </div>

                {isCurrent && (
                  <div className="p-1 text-[#4941EC] shrink-0 animate-pulse">
                    <Navigation className="w-4 h-4 fill-[#4941EC] stroke-[1.5]" />
                  </div>
                )}
                {isVisited && (
                  <div className="p-1 text-[#10B981] shrink-0">
                    <CheckCircle2 className="w-4 h-4 stroke-[2.2]" />
                  </div>
                )}
              </div>
            );
          })}

          {/* Breadcrumb footer */}
          <div className="pt-2 border-t border-gray-100 text-[11px] text-gray-500 font-medium">
            Rute: {originName} → {waypoints.map((w) => w.name.split(' ')[0]).join(' → ')}
          </div>
        </div>

        {/* Action Button */}
        <div className="flex flex-col gap-2 mt-2">
          {!isAllCompleted ? (
            <>
              {/* Strict GPS Geofence Live Status & Alert */}
              {strictGpsEnabled && (
                <div className="mb-1 flex flex-col gap-2">
                  {gpsErrorKind ? (
                    <GpsStatusAlert
                      kind={gpsErrorKind}
                      contextLabel={`melakukan check-in di ${currentStop.name}`}
                      onRetry={refreshLiveGps}
                      isRetrying={isCheckingGps}
                    />
                  ) : (
                    <div
                      className={`rounded-2xl p-3 border flex items-center justify-between gap-2.5 ${
                        isWithinCheckInRadius
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            isWithinCheckInRadius
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          <LocateFixed className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold">
                              {liveDistanceMeters === null
                                ? 'Mendeteksi jarak GPS...'
                                : isWithinCheckInRadius
                                ? 'Dalam Radius Check-In'
                                : 'Di Luar Radius Check-In'}
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/80">
                              Maks. {checkinRadiusMeters} m
                            </span>
                          </div>
                          <p className="text-[11px] opacity-85 truncate mt-0.5">
                            {liveDistanceMeters === null
                              ? 'Mengunci posisi GPS perangkat Anda...'
                              : `Jarak ke ${currentStop.name}: ${formatDistanceMeters(liveDistanceMeters)}`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={refreshLiveGps}
                        disabled={isCheckingGps}
                        aria-label="Perbarui posisi GPS"
                        className="w-10 h-10 rounded-xl bg-white/85 hover:bg-white border border-black/5 flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-4 h-4 ${isCheckingGps ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  )}

                  {checkInError && (
                    <div className="rounded-xl p-3 bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{checkInError}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Primary action: Check-in / Tiba di tujuan aktif */}
              <button
                type="button"
                onClick={handleOpenCheckIn}
                disabled={strictGpsEnabled && (Boolean(gpsErrorKind) || !isWithinCheckInRadius)}
                className={`w-full py-3.5 text-white font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center shadow-md transition-all ${
                  strictGpsEnabled && (Boolean(gpsErrorKind) || !isWithinCheckInRadius)
                    ? 'bg-gray-300 text-gray-500 shadow-none cursor-not-allowed'
                    : 'bg-[#4941EC] hover:bg-[#3D35D9] active:scale-[0.99] shadow-[#4941EC]/25 cursor-pointer'
                }`}
              >
                <span>Tiba di {currentStop.name} (Tujuan {currentStopIndex + 1})</span>
              </button>

              {/* Selesai Perjalanan (Selesai Lebih Awal) */}
              <button
                type="button"
                onClick={() => setShowEarlyFinishDialog(true)}
                className="w-full py-3 bg-white hover:bg-emerald-50/70 active:scale-[0.99] border border-emerald-300 text-[#059669] font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center shadow-2xs transition-all cursor-pointer"
              >
                <span>
                  Selesai Perjalanan
                  {currentStopIndex > 0
                    ? ` (${currentStopIndex}/${waypoints.length} tercapai)`
                    : ' Lebih Awal'}
                </span>
              </button>

              <p className="text-[11px] text-gray-500 text-center font-medium leading-relaxed">
                {currentStopIndex > 0
                  ? `${currentStopIndex} dari ${waypoints.length} destinasi telah dikunjungi.`
                  : 'Tandai tiba saat sampai di lokasi, atau selesaikan perjalanan kapan saja.'}
              </p>
            </>
          ) : (
            /* Selesai: Tombol Kembali ke Rencana dengan fill putih & stroke primary samar */
            <button
              type="button"
              onClick={onBack}
              className="w-full py-3.5 bg-white hover:bg-[#EEF2FF]/40 active:scale-[0.99] border border-[#4941EC]/30 text-[#4941EC] font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center shadow-2xs transition-all cursor-pointer"
            >
              <span>Kembali ke Rencana</span>
            </button>
          )}
        </div>
      </main>

      {/* Confirmation Dialog: Check-in Destinasi */}
      {showCheckInDialog && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-xs w-full shadow-xl flex flex-col gap-3 animate-in zoom-in-95 duration-150">
            <div className="w-10 h-10 rounded-full bg-indigo-50 text-[#4941EC] flex items-center justify-center mx-auto">
              <Check className="w-5 h-5 stroke-[2.4]" />
            </div>
            <div className="text-center">
              <h3 className="text-sm font-semibold text-gray-900">
                {currentStopIndex === waypoints.length - 1
                  ? 'Konfirmasi Selesaikan Perjalanan'
                  : 'Konfirmasi Tiba di Destinasi'}
              </h3>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                {currentStopIndex === waypoints.length - 1
                  ? `Apakah kamu yakin ingin check-in di ${currentStop.name}? Check-in ini akan sekaligus menyelesaikan perjalananmu.`
                  : `Apakah kamu yakin sudah tiba dan ingin check-in di ${currentStop.name}?`}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                type="button"
                disabled={isSubmittingCheckIn}
                onClick={() => setShowCheckInDialog(false)}
                className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmittingCheckIn}
                onClick={() => void handleConfirmCheckIn()}
                className={`py-2.5 px-3 rounded-xl text-white font-semibold text-xs transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                  currentStopIndex === waypoints.length - 1
                    ? 'bg-[#10B981] hover:bg-[#059669]'
                    : 'bg-[#4941EC] hover:bg-[#3D35D9]'
                }`}
              >
                {isSubmittingCheckIn ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Memverifikasi...</span>
                  </>
                ) : currentStopIndex === waypoints.length - 1 ? (
                  'Ya, Selesaikan'
                ) : (
                  'Ya, Check-in'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog: Selesai Lebih Awal */}
      {showEarlyFinishDialog && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-xs w-full shadow-xl flex flex-col gap-3 animate-in zoom-in-95 duration-150">
            <div className="w-10 h-10 rounded-full bg-emerald-100 text-[#059669] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="text-center">
              <h3 className="text-sm font-semibold text-gray-900">
                Selesaikan Perjalanan Sekarang?
              </h3>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                {currentStopIndex > 0
                  ? `Kamu telah mengunjungi ${currentStopIndex} dari ${waypoints.length} destinasi. Trip ini akan ditutup dan disimpan ke Riwayat.`
                  : `Kamu belum tiba di destinasi mana pun. Tetap selesaikan perjalanan dan simpan ke Riwayat?`}
              </p>
            </div>
            {/* Primary button is "Lanjut jalan", secondary is "Ya, Selesai" per requirement 7 */}
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                type="button"
                onClick={handleConfirmEarlyFinish}
                className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs transition-colors cursor-pointer"
              >
                Ya, Selesai
              </button>
              <button
                type="button"
                onClick={() => setShowEarlyFinishDialog(false)}
                className="py-2.5 px-3 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] text-white font-semibold text-xs transition-colors cursor-pointer shadow-xs"
              >
                Lanjut jalan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Bottom Navigation Bar */}
      <div className="absolute bottom-0 left-0 right-0 w-full z-30">
        <BottomNav
          activeTab="rencana"
          onTabChange={handleTabChange}
          badges={{
            favorit: wishlistCount,
          }}
        />
      </div>
    </div>
  );
}
