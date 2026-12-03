'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import MobileShell from '@/components/layout/MobileShell';
import ItineraryScreen, { ActiveTripData } from '@/components/itinerary/ItineraryScreen';
import DepartureLocationScreen from '@/components/itinerary/DepartureLocationScreen';
import DestinationSelectionScreen from '@/components/itinerary/DestinationSelectionScreen';
import ItinerarySummaryScreen, { RouteWaypoint } from '@/components/itinerary/ItinerarySummaryScreen';
import SavedPlanScreen from '@/components/itinerary/SavedPlanScreen';
import ActiveTripScreen from '@/components/itinerary/ActiveTripScreen';
import { TripItem } from '@/components/history/historyData';
import Toast from '@/components/ui/Toast';
import GpsStatusAlert, {
  classifyGeolocationError,
  GpsErrorKind,
} from '@/components/common/GpsStatusAlert';
import {
  notifyActiveTripUpdated,
  RESUME_ACTIVE_TRIP_EVENT,
} from '@/components/itinerary/FloatingActiveTripWidget';
import { useGpsPolicy } from '@/hooks/useGpsPolicy';
import { createItinerary, updateItinerary, deleteItinerary, completeItinerary } from '@/lib/api';
import { fetchRoadRoute } from '@/lib/routing';
import { getAuthToken, removeAuthToken, getUserTripHistoryKey, getUserActiveTripKey } from '@/lib/auth';
import {
  MAX_ITINERARY_DESTINATIONS,
  consumeWishlistItinerarySeed,
  mapItineraryItemsToDestinationOptions,
  mapWaypointsToDestinationOptions,
} from '@/lib/wishlistSeed';
import { getStoredUserLocation } from '@/lib/locationStorage';

