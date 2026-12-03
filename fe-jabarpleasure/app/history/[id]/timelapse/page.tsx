'use client';

import React, { Suspense, useEffect, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ApiDestination,
  fetchApi,
  getTripTimelapse,
  searchDestinations,
  TimelapseData,
  TimelapseStop,
} from '@/lib/api';
import { getUserTripHistoryKey } from '@/lib/auth';
import { fetchRoadRoute } from '@/lib/routing';
import type { TripItem } from '@/components/history/historyData';
import TimelapseSkeleton from '@/components/timelapse/TimelapseSkeleton';
import { AlertCircle, ArrowLeft, RotateCcw } from 'lucide-react';

// Dynamically import 3D Player with ssr: false (MapLibre requires WebGL and browser window context)
const Timelapse3DPlayer = dynamic(
  () => import('@/components/timelapse/Timelapse3DPlayer'),
  {
    ssr: false,
    loading: () => <TimelapseSkeleton />,
  }
);

const DEFAULT_JABAR_BOUNDARY: TimelapseData['boundary_geojson'] = {
  type: 'Feature',
  properties: { name: 'Provinsi Jawa Barat', prov_code: '32' },
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [106.35, -5.9],
      [106.9, -5.95],
      [107.5, -6.15],
      [108.3, -6.3],
      [108.8, -6.75],
      [108.85, -7.5],
      [108.6, -7.8],
      [108.2, -7.75],
      [107.5, -7.7],
      [106.9, -7.45],
      [106.35, -7.05],
      [106.35, -5.9],
    ]],
  },
};

