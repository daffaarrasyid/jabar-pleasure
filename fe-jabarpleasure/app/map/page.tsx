'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import MobileShell from '@/components/layout/MobileShell';
import MapScreen from '@/components/map/MapScreen';
import WishlistScreen from '@/components/wishlist/WishlistScreen';
import ProfileScreen from '@/components/profile/ProfileScreen';
import ItineraryScreen from '@/components/itinerary/ItineraryScreen';
import DepartureLocationScreen from '@/components/itinerary/DepartureLocationScreen';
import DestinationSelectionScreen from '@/components/itinerary/DestinationSelectionScreen';
import ItinerarySummaryScreen, { RouteWaypoint } from '@/components/itinerary/ItinerarySummaryScreen';
import SavedPlanScreen from '@/components/itinerary/SavedPlanScreen';
import ActiveTripScreen from '@/components/itinerary/ActiveTripScreen';
import TripHistoryScreen from '@/components/history/TripHistoryScreen';
import TripDetailScreen from '@/components/history/TripDetailScreen';
import DestinationDocScreen from '@/components/history/DestinationDocScreen';
import TripShowcaseScreen from '@/components/history/TripShowcaseScreen';
import { TripItem, DestinationItem } from '@/components/history/historyData';
import Toast from '@/components/ui/Toast';
import DestinationDetailModal, { DestinationDetailData } from '@/components/ui/DestinationDetailModal';
import { createItinerary, updateItinerary, deleteItinerary, completeItinerary } from '@/lib/api';
import { getAuthToken, removeAuthToken, getUserTripHistoryKey } from '@/lib/auth';
import { getStoredUserLocation } from '@/lib/locationStorage';
import { fetchRoadRoute } from '@/lib/routing';
import {
  MAX_ITINERARY_DESTINATIONS,
  mapItineraryItemsToDestinationOptions,
  mapWaypointsToDestinationOptions,
} from '@/lib/wishlistSeed';

