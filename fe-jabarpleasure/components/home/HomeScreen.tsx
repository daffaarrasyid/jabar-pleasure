'use client';

import React, { useEffect, useState, useTransition } from 'react';
import AppHeader from '@/components/layout/AppHeader';
import BottomNav, { NavTabId } from '@/components/layout/BottomNav';
import SearchBar from '@/components/home/SearchBar';
import CategoryFilter from '@/components/home/CategoryFilter';
import FeaturedEntertainment from '@/components/home/FeaturedEntertainment';
import SuggestDestinationCard from '@/components/home/SuggestDestinationCard';
import SuggestDestinationModal from '@/components/home/SuggestDestinationModal';
import FeedbackCard from '@/components/home/FeedbackCard';
import FeedbackModal from '@/components/feedback/FeedbackModal';
import NearbyRecommendations, { NearbyItem } from '@/components/home/NearbyRecommendations';
import TopDestinationsView from '@/components/home/TopDestinationsView';
import CategoryFilterModal from '@/components/home/CategoryFilterModal';
import DestinationDetailModal, { DestinationDetailData } from '@/components/ui/DestinationDetailModal';
import LocationReferenceModal, { JABAR_PRESET_CITIES } from '@/components/common/LocationReferenceModal';
import { searchDestinations, ApiDestination, logUserBehavior } from '@/lib/api';
import {
  getStoredUserLocation,
  setStoredUserLocation,
  acquireDeviceCoordinates,
} from '@/lib/locationStorage';
import { Users, Navigation, MapPin, SearchX } from 'lucide-react';
import { getCategoryMeta } from '@/lib/categoryMeta';

interface HomeScreenProps {
  onNavigateToMap?: () => void;
  onNotificationClick?: () => void;
  onWishlistClick?: () => void;
  onProfileClick?: () => void;
  onNavigateToRencana?: () => void;
  onNavigateToRiwayat?: () => void;
  onItemClick?: (item: DestinationDetailData) => void;
  favoritBadgeCount?: number;
  unreadNotificationCount?: number;
  initialViewMode?: 'overview' | 'top-destinations';
  className?: string;
}