function toCoord(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const num = Number(val);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function findLocalHistoryTrip(tripId: string): TripItem | null {
  if (typeof window === 'undefined' || !tripId) return null;
  const cleanId = tripId.replace(/^trip-/, '');

  // 1. Check session handoff set by TripDetailScreen / TripShowcaseScreen
  try {
    const sessionRaw = sessionStorage.getItem('jp_active_timelapse_trip');
    if (sessionRaw) {
      const sessionTrip = JSON.parse(sessionRaw) as TripItem;
      const sessionCleanId = String(sessionTrip?.id || '').replace(/^trip-/, '');
      if (
        sessionTrip &&
        (tripId === 'latest' ||
          sessionTrip.id === tripId ||
          sessionTrip.id === `trip-${cleanId}` ||
          sessionCleanId === cleanId)
      ) {
        return sessionTrip;
      }
    }
  } catch {
    // ignore
  }

  // 2. Check user-scoped localStorage trip history
  try {
    const raw = localStorage.getItem(getUserTripHistoryKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    if (tripId === 'latest') {
      return (parsed[0] as TripItem) || null;
    }
    return (
      parsed.find(
        (t: TripItem) =>
          t.id === tripId ||
          t.id === `trip-${cleanId}` ||
          t.id.replace(/^trip-/, '') === cleanId
      ) || null
    );
  } catch {
    return null;
  }
}

async function resolveDestinationCoordinates(
  destId: string,
  destName: string
): Promise<{ lat: number; lng: number } | null> {
  const numericId = Number(destId);
  if (Number.isInteger(numericId) && numericId > 0 && numericId < 10000000) {
    try {
      const res = await fetchApi<ApiDestination>(`/destinations/${numericId}`);
      const dLat = toCoord(res?.data?.latitude);
      const dLng = toCoord(res?.data?.longitude);
      if (dLat !== null && dLng !== null) {
        return { lat: dLat, lng: dLng };
      }
    } catch {
      // fall through to keyword search
    }
  }

  try {
    const cleanName = destName.split('(')[0].trim() || destName;
    const matches = await searchDestinations(cleanName, { limit: 5 });
    const exact =
      matches.find((m) => String(m.id) === String(destId)) ||
      matches.find((m) => m.name.toLowerCase() === destName.toLowerCase()) ||
      matches[0];
    const mLat = toCoord(exact?.latitude);
    const mLng = toCoord(exact?.longitude);
    if (mLat !== null && mLng !== null) {
      return { lat: mLat, lng: mLng };
    }
  } catch {
    // ignore
  }

  return null;
}

async function buildTimelapseFromLocalTrip(trip: TripItem): Promise<TimelapseData | null> {
  if (!trip.destinations || trip.destinations.length === 0) return null;

  const destStops: TimelapseStop[] = [];
  for (const dest of trip.destinations) {
    let lat = toCoord(dest.lat);
    let lng = toCoord(dest.lng);

    if (lat === null || lng === null) {
      const resolved = await resolveDestinationCoordinates(String(dest.id), dest.name);
      if (resolved) {
        lat = resolved.lat;
        lng = resolved.lng;
      }
    }

    if (lat === null || lng === null) continue;

    destStops.push({
      id: String(dest.id),
      name: dest.name,
      category: dest.category || 'Wisata Jawa Barat',
      coordinates: [lng, lat],
      is_start_point: false,
      media: (dest.photos || [])
        .filter((p) => Boolean(p?.url && p.url.trim() !== '' && !p.url.startsWith('blob:')))
        .map((p, idx) => ({
          id: `${dest.id}-${idx}`,
          type: (p.isVideo ? 'video' : 'image') as 'image' | 'video',
          url: p.url,
          caption: p.caption,
        })),
    });
  }

  if (destStops.length === 0) return null;

  const firstDestCoord = destStops[0].coordinates;
  const originLat = toCoord(trip.originLat) ?? Number((firstDestCoord[1] - 0.015).toFixed(5));
  const originLng = toCoord(trip.originLng) ?? Number((firstDestCoord[0] - 0.015).toFixed(5));
  const originName = trip.originName || trip.location || 'Titik Keberangkatan';

  const startStop: TimelapseStop = {
    id: 'start-point',
    name: originName,
    category: 'Titik Keberangkatan',
    coordinates: [originLng, originLat],
    is_start_point: true,
    media: [],
  };

  const stops = [startStop, ...destStops];
  return {
    trip_id: trip.id,
    title: trip.title,
    boundary_geojson: DEFAULT_JABAR_BOUNDARY,
    city_center: destStops[0].coordinates,
    route_polyline: {
      type: 'LineString',
      coordinates: stops.map((s) => s.coordinates),
    },
    stops,
  };
}

function alignBackendStopsWithHistory(
  backendData: TimelapseData,
  localTrip: TripItem
): TimelapseData {
  if (!localTrip.destinations || localTrip.destinations.length === 0) {
    return backendData;
  }

  const startStop =
    backendData.stops.find((s) => s.is_start_point) || backendData.stops[0];
  const backendDestStops = backendData.stops.filter((s) => !s.is_start_point);

  const alignedStops: TimelapseStop[] = [];
  for (const histDest of localTrip.destinations) {
    const localMedia = (histDest.photos || [])
      .filter((p) => Boolean(p?.url && p.url.trim() !== '' && !p.url.startsWith('blob:')))
      .map((p, idx) => ({
        id: `${histDest.id}-local-${idx}`,
        type: (p.isVideo ? 'video' : 'image') as 'image' | 'video',
        url: p.url,
        caption: p.caption || '',
      }));

    const matched =
      backendDestStops.find((s) => String(s.id) === String(histDest.id)) ||
      backendDestStops.find(
        (s) => s.name.trim().toLowerCase() === histDest.name.trim().toLowerCase()
      );
    if (matched) {
      const mergedMedia = [...(matched.media || [])];
      const existingUrls = new Set(mergedMedia.map((m) => m.url));
      for (const lm of localMedia) {
        if (!existingUrls.has(lm.url)) {
          mergedMedia.push(lm);
          existingUrls.add(lm.url);
        }
      }
      alignedStops.push({
        ...matched,
        media: mergedMedia,
      });
    } else {
      const hLat = toCoord(histDest.lat);
      const hLng = toCoord(histDest.lng);
      if (hLat !== null && hLng !== null) {
        alignedStops.push({
          id: String(histDest.id),
          name: histDest.name,
          category: histDest.category || 'Wisata Jawa Barat',
          coordinates: [hLng, hLat],
          is_start_point: false,
          media: localMedia,
        });
      }
    }
  }

  if (alignedStops.length === 0) {
    return backendData;
  }

  const nextStops = startStop ? [startStop, ...alignedStops] : alignedStops;
  const stopsChanged =
    nextStops.length !== backendData.stops.length ||
    nextStops.some((s, i) => String(s.id) !== String(backendData.stops[i]?.id));

  return {
    ...backendData,
    title: localTrip.title || backendData.title,
    city_center: alignedStops[0]?.coordinates || backendData.city_center,
    stops: nextStops,
    route_polyline: stopsChanged
      ? { type: 'LineString', coordinates: nextStops.map((s) => s.coordinates) }
      : backendData.route_polyline,
  };
}

function TripTimelapseContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tripId = params?.id as string;
  const autoStartDownload = searchParams?.get('autodownload') === '1';

  const [timelapseData, setTimelapseData] = useState<TimelapseData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchTimelapse = useCallback(async () => {
    if (!tripId) return;
    setIsLoading(true);
    setErrorMessage(null);

    const cleanId = tripId.replace(/^trip-/, '');
    const localTrip = findLocalHistoryTrip(tripId);

    try {
      let data = await getTripTimelapse(tripId);

      // Guard: ensure returned backend trip actually matches the requested history trip
      if (data && tripId !== 'latest' && String(data.trip_id) !== cleanId) {
        data = null;
      }

      if (data && localTrip) {
        data = alignBackendStopsWithHistory(data, localTrip);
      }

      if ((!data || !data.stops || data.stops.length === 0) && localTrip) {
        data = await buildTimelapseFromLocalTrip(localTrip);
      }

      if (data && data.stops && data.stops.length > 0) {
        // If route_polyline is missing or straight lines between stops, enhance with OSRM road network
        if (
          !data.route_polyline ||
          !data.route_polyline.coordinates ||
          data.route_polyline.coordinates.length <= data.stops.length + 1
        ) {
          try {
            const waypoints = data.stops.map(
              (s) => [s.coordinates[1], s.coordinates[0]] as [number, number]
            );
            if (waypoints.length >= 2) {
              const roadRes = await fetchRoadRoute(waypoints);
              if (roadRes?.geojson?.coordinates?.length >= 2) {
                data.route_polyline = {
                  type: 'LineString',
                  coordinates: roadRes.geojson.coordinates,
                };
              }
            }
          } catch (routeFallbackErr) {
            console.warn('Fallback OSRM road route fetch in timelapse page failed:', routeFallbackErr);
          }
        }
        setTimelapseData(data);
      } else {
        setErrorMessage('Data rute perjalanan tidak ditemukan atau belum memiliki koordinat lengkap.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat animasi 3D perjalanan.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, [tripId]);

  const handleBack = useCallback(() => {
    if (tripId) {
      router.push(`/riwayat?tripId=${encodeURIComponent(tripId)}`);
    } else {
      router.push('/riwayat');
    }
  }, [router, tripId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchTimelapse();
  }, [fetchTimelapse]);

  if (isLoading) {
    return <TimelapseSkeleton onBack={handleBack} />;
  }

  if (errorMessage || !timelapseData) {
    return (
      <div className="relative w-full h-full min-h-screen bg-[#0B0F19] flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-16 h-16 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mb-4">
          <AlertCircle className="w-8 h-8 text-rose-500" />
        </div>
        <h2 className="text-white text-base font-bold mb-1">
          Gagal Memuat 3D Timelapse
        </h2>
        <p className="text-white/60 text-xs max-w-sm mb-6 leading-relaxed">
          {errorMessage || 'Rencana perjalanan ini belum memiliki data koordinat rute yang valid.'}
        </p>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white font-semibold text-xs border border-white/20 transition-all cursor-pointer flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>

          <button
            type="button"
            onClick={fetchTimelapse}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] active:scale-95 text-white font-semibold text-xs shadow-md shadow-[#4941EC]/30 transition-all cursor-pointer flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Coba Lagi</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-screen overflow-hidden bg-[#0B0F19]">
      <Timelapse3DPlayer
        data={timelapseData}
        onBack={handleBack}
        autoStartDownload={autoStartDownload}
      />
    </div>
  );
}

export default function TripTimelapsePage() {
  return (
    <Suspense fallback={<TimelapseSkeleton />}>
      <TripTimelapseContent />
    </Suspense>
  );
}