export default function MapPage() {
  const router = useRouter();
  const [currentScreen, setCurrentScreen] = useState<
    | 'map'
    | 'wishlist'
    | 'profile'
    | 'itinerary'
    | 'departure-location'
    | 'destination-selection'
    | 'itinerary-summary'
    | 'saved-plan'
    | 'active-trip'
    | 'trip-history'
    | 'trip-detail'
    | 'destination-doc'
    | 'trip-showcase'
  >('map');
  const [selectedTrip, setSelectedTrip] = useState<TripItem | undefined>(undefined);
  const [selectedDestination, setSelectedDestination] = useState<DestinationItem | undefined>(undefined);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [favoritCount, setFavoritCount] = useState<number>(0);
  const [detailDestination, setDetailDestination] = useState<DestinationDetailData | null>(null);

  // History trips persistent in-memory / local storage
  const [historyTrips, setHistoryTrips] = useState<TripItem[]>([]);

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
        const storedWishlist = sessionStorage.getItem('jp_cached_wishlists');
        if (storedWishlist) {
          const parsed = JSON.parse(storedWishlist);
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
    };
    loadData();
  }, []);

  // Active itinerary & Multi-step form state
  const [activeItinerary, setActiveItinerary] = useState<any>(null);
  const [editingItineraryId, setEditingItineraryId] = useState<number | string | null>(null);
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
    (formDestinations.length > 0
      ? `Trip Seru di ${formDeparture.name}`
      : 'Sehari di Bogor');

  return (
    <MobileShell activeScreen={currentScreen}>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      {currentScreen === 'map' && (
        <MapScreen
          onNavigateToHome={() => router.push('/home')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          onProfileClick={() => router.push('/profile')}
          onNavigateToRencana={(createdItinerary, selectedDestinations, userDeparture) => {
            if (selectedDestinations && selectedDestinations.length > 0) {
              const draftPlan = {
                origin: userDeparture || {
                  name: 'Lokasi Terkini',
                  address: 'Jawa Barat',
                  lat: -6.595,
                  lng: 106.7972,
                  regency: 'Bogor',
                  isGps: false,
                },
                destinations: selectedDestinations.map((item) => ({
                  id: String(item.id),
                  name: item.name,
                  category: item.category || 'Wisata',
                  distanceFromStart: item.distance || '1 km dari titik awal',
                  distanceKm: parseFloat(item.distance) || 1.5,
                  inWishlist: false,
                  tag: item.category || 'Wisata',
                  description: `${item.name} di ${item.regency}`,
                  visitsMonth: `${item.visitorsCount || 0} pengunjung`,
                  popularityTag: item.regency || 'Jawa Barat',
                  image: item.image || '/gedung-sate.jpg',
                  visitorsCount: item.visitorsCount,
                  lat: item.coordinates?.[0],
                  lng: item.coordinates?.[1],
                })),
                title:
                  selectedDestinations.length === 1
                    ? `Jelajah ${selectedDestinations[0].name}`
                    : `Rencana Trip di ${userDeparture?.name || 'Jawa Barat'}`,
              };
              if (typeof window !== 'undefined') {
                sessionStorage.setItem('jabarpleasure_draft_itinerary', JSON.stringify(draftPlan));
              }
              router.push('/rencana?summary=true');
            } else if (createdItinerary) {
              setActiveItinerary(createdItinerary);
              showToast('Rencana perjalanan berhasil disimpan!', 'success');
              setCurrentScreen('itinerary-summary');
            } else {
              router.push('/rencana');
            }
          }}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onSaveToWishlist={(count) => {
            setFavoritCount(count);
            showToast('Destinasi berhasil disimpan ke Favorit / Wishlist!', 'success');
          }}
          favoritBadgeCount={favoritCount}
        />
      )}
      {currentScreen === 'wishlist' && (
        <WishlistScreen
          onBack={() => setCurrentScreen('map')}
          onWishlistClick={() => showToast('Anda sedang berada di halaman Wishlist', 'info')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onCreateItinerary={(selectedDestinations) => {
            if (selectedDestinations.length > 0) {
              const storedLoc = getStoredUserLocation();
              setFormDeparture({
                name: storedLoc.name,
                address: storedLoc.regency || storedLoc.name,
                lat: storedLoc.lat,
                lng: storedLoc.lng,
                regency: storedLoc.regency,
                isGps: storedLoc.mode === 'gps',
              });
              setFormDestinations(selectedDestinations);
              setActiveItinerary(null);
              setEditingItineraryId(null);
              setCurrentScreen('destination-selection');
            } else {
              setCurrentScreen('departure-location');
            }
          }}
          onItemClick={(item) => setDetailDestination(item)}
          wishlistCount={favoritCount}
          activeTab="peta"
        />
      )}
      {currentScreen === 'profile' && (
        <ProfileScreen
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToWishlist={() => setCurrentScreen('wishlist')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onLogout={() => {
            showToast('Anda telah keluar dari akun.', 'info');
            router.push('/');
          }}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'itinerary' && (
        <ItineraryScreen
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          onCreatePlan={() => {
            setActiveItinerary(null);
            setEditingItineraryId(null);
            setFormDestinations([]);
            setCurrentScreen('departure-location');
          }}
          onViewPlan={(plan) => {
            const raw = plan.rawItinerary;
            setActiveItinerary(raw || plan);
            setEditingItineraryId(raw?.id ?? plan.id ?? null);
            const depName =
              raw?.route_geojson?.properties?.departure_name ||
              (raw as { departure_name?: string } | undefined)?.departure_name ||
              formDeparture.name;
            setFormDeparture({
              name: depName,
              address: depName,
              lat: raw?.departure_lat ?? raw?.route_geojson?.properties?.departure_lat ?? formDeparture.lat,
              lng: raw?.departure_lng ?? raw?.route_geojson?.properties?.departure_lng ?? formDeparture.lng,
              regency: depName,
              isGps: false,
            });
            setFormDestinations(mapItineraryItemsToDestinationOptions(raw));
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'departure-location' && (
        <DepartureLocationScreen
          initialLocation={formDeparture}
          onBack={() => setCurrentScreen('itinerary')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          onNext={(location) => {
            setFormDeparture(location);
            setCurrentScreen('destination-selection');
          }}
          wishlistCount={favoritCount}
        />
      )}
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
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          onFinishSelection={(selected) => {
            setFormDestinations(selected.slice(0, MAX_ITINERARY_DESTINATIONS));
            setActiveItinerary(null);
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'itinerary-summary' && (
        <ItinerarySummaryScreen
          originName={summaryOriginName}
          originLat={summaryOriginLat}
          originLng={summaryOriginLng}
          planTitle={summaryTitle}
          waypoints={summaryWaypoints}
          onBack={() => setCurrentScreen(activeItinerary ? 'itinerary' : 'destination-selection')}
          onEditDestinations={(currentWaypoints) => {
            const existingFromRaw = activeItinerary
              ? mapItineraryItemsToDestinationOptions(activeItinerary)
              : [];
            const synced = mapWaypointsToDestinationOptions(
              currentWaypoints,
              existingFromRaw.length > 0 ? existingFromRaw : formDestinations
            );
            if (activeItinerary?.id) {
              setEditingItineraryId(activeItinerary.id);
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
            showToast('Rencana perjalanan berhasil dihapus', 'info');
            setCurrentScreen('itinerary');
          }}
          isAlreadySaved={Boolean(activeItinerary?.id)}
          onSaveTrip={async (customTitle, savedWaypoints?: RouteWaypoint[]) => {
            const orderedStops = savedWaypoints && savedWaypoints.length > 0 ? savedWaypoints : formDestinations;
            if (!activeItinerary && orderedStops.length > 0) {
              try {
                const destIds = orderedStops
                  .map((d: any) => parseInt(d.id, 10))
                  .filter((id: number) => !isNaN(id));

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
                    if (roadRes?.geojson?.coordinates?.length >= 2) {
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
                  console.warn('Failed calculating OSRM road route:', routeErr);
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
            if (activeWaypoints && activeWaypoints.length > 0 && !activeItinerary) {
              setFormDestinations(
                activeWaypoints.map((w) => ({
                  id: w.id,
                  name: w.name,
                  category: w.address,
                  lat: w.lat,
                  lng: w.lng,
                }))
              );
            }
            const now = new Date();
            const timeStr = `${now.getHours().toString().padStart(2, '0')}.${now.getMinutes().toString().padStart(2, '0')} WIB`;
            setTripStartTime(timeStr);
            showToast('Memulai perjalanan! Membuka panduan rute...', 'info');
            setCurrentScreen('active-trip');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'saved-plan' && (
        <SavedPlanScreen
          originName={summaryOriginName}
          originAddress={formDeparture.address}
          originLat={summaryOriginLat}
          originLng={summaryOriginLng}
          planTitle={summaryTitle}
          waypoints={summaryWaypoints}
          onBackToRencana={() => setCurrentScreen('itinerary')}
          onStartTrip={(activeWaypoints?: RouteWaypoint[]) => {
            if (activeWaypoints && activeWaypoints.length > 0 && !activeItinerary) {
              setFormDestinations(
                activeWaypoints.map((w) => ({
                  id: w.id,
                  name: w.name,
                  category: w.address,
                  lat: w.lat,
                  lng: w.lng,
                }))
              );
            }
            const now = new Date();
            const timeStr = `${now.getHours().toString().padStart(2, '0')}.${now.getMinutes().toString().padStart(2, '0')} WIB`;
            setTripStartTime(timeStr);
            showToast('Memulai perjalanan! Membuka panduan rute...', 'info');
            setCurrentScreen('active-trip');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'active-trip' && (
        <ActiveTripScreen
          originName={summaryOriginName}
          originLat={summaryOriginLat}
          originLng={summaryOriginLng}
          planTitle={summaryTitle}
          startTime={tripStartTime}
          waypoints={summaryWaypoints}
          onBack={() => setCurrentScreen('itinerary')}
          onFinishTrip={async (visitedCount) => {
            const count = typeof visitedCount === 'number' ? visitedCount : (summaryWaypoints?.length || 1);
            const now = new Date();
            const dateStr = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
            const itId = activeItinerary?.id;
            if (itId) {
              try {
                await completeItinerary(itId);
              } catch (e) {
                console.warn('Failed to mark itinerary as completed on backend:', e);
              }
            }

            const newHistoryItem: TripItem = {
              id: itId ? `trip-${itId}` : `trip-${Date.now()}`,
              title: summaryTitle,
              category: 'Rencana Perjalanan',
              status: 'Selesai',
              duration: '1 hari',
              dateRange: dateStr,
              location: `${summaryOriginName}, Jawa Barat`,
              originName: summaryOriginName,
              originLat: summaryOriginLat,
              originLng: summaryOriginLng,
              completedDate: dateStr,
              stats: {
                destinations: count,
                photos: 0,
                video: 0,
              },
              initials: ['JP'],
              image: (summaryWaypoints && summaryWaypoints[0] && (summaryWaypoints[0] as any).image) || '/tugu-kujang.jpg',
              destinations: (summaryWaypoints || []).slice(0, count).map((w: any, idx: number) => ({
                id: w.id,
                name: w.name,
                category: w.category || 'Wisata Jawa Barat',
                lat: typeof w.lat === 'number' ? w.lat : undefined,
                lng: typeof w.lng === 'number' ? w.lng : undefined,
                time: `${dateStr} • Selesai`,
                status: 'Sudah dikunjungi',
                photoCount: 0,
                image: (w as any).image || '/tugu-kujang.jpg',
                location: w.address || summaryOriginName,
                visitDate: dateStr,
                visitTime: 'Selesai',
                notes: `Kunjungan ke-${idx + 1} rencana perjalanan ${summaryTitle}`,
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

            showToast(`Perjalanan selesai (${count} destinasi) dan berhasil disimpan ke Riwayat!`, 'success');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToRiwayat={() => setCurrentScreen('trip-history')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'trip-history' && (
        <TripHistoryScreen
          trips={historyTrips}
          onSelectTrip={(trip) => {
            setSelectedTrip(trip);
            setCurrentScreen('trip-detail');
          }}
          onViewShowcase={(trip) => {
            setSelectedTrip(trip);
            setCurrentScreen('trip-showcase');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'trip-detail' && (
        <TripDetailScreen
          trip={selectedTrip}
          onBack={() => setCurrentScreen('trip-history')}
          onSelectDestination={(dest) => {
            setSelectedDestination(dest);
            setCurrentScreen('destination-doc');
          }}
          onViewTimelapse={(t) => {
            setSelectedTrip(t);
            setCurrentScreen('trip-showcase');
          }}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'destination-doc' && (
        <DestinationDocScreen
          trip={selectedTrip}
          destination={selectedDestination}
          onBack={() => setCurrentScreen('trip-detail')}
          onViewShowcase={() => setCurrentScreen('trip-showcase')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {currentScreen === 'trip-showcase' && (
        <TripShowcaseScreen
          trip={selectedTrip}
          onBack={() => setCurrentScreen('destination-doc')}
          onNavigateToHome={() => router.push('/home')}
          onNavigateToRencana={() => setCurrentScreen('itinerary')}
          onNavigateToMap={() => setCurrentScreen('map')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onWishlistClick={() => setCurrentScreen('wishlist')}
          wishlistCount={favoritCount}
        />
      )}
      {/* Destination Detail Popup Modal */}
      <DestinationDetailModal
        isOpen={!!detailDestination}
        destination={detailDestination}
        onClose={() => setDetailDestination(null)}
        onStartTrip={() => {
          setDetailDestination(null);
          setCurrentScreen('map');
        }}
        onToggleWishlist={(_, isSaved) => {
          setFavoritCount((prev) => (isSaved ? prev + 1 : Math.max(0, prev - 1)));
        }}
      />
    </MobileShell>
  );
}
