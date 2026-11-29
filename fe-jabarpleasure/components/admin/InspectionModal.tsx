'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import {
  X,
  Check,
  Trash2,
  MapPin,
  ExternalLink,
  Calendar,
  User,
  Tag,
  Loader2,
  Info,
  Clock,
  Coins,
  ShieldCheck,
  CheckCircle2,
  ImageIcon,
  FileText,
} from 'lucide-react';
import {
  extractGmapsUrlFromDescription,
  stripGmapsTagFromDescription,
} from '@/lib/gmapsParser';

const AdminPoiMapPicker = dynamic(() => import('./AdminPoiMapPicker'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-56 sm:h-64 rounded-2xl bg-gray-50 border border-gray-200 flex items-center justify-center">
      <div className="flex items-center gap-2 text-xs text-gray-400 font-medium">
        <Loader2 className="w-4 h-4 animate-spin text-[#4941EC]" />
        <span>Memuat peta verifikasi spasial...</span>
      </div>
    </div>
  ),
});

export interface PendingSubmission {
  id: number | string;
  name: string;
  submitter: string;
  category: string;
  locationMethod: string;
  methodType: 'gps' | 'maps_link';
  coordsOrUrl: string;
  gmapsUrl?: string;
  latitude: number;
  longitude: number;
  detectedDistrict: string;
  date: string;
  status: 'pending' | 'approved' | 'rejected';
  description?: string;
  price_range?: string;
  opening_hours?: string;
  evidence_image?: string | null;
  admin_note?: string | null;
}

/**
 * Shared mapper to convert raw API submission row into normalized PendingSubmission.
 */
export function mapApiSubmissionToInspection(item: any): PendingSubmission {
  const lat = Number(
    item.latitude ??
      (item.proposed_location?.coordinates ? item.proposed_location.coordinates[1] : -6.9175)
  );
  const lng = Number(
    item.longitude ??
      (item.proposed_location?.coordinates ? item.proposed_location.coordinates[0] : 107.6191)
  );

  const gmapsUrl =
    item.gmaps_url ||
    extractGmapsUrlFromDescription(item.description) ||
    (typeof item.evidence_image === 'string' &&
    item.evidence_image.startsWith('http') &&
    (item.evidence_image.includes('maps') || item.evidence_image.includes('goo.gl'))
      ? item.evidence_image
      : undefined);

  const hasLink = Boolean(gmapsUrl);
  const rawDate = item.created_at ? new Date(item.created_at) : new Date();
  const formattedDate =
    rawDate.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB';

  return {
    id: item.id,
    name: item.name,
    submitter: item.user?.name ? `@${item.user.name}` : '@pengguna',
    category: item.category?.name || 'Destinasi Wisata',
    locationMethod: hasLink ? 'Link Google Maps' : 'Realtime GPS',
    methodType: hasLink ? 'maps_link' : 'gps',
    coordsOrUrl: gmapsUrl || `Lat: ${lat.toFixed(5)}, Long: ${lng.toFixed(5)}`,
    gmapsUrl,
    latitude: Number.isFinite(lat) ? lat : -6.9175,
    longitude: Number.isFinite(lng) ? lng : 107.6191,
    detectedDistrict: item.regency?.name || 'Jawa Barat',
    date: formattedDate,
    status: item.status || 'pending',
    description: stripGmapsTagFromDescription(item.description),
    price_range: item.price_range,
    opening_hours: item.opening_hours,
    evidence_image: item.evidence_image,
    admin_note: item.admin_note,
  };
}

export interface InspectionApprovePayload {
  adminNote?: string;
  latitude: number;
  longitude: number;
}

interface InspectionModalProps {
  isOpen: boolean;
  submission: PendingSubmission | null;
  onClose: () => void;
  onApprove: (id: number | string, payload: InspectionApprovePayload) => void | Promise<void>;
  onReject: (id: number | string, adminNote?: string) => void | Promise<void>;
  isLoading?: boolean;
}

export default function InspectionModal({
  isOpen,
  submission,
  onClose,
  onApprove,
  onReject,
  isLoading = false,
}: InspectionModalProps) {
  if (!isOpen || !submission) return null;

  return (
    <InspectionModalBody
      key={`${submission.id}-${submission.status}-${submission.latitude}-${submission.longitude}`}
      submission={submission}
      onClose={onClose}
      onApprove={onApprove}
      onReject={onReject}
      isLoading={isLoading}
    />
  );
}