export default function HomeScreen({
  onNavigateToMap,
  onNotificationClick,
  onWishlistClick,
  onProfileClick,
  onNavigateToRencana,
  onNavigateToRiwayat,
  onItemClick,
  favoritBadgeCount = 0,
  unreadNotificationCount,
  initialViewMode = 'overview',
  className = '',
}: HomeScreenProps) {
  const [viewMode, setViewMode] = useState<
    'overview' | 'top-destinations' | 'see-all-featured' | 'see-all-nearby'
  >(initialViewMode);
  const [activeTab, setActiveTab] = useState<NavTabId>('beranda');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');

  // Load persisted user reference location on mount
  const [activeLocationName, setActiveLocationName] = useState<string>(() => {
    return getStoredUserLocation().name;
  });
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(() => {
    const loc = getStoredUserLocation();
    return { lat: loc.lat, lng: loc.lng };
  });
  const [locationMode, setLocationMode] = useState<'gps' | 'manual'>(() => {
    return getStoredUserLocation().mode;
  });
  const [isGpsActive, setIsGpsActive] = useState<boolean>(() => {
    return getStoredUserLocation().mode === 'gps';
  });
  const [isLocationModalOpen, setIsLocationModalOpen] = useState<boolean>(false);
  const [isGeocoding, setIsGeocoding] = useState<boolean>(false);
  const [gpsErrorFeedback, setGpsErrorFeedback] = useState<string | null>(null);

  // Search state
  const [searchResults, setSearchResults] = useState<ApiDestination[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState<boolean>(false);
  const [isSuggestModalOpen, setIsSuggestModalOpen] = useState<boolean>(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState<boolean>(false);
  const [selectedDestinationForDetail, setSelectedDestinationForDetail] = useState<DestinationDetailData | null>(null);
  const [, startTransition] = useTransition();

  // 1. Handler deteksi GPS perangkat saat ini (dengan fallback dua tingkat)
  const handleUseCurrentGps = async (isManualClick = false) => {
    try {
      setGpsErrorFeedback(null);
      const coords = await acquireDeviceCoordinates({ timeoutMs: 6000 });
      setUserCoords(coords);
      setLocationMode('gps');
      setActiveLocationName('Lokasi GPS Anda');
      setIsGpsActive(true);
      setIsLocationModalOpen(false);

      setStoredUserLocation({
        name: 'Lokasi GPS Anda',
        lat: coords.lat,
        lng: coords.lng,
        mode: 'gps',
      });
    } catch (err) {
      const errObj = err as { code?: number; message?: string } | null;
      console.warn('Geolocation acquisition error:', errObj?.message || err);
      setIsGpsActive(false);

      const errMessage =
        errObj?.code === 1
          ? 'Izin lokasi diblokir oleh browser atau Layanan Lokasi di Pengaturan Windows belum aktif.'
          : 'Sinyal sensor GPS/Wi-Fi perangkat tidak dapat dijangkau. Silakan pilih kota terdekat di bawah ini.';

      if (isManualClick) {
        setGpsErrorFeedback(errMessage);
      }

      // DO NOT overwrite with Bandung if user already had a saved manual location!
      const existing = getStoredUserLocation();
      if (existing.name && existing.name !== 'Lokasi GPS Anda') {
        setUserCoords({ lat: existing.lat, lng: existing.lng });
        setActiveLocationName(existing.name);
        setLocationMode('manual');
      } else {
        setUserCoords({ lat: -6.9175, lng: 107.6191 });
        setActiveLocationName('Kota Bandung');
        setLocationMode('manual');
      }

      if (!isManualClick) {
        setIsLocationModalOpen(false);
      }
    }
  };

  // 2. Handler pilih preset kota manual di Jawa Barat
  const handleSelectPresetCity = (city: { name: string; lat: number; lng: number }) => {
    setUserCoords({ lat: city.lat, lng: city.lng });
    setLocationMode('manual');
    setActiveLocationName(city.name);
    setIsGpsActive(false);
    setIsLocationModalOpen(false);
    setGpsErrorFeedback(null);

    setStoredUserLocation({
      name: city.name,
      lat: city.lat,
      lng: city.lng,
      mode: 'manual',
      regency: city.name,
    });
  };

  // 3. Handler submit alamat manual dengan geocoding Nominatim
  const handleManualAddressSubmit = async (query: string) => {
    setIsGeocoding(true);
    setGpsErrorFeedback(null);
    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        query + ', Jawa Barat'
      )}&countrycodes=id&viewbox=106.36,-5.91,108.85,-7.82&bounded=1&limit=1`;

      const res = await fetch(nominatimUrl);
      const data = await res.json();

      if (data && data.length > 0) {
        const lat = parseFloat(data[0].lat);
        const lng = parseFloat(data[0].lon);
        setUserCoords({ lat, lng });
        setLocationMode('manual');
        setActiveLocationName(query);
        setIsGpsActive(false);
        setIsLocationModalOpen(false);

        setStoredUserLocation({
          name: query,
          lat,
          lng,
          mode: 'manual',
          regency: query,
        });
      } else {
        const matchedCity = JABAR_PRESET_CITIES.find((c) =>
          query.toLowerCase().includes(c.name.toLowerCase().replace('kota ', ''))
        );
        if (matchedCity) {
          handleSelectPresetCity(matchedCity);
        } else {
          setActiveLocationName(query);
          setIsLocationModalOpen(false);
        }
      }
    } catch (err) {
      console.warn('Geocoding error:', err);
      setActiveLocationName(query);
      setIsLocationModalOpen(false);
    } finally {
      setIsGeocoding(false);
    }
  };

  // Only auto-acquire GPS on mount if user specifically had GPS mode active
  useEffect(() => {
    const loc = getStoredUserLocation();
    if (loc.mode === 'gps') {
      const initGps = async () => {
        await handleUseCurrentGps(false);
      };
      initGps();
    }
  }, []);

  // Debounced search effect when typing or changing category
  useEffect(() => {
    const trimmed = searchQuery.trim();

    if (!trimmed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(() => {
      searchDestinations(trimmed, {
        category: selectedCategory !== 'Semua' ? selectedCategory : undefined,
        lat: userCoords?.lat ?? -6.9175,
        lng: userCoords?.lng ?? 107.6191,
        limit: 20,
      })
        .then((items) => {
          startTransition(() => {
            setSearchResults(items);
            setIsSearching(false);
          });
        })
        .catch((err) => {
          console.warn('Search query failed:', err);
          setIsSearching(false);
          setSearchResults([]);
        });
    }, 280);

    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, userCoords?.lat, userCoords?.lng]);

  const handleTabChange = (tab: NavTabId) => {
    setActiveTab(tab);
    if (tab === 'peta') {
      onNavigateToMap?.();
    } else if (tab === 'profil') {
      onProfileClick?.();
    } else if (tab === 'riwayat') {
      onNavigateToRiwayat?.();
    } else if (tab === 'rencana') {
      onNavigateToRencana?.();
    }
  };

  const handleDestinationClick = (item: DestinationDetailData) => {
    if (onItemClick) {
      onItemClick(item);
    } else {
      setSelectedDestinationForDetail(item);
    }
  };

  const handleSelectCategory = (category: string, source: 'carousel' | 'modal' | 'reset' = 'carousel') => {
    setSelectedCategory(category);
    logUserBehavior({
      action_type: 'category_filter',
      metadata: {
        category,
        source: `home_${source}`,
      },
    });
  };

  const isSearchActive = searchQuery.trim().length > 0;

  if (viewMode === 'top-destinations' || viewMode === 'see-all-featured' || viewMode === 'see-all-nearby') {
    const seeAllMode =
      viewMode === 'see-all-featured'
        ? 'featured'
        : viewMode === 'see-all-nearby'
        ? 'nearby'
        : 'all';

    return (
      <TopDestinationsView
        mode={seeAllMode}
        userCoords={userCoords}
        activeLocationName={activeLocationName}
        onBack={() => setViewMode('overview')}
        onNavigateToMap={onNavigateToMap}
        onNotificationClick={onNotificationClick}
        onWishlistClick={onWishlistClick || onProfileClick}
        onProfileClick={onProfileClick}
        onNavigateToRiwayat={onNavigateToRiwayat}
        onItemClick={handleDestinationClick}
        favoritBadgeCount={favoritBadgeCount}
        selectedCategory={selectedCategory}
        className={className}
      />
    );
  }

  return (
    <div
      className={`relative w-full h-full flex flex-col bg-[#F9FAFB] overflow-hidden ${className}`}
    >
      {/* Top Header with Brand Logo, Notifications, and Wishlist Button */}
      <AppHeader
        unreadNotifications={unreadNotificationCount}
        wishlistCount={favoritBadgeCount}
        onNotificationClick={onNotificationClick}
        onWishlistClick={onWishlistClick || onProfileClick}
      />

      {/* Main Scrollable Content */}
      <main className="flex-1 w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-24">
        {/* Search Bar & Filter Button & GPS Button */}
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          onClear={() => setSearchQuery('')}
          placeholder="Cari nama destinasi wisata..."
          filterBadgeCount={selectedCategory !== 'Semua' ? 1 : 0}
          onFilterClick={() => setIsFilterModalOpen(true)}
          onGpsClick={() => setIsLocationModalOpen(true)}
          isGpsActive={isGpsActive}
        />

        {/* Categories Horizontal Carousel */}
        <CategoryFilter
          selectedCategory={selectedCategory}
          onSelectCategory={(cat) => handleSelectCategory(cat, 'carousel')}
        />

        {/* Conditional Rendering: Search Results vs Standard Home Feed */}
        {isSearchActive ? (
          <section className="w-full px-5 py-3">
            {/* Search Header */}
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h2 className="text-base font-bold text-gray-900 tracking-tight">
                  Hasil Pencarian
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Menampilkan hasil untuk &ldquo;{searchQuery}&rdquo;
                  {selectedCategory !== 'Semua' && ` di kategori ${selectedCategory}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-[#4941EC] hover:underline cursor-pointer"
              >
                Kembali
              </button>
            </div>

            {/* Loading Skeleton */}
            {isSearching ? (
              <div className="flex flex-col gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="flex items-center gap-3.5 p-2 bg-white rounded-2xl border border-gray-100 animate-pulse"
                  >
                    <div className="w-[88px] h-[88px] rounded-xl bg-gray-200 shrink-0" />
                    <div className="flex-1 space-y-2 py-1">
                      <div className="h-4 bg-gray-200 rounded w-1/4" />
                      <div className="h-4 bg-gray-200 rounded w-3/4" />
                      <div className="h-3 bg-gray-200 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : searchResults.length === 0 ? (
              /* Exact Required Text when destination is not registered */
              <div className="flex flex-col items-center justify-center py-14 px-4 bg-white rounded-2xl border border-gray-100/90 shadow-xs text-center my-2">
                <div className="w-14 h-14 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-3">
                  <SearchX className="w-7 h-7 stroke-[2]" />
                </div>
                <h3 className="text-base font-bold text-gray-900 tracking-tight">
                  destinasi belum terdaftar
                </h3>
                <p className="text-xs text-gray-500 mt-1.5 max-w-[270px] leading-relaxed">
                  Destinasi wisata yang Anda cari belum ditemukan di database. Silakan periksa kembali ejaan kata kunci atau pilih kategori lain.
                </p>
                {selectedCategory !== 'Semua' && (
                  <button
                    type="button"
                    onClick={() => handleSelectCategory('Semua', 'reset')}
                    className="mt-4 px-4 py-2 bg-[#EEF0FF] text-[#4941EC] text-xs font-semibold rounded-xl hover:bg-[#E0E4FF] transition-colors cursor-pointer"
                  >
                    Reset Filter Kategori ({selectedCategory})
                  </button>
                )}
              </div>
            ) : (
              /* Search Results List */
              <div className="flex flex-col gap-3">
                {searchResults.map((item, idx) => {
                  const meta = getCategoryMeta(item.category?.name, idx);
                  const CategoryIcon = meta.icon;
                  const distStr = item.distance_km ? `${item.distance_km} km` : 'Dekat Anda';
                  const locStr = item.address || item.regency?.name || 'Jawa Barat';
                  const visitCount = typeof item.check_ins_count === 'number' ? item.check_ins_count : 0;

                  return (
                    <div
                      key={item.id}
                      onClick={() =>
                        handleDestinationClick({
                          id: item.id,
                          name: item.name,
                          slug: item.slug,
                          category: item.category?.name || 'Wisata',
                          distance: distStr,
                          radiusKm: item.distance_km,
                          image: item.cover_image_url || meta.fallbackImage,
                          regency: locStr,
                          visitCount: visitCount,
                        })
                      }
                      className="group flex items-center gap-3.5 p-2 bg-white rounded-2xl border border-gray-100 hover:border-gray-200 shadow-xs hover:shadow-sm transition-all cursor-pointer"
                    >
                      {/* Image Thumbnail */}
                      <div className="relative w-[92px] h-[92px] rounded-xl overflow-hidden bg-gray-100 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.cover_image_url || meta.fallbackImage}
                          alt={item.name}
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = meta.fallbackImage;
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      {/* Content Column */}
                      <div className="flex-1 flex flex-col justify-between self-stretch py-0.5 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 bg-[#EEF0FF] text-[#4941EC] text-[10px] font-semibold px-2 py-0.5 rounded-md truncate max-w-[130px]">
                            <CategoryIcon className="w-3 h-3 shrink-0" />
                            <span className="truncate">{item.category?.name || 'Wisata'}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0 text-gray-600">
                            <Users className="w-3 h-3 text-[#4941EC]" />
                            <span className="text-[11px] font-semibold text-gray-700">
                              {visitCount > 0 ? visitCount.toLocaleString('id-ID') : '0'}
                            </span>
                          </div>
                        </div>

                        {/* Title & Location */}
                        <div className="mt-1">
                          <h3
                            className="text-sm font-bold text-gray-900 group-hover:text-[#4941EC] transition-colors truncate"
                            title={item.name}
                          >
                            {item.name}
                          </h3>
                          <p className="text-xs text-gray-500 truncate mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-gray-400 shrink-0" />
                            <span className="truncate">{locStr}</span>
                          </p>
                        </div>

                        {/* Distance & Action */}
                        <div className="flex items-center justify-between mt-1 pt-0.5">
                          <span className="text-xs font-semibold text-gray-600 flex items-center gap-1">
                            <Navigation className="w-3 h-3 text-[#60CE9F] fill-[#60CE9F] shrink-0 rotate-45" />
                            <span>{distStr}</span>
                          </span>
                          <span className="text-xs font-bold text-[#60CE9F] group-hover:text-[#4EB789] transition-colors flex items-center gap-0.5">
                            Detail <span className="text-sm leading-none">&rsaquo;</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* Standard Overview Home Feed */
          <>
            {/* Featured Section: Tempat Hiburan untuk Anda (Horizontal Scroll & Top 5) */}
            <FeaturedEntertainment
              selectedCategory={selectedCategory}
              userCoords={userCoords}
              regency={activeLocationName}
              onViewAll={() => setViewMode('see-all-featured')}
              onItemClick={handleDestinationClick}
            />

            {/* Ajukan Destinasi Baru CTA Card (Replaces Spatial Radar) */}
            <SuggestDestinationCard
              onOpenForm={() => setIsSuggestModalOpen(true)}
            />

            {/* Rekomendasi Terdekat Section (Top 5) */}
            <NearbyRecommendations
              selectedCategory={selectedCategory}
              userCoords={userCoords}
              onViewAll={() => setViewMode('see-all-nearby')}
              onItemClick={(item: NearbyItem) => handleDestinationClick(item)}
            />

            {/* Saran & Masukan Pengguna CTA Card (Harmonized with SuggestDestinationCard) */}
            <FeedbackCard
              onOpenFeedback={() => setIsFeedbackModalOpen(true)}
            />
          </>
        )}
      </main>

      {/* Modal Titikkan Lokasi: Pilihan GPS atau Masukkan Lokasi Manual (Sama persis dengan halaman Map) */}
      <LocationReferenceModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        locationMode={locationMode}
        activeLocationName={activeLocationName}
        onSelectGps={() => handleUseCurrentGps(true)}
        onSelectPresetCity={handleSelectPresetCity}
        onManualAddressSubmit={handleManualAddressSubmit}
        isGeocoding={isGeocoding}
        errorMessage={gpsErrorFeedback}
      />

      {/* Category Filter Bottom Sheet / Modal */}
      <CategoryFilterModal
        isOpen={isFilterModalOpen}
        selectedCategory={selectedCategory}
        onClose={() => setIsFilterModalOpen(false)}
        onApply={(cat) => handleSelectCategory(cat, 'modal')}
      />

      {/* Form Ajukan Destinasi Baru Modal */}
      <SuggestDestinationModal
        isOpen={isSuggestModalOpen}
        onClose={() => setIsSuggestModalOpen(false)}
        userCoords={userCoords}
      />

      {/* Form Saran & Masukan Pengguna Modal */}
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        initialCategory="feature"
      />

      {/* Detail Destinasi Modal / Bottom Sheet Popup */}
      <DestinationDetailModal
        isOpen={!!selectedDestinationForDetail}
        destination={selectedDestinationForDetail}
        onClose={() => setSelectedDestinationForDetail(null)}
        onStartTrip={() => {
          setSelectedDestinationForDetail(null);
          onNavigateToMap?.();
        }}
      />

      {/* Fixed Bottom Navigation Bar */}
      <div className="absolute bottom-0 left-0 right-0 w-full z-30">
        <BottomNav
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />
      </div>
    </div>
  );
}
