'use client';

import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  LocateFixed,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Save,
} from 'lucide-react';
import { getGpsPolicy, updateAdminGpsPolicy } from '@/lib/api';
import { invalidateGpsPolicyCache } from '@/hooks/useGpsPolicy';

const RADIUS_PRESETS = [100, 200, 500, 1000];

export default function AdminGpsSettingsCard() {
  const [strictEnabled, setStrictEnabled] = useState<boolean>(false);
  const [radiusMeters, setRadiusMeters] = useState<number>(200);
  const [initialState, setInitialState] = useState<{ strict: boolean; radius: number }>({
    strict: false,
    radius: 200,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    getGpsPolicy()
      .then((policy) => {
        if (!mounted) return;
        setStrictEnabled(policy.strict_gps_enabled);
        setRadiusMeters(policy.checkin_radius_meters);
        setInitialState({
          strict: policy.strict_gps_enabled,
          radius: policy.checkin_radius_meters,
        });
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const hasChanges =
    strictEnabled !== initialState.strict || radiusMeters !== initialState.radius;

  const handleSave = async () => {
    const safeRadius = Math.max(50, Math.min(5000, Math.round(Number(radiusMeters) || 200)));
    setRadiusMeters(safeRadius);
    setIsSaving(true);
    setFeedback(null);

    try {
      const res = await updateAdminGpsPolicy({
        strict_gps_enabled: strictEnabled,
        checkin_radius_meters: safeRadius,
      });
      invalidateGpsPolicyCache();
      setInitialState({
        strict: res.data.strict_gps_enabled,
        radius: res.data.checkin_radius_meters,
      });
      setStrictEnabled(res.data.strict_gps_enabled);
      setRadiusMeters(res.data.checkin_radius_meters);
      setFeedback({
        type: 'success',
        text:
          res.message ||
          (res.data.strict_gps_enabled
            ? `Mode Strict GPS aktif (radius check-in ${res.data.checkin_radius_meters} m).`
            : 'Mode Strict GPS dinonaktifkan.'),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Strict GPS.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [feedback]);

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.03)] p-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: Title, Status Pill & Description */}
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
              strictEnabled
                ? 'bg-[#EEF0FF] text-[#4941EC]'
                : 'bg-gray-100 text-gray-500'
            }`}
          >
            {strictEnabled ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <LocateFixed className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-gray-900 tracking-tight">
                Kebijakan Strict GPS &amp; Radius Check-In
              </h2>
              {isLoading ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                  Memuat...
                </span>
              ) : strictEnabled ? (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Strict GPS Aktif ({radiusMeters} m)
                </span>
              ) : (
                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600">
                  Mode Normal (Nonaktif)
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-1 leading-relaxed max-w-2xl">
              Saat diaktifkan, titik keberangkatan perjalanan otomatis diambil dari GPS perangkat ketika pengguna menekan{' '}
              <span className="font-semibold text-gray-700">Mulai Perjalanan</span> dan check-in destinasi hanya diizinkan jika pengguna berada dalam radius geofence yang ditetapkan.
            </p>
          </div>
        </div>

        {/* Right: Toggle Switch, Radius Controls & Save Button */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Toggle Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={strictEnabled}
            aria-label="Aktifkan atau nonaktifkan Mode Strict GPS"
            disabled={isLoading || isSaving}
            onClick={() => setStrictEnabled((prev) => !prev)}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center gap-2.5 transition-all cursor-pointer disabled:opacity-60 ${
              strictEnabled
                ? 'bg-[#EEF0FF] border-[#4941EC]/35 text-[#4941EC]'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                strictEnabled ? 'bg-[#4941EC]' : 'bg-gray-300'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                  strictEnabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </span>
            <span className="text-xs font-bold whitespace-nowrap">
              {strictEnabled ? 'Strict ON' : 'Strict OFF'}
            </span>
          </button>

          {/* Radius Input + Quick Presets */}
          <div className="flex items-center gap-1.5 bg-[#F6F8FB] border border-gray-200/80 rounded-xl px-2.5 py-1.5">
            <label htmlFor="admin-checkin-radius" className="text-[11px] font-semibold text-gray-500 whitespace-nowrap">
              Radius:
            </label>
            <input
              id="admin-checkin-radius"
              type="number"
              min={50}
              max={5000}
              step={50}
              disabled={isLoading || isSaving}
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(Number(e.target.value))}
              className="w-18 bg-white border border-gray-200 rounded-lg px-2 py-1 text-xs font-bold text-gray-900 text-center focus:outline-none focus:ring-2 focus:ring-[#4941EC]/25"
            />
            <span className="text-[11px] font-medium text-gray-500">m</span>
            <div className="hidden sm:flex items-center gap-1 ml-1 pl-1.5 border-l border-gray-200">
              {RADIUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isLoading || isSaving}
                  onClick={() => setRadiusMeters(preset)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                    radiusMeters === preset
                      ? 'bg-[#4941EC] text-white'
                      : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200/70'
                  }`}
                >
                  {preset >= 1000 ? `${preset / 1000}km` : `${preset}m`}
                </button>
              ))}
            </div>
          </div>

          {/* Save Button */}
          <button
            type="button"
            disabled={isLoading || isSaving || !hasChanges}
            onClick={handleSave}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4941EC] hover:bg-[#3D35D9] active:scale-[0.98] disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Menyimpan...</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Simpan</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Inline Feedback Toast */}
      {feedback && (
        <div
          className={`mt-3.5 px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </section>
  );
}
