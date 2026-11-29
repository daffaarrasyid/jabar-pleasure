'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  CheckCircle2,
  MapPin,
  Link2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  Lock,
  LogIn,
  Coins,
  Clock,
  AlignLeft,
  Loader2,
} from 'lucide-react';
import {
  getCategories,
  ApiCategory,
  submitPoiDestination,
  resolveGoogleMapsUrl,
} from '@/lib/api';
import { parseGoogleMapsUrl } from '@/lib/gmapsParser';
import { isAuthenticated } from '@/lib/auth';

interface SuggestDestinationModalProps {
  isOpen: boolean;
  onClose: () => void;
  userCoords?: { lat: number; lng: number } | null;
  onSuccess?: (destinationName: string) => void;
}

const DEFAULT_CATEGORIES = [
  'Wisata Alam & Terbuka',
  'Modern & Lifestyle',
  'Publik & Edukasi',
  'Rekreasi Keluarga',
];

export default function SuggestDestinationModal({
  isOpen,
  onClose,
  userCoords,
  onSuccess,
}: SuggestDestinationModalProps) {
  const router = useRouter();
  const isLoggedIn = isAuthenticated();

  // Form State
  const [destinationName, setDestinationName] = useState('');
  const [categoriesData, setCategoriesData] = useState<Array<{ id?: number; name: string }>>([
    { id: 2, name: 'Wisata Alam & Terbuka' },
    { id: 1, name: 'Modern & Lifestyle' },
    { id: 3, name: 'Publik & Edukasi' },
    { id: 4, name: 'Rekreasi Keluarga' },
  ]);
  const [categoryList, setCategoryList] = useState<string[]>(DEFAULT_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>(DEFAULT_CATEGORIES[0]);
  const [priceRange, setPriceRange] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [description, setDescription] = useState('');
  const [locationMethod, setLocationMethod] = useState<'gps' | 'gmaps'>('gps');
  const [gmapsUrl, setGmapsUrl] = useState('');
  const [resolvedGmapsCoords, setResolvedGmapsCoords] = useState<{
    lat: number;
    lng: number;
    resolvedUrl?: string;
  } | null>(null);
  const [gmapsParseError, setGmapsParseError] = useState<string | null>(null);
  const [isResolvingGmaps, setIsResolvingGmaps] = useState(false);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // GPS state - manual coords override if user explicitly refreshes
  const [manualCoords, setManualCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isRefreshingGps, setIsRefreshingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Status & Validation
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmittedSuccess, setIsSubmittedSuccess] = useState(false);
  const [fileSizeErrorModal, setFileSizeErrorModal] = useState<string | null>(null);

  const categoryScrollRef = useRef<HTMLDivElement>(null);

  // Active GPS coordinates (NO silent fallback when missing)
  const activeGpsLat = manualCoords?.lat ?? userCoords?.lat ?? null;
  const activeGpsLng = manualCoords?.lng ?? userCoords?.lng ?? null;

  // Fetch categories from API on load
  useEffect(() => {
    let isMounted = true;
    getCategories()
      .then((items: ApiCategory[]) => {
        if (isMounted && items && items.length > 0) {
          const valid = items.filter((c) => c.name !== 'Semua');
          if (valid.length > 0) {
            setCategoriesData(valid.map((c) => ({ id: c.id, name: c.name })));
            setCategoryList(valid.map((c) => c.name));
            setSelectedCategory(valid[0].name);
          }
        }
      })
      .catch((err) => {
        console.warn('Could not load categories in suggest modal:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Function to refresh GPS position
  const handleRefreshGps = () => {
    setGpsError(null);
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGpsError('Browser Anda tidak mendukung fitur geolokasi.');
      return;
    }

    setIsRefreshingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setManualCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setIsRefreshingGps(false);
      },
      (err) => {
        console.warn('GPS refresh failed:', err.message);
        setGpsError(
          err.code === 1
            ? 'Izin lokasi ditolak. Aktifkan izin lokasi atau gunakan Link Google Maps.'
            : 'Gagal mendeteksi koordinat GPS perangkat. Coba lagi atau gunakan Link Google Maps.'
        );
        setIsRefreshingGps(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  // Parse or resolve Google Maps URL strictly (without falling back to GPS)
  const resolveAndValidateGmaps = async (
    rawUrl: string
  ): Promise<{ lat: number; lng: number; resolvedUrl?: string } | null> => {
    const trimmedUrl = rawUrl.trim();
    const clientParsed = parseGoogleMapsUrl(trimmedUrl);

    if (clientParsed.status === 'parsed') {
      const coords = {
        lat: clientParsed.latitude,
        lng: clientParsed.longitude,
        resolvedUrl: trimmedUrl,
      };
      setResolvedGmapsCoords(coords);
      setGmapsParseError(null);
      return coords;
    }

    if (clientParsed.status === 'invalid' || clientParsed.status === 'out_of_bounds') {
      setResolvedGmapsCoords(null);
      setGmapsParseError(clientParsed.message);
      return null;
    }

    // Shortlink (maps.app.goo.gl, goo.gl/maps) -> resolve via backend
    setIsResolvingGmaps(true);
    setGmapsParseError(null);
    try {
      const resolved = await resolveGoogleMapsUrl(trimmedUrl);
      const coords = {
        lat: resolved.latitude,
        lng: resolved.longitude,
        resolvedUrl: resolved.resolved_url,
      };
      setResolvedGmapsCoords(coords);
      setGmapsParseError(null);
      return coords;
    } catch (err: any) {
      setResolvedGmapsCoords(null);
      setGmapsParseError(
        err?.message ||
          'Gagal membaca koordinat dari tautan Google Maps tersebut. Pastikan Anda menggunakan tautan pin lokasi yang valid.'
      );
      return null;
    } finally {
      setIsResolvingGmaps(false);
    }
  };

  const handleGmapsUrlChange = (val: string) => {
    setGmapsUrl(val);
    setGmapsParseError(null);
    setResolvedGmapsCoords(null);
    if (locationMethod !== 'gmaps') {
      setLocationMethod('gmaps');
    }

    if (val.trim()) {
      const clientParsed = parseGoogleMapsUrl(val.trim());
      if (clientParsed.status === 'parsed') {
        setResolvedGmapsCoords({
          lat: clientParsed.latitude,
          lng: clientParsed.longitude,
          resolvedUrl: val.trim(),
        });
      } else if (clientParsed.status === 'out_of_bounds') {
        setGmapsParseError(clientParsed.message);
      }
    }
  };

  // Horizontal scroll controls for categories
  const handleScrollCategories = (direction: 'left' | 'right') => {
    if (categoryScrollRef.current) {
      const scrollAmount = direction === 'left' ? -140 : 140;
      categoryScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  // Function to handle optional image selection
  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFileSizeErrorModal('Tipe file tidak didukung. Sistem hanya menerima file gambar (JPG, PNG, WebP).');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setFileSizeErrorModal('Ukuran gambar melebihi batas 2MB. Sistem hanya menerima file gambar dengan ukuran di bawah 2MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setErrorMessage(null);
    setImageFile(file);
    const objectUrl = URL.createObjectURL(file);
    setImagePreview(objectUrl);
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    if (imagePreview) {
      URL.revokeObjectURL(imagePreview);
      setImagePreview(null);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Submit handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isLoggedIn) {
      setErrorMessage('Silakan masuk ke akun Anda terlebih dahulu untuk mengajukan destinasi.');
      return;
    }

    const trimmedName = destinationName.trim();
    if (!trimmedName) {
      setErrorMessage('Mohon ketik nama tempat hiburan/wisata terlebih dahulu.');
      return;
    }

    let finalLat: number | null = null;
    let finalLng: number | null = null;
    let submittedGmapsUrl: string | undefined;

    if (locationMethod === 'gmaps') {
      const trimmedUrl = gmapsUrl.trim();
      if (!trimmedUrl) {
        const msg = 'Mohon masukkan tautan (link) Google Maps lokasi destinasi.';
        setGmapsParseError(msg);
        setErrorMessage(msg);
        return;
      }

      const resolved =
        resolvedGmapsCoords ?? (await resolveAndValidateGmaps(trimmedUrl));

      if (!resolved) {
        setErrorMessage(
          gmapsParseError ||
            'Tautan Google Maps tidak dapat diproses menjadi koordinat lokasi. Periksa kembali link yang dimasukkan.'
        );
        return;
      }

      finalLat = resolved.lat;
      finalLng = resolved.lng;
      submittedGmapsUrl = trimmedUrl;
    } else {
      if (activeGpsLat === null || activeGpsLng === null) {
        setErrorMessage(
          'Koordinat GPS perangkat belum tersedia. Klik "Perbarui" untuk mendeteksi GPS atau gunakan metode Link Google Maps.'
        );
        return;
      }
      finalLat = activeGpsLat;
      finalLng = activeGpsLng;
    }

    setIsSubmitting(true);

    const matchedCategory = categoriesData.find(
      (c) => c.name.toLowerCase() === selectedCategory.toLowerCase()
    );

    try {
      await submitPoiDestination({
        name: trimmedName,
        category_id: matchedCategory?.id,
        category_name: selectedCategory,
        location_method: locationMethod,
        gmaps_url: submittedGmapsUrl,
        latitude: finalLat,
        longitude: finalLng,
        price_range: priceRange.trim() || undefined,
        opening_hours: openingHours.trim() || undefined,
        description: description.trim() || undefined,
        image: imageFile,
      });

      setIsSubmitting(false);
      setIsSubmittedSuccess(true);
      onSuccess?.(trimmedName);
    } catch (err: any) {
      console.error('API submission failed:', err);
      setIsSubmitting(false);
      setErrorMessage(
        err?.message ||
          'Gagal mengirimkan pengajuan destinasi ke database. Silakan pastikan Anda sudah masuk dan coba kembali.'
      );
    }
  };

  const handleModalClose = () => {
    setDestinationName('');
    setPriceRange('');
    setOpeningHours('');
    setDescription('');
    setGmapsUrl('');
    setResolvedGmapsCoords(null);
    setGmapsParseError(null);
    setGpsError(null);
    handleRemoveImage();
    setErrorMessage(null);
    setIsSubmittedSuccess(false);
    setIsSubmitting(false);
    setFileSizeErrorModal(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs transition-opacity duration-300 p-0 sm:p-4">
      <div
        className="absolute inset-0"
        onClick={handleModalClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-[480px] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 z-10 animate-in slide-in-from-bottom duration-300 max-h-[92vh] flex flex-col overflow-hidden border border-gray-100">
        <div className="w-12 h-1.5 bg-gray-300 rounded-full mx-auto mb-3 sm:hidden shrink-0" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-gray-900 tracking-tight">
              Form Ajukan Destinasi Baru
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Bantu kembangkan titik wisata Jawa Barat yang belum terdaftar
            </p>
          </div>
          <button
            type="button"
            onClick={handleModalClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Tutup formulir"
          >
            <X className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {/* Content Views: Guest Lock / Success / Form */}
        {!isLoggedIn ? (
          <div className="py-8 px-4 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-3xl bg-[#EEF2FF] text-[#4941EC] flex items-center justify-center mb-4 shadow-xs">
              <Lock className="w-8 h-8 stroke-[2.2]" />
            </div>
            <h3 className="text-base font-bold text-gray-900 tracking-tight">
              Khusus Pengguna Terdaftar
            </h3>
            <p className="text-xs text-gray-500 mt-2 mb-6 max-w-[320px] leading-relaxed">
              Fitur pengajuan destinasi baru hanya dapat dilakukan oleh pengguna terdaftar JabarPleasure. Silakan masuk atau buat akun baru untuk berkontribusi.
            </p>
            <div className="w-full flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  handleModalClose();
                  router.push('/login');
                }}
                className="w-full py-3 px-4 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] active:scale-[0.98] text-white text-xs font-bold shadow-md shadow-[#4941EC]/20 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Masuk Sekarang</span>
              </button>
              <button
                type="button"
                onClick={handleModalClose}
                className="w-full py-3 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 active:scale-[0.98] text-gray-700 text-xs font-semibold transition-all cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        ) : isSubmittedSuccess ? (
          <div className="py-8 px-2 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-[#60CE9F]/15 text-[#60CE9F] flex items-center justify-center mb-4">
              <CheckCircle2 className="w-10 h-10 stroke-[2.2]" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 tracking-tight">
              Pengajuan Lokasi Berhasil!
            </h3>
            <p className="text-xs sm:text-sm text-gray-600 mt-2 max-w-[320px] leading-relaxed">
              Terima kasih! Rekomendasi destinasi{' '}
              <strong className="text-gray-900">&ldquo;{destinationName}&rdquo;</strong> telah berhasil
              kami terima dan akan ditinjau oleh tim kurator sebelum dirilis ke peta JabarPleasure.
            </p>

            <button
              type="button"
              onClick={handleModalClose}
              className="mt-6 w-full h-12 bg-[#4941EC] hover:bg-[#3C35C7] text-white text-sm font-semibold rounded-xl shadow-[0_4px_12px_rgba(73,65,236,0.25)] transition-all active:scale-[0.98] cursor-pointer"
            >
              Selesai
            </button>
          </div>
        ) : (
          /* Form Content */
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto no-scrollbar pt-4 pb-2 space-y-4">
            {/* Error Banner */}
            {errorMessage && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Field 1: Nama Tempat Hiburan/Wisata */}
            <div className="space-y-1.5">
              <label
                htmlFor="destination-name"
                className="block text-xs font-semibold text-gray-900 tracking-tight"
              >
                Nama Tempat Hiburan/Wisata: <span className="text-red-500">*</span>
              </label>
              <input
                id="destination-name"
                type="text"
                value={destinationName}
                onChange={(e) => setDestinationName(e.target.value)}
                placeholder="Ketik nama lokasi destinasi..."
                className="w-full h-11 px-3.5 rounded-xl border border-gray-200 bg-gray-50/70 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:border-[#4941EC] focus:ring-2 focus:ring-[#4941EC]/20 transition-all"
                autoFocus
              />
            </div>

            {/* Field 2: Kategori Destinasi (Horizontal Carousel) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-gray-900 tracking-tight">
                  Kategori Destinasi:
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleScrollCategories('left')}
                    className="p-1 text-gray-400 hover:text-gray-700 rounded-md hover:bg-gray-100 transition-colors"
                    aria-label="Geser kategori ke kiri"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleScrollCategories('right')}
                    className="p-1 text-gray-400 hover:text-gray-700 rounded-md hover:bg-gray-100 transition-colors"
                    aria-label="Geser kategori ke kanan"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                ref={categoryScrollRef}
                className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 select-none"
              >
                {categoryList.map((cat) => {
                  const isSelected = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all active:scale-95 cursor-pointer shrink-0 border ${
                        isSelected
                          ? 'bg-[#4941EC] text-white border-[#4941EC] shadow-[0_2px_8px_rgba(73,65,236,0.3)]'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:text-gray-900'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Field 3: Rentang Tiket & Jam Buka (Selaras dengan Modal Tinjau Admin) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="price-range"
                  className="flex items-center gap-1.5 text-xs font-semibold text-gray-900 tracking-tight"
                >
                  <Coins className="w-3.5 h-3.5 text-[#EDAD40]" />
                  <span>Rentang Tiket (Opsional)</span>
                </label>
                <input
                  id="price-range"
                  type="text"
                  maxLength={50}
                  value={priceRange}
                  onChange={(e) => setPriceRange(e.target.value)}
                  placeholder="Contoh: Rp 15.000 - Rp 30.000"
                  className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-gray-50/70 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:border-[#4941EC] focus:ring-2 focus:ring-[#4941EC]/20 transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="opening-hours"
                  className="flex items-center gap-1.5 text-xs font-semibold text-gray-900 tracking-tight"
                >
                  <Clock className="w-3.5 h-3.5 text-[#60CE9F]" />
                  <span>Jam Buka (Opsional)</span>
                </label>
                <input
                  id="opening-hours"
                  type="text"
                  maxLength={100}
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  placeholder="Contoh: 08:00 - 17:00 WIB"
                  className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-gray-50/70 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:border-[#4941EC] focus:ring-2 focus:ring-[#4941EC]/20 transition-all"
                />
              </div>
            </div>

            {/* Deskripsi Singkat */}
            <div className="space-y-1.5">
              <label
                htmlFor="destination-desc"
                className="flex items-center gap-1.5 text-xs font-semibold text-gray-900 tracking-tight"
              >
                <AlignLeft className="w-3.5 h-3.5 text-gray-500" />
                <span>Deskripsi Singkat (Opsional)</span>
              </label>
              <textarea
                id="destination-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ceritakan daya tarik atau fasilitas utama destinasi ini..."
                className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50/70 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:bg-white focus:border-[#4941EC] focus:ring-2 focus:ring-[#4941EC]/20 transition-all resize-none"
              />
            </div>

            {/* Field 4: Penentuan Lokasi Destinasi (GPS vs Google Maps) */}
            <div className="space-y-2.5 pt-1">
              <label className="block text-xs font-semibold text-gray-900 tracking-tight">
                Penentuan Lokasi Destinasi:
              </label>

              {/* Option 1: Gunakan Titik Koordinat Ini (Realtime GPS) */}
              <div
                onClick={() => setLocationMethod('gps')}
                className={`p-3 rounded-xl border transition-all cursor-pointer ${
                  locationMethod === 'gps'
                    ? 'border-[#4941EC] bg-[#EEF0FF]/40 ring-1 ring-[#4941EC]/30'
                    : 'border-gray-200 bg-white hover:bg-gray-50'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    id="loc-gps"
                    name="locationMethod"
                    checked={locationMethod === 'gps'}
                    onChange={() => setLocationMethod('gps')}
                    className="mt-0.5 text-[#4941EC] focus:ring-[#4941EC] cursor-pointer"
                  />
                  <div className="flex-1">
                    <label
                      htmlFor="loc-gps"
                      className="text-xs font-semibold text-gray-900 cursor-pointer block"
                    >
                      Gunakan Titik Koordinat Ini (Realtime GPS)
                    </label>

                    <div className="flex items-center justify-between mt-1 text-[11px] text-gray-600 gap-2">
                      {activeGpsLat !== null && activeGpsLng !== null ? (
                        <span className="flex items-center gap-1 font-mono text-gray-700">
                          <MapPin className="w-3.5 h-3.5 text-[#4941EC] shrink-0" />
                          Lat: {activeGpsLat.toFixed(4)}, Long: {activeGpsLng.toFixed(4)}
                        </span>
                      ) : (
                        <span className="text-amber-600 font-medium">
                          Koordinat GPS belum terdeteksi
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRefreshGps();
                        }}
                        disabled={isRefreshingGps}
                        className="text-[10px] font-semibold text-[#4941EC] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                        title="Deteksi ulang lokasi perangkat"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isRefreshingGps ? 'animate-spin' : ''}`}
                        />
                        <span>{isRefreshingGps ? 'Mendeteksi...' : 'Perbarui'}</span>
                      </button>
                    </div>
                    {gpsError && locationMethod === 'gps' && (
                      <p className="text-[11px] text-red-600 mt-1">{gpsError}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Option 2: Masukkan Link Google Maps */}
              <div
                onClick={() => setLocationMethod('gmaps')}
                className={`p-3 rounded-xl border transition-all cursor-pointer ${
                  locationMethod === 'gmaps'
                    ? gmapsParseError
                      ? 'border-red-400 bg-red-50/40 ring-1 ring-red-400/30'
                      : 'border-[#4941EC] bg-[#EEF0FF]/40 ring-1 ring-[#4941EC]/30'
                    : 'border-gray-200 bg-white hover:bg-gray-50'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    id="loc-gmaps"
                    name="locationMethod"
                    checked={locationMethod === 'gmaps'}
                    onChange={() => setLocationMethod('gmaps')}
                    className="mt-0.5 text-[#4941EC] focus:ring-[#4941EC] cursor-pointer"
                  />
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="loc-gmaps"
                      className="text-xs font-semibold text-gray-900 cursor-pointer block"
                    >
                      Masukkan Link Google Maps
                    </label>

                    <div className="mt-2 flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                          <Link2 className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="url"
                          value={gmapsUrl}
                          onChange={(e) => handleGmapsUrlChange(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          placeholder="https://maps.app.goo.gl/xxxxxx"
                          className={`w-full h-10 pl-8 pr-3 rounded-lg border bg-white text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-1 ${
                            gmapsParseError
                              ? 'border-red-400 focus:border-red-500 focus:ring-red-500'
                              : 'border-gray-200 focus:border-[#4941EC] focus:ring-[#4941EC]'
                          }`}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (gmapsUrl.trim()) {
                            resolveAndValidateGmaps(gmapsUrl.trim());
                          }
                        }}
                        disabled={isResolvingGmaps || !gmapsUrl.trim()}
                        className="h-10 px-3 rounded-lg bg-[#EEF0FF] hover:bg-[#E0E4FF] text-[#4941EC] text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0 flex items-center gap-1"
                      >
                        {isResolvingGmaps ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <span>Cek Link</span>
                        )}
                      </button>
                    </div>

                    {resolvedGmapsCoords && (
                      <p className="mt-1.5 text-[11px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Koordinat valid: {resolvedGmapsCoords.lat.toFixed(5)},{' '}
                          {resolvedGmapsCoords.lng.toFixed(5)}
                        </span>
                      </p>
                    )}

                    {gmapsParseError && (
                      <p className="mt-1.5 text-[11px] text-red-600 flex items-start gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{gmapsParseError}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Field 5: Foto Destinasi (Opsional) */}
            <div className="space-y-1.5 pt-1">
              <label className="block text-xs font-semibold text-gray-900 tracking-tight">
                Foto Destinasi (Opsional)
              </label>

              {!imagePreview ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full border-2 border-dashed border-gray-200 hover:border-[#4941EC] rounded-xl p-3.5 flex flex-col items-center justify-center gap-1.5 bg-gray-50/50 hover:bg-[#EEF2FF]/20 transition-all cursor-pointer group"
                >
                  <p className="text-xs font-semibold text-gray-700 group-hover:text-[#4941EC] transition-colors">
                    Pilih gambar dari perangkat
                  </p>
                  <p className="text-[11px] text-gray-400">
                    Format JPG, PNG, atau WebP (Maks. 2MB)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleImageChange}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50 flex items-center justify-between p-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imagePreview}
                      alt="Preview destinasi"
                      className="w-12 h-12 rounded-lg object-cover border border-gray-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-900 truncate">
                        {imageFile?.name}
                      </p>
                      <p className="text-[11px] text-gray-400">
                        {((imageFile?.size || 0) / 1024).toFixed(0)} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                    aria-label="Hapus foto"
                  >
                    <X className="w-4 h-4 stroke-[2]" />
                  </button>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="pt-2 space-y-2">
              <button
                type="submit"
                disabled={isSubmitting || isResolvingGmaps}
                className="w-full h-12 bg-[#4941EC] hover:bg-[#3C35C7] text-white text-xs sm:text-sm font-semibold rounded-xl shadow-[0_4px_12px_rgba(73,65,236,0.25)] transition-all active:scale-[0.98] flex items-center justify-center cursor-pointer disabled:opacity-70"
              >
                <span>
                  {isResolvingGmaps
                    ? 'Memverifikasi Tautan Maps...'
                    : isSubmitting
                      ? 'Mengirim Pengajuan...'
                      : 'Kirim Pengajuan Lokasi'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleModalClose}
                className="w-full h-11 bg-white hover:bg-gray-50 text-gray-700 text-xs sm:text-sm font-semibold rounded-xl border border-gray-200 transition-colors cursor-pointer"
              >
                Batal
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Pop-up Validasi Ukuran File Melebihi 2MB */}
      {fileSizeErrorModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div
            className="fixed inset-0"
            onClick={() => setFileSizeErrorModal(null)}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-[340px] bg-white rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center animate-in zoom-in-95 duration-200 border border-gray-100 z-10">
            <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-3.5">
              <AlertCircle className="w-7 h-7 stroke-[2.2]" />
            </div>

            <h3 className="text-base font-bold text-gray-900 tracking-tight">
              Ukuran Gambar Terlalu Besar
            </h3>

            <p className="text-xs text-gray-500 mt-2 mb-6 leading-relaxed">
              {fileSizeErrorModal}
            </p>

            <button
              type="button"
              onClick={() => setFileSizeErrorModal(null)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] active:scale-[0.98] text-white text-xs font-bold shadow-md shadow-[#4941EC]/20 transition-all cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
