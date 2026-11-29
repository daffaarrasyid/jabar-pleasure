'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MobileShell from '@/components/layout/MobileShell';
import HomeScreen from '@/components/home/HomeScreen';
import WishlistScreen from '@/components/wishlist/WishlistScreen';
import ProfileScreen, { UserProfileData } from '@/components/profile/ProfileScreen';
import ItineraryScreen, { SavedItinerary } from '@/components/itinerary/ItineraryScreen';
import DepartureLocationScreen from '@/components/itinerary/DepartureLocationScreen';
import DestinationSelectionScreen, { DestinationOption } from '@/components/itinerary/DestinationSelectionScreen';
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
import { getAuthToken, removeAuthToken, getUserTripHistoryKey } from '@/lib/auth';
import { createItinerary, updateItinerary, deleteItinerary, completeItinerary, getWishlists } from '@/lib/api';
import { getStoredUserLocation } from '@/lib/locationStorage';
import { fetchRoadRoute } from '@/lib/routing';
import {
  MAX_ITINERARY_DESTINATIONS,
  mapItineraryItemsToDestinationOptions,
  mapWaypointsToDestinationOptions,
} from '@/lib/wishlistSeed';

type HomeScreenState =
  | 'home'
  | 'top-destinations'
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
  | 'trip-showcase';

