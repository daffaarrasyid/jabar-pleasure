'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Search, Bell, LogOut, Menu, CheckCircle2, MessageSquare } from 'lucide-react';

interface AdminNavbarProps {
  adminName?: string;
  pendingCount?: number;
  unreadFeedbackCount?: number;
  onLogout?: () => void;
  onToggleSidebar?: () => void;
  onOpenPending?: () => void;
  onOpenFeedback?: () => void;
  isScrolled?: boolean;
  className?: string;
}

export default function AdminNavbar({
  adminName = 'Admin123',
  pendingCount = 0,
  unreadFeedbackCount = 0,
  onLogout,
  onToggleSidebar,
  onOpenPending,
  onOpenFeedback,
  isScrolled = false,
  className = '',
}: AdminNavbarProps) {
  const [isBellOpen, setIsBellOpen] = useState(false);
  const bellWrapperRef = useRef<HTMLDivElement | null>(null);
  const totalAlertCount = Math.max(0, pendingCount) + Math.max(0, unreadFeedbackCount);
  const formattedAlertCount = totalAlertCount > 99 ? '99+' : String(totalAlertCount);

  useEffect(() => {
    if (!isBellOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (bellWrapperRef.current && !bellWrapperRef.current.contains(e.target as Node)) {
        setIsBellOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isBellOpen]);
  return (
    <header
      className={`sticky top-4 z-40 w-full rounded-full px-4 sm:px-6 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] mb-8 select-none ${
        isScrolled
          ? 'py-2 bg-white/90 backdrop-blur-xl shadow-[0_10px_30px_rgba(0,0,0,0.08)] border border-gray-200/90'
          : 'py-2.5 bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)] border border-gray-100'
      } flex items-center justify-between ${className}`}
    >
      {/* Left: Mobile hamburger + Search input */}
      <div className="flex items-center gap-3 flex-1 max-w-md">
        {/* Mobile Hamburger Button */}
        <button
          type="button"
          onClick={onToggleSidebar}
          className="group p-1.5 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 lg:hidden transition-all duration-200 cursor-pointer"
          aria-label="Buka menu navigasi"
        >
          <Menu className="w-5 h-5 stroke-[2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-120 group-active:scale-90" />
        </button>

        {/* Search capsule */}
        <div className="group flex items-center gap-2.5 bg-[#F6F7FB] rounded-full px-4 py-2 w-full max-w-xs transition-all focus-within:ring-2 focus-within:ring-[#4941EC]/20 focus-within:bg-white">
          <Search className="w-4 h-4 text-gray-400 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-focus-within:scale-115 group-hover:scale-115" />
          <input
            type="text"
            placeholder="Search...."
            className="bg-transparent text-xs sm:text-sm text-gray-700 placeholder:text-gray-400 outline-none w-full"
          />
        </div>
      </div>

      {/* Right: Notification Bell + Admin Profile + Logout */}
      <div className="flex items-center gap-4 sm:gap-6 shrink-0">
        {/* Notification Bell with dynamic actionable badge & quick-jump popover */}
        <div ref={bellWrapperRef} className="relative">
          <button
            type="button"
            onClick={() => setIsBellOpen((prev) => !prev)}
            className="group relative p-1.5 text-gray-500 hover:text-gray-800 transition-colors cursor-pointer"
            aria-label="Notifikasi Antrean Admin"
            title={
              totalAlertCount > 0
                ? `${pendingCount} pengajuan lokasi & ${unreadFeedbackCount} masukan belum dibaca`
                : 'Semua antrean admin telah ditangani'
            }
          >
            <Bell className="w-5 h-5 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-125 group-active:scale-90" />
            {totalAlertCount > 0 ? (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[9px] font-bold ring-2 ring-white animate-pulse">
                {formattedAlertCount}
              </span>
            ) : (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white transition-transform duration-300 group-hover:scale-125" />
            )}
          </button>

          {isBellOpen && (
            <div className="absolute right-0 mt-3 w-72 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                <span className="text-xs font-bold text-gray-900">Antrean Tindakan Admin</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF0FF] text-[#4941EC]">
                  {totalAlertCount} aktif
                </span>
              </div>
              <div className="py-1 flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsBellOpen(false);
                    onOpenPending?.();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-gray-50 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-800 truncate">Pengajuan Lokasi</p>
                      <p className="text-[10px] text-gray-400">Menunggu validasi kurator</p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      pendingCount > 0 ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-400'
                    }`}
                  >
                    {pendingCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsBellOpen(false);
                    onOpenFeedback?.();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-gray-50 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-[#EEF0FF] text-[#4941EC] flex items-center justify-center shrink-0">
                      <MessageSquare className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-800 truncate">Saran &amp; Masukan</p>
                      <p className="text-[10px] text-gray-400">Pesan belum dibaca</p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      unreadFeedbackCount > 0 ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-400'
                    }`}
                  >
                    {unreadFeedbackCount}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Admin Profile Chip */}
        <div className="group flex items-center gap-2.5 cursor-pointer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/admin-avatar.png"
            alt={adminName}
            suppressHydrationWarning
            className="w-8 h-8 rounded-full object-cover border border-gray-200 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 shadow-2xs"
          />
          <div className="hidden sm:flex flex-col text-left">
            <span
              suppressHydrationWarning
              className="text-xs font-semibold text-gray-900 leading-tight group-hover:text-[#4941EC] transition-colors"
            >
              {adminName}
            </span>
            <span className="text-[10px] text-gray-400 leading-tight">
              Administrator
            </span>
          </div>
        </div>

        {/* Logout Button */}
        <button
          type="button"
          onClick={onLogout}
          title="Keluar dari akun admin"
          className="group p-1.5 text-gray-700 hover:text-red-600 transition-colors cursor-pointer"
        >
          <LogOut className="w-5 h-5 stroke-[2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 group-active:scale-90" />
        </button>
      </div>
    </header>
  );
}
