'use client';

import React, { useEffect, useState, useRef } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MapPin,
  PlayCircle,
  ChevronRight,
  Camera,
  CheckCircle2,
} from 'lucide-react';
import { TimelapseStop } from '@/lib/api';

interface TimelapseFloatingCardProps {
  stop: TimelapseStop | null;
  stopIndex: number;
  totalStops: number;
  screenPos: { x: number; y: number } | null;
  containerBounds?: { width: number; height: number } | null;
  onAdvance: () => void;
  autoAdvanceSeconds?: number;
}

export default function TimelapseFloatingCard({
  stop,
  stopIndex,
  totalStops,
  screenPos,
  containerBounds,
  onAdvance,
  autoAdvanceSeconds = 5,
}: TimelapseFloatingCardProps) {
  const [timeLeft, setTimeLeft] = useState(autoAdvanceSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);
  const [verifiedImageUrls, setVerifiedImageUrls] = useState<Record<string, boolean>>({});
  const onAdvanceRef = useRef(onAdvance);

  useEffect(() => {
    onAdvanceRef.current = onAdvance;
  }, [onAdvance]);

  useEffect(() => {
    if (!stop) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimeLeft(autoAdvanceSeconds);
    setIsPaused(false);
    setActiveMediaIdx(0);
    setVerifiedImageUrls({});

    if (!Array.isArray(stop.media) || stop.media.length === 0) return;

    let cancelled = false;
    stop.media.forEach((m) => {
      if (!m || !m.url || m.type === 'video' || m.url.startsWith('blob:')) return;
      const img = new window.Image();
      img.onload = () => {
        if (!cancelled && img.naturalWidth > 0) {
          setVerifiedImageUrls((prev) => (prev[m.url] ? prev : { ...prev, [m.url]: true }));
        }
      };
      img.src = m.url;
    });

    return () => {
      cancelled = true;
    };
  }, [stop, autoAdvanceSeconds]);

  // Only show media items that are actually uploaded & loadable (never render an empty image box)
  const validMediaList = React.useMemo(() => {
    if (!stop || !Array.isArray(stop.media)) return [];
    return stop.media.filter((m) => {
      if (!m || !m.url || m.url.trim() === '' || m.url.startsWith('blob:')) return false;
      if (m.type === 'video') return true;
      return Boolean(verifiedImageUrls[m.url]);
    });
  }, [stop, verifiedImageUrls]);

  useEffect(() => {
    if (!stop || isPaused || validMediaList.length <= 1) return;
    const cycleTimer = setInterval(() => {
      setActiveMediaIdx((prev) => (prev + 1) % validMediaList.length);
    }, 2000);
    return () => clearInterval(cycleTimer);
  }, [stop, isPaused, validMediaList.length]);

  useEffect(() => {
    if (!stop || isPaused) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setTimeout(() => onAdvanceRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [stop, isPaused]);

  if (!stop) return null;

  const hasMedia = validMediaList.length > 0;
  const safeMediaIdx = hasMedia ? activeMediaIdx % validMediaList.length : 0;
  const activeMedia = hasMedia ? validMediaList[safeMediaIdx] : null;
  const totalDestinations = Math.max(1, totalStops - 1);
  const displayStopNum = stopIndex > 0 ? stopIndex : 1;

  const viewportW = containerBounds?.width || (typeof window !== 'undefined' ? window.innerWidth : 400);
  const viewportH = containerBounds?.height || (typeof window !== 'undefined' ? window.innerHeight : 760);
  const horizontalMargin = 16;
  const cardWidth = Math.min(312, Math.max(240, viewportW - horizontalMargin * 2));
  const halfW = cardWidth / 2;
  const minAnchorY = hasMedia ? 320 : 255;

  // Keep popup centered horizontally in the viewport above the car icon
  const centerX = viewportW / 2;
  const anchorX = screenPos ? screenPos.x : centerX;
  const clampedX = Math.max(halfW + horizontalMargin, Math.min(viewportW - halfW - horizontalMargin, centerX));
  const clampedY = screenPos
    ? Math.max(minAnchorY, Math.min(viewportH - 36, screenPos.y - 28))
    : Math.round(viewportH * 0.45);
  const caretOffset = screenPos
    ? Math.max(-halfW + 24, Math.min(halfW - 24, anchorX - clampedX))
    : 0;

  return (
    <div
      style={{
        position: 'absolute',
        left: `${clampedX}px`,
        top: `${clampedY}px`,
        width: `${cardWidth}px`,
        zIndex: 50,
      }}
      className="-translate-x-1/2 -translate-y-full select-none pointer-events-auto"
    >
      <AnimatePresence>
        <motion.div
          key={`stop-card-${stop.id}-${stopIndex}`}
          initial={{ opacity: 0, scale: 0.85, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 8 }}
          transition={{ type: 'spring', damping: 24, stiffness: 320 }}
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          className="relative w-full"
        >
          {/* Main Floating Card Container */}
          <div className="relative bg-white/95 backdrop-blur-md rounded-2xl shadow-[0_18px_42px_rgba(0,0,0,0.38)] border border-white/60 overflow-hidden flex flex-col">
          {/* Top Banner (User Destination Documentation Photo/Video or Compact Icon Header) */}
          {hasMedia && activeMedia ? (
            <div className="relative w-full h-32 bg-gray-900 overflow-hidden">
              {activeMedia.type === 'video' ? (
                <div className="relative w-full h-full flex items-center justify-center bg-gray-950 text-white">
                  <PlayCircle className="w-10 h-10 text-[#60CE9F] drop-shadow-md" />
                  <span className="absolute bottom-2 left-2 text-[10px] bg-black/60 px-2 py-0.5 rounded text-white font-semibold">
                    Video Kenangan
                  </span>
                </div>
              ) : (
                <Image
                  src={activeMedia.url}
                  alt={activeMedia.caption || stop.name}
                  fill
                  unoptimized
                  onError={() => {
                    setVerifiedImageUrls((prev) => {
                      const next = { ...prev };
                      delete next[activeMedia.url];
                      return next;
                    });
                  }}
                  className="object-cover"
                  sizes="320px"
                  priority
                />
              )}

              {/* Gradient Overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none" />

              {/* Badges on Media */}
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between">
                <span className="bg-black/60 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1">
                  <Camera className="w-3 h-3 text-[#60CE9F]" />
                  <span>
                    {validMediaList.length > 1
                      ? `${safeMediaIdx + 1}/${validMediaList.length} dokumentasi`
                      : '1 dokumentasi'}
                  </span>
                </span>
                <span className="bg-[#4941EC]/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                  Stop {displayStopNum}/{totalDestinations}
                </span>
              </div>

              {/* Multi-photo indicator dots */}
              {validMediaList.length > 1 && (
                <div className="absolute bottom-2 right-2.5 flex items-center gap-1 z-10">
                  {validMediaList.slice(0, 5).map((m, idx) => (
                    <button
                      key={m.id || idx}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMediaIdx(idx);
                      }}
                      aria-label={`Lihat dokumentasi ${idx + 1}`}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === safeMediaIdx
                          ? 'w-4 bg-[#60CE9F]'
                          : 'w-1.5 bg-white/60 hover:bg-white'
                      }`}
                    />
                  ))}
                </div>
              )}

              {/* Caption Preview */}
              {activeMedia.caption && (
                <p className="absolute bottom-2 left-3 right-14 text-[11px] text-white/95 font-medium truncate drop-shadow-md">
                  &ldquo;{activeMedia.caption}&rdquo;
                </p>
              )}
            </div>
          ) : (
            <div className="p-3 bg-gradient-to-r from-[#EEF2FF] to-[#E0E7FF] border-b border-[#4941EC]/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#4941EC] text-white flex items-center justify-center shadow-xs">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-[#4941EC] block leading-tight">
                    {stop.category || 'Destinasi Wisata'}
                  </span>
                  <span className="text-[10px] text-gray-500 font-medium">
                    Pemberhentian ke-{displayStopNum}
                  </span>
                </div>
              </div>
              <span className="bg-white/80 text-[#4941EC] text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#4941EC]/20 shadow-2xs">
                {displayStopNum}/{totalDestinations}
              </span>
            </div>
          )}

          {/* Card Body */}
          <div className="p-3.5 flex flex-col gap-2">
            <div>
              <div className="flex items-center gap-1.5 mb-0.5">
                <span className="text-[10px] font-semibold text-[#60CE9F] bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/50 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-[#60CE9F]" />
                  <span>Sudah Sampai</span>
                </span>
              </div>
              <h3 className="text-sm font-bold text-gray-900 truncate" title={stop.name}>
                {stop.name}
              </h3>
            </div>

            {/* Action Row */}
            <div className="flex items-center justify-between pt-1 border-t border-gray-100">
              <span className="text-[10px] text-gray-400 font-medium">
                Lanjut dalam <span className="font-mono font-bold text-gray-700">{timeLeft}s</span>
              </span>

              <button
                type="button"
                onClick={onAdvance}
                aria-label="Lanjut Perjalanan"
                className="min-h-[44px] px-3.5 bg-[#4941EC] hover:bg-[#3D35D9] active:scale-95 text-white font-semibold text-xs rounded-xl flex items-center gap-1.5 shadow-md shadow-[#4941EC]/30 transition-all cursor-pointer"
              >
                <span>Lanjut</span>
                <ChevronRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Auto-Advance Bottom Scrubber Bar */}
          <div className="w-full h-1 bg-gray-100 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#4941EC] to-[#60CE9F] transition-all duration-1000 ease-linear"
              style={{ width: `${((autoAdvanceSeconds - timeLeft) / autoAdvanceSeconds) * 100}%` }}
            />
          </div>
        </div>

          {/* Downward Speech Bubble Caret pointing directly toward the car icon */}
          {screenPos && (
            <div
              className="absolute -bottom-2 -translate-x-1/2 w-4 h-4 bg-white/95 rotate-45 border-r border-b border-gray-200/60 shadow-xs pointer-events-none"
              style={{ left: `calc(50% + ${caretOffset}px)` }}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