export default function RencanaPage() {
  const router = useRouter();
  const [currentScreen, setCurrentScreen] = useState<
    | 'itinerary'
    | 'departure-location'
    | 'destination-selection'
    | 'itinerary-summary'
    | 'saved-plan'
    | 'active-trip'
  >('itinerary');

  const [favoritCount, setFavoritCount] = useState<number>(0);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  // History trips persistent in local storage
  const [, setHistoryTrips] = useState<TripItem[]>([]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      removeAuthToken();
      router.replace('/auth');
    }
  }, [router]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const stored = sessionStorage.getItem('jp_cached_wishlists');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setFavoritCount(parsed.length);
        }
      } catch {
        // ignore
      }

      try {
        localStorage.removeItem('jabarpleasure_trip_history');
        const userKey = getUserTripHistoryKey();
        const storedHistory = localStorage.getItem(userKey);
        if (storedHistory) {
          const parsed = JSON.parse(storedHistory);
          if (Array.isArray(parsed)) {
            setHistoryTrips(parsed.filter((item: TripItem) => item.id !== 'bandung-trip'));
          }
        }
      } catch (e) {
        console.warn('Error reading trip history from storage:', e);
      }
      try {
        const savedActiveTrip = localStorage.getItem(getUserActiveTripKey());
        if (savedActiveTrip) {
          const parsedTrip = JSON.parse(savedActiveTrip) as ActiveTripData;
          setActiveTrip(parsedTrip);
          if (
            parsedTrip &&
            parsedTrip.status !== 'completed' &&
            new URLSearchParams(window.location.search).get('resume') === '1'
          ) {
            setCurrentScreen('active-trip');
          }
        }
      } catch (e) {
        console.warn('Failed to parse active trip from storage:', e);
      }
    };
    loadData();

    const handleResumeEvent = () => {
      try {
        const raw = localStorage.getItem(getUserActiveTripKey());
        if (raw) {
          const parsedTrip = JSON.parse(raw) as ActiveTripData;
          if (parsedTrip && parsedTrip.status !== 'completed') {
            setActiveTrip(parsedTrip);
            setCurrentScreen('active-trip');
          }
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener(RESUME_ACTIVE_TRIP_EVENT, handleResumeEvent);
    return () => {
      window.removeEventListener(RESUME_ACTIVE_TRIP_EVENT, handleResumeEvent);
    };
  }, []);

  const [activeItinerary, setActiveItinerary] = useState<any>(null);
  const [editingItineraryId, setEditingItineraryId] = useState<number | string | null>(null);
  const [activeTrip, setActiveTrip] = useState<ActiveTripData | null>(null);
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [tripStartTime, setTripStartTime] = useState<string>('');
  const [formDeparture, setFormDeparture] = useState<{
    name: string;
    address: string;
    lat?: number;
    lng?: number;
    regency?: string;
    isGps: boolean;
  }>({
    name: 'Stasiun Bogor',
    address: 'Jl. Nyi Raja Permas, Bogor Tengah',
    lat: -6.595,
    lng: 106.7972,
    regency: 'Bogor',
    isGps: false,
  });
  const [formDestinations, setFormDestinations] = useState<any[]>([]);
  const { strictGpsEnabled, checkinRadiusMeters } = useGpsPolicy();
  const [isAcquiringStartGps, setIsAcquiringStartGps] = useState(false);
  const [startTripGpsError, setStartTripGpsError] = useState<{
    kind: GpsErrorKind;
    pendingWaypoints?: RouteWaypoint[];
  } | null>(null);

  // Deteksi draft rencana perjalanan dari halaman Map atau seed destinasi dari Wishlist
  useEffect(() => {
    const loadDraftOrWishlistSeed = async () => {
      if (typeof window === 'undefined') return;
      try {
        const draftRaw = sessionStorage.getItem('jabarpleasure_draft_itinerary');
        if (draftRaw) {
          const draft = JSON.parse(draftRaw);
          sessionStorage.removeItem('jabarpleasure_draft_itinerary');
          if (draft.origin) {
            setFormDeparture(draft.origin);
          }
          if (draft.destinations && Array.isArray(draft.destinations)) {
            setFormDestinations(draft.destinations.slice(0, MAX_ITINERARY_DESTINATIONS));
          }
          if (draft.title) {
            setDraftTitle(draft.title);
          }
          setActiveItinerary(null);
          setCurrentScreen('itinerary-summary');
          return;
        }

        const wishlistSeed = consumeWishlistItinerarySeed();
        if (wishlistSeed && wishlistSeed.length > 0) {
          const storedLoc = getStoredUserLocation();
          setFormDeparture({
            name: storedLoc.name,
            address: storedLoc.regency || storedLoc.name,
            lat: storedLoc.lat,
            lng: storedLoc.lng,
            regency: storedLoc.regency,
            isGps: storedLoc.mode === 'gps',
          });
          setFormDestinations(wishlistSeed);
          setActiveItinerary(null);
          setCurrentScreen('destination-selection');
        }
      } catch (err) {
        console.warn('Error reading draft/wishlist itinerary from storage:', err);
      }
    };
    loadDraftOrWishlistSeed();
  }, []);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  const summaryWaypoints =
    activeItinerary?.items?.map((item: any, idx: number) => ({
      id: String(item.destination?.id || item.destination_id || idx),
      name: item.destination?.name || `Destinasi ${idx + 1}`,
      address: item.destination?.address || 'Jawa Barat',
      role:
        idx === 0
          ? 'Destinasi pertama'
          : idx === 1
          ? 'Destinasi kedua'
          : `Destinasi ke-${idx + 1}`,
      orderNumber: idx + 1,
      lat:
        typeof item.destination?.latitude === 'number'
          ? item.destination.latitude
          : parseFloat(item.destination?.latitude) || -6.595 - (idx + 1) * 0.015,
      lng:
        typeof item.destination?.longitude === 'number'
          ? item.destination.longitude
          : parseFloat(item.destination?.longitude) || 106.7972 + (idx + 1) * 0.015,
      image:
        item.destination?.cover_image_url ||
        item.destination?.cover_image ||
        item.destination?.image_url ||
        '/gedung-sate.jpg',
    })) ||
    (formDestinations.length > 0
      ? formDestinations.map((d: any, idx: number) => ({
          id: String(d.id),
          name: d.name,
          address: d.category || 'Jawa Barat',
          role:
            idx === 0
              ? 'Destinasi pertama'
              : idx === 1
              ? 'Destinasi kedua'
              : `Destinasi ke-${idx + 1}`,
          orderNumber: idx + 1,
          lat: d.lat || -6.595 - (idx + 1) * 0.015,
          lng: d.lng || 106.7972 + (idx + 1) * 0.015,
          image: d.image || '/gedung-sate.jpg',
        }))
      : undefined);

  const summaryOriginLat =
    activeItinerary?.departure_lat ||
    activeItinerary?.route_geojson?.properties?.departure_lat ||
    formDeparture.lat ||
    -6.595;

  const summaryOriginLng =
    activeItinerary?.departure_lng ||
    activeItinerary?.route_geojson?.properties?.departure_lng ||
    formDeparture.lng ||
    106.7972;

  const summaryOriginName =
    activeItinerary?.route_geojson?.properties?.departure_name ||
    activeItinerary?.departure_name ||
    formDeparture.name ||
    'Stasiun Bogor';

  const summaryTitle =
    activeItinerary?.title ||
    draftTitle ||
    (formDestinations.length > 0
      ? `Trip Seru di ${formDeparture.name}`
      : 'Sehari di Bogor');

  const launchActiveTrip = async (activeWaypoints?: RouteWaypoint[]) => {
    // Enforce single active trip rule: block starting a new trip while another trip is still in progress
    let existingInProgress: ActiveTripData | null =
      activeTrip && activeTrip.status !== 'completed' ? activeTrip : null;
    if (!existingInProgress && typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(getUserActiveTripKey());
        if (raw) {
          const parsed = JSON.parse(raw) as ActiveTripData;
          if (parsed && parsed.status !== 'completed') {
            existingInProgress = parsed;
          }
        }
      } catch {
        // ignore
      }
    }

    if (existingInProgress) {
      showToast(
        `Perjalanan "${existingInProgress.title}" masih berlangsung. Selesaikan perjalanan aktif terlebih dahulu sebelum memulai perjalanan baru.`,
        'error'
      );
      return;
    }

    const finalWaypoints =
      activeWaypoints && activeWaypoints.length > 0
        ? activeWaypoints
        : summaryWaypoints || [];

    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}.${now.getMinutes().toString().padStart(2, '0')} WIB`;

    if (!strictGpsEnabled) {
      setTripStartTime(timeStr);
      const newActive: ActiveTripData = {
        itineraryId: activeItinerary?.id,
        title: summaryTitle,
        originName: summaryOriginName,
        originLat: summaryOriginLat,
        originLng: summaryOriginLng,
        startTime: timeStr,
        waypoints: finalWaypoints,
        currentStopIndex: 0,
        status: 'in_progress',
      };
      setActiveTrip(newActive);
      if (typeof window !== 'undefined') {
        localStorage.setItem(getUserActiveTripKey(), JSON.stringify(newActive));
        notifyActiveTripUpdated();
      }
      showToast('Memulai perjalanan! Membuka panduan rute...', 'info');
      setCurrentScreen('active-trip');
      return;
    }

    // Strict GPS mode: capture real device GPS as the trip's official start point
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStartTripGpsError({ kind: 'unsupported', pendingWaypoints: finalWaypoints });
      return;
    }

    setStartTripGpsError(null);
    setIsAcquiringStartGps(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const gpsLat = position.coords.latitude;
        const gpsLng = position.coords.longitude;
        const gpsOriginName = 'Titik Mulai GPS Perangkat';

        setFormDeparture((prev) => ({
          ...prev,
          name: gpsOriginName,
          address: `Koordinat GPS (${gpsLat.toFixed(5)}, ${gpsLng.toFixed(5)})`,
          lat: gpsLat,
          lng: gpsLng,
          isGps: true,
        }));

        // Persist captured start point to backend itinerary if saved
        const targetItinId = activeItinerary?.id;
        if (targetItinId && getAuthToken()) {
          try {
            await updateItinerary(targetItinId, {
              departure_lat: gpsLat,
              departure_lng: gpsLng,
              departure_name: gpsOriginName,
            });
          } catch (e) {
            console.warn('Failed syncing Strict GPS start point to backend itinerary:', e);
          }
        }

        setTripStartTime(timeStr);
        const newActive: ActiveTripData = {
          itineraryId: targetItinId,
          title: summaryTitle,
          originName: gpsOriginName,
          originLat: gpsLat,
          originLng: gpsLng,
          startTime: timeStr,
          waypoints: finalWaypoints,
          currentStopIndex: 0,
          status: 'in_progress',
        };
        setActiveTrip(newActive);
        if (typeof window !== 'undefined') {
          localStorage.setItem(getUserActiveTripKey(), JSON.stringify(newActive));
          notifyActiveTripUpdated();
        }
        setIsAcquiringStartGps(false);
        showToast('Titik awal GPS dikunci! Memulai perjalanan...', 'success');
        setCurrentScreen('active-trip');
      },
      (err) => {
        setIsAcquiringStartGps(false);
        setStartTripGpsError({
          kind: classifyGeolocationError(err),
          pendingWaypoints: finalWaypoints,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  return (
    <MobileShell activeScreen={currentScreen}>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* 1. Halaman Utama Rencana */}
      {currentScreen === 'itinerary' && (
        <ItineraryScreen
          activeTrip={activeTrip}
          onResumeActiveTrip={() => setCurrentScreen('active-trip')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          onCreatePlan={() => {
            setActiveItinerary(null);
            setEditingItineraryId(null);
            setFormDestinations([]);
            setDraftTitle('');
            setCurrentScreen('departure-location');
          }}
          onViewPlan={(plan) => {
            const raw = plan.rawItinerary;
            setActiveItinerary(raw || plan);
            setEditingItineraryId(raw?.id ?? plan.id ?? null);
            setDraftTitle(raw?.title || plan.title || '');
            const depName =
              raw?.route_geojson?.properties?.departure_name ||
              (raw as { departure_name?: string } | undefined)?.departure_name ||
              'Titik Keberangkatan';
            setFormDeparture({
              name: depName,
              address: depName === 'Titik Keberangkatan' ? 'Jawa Barat' : depName,
              lat:
                raw?.departure_lat ??
                raw?.route_geojson?.properties?.departure_lat ??
                -6.595,
              lng:
                raw?.departure_lng ??
                raw?.route_geojson?.properties?.departure_lng ??
                106.7972,
              regency: raw?.route_geojson?.properties?.departure_name || 'Jawa Barat',
              isGps: false,
            });
            setFormDestinations(mapItineraryItemsToDestinationOptions(raw));
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={favoritCount}
        />
      )}

      {/* 2. Form Langkah 1: Titik Keberangkatan */}
      {currentScreen === 'departure-location' && (
        <DepartureLocationScreen
          initialLocation={formDeparture}
          strictGpsEnabled={strictGpsEnabled}
          onBack={() => setCurrentScreen('itinerary')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          onNext={(location) => {
            setFormDeparture(location);
            setCurrentScreen('destination-selection');
          }}
          wishlistCount={favoritCount}
        />
      )}

      {/* 3. Form Langkah 2: Pemilihan Destinasi */}
      {currentScreen === 'destination-selection' && (
        <DestinationSelectionScreen
          initialSelectedDestinations={formDestinations}
          originName={formDeparture.name}
          originAddress={formDeparture.address}
          originLat={formDeparture.lat}
          originLng={formDeparture.lng}
          originRegency={formDeparture.regency}
          onBack={() => setCurrentScreen('departure-location')}
          onChangeOrigin={() => setCurrentScreen('departure-location')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          onFinishSelection={(selected) => {
            setFormDestinations(selected.slice(0, MAX_ITINERARY_DESTINATIONS));
            setActiveItinerary(null);
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={favoritCount}
        />
      )}

      {/* 4. Form Langkah 3: Ringkasan Rencana */}
      {currentScreen === 'itinerary-summary' && (
        <ItinerarySummaryScreen
          originName={summaryOriginName}
          originLat={summaryOriginLat}
          originLng={summaryOriginLng}
          planTitle={summaryTitle}
          waypoints={summaryWaypoints}
          isAlreadySaved={Boolean(activeItinerary?.id)}
          strictGpsEnabled={strictGpsEnabled}
          onBack={() => setCurrentScreen(activeItinerary ? 'itinerary' : 'destination-selection')}
          onEditDestinations={(currentWaypoints) => {
            const existingFromRaw = activeItinerary
              ? mapItineraryItemsToDestinationOptions(activeItinerary)
              : [];
            const mergedExisting =
              existingFromRaw.length > 0 ? existingFromRaw : formDestinations;
            const synced = mapWaypointsToDestinationOptions(
              currentWaypoints,
              mergedExisting
            );
            if (activeItinerary?.id) {
              setEditingItineraryId(activeItinerary.id);
              if (activeItinerary.title) setDraftTitle(activeItinerary.title);
            }
            setFormDeparture((prev) => ({
              ...prev,
              name: summaryOriginName,
              lat: summaryOriginLat,
              lng: summaryOriginLng,
            }));
            setFormDestinations(synced);
            setCurrentScreen('destination-selection');
          }}
          onDeleteTrip={async () => {
            const idToDelete = activeItinerary?.id || editingItineraryId;
            if (idToDelete) {
              try {
                await deleteItinerary(idToDelete);
              } catch (e) {
                console.warn('Failed to delete itinerary from API:', e);
              }
            }
            setActiveItinerary(null);
            setEditingItineraryId(null);
            setFormDestinations([]);
            setDraftTitle('');
            showToast('Rencana perjalanan berhasil dihapus', 'info');
            setCurrentScreen('itinerary');
          }}
          onSaveTrip={async (customTitle, savedWaypoints?: RouteWaypoint[]) => {
            const orderedStops = savedWaypoints && savedWaypoints.length > 0 ? savedWaypoints : formDestinations;
            if (!activeItinerary && orderedStops.length > 0) {
              try {
                const destIds = orderedStops
                  .map((d: any) => parseInt(d.id, 10))
                  .filter((id: number) => !isNaN(id));

                // Pre-calculate real OSRM road route geometry following the exact current waypoint order
                let routeGeojson: any = null;
                try {
                  const originCoord: [number, number] = [formDeparture.lat || -6.595, formDeparture.lng || 106.7972];
                  const destCoords: [number, number][] = orderedStops
                    .filter((d: any) => (d.latitude || d.lat) && (d.longitude || d.lng))
                    .map((d: any) => [
                      parseFloat(d.latitude || d.lat),
                      parseFloat(d.longitude || d.lng),
                    ]);

                  if (destCoords.length > 0) {
                    const roadRes = await fetchRoadRoute([originCoord, ...destCoords]);
                    if ((roadRes?.geojson?.coordinates?.length ?? 0) >= 2) {
                      routeGeojson = {
                        type: 'Feature',
                        properties: {
                          departure_name: formDeparture.name || 'Titik Keberangkatan',
                          distance_km: roadRes.distanceKm,
                          duration_minutes: roadRes.durationMinutes,
                        },
                        geometry: roadRes.geojson,
                      };
                    }
                  }
                } catch (routeErr) {
                  console.warn('Failed calculating OSRM road route for itinerary save:', routeErr);
                }

                const payload = {
                  title: customTitle || summaryTitle,
                  departure_lat: formDeparture.lat || -6.595,
                  departure_lng: formDeparture.lng || 106.7972,
                  departure_name: formDeparture.name,
                  route_geojson: routeGeojson,
                  destinations: destIds.length > 0 ? destIds : [1],
                };

                const saved = editingItineraryId
                  ? await updateItinerary(editingItineraryId, payload)
                  : await createItinerary(payload);

                if (saved) {
                  setActiveItinerary(saved);
                }
                setEditingItineraryId(null);
              } catch (e) {
                console.warn('Save trip error:', e);
              }
            }
            showToast('Rencana perjalanan berhasil disimpan!', 'success');
            setCurrentScreen('saved-plan');
          }}
          onStartTrip={(activeWaypoints?: RouteWaypoint[]) => {
            void launchActiveTrip(activeWaypoints);
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          wishlistCount={favoritCount}
        />
      )}

      {/* 5. Rencana Berhasil Tersimpan */}
      {currentScreen === 'saved-plan' && (
        <SavedPlanScreen
          originName={summaryOriginName}
          originAddress={formDeparture.address}
          originLat={summaryOriginLat}
          originLng={summaryOriginLng}
          planTitle={summaryTitle}
          waypoints={summaryWaypoints}
          onBackToRencana={() => setCurrentScreen('itinerary')}
          onStartTrip={() => {
            void launchActiveTrip(summaryWaypoints);
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          wishlistCount={favoritCount}
        />
      )}

      {/* 6. Perjalanan Aktif */}
      {currentScreen === 'active-trip' && (
        <ActiveTripScreen
          itineraryId={activeTrip?.itineraryId ?? activeItinerary?.id}
          strictGpsEnabled={strictGpsEnabled}
          checkinRadiusMeters={checkinRadiusMeters}
          originName={activeTrip?.originName || summaryOriginName}
          originLat={activeTrip?.originLat || summaryOriginLat}
          originLng={activeTrip?.originLng || summaryOriginLng}
          planTitle={activeTrip?.title || summaryTitle}
          startTime={activeTrip?.startTime || tripStartTime}
          waypoints={activeTrip?.waypoints && activeTrip.waypoints.length > 0 ? activeTrip.waypoints : (summaryWaypoints || [])}
          initialStopIndex={activeTrip?.currentStopIndex || 0}
          onProgressChange={(stopIndex) => {
            setActiveTrip((prev) => {
              if (!prev) return null;
              const updated: ActiveTripData = { ...prev, currentStopIndex: stopIndex };
              if (typeof window !== 'undefined') {
                localStorage.setItem(getUserActiveTripKey(), JSON.stringify(updated));
                notifyActiveTripUpdated();
              }
              return updated;
            });
          }}
          onBack={() => {
            if (activeTrip?.status === 'completed') {
              setActiveTrip(null);
              setActiveItinerary(null);
              setFormDestinations([]);
              setDraftTitle('');
              if (typeof window !== 'undefined') {
                localStorage.removeItem(getUserActiveTripKey());
                notifyActiveTripUpdated();
              }
            }
            setCurrentScreen('itinerary');
          }}
          onFinishTrip={async (visitedCount) => {
            const currentWps = activeTrip?.waypoints && activeTrip.waypoints.length > 0 ? activeTrip.waypoints : (summaryWaypoints || []);
            const count = typeof visitedCount === 'number' ? visitedCount : (currentWps?.length || 1);
            const now = new Date();
            const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
            const completedDateWithDay = now.toLocaleDateString('id-ID', {
              weekday: 'long',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });

            // Clean location: never display "Lokasi GPS Anda", use actual place name
            let cleanOrigin = (activeTrip?.originName || summaryOriginName)
              .replace(/lokasi gps anda/gi, '')
              .replace(/titik keberangkatan/gi, '')
              .trim();
            if (!cleanOrigin) {
              cleanOrigin = currentWps?.[0]?.name ? `${currentWps[0].name.split(' ')[0]}` : 'Bogor';
            }
            if (!cleanOrigin.toLowerCase().includes('jawa barat')) {
              cleanOrigin += ', Jawa Barat';
            }

            // Move plan in backend if activeItinerary exists, otherwise persist completed trip so timelapse resolves via DB
            let itId = activeItinerary?.id || activeTrip?.itineraryId;
            if (itId) {
              try {
                await completeItinerary(itId);
              } catch (e) {
                console.warn('Failed to mark itinerary as completed on backend:', e);
              }
            } else if (currentWps && currentWps.length > 0) {
              const visitedWps = currentWps.slice(0, count);
              const destIds = visitedWps
                .map((w: any) => parseInt(String(w.id), 10))
                .filter((id: number) => !isNaN(id) && id > 0)
                .slice(0, MAX_ITINERARY_DESTINATIONS);
              if (destIds.length > 0) {
                try {
                  const created = await createItinerary({
                    title: activeTrip?.title || summaryTitle,
                    departure_lat: activeTrip?.originLat ?? summaryOriginLat,
                    departure_lng: activeTrip?.originLng ?? summaryOriginLng,
                    departure_name: activeTrip?.originName || summaryOriginName,
                    status: 'completed',
                    destinations: destIds,
                  });
                  if (created?.id) itId = created.id;
                } catch (e) {
                  console.warn('Failed saving completed local trip to backend:', e);
                }
              }
            }

            const newHistoryItem: TripItem = {
              id: itId ? `trip-${itId}` : `trip-${Date.now()}`,
              title: activeTrip?.title || summaryTitle,
              category: 'Rencana Perjalanan',
              status: 'Selesai',
              duration: '1 hari',
              dateRange: dateStr,
              location: cleanOrigin,
              originName: activeTrip?.originName || summaryOriginName,
              originLat: activeTrip?.originLat ?? summaryOriginLat,
              originLng: activeTrip?.originLng ?? summaryOriginLng,
              completedDate: completedDateWithDay,
              stats: {
                destinations: count,
                photos: 0,
                video: 0,
              },
              initials: ['JP'],
              image: (currentWps && currentWps[0] && (currentWps[0] as any).image) || '/tugu-kujang.jpg',
              destinations: (currentWps || []).slice(0, count).map((w: any, idx: number) => ({
                id: w.id,
                name: w.name,
                category: w.category || 'Wisata Jawa Barat',
                lat: typeof w.lat === 'number' ? w.lat : undefined,
                lng: typeof w.lng === 'number' ? w.lng : undefined,
                time: `${dateStr} • Selesai`,
                status: 'Sudah dikunjungi',
                photoCount: 0,
                image: (w as any).image || '/tugu-kujang.jpg',
                location: w.address || cleanOrigin,
                visitDate: dateStr,
                visitTime: 'Selesai',
                notes: `Kunjungan ke-${idx + 1} rencana perjalanan ${activeTrip?.title || summaryTitle}`,
                photos: [],
              })),
            };

            setHistoryTrips((prev) => {
              const updated = [newHistoryItem, ...prev.filter((p) => p.id !== newHistoryItem.id)];
              if (typeof window !== 'undefined') {
                try {
                  const userKey = getUserTripHistoryKey();
                  localStorage.setItem(userKey, JSON.stringify(updated));
                } catch (e) {
                  console.warn('Error saving trip history to storage:', e);
                }
              }
              return updated;
            });

            // Mark activeTrip completed and remove from storage so it won't show in "Sedang Berjalan"
            setActiveTrip((prev) => (prev ? { ...prev, status: 'completed' } : null));
            if (typeof window !== 'undefined') {
              localStorage.removeItem(getUserActiveTripKey());
              notifyActiveTripUpdated();
            }

            showToast(`Perjalanan selesai (${count} destinasi) dan berhasil dipindahkan ke Riwayat!`, 'success');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => router.push('/profile')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onWishlistClick={() => router.push('/home?tab=wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {/* Strict GPS Start-Point Loading & Error Alert Modal */}
      {(isAcquiringStartGps || startTripGpsError) && (
        <div className="fixed inset-0 z-[9999] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-[400px]">
            {isAcquiringStartGps ? (
              <div className="bg-white rounded-2xl p-6 shadow-2xl border border-gray-100 flex flex-col items-center text-center gap-3">
                <div className="w-12 h-12 rounded-full bg-[#EEF0FF] text-[#4941EC] flex items-center justify-center animate-pulse">
                  <svg className="w-6 h-6 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Mengunci Titik Awal GPS...</h3>
                  <p className="text-xs text-gray-500 mt-1">
                    Mode Strict GPS aktif. Mengambil koordinat perangkat sebagai titik mulai perjalanan Anda.
                  </p>
                </div>
              </div>
            ) : startTripGpsError ? (
              <GpsStatusAlert
                kind={startTripGpsError.kind}
                contextLabel="memulai perjalanan dan merekam titik awal"
                onRetry={() => void launchActiveTrip(startTripGpsError.pendingWaypoints)}
                onClose={() => setStartTripGpsError(null)}
              />
            ) : null}
          </div>
        </div>
      )}
    </MobileShell>
  );
}