function getScreenFromTab(tab: string | null): HomeScreenState {
  if (tab === 'rencana' || tab === 'itinerary') return 'itinerary';
  if (tab === 'riwayat' || tab === 'history') return 'trip-history';
  if (tab === 'wishlist' || tab === 'favorit') return 'wishlist';
  if (tab === 'profil' || tab === 'profile') return 'profile';
  return 'home';
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');

  const [lastTabParam, setLastTabParam] = useState<string | null>(tabParam);
  const [screenOverride, setScreenOverride] = useState<HomeScreenState | null>(null);

  if (tabParam !== lastTabParam) {
    setLastTabParam(tabParam);
    setScreenOverride(getScreenFromTab(tabParam));
  }

  const currentScreen = screenOverride ?? getScreenFromTab(tabParam);
  const setCurrentScreen = (s: HomeScreenState) => setScreenOverride(s);

  const [previousScreen, setPreviousScreen] = useState<HomeScreenState>('home');
  const [savedWishlistCount, setSavedWishlistCount] = useState<number>(0);

  React.useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      removeAuthToken();
      router.replace('/auth');
    }
  }, [router]);

  React.useEffect(() => {
    let isMounted = true;

    const loadCached = async () => {
      try {
        const stored = sessionStorage.getItem('jp_cached_wishlists');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && isMounted) {
            setSavedWishlistCount(parsed.length);
          }
        }
      } catch {
        // ignore
      }
    };
    loadCached();

    getWishlists()
      .then((items) => {
        if (!isMounted) return;
        const count = items?.length || 0;
        setSavedWishlistCount(count);
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('jp_cached_wishlists', JSON.stringify(items || []));
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);
  const [globalDetailDestination, setGlobalDetailDestination] = useState<DestinationDetailData | null>(null);
  const [selectedOrigin, setSelectedOrigin] = useState<string>('Stasiun Bogor');
  const [selectedDepartureLoc, setSelectedDepartureLoc] = useState<{
    name: string;
    address: string;
    lat?: number;
    lng?: number;
    regency?: string;
  }>({
    name: 'Stasiun Bogor',
    address: 'Jl. Nyi Raja Permas, Bogor Tengah',
    lat: -6.595,
    lng: 106.7972,
    regency: 'Bogor',
  });
  const [activeItinerary, setActiveItinerary] = useState<any>(null);
  const [editingItineraryId, setEditingItineraryId] = useState<number | string | null>(null);
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [formDestinations, setFormDestinations] = useState<any[]>([]);
  const [historyTrips, setHistoryTrips] = useState<TripItem[]>([]);

  React.useEffect(() => {
    const loadStoredHistory = async () => {
      try {
        localStorage.removeItem('jabarpleasure_trip_history');
        const userKey = getUserTripHistoryKey();
        const stored = localStorage.getItem(userKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setHistoryTrips(parsed.filter((item: TripItem) => item.id !== 'bandung-trip'));
          }
        }
      } catch (e) {
        console.warn('Error reading trip history from storage:', e);
      }
    };
    loadStoredHistory();
  }, []);
  const [tripStartTime, setTripStartTime] = useState<string>('');
  const [selectedTrip, setSelectedTrip] = useState<TripItem | undefined>(undefined);
  const [selectedDestination, setSelectedDestination] = useState<DestinationItem | undefined>(undefined);
  const [toast, setToast] = useState<{
    message: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);

  const homeWaypoints =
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

  const homeOriginLat =
    activeItinerary?.departure_lat ||
    activeItinerary?.route_geojson?.properties?.departure_lat ||
    selectedDepartureLoc.lat ||
    -6.595;

  const homeOriginLng =
    activeItinerary?.departure_lng ||
    activeItinerary?.route_geojson?.properties?.departure_lng ||
    selectedDepartureLoc.lng ||
    106.7972;

  const homeOriginName =
    activeItinerary?.route_geojson?.properties?.departure_name ||
    activeItinerary?.departure_name ||
    selectedOrigin ||
    'Stasiun Bogor';

  const homePlanTitle =
    activeItinerary?.title ||
    draftTitle ||
    (formDestinations.length > 0
      ? `Trip Seru di ${selectedOrigin}`
      : 'Sehari di Bogor');

  // Asynchronously load logged-in user profile from localStorage after mount
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);

  React.useEffect(() => {
    const loadUser = async () => {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          setUserProfile(JSON.parse(stored));
        }
      } catch {
        // ignore
      }
    };
    loadUser();
  }, []);

  const showToast = (
    message: string,
    type: 'success' | 'info' | 'error' = 'info'
  ) => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  const navigateToRiwayat = () => {
    setPreviousScreen(currentScreen);
    setCurrentScreen('trip-history');
  };

  const handleLogout = async () => {
    const token = getAuthToken();
    if (token) {
      try {
        await fetch('/api/logout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
        });
      } catch (err) {
        console.warn('Logout error:', err);
      }
    }
    removeAuthToken();
    showToast('Anda telah keluar dari akun.', 'info');
    setTimeout(() => {
      router.push('/login');
    }, 600);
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

      {/* 1. Beranda (Home Overview) */}
      {currentScreen === 'home' && (
        <HomeScreen
          onNavigateToMap={() => router.push('/map')}
          onWishlistClick={() => router.push('/wishlist')}
          onProfileClick={() => router.push('/profile')}
          onNavigateToRencana={() => router.push('/rencana')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onItemClick={(item) => setGlobalDetailDestination(item)}
          favoritBadgeCount={savedWishlistCount}
        />
      )}

      {/* 2. Top Destinasi Full View */}
      {currentScreen === 'top-destinations' && (
        <HomeScreen
          initialViewMode="top-destinations"
          onNavigateToMap={() => router.push('/map')}
          onWishlistClick={() => router.push('/wishlist')}
          onProfileClick={() => router.push('/profile')}
          onNavigateToRencana={() => router.push('/rencana')}
          onNavigateToRiwayat={() => router.push('/riwayat')}
          onItemClick={(item) => setGlobalDetailDestination(item)}
          favoritBadgeCount={savedWishlistCount}
        />
      )}

      {/* 3. Wishlist Perjalanan */}
      {currentScreen === 'wishlist' && (
        <WishlistScreen
          onBack={() => setCurrentScreen(previousScreen === 'wishlist' ? 'home' : previousScreen)}
          onWishlistClick={() => showToast('Anda sedang berada di halaman Wishlist', 'info')}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('wishlist');
            setCurrentScreen('profile');
          }}
          onNavigateToRencana={() => {
            setPreviousScreen('wishlist');
            setCurrentScreen('itinerary');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onCreateItinerary={(selectedDestinations: DestinationOption[]) => {
            if (selectedDestinations.length > 0) {
              const storedLoc = getStoredUserLocation();
              setSelectedOrigin(storedLoc.name || selectedOrigin);
              setSelectedDepartureLoc({
                name: storedLoc.name,
                address: storedLoc.regency || storedLoc.name,
                lat: storedLoc.lat,
                lng: storedLoc.lng,
                regency: storedLoc.regency,
              });
              setFormDestinations(selectedDestinations);
              setActiveItinerary(null);
              setEditingItineraryId(null);
              setDraftTitle('');
              setPreviousScreen('wishlist');
              setCurrentScreen('destination-selection');
            } else {
              setActiveItinerary(null);
              setEditingItineraryId(null);
              setDraftTitle('');
              setFormDestinations([]);
              setPreviousScreen('wishlist');
              setCurrentScreen('departure-location');
            }
          }}
          onItemClick={(item) =>
            setGlobalDetailDestination({
              id: item.id,
              name: item.name,
              category: item.category,
              location: item.location,
              image: item.image,
              rating: item.rating,
              wishlistCount: 1245,
              visitCount: 890,
            })
          }
          wishlistCount={savedWishlistCount}
          activeTab={previousScreen === 'profile' ? 'profil' : previousScreen === 'itinerary' ? 'rencana' : 'beranda'}
        />
      )}

      {/* 4. Profil Pengguna */}
      {currentScreen === 'profile' && (
        <ProfileScreen
          user={userProfile}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToWishlist={() => {
            setPreviousScreen('profile');
            setCurrentScreen('wishlist');
          }}
          onWishlistClick={() => {
            setPreviousScreen('profile');
            setCurrentScreen('wishlist');
          }}
          onNavigateToRencana={() => {
            setPreviousScreen('profile');
            setCurrentScreen('itinerary');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onLogout={handleLogout}
          onUserUpdate={(updated) => setUserProfile(updated)}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 5. Landing Rencana Perjalanan (Itinerary) */}
      {currentScreen === 'itinerary' && (
        <ItineraryScreen
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('itinerary');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('itinerary');
            setCurrentScreen('wishlist');
          }}
          onCreatePlan={() => {
            setActiveItinerary(null);
            setEditingItineraryId(null);
            setDraftTitle('');
            setFormDestinations([]);
            setPreviousScreen('itinerary');
            setCurrentScreen('departure-location');
          }}
          onViewPlan={(plan: SavedItinerary) => {
            const raw = plan.rawItinerary;
            setActiveItinerary(raw || plan);
            setEditingItineraryId(raw?.id ?? plan.id ?? null);
            setDraftTitle(raw?.title || plan.title || '');
            const depName =
              raw?.route_geojson?.properties?.departure_name ||
              (raw as { departure_name?: string } | undefined)?.departure_name ||
              selectedOrigin;
            setSelectedOrigin(depName);
            setSelectedDepartureLoc({
              name: depName,
              address: depName,
              lat: raw?.departure_lat ?? raw?.route_geojson?.properties?.departure_lat ?? selectedDepartureLoc.lat,
              lng: raw?.departure_lng ?? raw?.route_geojson?.properties?.departure_lng ?? selectedDepartureLoc.lng,
              regency: depName,
            });
            setFormDestinations(mapItineraryItemsToDestinationOptions(raw));
            setPreviousScreen('itinerary');
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 6. Titik Keberangkatan */}
      {currentScreen === 'departure-location' && (
        <DepartureLocationScreen
          initialLocation={selectedDepartureLoc}
          onBack={() => setCurrentScreen('itinerary')}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('departure-location');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('departure-location');
            setCurrentScreen('wishlist');
          }}
          onNext={(loc) => {
            setSelectedOrigin(loc.name);
            setSelectedDepartureLoc(loc);
            setPreviousScreen('departure-location');
            setCurrentScreen('destination-selection');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 7. Pilih Destinasi */}
      {currentScreen === 'destination-selection' && (
        <DestinationSelectionScreen
          initialSelectedDestinations={formDestinations}
          originName={selectedOrigin}
          originAddress={selectedDepartureLoc.address}
          originLat={selectedDepartureLoc.lat}
          originLng={selectedDepartureLoc.lng}
          originRegency={selectedDepartureLoc.regency}
          onBack={() => setCurrentScreen('departure-location')}
          onChangeOrigin={() => setCurrentScreen('departure-location')}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('destination-selection');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('destination-selection');
            setCurrentScreen('wishlist');
          }}
          onFinishSelection={(selected) => {
            setFormDestinations(selected.slice(0, MAX_ITINERARY_DESTINATIONS));
            setActiveItinerary(null);
            setPreviousScreen('destination-selection');
            setCurrentScreen('itinerary-summary');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 8. Ringkasan Rencana */}
      {currentScreen === 'itinerary-summary' && (
        <ItinerarySummaryScreen
          originName={homeOriginName}
          originLat={homeOriginLat}
          originLng={homeOriginLng}
          planTitle={homePlanTitle}
          waypoints={homeWaypoints}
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
              if (activeItinerary.title) setDraftTitle(activeItinerary.title);
            }
            setSelectedOrigin(homeOriginName);
            setSelectedDepartureLoc((prev) => ({
              ...prev,
              name: homeOriginName,
              lat: homeOriginLat,
              lng: homeOriginLng,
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
                console.warn('Failed to delete itinerary:', e);
              }
            }
            setActiveItinerary(null);
            setEditingItineraryId(null);
            setDraftTitle('');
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
                  const originCoord: [number, number] = [homeOriginLat, homeOriginLng];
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
                          departure_name: homeOriginName,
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
                  title: customTitle || homePlanTitle,
                  departure_lat: homeOriginLat,
                  departure_lng: homeOriginLng,
                  departure_name: homeOriginName,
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
            setPreviousScreen('itinerary-summary');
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
            setPreviousScreen('itinerary-summary');
            setCurrentScreen('active-trip');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('itinerary-summary');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('itinerary-summary');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 9. Rencana Tersimpan */}
      {currentScreen === 'saved-plan' && (
        <SavedPlanScreen
          originName={homeOriginName}
          originAddress={selectedDepartureLoc.address}
          originLat={homeOriginLat}
          originLng={homeOriginLng}
          planTitle={homePlanTitle}
          waypoints={homeWaypoints}
          onBackToRencana={() => setCurrentScreen('itinerary')}
          onStartTrip={() => {
            const now = new Date();
            const timeStr = `${now.getHours().toString().padStart(2, '0')}.${now.getMinutes().toString().padStart(2, '0')} WIB`;
            setTripStartTime(timeStr);
            showToast('Memulai perjalanan! Membuka panduan rute...', 'info');
            setPreviousScreen('saved-plan');
            setCurrentScreen('active-trip');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('saved-plan');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('saved-plan');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 10. Perjalanan Aktif */}
      {currentScreen === 'active-trip' && (
        <ActiveTripScreen
          originName={homeOriginName}
          originLat={homeOriginLat}
          originLng={homeOriginLng}
          planTitle={homePlanTitle}
          startTime={tripStartTime}
          waypoints={homeWaypoints}
          onBack={() => setCurrentScreen('itinerary')}
          onFinishTrip={async (visitedCount) => {
            const count = typeof visitedCount === 'number' ? visitedCount : (homeWaypoints?.length || 1);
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
              title: homePlanTitle,
              category: 'Rencana Perjalanan',
              status: 'Selesai',
              duration: '1 hari',
              dateRange: dateStr,
              location: `${homeOriginName}, Jawa Barat`,
              originName: homeOriginName,
              originLat: homeOriginLat,
              originLng: homeOriginLng,
              completedDate: dateStr,
              stats: {
                destinations: count,
                photos: 0,
                video: 0,
              },
              initials: ['JP'],
              image: (homeWaypoints && homeWaypoints[0] && (homeWaypoints[0] as any).image) || '/tugu-kujang.jpg',
              destinations: (homeWaypoints || []).slice(0, count).map((w: any, idx: number) => ({
                id: w.id,
                name: w.name,
                category: w.category || 'Wisata Jawa Barat',
                lat: typeof w.lat === 'number' ? w.lat : undefined,
                lng: typeof w.lng === 'number' ? w.lng : undefined,
                time: `${dateStr} • Selesai`,
                status: 'Sudah dikunjungi',
                photoCount: 0,
                image: (w as any).image || '/tugu-kujang.jpg',
                location: w.address || homeOriginName,
                visitDate: dateStr,
                visitTime: 'Selesai',
                notes: `Kunjungan ke-${idx + 1} rencana perjalanan ${homePlanTitle}`,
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
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('active-trip');
            setCurrentScreen('profile');
          }}
          onNavigateToRiwayat={navigateToRiwayat}
          onWishlistClick={() => {
            setPreviousScreen('active-trip');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 11. Riwayat Perjalanan */}
      {currentScreen === 'trip-history' && (
        <TripHistoryScreen
          trips={historyTrips}
          onSelectTrip={(trip) => {
            setSelectedTrip(trip);
            setPreviousScreen('trip-history');
            setCurrentScreen('trip-detail');
          }}
          onViewShowcase={(trip) => {
            setSelectedTrip(trip);
            setPreviousScreen('trip-history');
            setCurrentScreen('trip-showcase');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToRencana={() => {
            setPreviousScreen('trip-history');
            setCurrentScreen('itinerary');
          }}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('trip-history');
            setCurrentScreen('profile');
          }}
          onWishlistClick={() => {
            setPreviousScreen('trip-history');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 12. Detail Perjalanan */}
      {currentScreen === 'trip-detail' && (
        <TripDetailScreen
          trip={selectedTrip}
          onBack={() => setCurrentScreen('trip-history')}
          onSelectDestination={(dest) => {
            setSelectedDestination(dest);
            setPreviousScreen('trip-detail');
            setCurrentScreen('destination-doc');
          }}
          onViewTimelapse={(t) => {
            setSelectedTrip(t);
            setPreviousScreen('trip-detail');
            setCurrentScreen('trip-showcase');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToRencana={() => {
            setPreviousScreen('trip-detail');
            setCurrentScreen('itinerary');
          }}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('trip-detail');
            setCurrentScreen('profile');
          }}
          onWishlistClick={() => {
            setPreviousScreen('trip-detail');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 13. Dokumentasi Destinasi */}
      {currentScreen === 'destination-doc' && (
        <DestinationDocScreen
          trip={selectedTrip}
          destination={selectedDestination}
          onBack={() => setCurrentScreen('trip-detail')}
          onViewShowcase={() => {
            setPreviousScreen('destination-doc');
            setCurrentScreen('trip-showcase');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToRencana={() => {
            setPreviousScreen('destination-doc');
            setCurrentScreen('itinerary');
          }}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('destination-doc');
            setCurrentScreen('profile');
          }}
          onWishlistClick={() => {
            setPreviousScreen('destination-doc');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* 14. Showcase Perjalanan */}
      {currentScreen === 'trip-showcase' && (
        <TripShowcaseScreen
          trip={selectedTrip}
          onBack={() => {
            setCurrentScreen(previousScreen === 'trip-history' ? 'trip-history' : 'destination-doc');
          }}
          onNavigateToHome={() => setCurrentScreen('home')}
          onNavigateToRencana={() => {
            setPreviousScreen('trip-showcase');
            setCurrentScreen('itinerary');
          }}
          onNavigateToMap={() => router.push('/map')}
          onNavigateToProfile={() => {
            setPreviousScreen('trip-showcase');
            setCurrentScreen('profile');
          }}
          onWishlistClick={() => {
            setPreviousScreen('trip-showcase');
            setCurrentScreen('wishlist');
          }}
          wishlistCount={savedWishlistCount}
        />
      )}

      {/* Global Destination Detail Modal Popup */}
      <DestinationDetailModal
        isOpen={!!globalDetailDestination}
        destination={globalDetailDestination}
        onClose={() => setGlobalDetailDestination(null)}
        onStartTrip={() => {
          setGlobalDetailDestination(null);
          router.push('/map');
        }}
        onToggleWishlist={(_, isSaved) => {
          setSavedWishlistCount((prev) => (isSaved ? prev + 1 : Math.max(0, prev - 1)));
        }}
      />
    </MobileShell>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <MobileShell activeScreen="home">
          <div className="w-full h-full flex items-center justify-center bg-[#F9FAFB]">
            <div className="w-8 h-8 rounded-full border-2 border-[#4941EC] border-t-transparent animate-spin" />
          </div>
        </MobileShell>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
