'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  LocateOff,
  RefreshCw,
  ShieldAlert,
  Copy,
  Check,
  Settings,
  X,
} from 'lucide-react';

export type GpsErrorKind = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

export function classifyGeolocationError(err: GeolocationPositionError | null): GpsErrorKind {
  if (!err) return 'unavailable';
  if (err.code === 1) return 'denied';
  if (err.code === 3) return 'timeout';
  return 'unavailable';
}

interface GpsStatusAlertProps {
  kind: GpsErrorKind;
  contextLabel?: string;
  onRetry?: () => void;
  onClose?: () => void;
  isRetrying?: boolean;
  className?: string;
}

function getBrowserSettingsShortcut(): { browserLabel: string; settingsUrl: string; guideText: string } {
  if (typeof navigator === 'undefined') {
    return {
      browserLabel: 'Browser',
      settingsUrl: 'chrome://settings/content/location',
      guideText: 'Buka ikon gembok / pengaturan situs di bilah alamat browser lalu aktifkan Izin Lokasi (Allow).',
    };
  }
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('edg/')) {
    return {
      browserLabel: 'Microsoft Edge',
      settingsUrl: 'edge://settings/content/location',
      guideText: 'Klik ikon gembok di bilah alamat Edge → Izin untuk situs ini → Lokasi → Izinkan.',
    };
  }
  if (/iphone|ipad|ipod/.test(ua)) {
    return {
      browserLabel: 'Safari / iOS',
      settingsUrl: '',
      guideText: 'Buka Pengaturan iPhone → Privasi & Keamanan → Layanan Lokasi → aktifkan untuk Safari/Browser.',
    };
  }
  if (ua.includes('android')) {
    return {
      browserLabel: 'Browser Android',
      settingsUrl: 'chrome://settings/content/location',
      guideText: 'Ketuk ikon gembok di bilah alamat → Izin → Lokasi → Izinkan, lalu pastikan GPS HP aktif.',
    };
  }
  return {
    browserLabel: 'Google Chrome',
    settingsUrl: 'chrome://settings/content/location',
    guideText: 'Klik ikon pengaturan situs (gembok/slider) di samping URL → aktifkan Lokasi (Allow).',
  };
}

export default function GpsStatusAlert({
  kind,
  contextLabel = 'melanjutkan perjalanan',
  onRetry,
  onClose,
  isRetrying = false,
  className = '',
}: GpsStatusAlertProps) {
  const router = useRouter();
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Auto-recovery: watch browser geolocation permission changes so GPS activates immediately once user clicks Allow
  useEffect(() => {
    if (kind !== 'denied' || !onRetry) return;
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;

    let statusRef: PermissionStatus | null = null;
    const handleChange = () => {
      if (statusRef?.state === 'granted') {
        onRetry();
      }
    };

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        statusRef = status;
        if (status.state === 'granted') {
          onRetry();
        } else {
          status.addEventListener('change', handleChange);
        }
      })
      .catch(() => {
        // Permissions API unsupported in some browsers; manual retry still works
      });

    return () => {
      if (statusRef) {
        statusRef.removeEventListener('change', handleChange);
      }
    };
  }, [kind, onRetry]);

  const shortcut = getBrowserSettingsShortcut();

  const handleCopySettingsUrl = async () => {
    if (!shortcut.settingsUrl || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(shortcut.settingsUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const titleMap: Record<GpsErrorKind, string> = {
    unsupported: 'Perangkat Tidak Mendukung GPS',
    denied: 'Izin Akses GPS Ditolak',
    unavailable: 'Sinyal GPS Tidak Terdeteksi',
    timeout: 'Waktu Deteksi GPS Habis',
  };

  const descMap: Record<GpsErrorKind, string> = {
    unsupported: `Perangkat atau browser Anda tidak memiliki/mendukung sensor GPS. Mode Strict GPS sedang aktif sehingga lokasi perangkat diperlukan untuk ${contextLabel}.`,
    denied: `Akses lokasi GPS diblokir pada browser Anda. Mode Strict GPS mewajibkan izin lokasi perangkat untuk ${contextLabel}.`,
    unavailable: `Lokasi GPS perangkat tidak terdeteksi. Pastikan layanan lokasi (GPS/Location Services) pada perangkat sudah aktif dan berada di area dengan sinyal baik.`,
    timeout: `Perangkat membutuhkan waktu terlalu lama untuk mengunci sinyal GPS. Pastikan GPS aktif lalu coba deteksi ulang.`,
  };

  const isCritical = kind === 'unsupported' || kind === 'denied';

  return (
    <div
      role="alert"
      className={`rounded-2xl border p-4 shadow-sm flex flex-col gap-3 ${
        isCritical
          ? 'bg-rose-50 border-rose-200 text-rose-900'
          : 'bg-amber-50 border-amber-200 text-amber-900'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isCritical ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700'
            }`}
          >
            {kind === 'denied' ? (
              <ShieldAlert className="w-5 h-5" />
            ) : kind === 'unsupported' ? (
              <LocateOff className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-bold leading-snug">{titleMap[kind]}</h4>
            <p className="text-[11px] leading-relaxed mt-1 opacity-90">{descMap[kind]}</p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup peringatan GPS"
            className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Shortcut & Guide when Permission is Denied */}
      {kind === 'denied' && (
        <div className="bg-white/85 rounded-xl p-3 border border-rose-200/70 flex flex-col gap-2">
          <p className="text-[11px] font-semibold text-gray-800">
            Panduan Cepat ({shortcut.browserLabel}):
          </p>
          <p className="text-[11px] text-gray-600 leading-relaxed">{shortcut.guideText}</p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => router.push('/profile?open=privacy')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Buka Pengaturan Izin Lokasi</span>
            </button>
            {shortcut.settingsUrl && (
              <button
                type="button"
                onClick={handleCopySettingsUrl}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Link Izin Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-gray-500" />
                    <span>Salin Link Izin Browser</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Retry Action (for denied after user enables permission, unavailable, or timeout) */}
      {kind !== 'unsupported' && onRetry && (
        <button
          type="button"
          disabled={isRetrying}
          onClick={onRetry}
          className={`w-full min-h-[48px] px-4 py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60 ${
            isCritical
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'bg-amber-600 hover:bg-amber-700 text-white'
          }`}
        >
          <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
          <span>{isRetrying ? 'Mendeteksi GPS Perangkat...' : 'Coba Deteksi Ulang GPS'}</span>
        </button>
      )}
    </div>
  );
}
