'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { X, MapPin, Loader2, ExternalLink, RefreshCw } from 'lucide-react';
import { getAdminMapDistribution, AdminMapPoiItem } from '@/lib/api';

const AdminPoiSpreadMapCanvas = dynamic(() => import('./AdminPoiSpreadMapCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-gray-100 text-xs text-gray-500 gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-[#4941EC]" />
      <span>Memuat peta sebaran Jawa Barat...</span>
    </div>
  ),
});

interface AdminPoiSpreadMapModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORY_LEGEND = [
  { slug: 'all', label: 'Semua Kategori', color: '#111827' },
  { slug: 'wisata-alam-terbuka', label: 'Wisata Alam & Terbuka', color: '#4941EC' },
  { slug: 'modern-lifestyle', label: 'Modern & Lifestyle', color: '#EDAD40' },
  { slug: 'publik-edukasi', label: 'Publik & Edukasi', color: '#60CE9F' },
  { slug: 'rekreasi-keluarga', label: 'Rekreasi Keluarga', color: '#3B82F6' },
];

export default function AdminPoiSpreadMapModal({ isOpen, onClose }: AdminPoiSpreadMapModalProps) {
  const [pois, setPois] = useState<AdminMapPoiItem[]>([]);
  const [selectedCategorySlug, setSelectedCategorySlug] = useState<string>('all');
  const [selectedPoi, setSelectedPoi] = useState<AdminMapPoiItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPois = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await getAdminMapDistribution();
      setPois(data);
    } catch (err) {
      console.error('Failed to load map distribution:', err);
      setErrorMsg('Gagal memuat sebaran koordinat POI dari server.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const timer = setTimeout(async () => {
      if (cancelled) return;
      setSelectedPoi(null);
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const data = await getAdminMapDistribution();
        if (cancelled) return;
        setPois(data);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load map distribution:', err);
        setErrorMsg('Gagal memuat sebaran koordinat POI dari server.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen]);

  const filteredPois = useMemo(() => {
    if (selectedCategorySlug === 'all') return pois;
    return pois.filter((p) => p.category_slug === selectedCategorySlug);
  }, [pois, selectedCategorySlug]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-5xl h-[86vh] shadow-2xl border border-gray-100 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#EEF2FF] text-[#4941EC] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Peta Sebaran Seluruh POI Jawa Barat
              </h2>
              <p className="text-xs text-gray-500">
                Menampilkan {filteredPois.length.toLocaleString('id-ID')} titik destinasi aktif (SRID 4326)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadPois}
              disabled={isLoading}
              className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup peta sebaran"
              className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="px-6 py-3 border-b border-gray-100 bg-gray-50/70 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {CATEGORY_LEGEND.map((cat) => {
            const isActive = selectedCategorySlug === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => {
                  setSelectedCategorySlug(cat.slug);
                  setSelectedPoi(null);
                }}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap border ${
                  isActive
                    ? 'bg-[#4941EC] text-white border-[#4941EC] shadow-xs'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: isActive ? '#ffffff' : cat.color }}
                />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* Map Canvas */}
        <div className="relative flex-1 bg-gray-100 overflow-hidden">
          {isLoading && pois.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#4941EC]" />
              <span>Memuat seluruh titik POI dari PostGIS...</span>
            </div>
          ) : errorMsg ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center p-6">
              <p className="text-sm font-semibold text-red-600">{errorMsg}</p>
              <button
                type="button"
                onClick={loadPois}
                className="px-4 py-2 bg-[#4941EC] text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : (
            <AdminPoiSpreadMapCanvas
              pois={filteredPois}
              selectedPoi={selectedPoi}
              onSelectPoi={setSelectedPoi}
            />
          )}

          {/* Selected POI Floating Detail Card */}
          {selectedPoi && (
            <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[380px] z-[1000] bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-xl border border-gray-200 animate-in fade-in slide-in-from-bottom-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="inline-block px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#4941EC] text-[10px] font-semibold">
                    {selectedPoi.category_name}
                  </span>
                  <h3 className="text-sm font-bold text-gray-900 mt-1 truncate">
                    {selectedPoi.name}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5 truncate">
                    {selectedPoi.regency_name}
                    {selectedPoi.address ? ` • ${selectedPoi.address}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPoi(null)}
                  className="p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                  aria-label="Tutup info POI"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px]">
                <span className="font-mono text-gray-500">
                  {selectedPoi.latitude.toFixed(5)}, {selectedPoi.longitude.toFixed(5)} • {selectedPoi.check_ins_count} check-in
                </span>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${selectedPoi.latitude},${selectedPoi.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#4941EC] hover:underline"
                >
                  <span>Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