function InspectionModalBody({
  submission,
  onClose,
  onApprove,
  onReject,
  isLoading = false,
}: {
  submission: PendingSubmission;
  onClose: () => void;
  onApprove: (id: number | string, payload: InspectionApprovePayload) => void | Promise<void>;
  onReject: (id: number | string, adminNote?: string) => void | Promise<void>;
  isLoading?: boolean;
}) {
  const [adminNote, setAdminNote] = useState(submission.admin_note || '');
  const [editLat, setEditLat] = useState<number>(submission.latitude);
  const [editLng, setEditLng] = useState<number>(submission.longitude);
  const [showMapPreview, setShowMapPreview] = useState(true);
  const [showFullPhoto, setShowFullPhoto] = useState(false);

  const validLat = Number.isFinite(editLat) ? editLat : submission.latitude;
  const validLng = Number.isFinite(editLng) ? editLng : submission.longitude;
  const googleMapsCheckUrl = `https://www.google.com/maps/search/?api=1&query=${validLat},${validLng}`;

  const evidenceImageSrc =
    submission.evidence_image && !submission.evidence_image.includes('maps') && !submission.evidence_image.includes('goo.gl')
      ? submission.evidence_image
      : null;

  const handleApproveClick = () => {
    onApprove(submission.id, {
      adminNote: adminNote.trim() || undefined,
      latitude: validLat,
      longitude: validLng,
    });
  };

  const handleRejectClick = () => {
    onReject(submission.id, adminNote.trim() || undefined);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in">
      <div className="absolute inset-0" onClick={isLoading ? undefined : onClose} aria-hidden="true" />

      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden z-10 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-gray-100 bg-[#FBFBFE] shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold text-[#4941EC] bg-[#EEF0FF] px-2.5 py-0.5 rounded-full">
                Validasi POI Pengguna
              </span>
              <span className="text-[10px] font-semibold text-gray-600 bg-gray-100 px-2.5 py-0.5 rounded-full">
                {submission.locationMethod}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-semibold text-gray-900 mt-1">
              Tinjau Pengajuan: {submission.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="w-8 h-8 rounded-full bg-white hover:bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-500 cursor-pointer disabled:opacity-50"
            aria-label="Tutup modal tinjau"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Details */}
        <div className="p-5 space-y-4 text-xs sm:text-sm overflow-y-auto flex-1">
          {/* Submitter and Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-gray-50 border border-gray-100">
            <div className="flex items-center gap-2.5 text-gray-600">
              <User className="w-4 h-4 text-[#4941EC] shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-gray-400 font-medium uppercase">Pengaju</p>
                <p className="font-semibold text-gray-900 truncate">{submission.submitter}</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 text-gray-600">
              <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] text-gray-400 font-medium uppercase">Waktu Pengajuan</p>
                <p className="font-semibold text-gray-900 truncate">{submission.date}</p>
              </div>
            </div>
          </div>

          {/* Category & Regency */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100">
              <span className="text-gray-500 text-xs flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-[#4941EC]" />
                Kategori:
              </span>
              <span className="font-semibold text-[#4941EC] bg-[#EEF0FF] px-2.5 py-1 rounded-lg text-xs">
                {submission.category}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100">
              <span className="text-gray-500 text-xs flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#60CE9F]" />
                Wilayah:
              </span>
              <span className="font-semibold text-gray-800 text-xs">
                {submission.detectedDistrict}
              </span>
            </div>
          </div>

          {/* Operational & Price info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl border border-gray-100">
              <span className="text-[10px] text-gray-400 uppercase flex items-center gap-1 font-semibold">
                <Coins className="w-3.5 h-3.5 text-[#EDAD40]" /> Rentang Tiket
              </span>
              <p className="text-xs font-semibold text-gray-800 mt-0.5">
                {submission.price_range || 'Gratis / Menyesuaikan'}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-gray-100">
              <span className="text-[10px] text-gray-400 uppercase flex items-center gap-1 font-semibold">
                <Clock className="w-3.5 h-3.5 text-[#60CE9F]" /> Jam Buka
              </span>
              <p className="text-xs font-semibold text-gray-800 mt-0.5">
                {submission.opening_hours || 'Setiap Hari'}
              </p>
            </div>
          </div>

          {/* Description if any */}
          {submission.description && (
            <div className="p-3 rounded-xl border border-gray-100 space-y-1">
              <span className="text-gray-400 text-[10px] uppercase font-bold flex items-center gap-1">
                <Info className="w-3.5 h-3.5 text-gray-400" />
                Deskripsi Destinasi
              </span>
              <p className="text-gray-700 text-xs leading-relaxed">{submission.description}</p>
            </div>
          )}

          {/* Spatial Coordinates & Google Maps Check */}
          <div className="p-3.5 rounded-2xl border border-gray-100 bg-[#FBFBFE] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-800 font-semibold flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#4941EC]" />
                Verifikasi Titik Lokasi (SRID 4326)
              </span>
              <a
                href={googleMapsCheckUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF2FF] text-[#4941EC] hover:bg-[#E0E7FF] font-semibold text-[11px] transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Cek di Maps</span>
              </a>
            </div>

            {submission.gmapsUrl && (
              <div className="p-2.5 rounded-xl bg-white border border-gray-200 text-xs font-mono text-gray-700 flex items-center justify-between gap-2">
                <span className="truncate">{submission.gmapsUrl}</span>
                <a
                  href={submission.gmapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#4941EC] hover:underline flex items-center gap-1 text-[11px] font-sans font-semibold shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Tautan Asli</span>
                </a>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-gray-500 text-[10px] font-semibold block mb-1">
                  Latitude (Lintang)
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={submission.status !== 'pending' || isLoading}
                  value={Number.isNaN(editLat) ? '' : editLat}
                  onChange={(e) => setEditLat(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-xs font-mono font-semibold text-gray-800 focus:outline-hidden focus:border-[#4941EC] disabled:bg-gray-50"
                />
              </div>
              <div>
                <label className="text-gray-500 text-[10px] font-semibold block mb-1">
                  Longitude (Bujur)
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={submission.status !== 'pending' || isLoading}
                  value={Number.isNaN(editLng) ? '' : editLng}
                  onChange={(e) => setEditLng(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 text-xs font-mono font-semibold text-gray-800 focus:outline-hidden focus:border-[#4941EC] disabled:bg-gray-50"
                />
              </div>
            </div>

            {/* Interactive Map Preview */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-gray-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#60CE9F]" />
                  Preview Peta Verifikasi Spasial
                </span>
                <button
                  type="button"
                  onClick={() => setShowMapPreview(!showMapPreview)}
                  className="text-[11px] text-[#4941EC] font-semibold hover:underline cursor-pointer"
                >
                  {showMapPreview ? 'Sembunyikan Peta' : 'Tampilkan Peta'}
                </button>
              </div>

              {showMapPreview && (
                <div className="space-y-2">
                  <AdminPoiMapPicker
                    lat={validLat}
                    lng={validLng}
                    onChange={(lat, lng) => {
                      if (submission.status === 'pending') {
                        setEditLat(lat);
                        setEditLng(lng);
                      }
                    }}
                  />
                  <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-[11px] text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Koordinat usulan ({validLat.toFixed(5)}, {validLng.toFixed(5)}) siap dipublikasikan ke PostGIS.
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Evidence Image Preview if attached */}
          {evidenceImageSrc && (
            <div className="p-3 rounded-2xl border border-gray-100 bg-[#FBFBFE] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-[#4941EC]" />
                  Foto Lampiran Pengguna
                </span>
                <button
                  type="button"
                  onClick={() => setShowFullPhoto(!showFullPhoto)}
                  className="text-[11px] font-semibold text-[#4941EC] hover:underline cursor-pointer"
                >
                  {showFullPhoto ? 'Perkecil' : 'Lihat Penuh'}
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={evidenceImageSrc}
                alt={`Foto bukti ${submission.name}`}
                className={`w-full rounded-xl object-cover border border-gray-200 transition-all ${
                  showFullPhoto ? 'max-h-80' : 'max-h-36'
                }`}
              />
            </div>
          )}

          {/* Curator Note Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-gray-400" />
              Catatan Kurator / Alasan (Opsional)
            </label>
            <textarea
              rows={2}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder="Tuliskan catatan untuk pengaju (misal: Disetujui / Alasan penolakan)..."
              disabled={isLoading || submission.status !== 'pending'}
              className="w-full text-xs p-3 rounded-xl border border-gray-200 bg-white outline-none focus:border-[#4941EC] transition-all resize-none disabled:bg-gray-50"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="p-4 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {submission.status !== 'pending' && (
            <span className="text-xs text-gray-500 font-medium">
              Status:{' '}
              <strong className="text-gray-800 capitalize">{submission.status}</strong>
            </span>
          )}

          <div className="flex items-center justify-end gap-2.5 ml-auto">
            <button
              type="button"
              disabled={isLoading}
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer disabled:opacity-50"
            >
              Tutup
            </button>

            {submission.status === 'pending' && (
              <>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleRejectClick}
                  className="px-4 py-2 rounded-full text-xs font-bold text-red-600 hover:bg-red-50 border border-red-200 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Tolak Pengajuan</span>
                </button>

                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleApproveClick}
                  className="px-5 py-2 rounded-full text-xs font-bold text-white bg-[#60CE9F] hover:bg-[#4EB789] transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>Setujui & Publikasikan POI</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
