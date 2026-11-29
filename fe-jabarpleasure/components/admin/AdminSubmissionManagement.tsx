'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  Layers,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  MapPin,
  ExternalLink,
  X,
  Loader2,
  Check,
} from 'lucide-react';
import {
  getAdminSubmissions,
  approveSubmission,
  rejectSubmission,
} from '@/lib/api';
import InspectionModal, {
  PendingSubmission,
  InspectionApprovePayload,
  mapApiSubmissionToInspection,
} from './InspectionModal';

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  formatDot?: boolean;
}

function AnimatedNumber({
  value,
  duration = 1400,
  formatDot = true,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number>(0);

  useEffect(() => {
    let startTimestamp: number | null = null;
    let animationFrameId: number;

    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const elapsed = timestamp - startTimestamp;
      const progress = Math.min(elapsed / duration, 1);

      // Smooth ease-out cubic
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(easeProgress * value);

      setDisplayValue(current);

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(step);
      }
    };

    animationFrameId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [value, duration]);

  const formatted = formatDot
    ? displayValue.toLocaleString('id-ID')
    : displayValue.toString();

  return <>{formatted}</>;
}

export interface DestinationSubmission extends PendingSubmission {
  method: 'gps' | 'maps_link';
  locationDetail: string;
  adminNotes?: string;
}

// Helper to compute sliding window pagination numbers
function getPageNumbers(currentPage: number, totalPages: number): (number | string)[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  if (currentPage <= 3) {
    return [1, 2, 3, 4, '...', totalPages];
  }

  if (currentPage >= totalPages - 2) {
    return [1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
}

export default function AdminSubmissionManagement({
  onSubmissionsChanged,
}: {
  onSubmissionsChanged?: () => void;
} = {}) {
  const [submissions, setSubmissions] = useState<DestinationSubmission[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isActionLoading, setIsActionLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedMethod, setSelectedMethod] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(5);

  // Load submissions from backend API
  const loadSubmissions = React.useCallback(async (showLoading = false) => {
    if (showLoading) {
      setIsLoading(true);
    }
    try {
      const data = await getAdminSubmissions();
      if (Array.isArray(data)) {
        const mapped: DestinationSubmission[] = data.map((sub: any) => {
          const base = mapApiSubmissionToInspection(sub);
          return {
            ...base,
            method: base.methodType,
            locationDetail: base.coordsOrUrl,
            adminNotes: base.admin_note ?? undefined,
          };
        });
        setSubmissions(mapped);
      }
    } catch (err) {
      console.error('Failed to load submissions:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSubmissions(false);
  }, [loadSubmissions]);

  // Custom Dropdown states
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [isMethodDropdownOpen, setIsMethodDropdownOpen] = useState(false);
  const [isLimitDropdownOpen, setIsLimitDropdownOpen] = useState(false);

  // Inspection Modal States (Unified reusable InspectionModal)
  const [inspectingSub, setInspectingSub] = useState<DestinationSubmission | null>(null);

  // Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<{
    id: number | string;
    prevStatus: 'pending' | 'approved' | 'rejected';
    name: string;
  } | null>(null);

  // Close dropdowns on outside pointer down
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-dropdown]')) {
        setIsStatusDropdownOpen(false);
        setIsMethodDropdownOpen(false);
        setIsLimitDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Real Dynamic KPI Counts from submissions
  const pendingCount = submissions.filter((s) => s.status === 'pending').length;
  const approvedCount = submissions.filter((s) => s.status === 'approved').length;
  const rejectedCount = submissions.filter((s) => s.status === 'rejected').length;
  const totalCount = submissions.length;

  // Filtered submissions
  const filteredSubmissions = useMemo(() => {
    return submissions.filter((item) => {
      const matchSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.submitter.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.locationDetail.toLowerCase().includes(searchQuery.toLowerCase());

      const matchStatus =
        selectedStatus === 'all' || item.status === selectedStatus;

      const matchMethod =
        selectedMethod === 'all' || item.method === selectedMethod;

      return matchSearch && matchStatus && matchMethod;
    });
  }, [submissions, searchQuery, selectedStatus, selectedMethod]);

  // Pagination calculation
  const totalPages = Math.ceil(filteredSubmissions.length / itemsPerPage) || 1;
  const paginatedSubmissions = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredSubmissions.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredSubmissions, currentPage, itemsPerPage]);

  const totalItems = filteredSubmissions.length;
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);

  const pageNumbers = useMemo(() => {
    return getPageNumbers(currentPage, totalPages);
  }, [currentPage, totalPages]);

  // Open Inspection / Detail Modal
  const handleOpenInspection = (sub: DestinationSubmission) => {
    setInspectingSub(sub);
  };

  // Approve Submission via Backend
  const handleApprove = async (id: number | string, payload: InspectionApprovePayload) => {
    const target = submissions.find((s) => s.id === id);
    if (!target) return;

    setIsActionLoading(true);
    setLastAction({ id, prevStatus: target.status, name: target.name });
    try {
      await approveSubmission(id, payload);
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                status: 'approved',
                latitude: payload.latitude,
                longitude: payload.longitude,
              }
            : s
        )
      );
      setInspectingSub(null);
      showToast(`Pengajuan "${target.name}" disetujui & dipublikasikan ke basis data publik.`);
      await loadSubmissions();
      onSubmissionsChanged?.();
    } catch (err: any) {
      showToast(err.message || 'Gagal menyetujui pengajuan.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // Reject Submission via Backend
  const handleReject = async (id: number | string, adminNote?: string) => {
    const target = submissions.find((s) => s.id === id);
    if (!target) return;

    setIsActionLoading(true);
    setLastAction({ id, prevStatus: target.status, name: target.name });
    try {
      await rejectSubmission(id, adminNote);
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                status: 'rejected',
                adminNotes: adminNote || 'Lokasi tidak memenuhi kriteria verifikasi spasial.',
              }
            : s
        )
      );
      setInspectingSub(null);
      showToast(`Pengajuan "${target.name}" ditolak.`);
      await loadSubmissions();
      onSubmissionsChanged?.();
    } catch (err: any) {
      showToast(err.message || 'Gagal menolak pengajuan.');
    } finally {
      setIsActionLoading(false);
    }
  };

  // Undo Last Action
  const handleUndo = () => {
    if (!lastAction) return;
    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === lastAction.id
          ? {
              ...s,
              status: lastAction.prevStatus,
            }
          : s
      )
    );
    const restoredName = lastAction.name;
    setLastAction(null);
    showToast(`Status pengajuan "${restoredName}" dikembalikan.`);
  };

  return (
    <div className="space-y-6">
      {/* Apple UI Liquid Glass Toast Notification with Undo */}
      {toastMessage && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[100] max-w-[calc(100vw-32px)] sm:max-w-lg w-max flex items-center gap-2.5 pl-3.5 pr-3 py-2.5 rounded-full bg-white/85 backdrop-blur-xl saturate-150 border border-white/70 shadow-[0_10px_32px_rgba(0,0,0,0.12),0_2px_8px_rgba(0,0,0,0.04),inset_0_1px_1px_rgba(255,255,255,0.95)] ring-1 ring-black/[0.04] text-gray-800 text-xs sm:text-[13px] font-semibold animate-in fade-in zoom-in-95 slide-in-from-top-4 duration-300"
          role="alert"
        >
          <div className="w-6 h-6 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 stroke-[2.5]" />
          </div>
          <span className="truncate leading-snug">{toastMessage}</span>
          {lastAction && (
            <button
              type="button"
              onClick={handleUndo}
              className="ml-2 px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-800 font-semibold text-[11px] transition-all cursor-pointer shrink-0"
            >
              Urungkan
            </button>
          )}
        </div>
      )}

      {/* Page Title & Subtitle */}
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
          Manajemen Pengajuan Lokasi Destinasi Baru (User-Generated Content)
        </h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">
          Validasi dan moderasi usulan tempat wisata baru dari pengguna sebelum dimasukkan ke basis data publik
        </p>
      </div>

      {/* 4 KPI Summary Cards (Pending, Disetujui, Ditolak, Total Pengajuan) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Pending */}
        <div className="group bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.02)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.06)] hover:-translate-y-1.5 hover:border-gray-200/80 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center gap-3.5 cursor-default select-none">
          <div className="w-11 h-11 rounded-full bg-[#EDAD40] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(237,173,64,0.25)] transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 group-hover:shadow-[0_6px_18px_rgba(237,173,64,0.35)]">
            <Clock className="w-5 h-5 stroke-[2.2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-110" />
          </div>
          <div>
            <span className="text-xs font-semibold text-gray-800">Pending</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
                <AnimatedNumber value={pendingCount} formatDot={false} />
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5">
              menunggu validasi kurator
            </p>
          </div>
        </div>

        {/* Card 2: Disetujui */}
        <div className="group bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.02)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.06)] hover:-translate-y-1.5 hover:border-gray-200/80 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center gap-3.5 cursor-default select-none">
          <div className="w-11 h-11 rounded-full bg-[#60CE9F] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(96,206,159,0.3)] transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 group-hover:shadow-[0_6px_18px_rgba(96,206,159,0.35)]">
            <CheckCircle2 className="w-5 h-5 stroke-[2.2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-110" />
          </div>
          <div>
            <span className="text-xs font-semibold text-gray-800">Disetujui</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
                <AnimatedNumber value={approvedCount} formatDot={false} />
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5">
              terverifikasi ke peta publik
            </p>
          </div>
        </div>

        {/* Card 3: Ditolak */}
        <div className="group bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.02)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.06)] hover:-translate-y-1.5 hover:border-gray-200/80 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center gap-3.5 cursor-default select-none">
          <div className="w-11 h-11 rounded-full bg-[#EF4444] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(239,68,68,0.25)] transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 group-hover:shadow-[0_6px_18px_rgba(239,68,68,0.35)]">
            <XCircle className="w-5 h-5 stroke-[2.2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-110" />
          </div>
          <div>
            <span className="text-xs font-semibold text-gray-800">Ditolak</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
                <AnimatedNumber value={rejectedCount} formatDot={false} />
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5">
              tidak memenuhi kriteria
            </p>
          </div>
        </div>

        {/* Card 4: Total Pengajuan */}
        <div className="group bg-white rounded-2xl p-4 sm:p-5 border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.02)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.06)] hover:-translate-y-1.5 hover:border-gray-200/80 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center gap-3.5 cursor-default select-none">
          <div className="w-11 h-11 rounded-full bg-[#4941EC] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(73,65,236,0.25)] transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-115 group-hover:shadow-[0_6px_18px_rgba(73,65,236,0.35)]">
            <Layers className="w-5 h-5 stroke-[2.2] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-110" />
          </div>
          <div>
            <span className="text-xs font-semibold text-gray-800">Total Pengajuan</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
                <AnimatedNumber value={totalCount} formatDot={false} />
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5">
              agregasi pengajuan UGC
            </p>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SINGLE UNIFIED CONTAINER (Filters, Actions, and Submissions Table)         */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-[0_2px_12px_rgba(0,0,0,0.02)] overflow-hidden">
        {/* Top Controls Area */}
        <div className="p-5 sm:p-6 pb-4 space-y-4">
          {/* Row 1: Title on the left, Total Antrean on the right (NO background fill) */}
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-semibold text-gray-900 tracking-tight">
              Daftar Antrean Pengajuan Tempat Baru
            </h2>
            <span className="text-xs sm:text-sm font-semibold text-[#4941EC]">
              Total: {filteredSubmissions.length} Antrean
            </span>
          </div>

          {/* Row 2: Search bar + Status dropdown + Metode dropdown */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-4xl">
              {/* Search bar (rounded-full) */}
              <div className="group relative flex-1 min-w-[200px] max-w-xs">
                <div className="absolute inset-y-0 left-3.5 flex items-center pointer-events-none text-gray-400">
                  <Search className="w-4 h-4 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-focus-within:scale-115" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Cari tempat atau nama pengaju..."
                  className="w-full pl-10 pr-9 py-2 rounded-full bg-[#F6F7FB] border border-transparent focus:border-gray-200 focus:bg-white text-xs sm:text-sm text-gray-800 placeholder:text-gray-400 outline-none transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute inset-y-0 right-3 flex items-center text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Custom Status Dropdown (rounded-full) */}
              <div className="relative" data-dropdown>
                <button
                  type="button"
                  onClick={() => {
                    setIsStatusDropdownOpen(!isStatusDropdownOpen);
                    setIsMethodDropdownOpen(false);
                    setIsLimitDropdownOpen(false);
                  }}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    selectedStatus !== 'all'
                      ? 'bg-[#EEF2FF] text-[#4941EC] border-[#4941EC]/30'
                      : 'bg-[#F6F7FB] text-gray-700 border-transparent hover:bg-white hover:border-gray-200'
                  }`}
                >
                  <span className="truncate max-w-[160px]">
                    {selectedStatus === 'all'
                      ? 'Semua Status'
                      : selectedStatus === 'pending'
                      ? 'Menunggu Validasi'
                      : selectedStatus === 'approved'
                      ? 'Disetujui'
                      : 'Ditolak'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${
                      isStatusDropdownOpen ? 'rotate-180 text-[#4941EC]' : ''
                    }`}
                  />
                </button>

                {isStatusDropdownOpen && (
                  <div className="absolute left-0 top-full mt-2 w-56 bg-white/95 backdrop-blur-xl border border-gray-100 shadow-[0_10px_30px_rgba(0,0,0,0.08)] rounded-2xl p-1.5 z-30 animate-in fade-in zoom-in-95 duration-150">
                    {[
                      { value: 'all', label: 'Semua Status' },
                      { value: 'pending', label: 'Menunggu Validasi (Pending)' },
                      { value: 'approved', label: 'Disetujui' },
                      { value: 'rejected', label: 'Ditolak' },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => {
                          setSelectedStatus(opt.value);
                          setIsStatusDropdownOpen(false);
                          setCurrentPage(1);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                          selectedStatus === opt.value
                            ? 'bg-[#EEF2FF] text-[#4941EC] font-semibold'
                            : 'text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selectedStatus === opt.value && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Custom Metode Dropdown (rounded-full) */}
              <div className="relative" data-dropdown>
                <button
                  type="button"
                  onClick={() => {
                    setIsMethodDropdownOpen(!isMethodDropdownOpen);
                    setIsStatusDropdownOpen(false);
                    setIsLimitDropdownOpen(false);
                  }}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    selectedMethod !== 'all'
                      ? 'bg-[#EEF2FF] text-[#4941EC] border-[#4941EC]/30'
                      : 'bg-[#F6F7FB] text-gray-700 border-transparent hover:bg-white hover:border-gray-200'
                  }`}
                >
                  <span className="truncate max-w-[150px]">
                    {selectedMethod === 'all'
                      ? 'Semua Metode'
                      : selectedMethod === 'gps'
                      ? 'Realtime GPS'
                      : 'Link Google Maps'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${
                      isMethodDropdownOpen ? 'rotate-180 text-[#4941EC]' : ''
                    }`}
                  />
                </button>

                {isMethodDropdownOpen && (
                  <div className="absolute left-0 top-full mt-2 w-52 bg-white/95 backdrop-blur-xl border border-gray-100 shadow-[0_10px_30px_rgba(0,0,0,0.08)] rounded-2xl p-1.5 z-30 animate-in fade-in zoom-in-95 duration-150">
                    {[
                      { value: 'all', label: 'Semua Metode' },
                      { value: 'gps', label: 'Realtime GPS' },
                      { value: 'maps_link', label: 'Link Google Maps' },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => {
                          setSelectedMethod(opt.value);
                          setIsMethodDropdownOpen(false);
                          setCurrentPage(1);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                          selectedMethod === opt.value
                            ? 'bg-[#EEF2FF] text-[#4941EC] font-semibold'
                            : 'text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selectedMethod === opt.value && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Reset filter button if active */}
              {(selectedStatus !== 'all' || selectedMethod !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedStatus('all');
                    setSelectedMethod('all');
                    setCurrentPage(1);
                  }}
                  className="text-xs text-gray-400 hover:text-[#4941EC] font-medium transition-colors cursor-pointer px-2 py-1"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="text-xs text-gray-400 font-medium self-end md:self-auto">
              <span>Kurasi Spasial PostGIS Aktif</span>
            </div>
          </div>
        </div>

        {/* Table View (Clean header with NO gray fill) */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-gray-700 font-semibold">
                <th className="py-3 px-5 sm:px-6">Tgl & Pengaju</th>
                <th className="py-3 px-3">Nama Tempat</th>
                <th className="py-3 px-3">Kategori</th>
                <th className="py-3 px-3">Metode & Detail Lokasi</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-5 sm:px-6 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {paginatedSubmissions.map((sub) => (
                <tr
                  key={sub.id}
                  className="hover:bg-gray-50/70 transition-colors group"
                >
                  {/* Tgl & Pengaju */}
                  <td className="py-3.5 px-5 sm:px-6 whitespace-nowrap">
                    <p className="text-[11px] text-gray-400 font-medium">
                      {sub.date.split(',')[0]}
                    </p>
                    <p className="font-semibold text-[#4941EC] text-xs">
                      {sub.submitter}
                    </p>
                  </td>

                  {/* Nama Tempat */}
                  <td className="py-3.5 px-3 font-semibold text-gray-900">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-[#EEF2FF] text-[#4941EC] flex items-center justify-center shrink-0">
                        <MapPin className="w-3.5 h-3.5" />
                      </div>
                      <span className="truncate max-w-[180px] sm:max-w-[220px]">
                        {sub.name}
                      </span>
                    </div>
                  </td>

                  {/* Kategori */}
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                        sub.category === 'Wisata Alam & Terbuka'
                          ? 'bg-[#EEF2FF] text-[#4941EC]'
                          : sub.category === 'Modern & Lifestyle'
                          ? 'bg-[#FEF6E7] text-[#D97706]'
                          : sub.category === 'Publik & Edukasi'
                          ? 'bg-[#ECFDF5] text-[#059669]'
                          : 'bg-[#EFF6FF] text-[#2563EB]'
                      }`}
                    >
                      {sub.category}
                    </span>
                  </td>

                  {/* Metode & Detail Lokasi */}
                  <td className="py-3.5 px-3">
                    <div className="text-xs">
                      <span className="font-medium text-gray-800 flex items-center gap-1.5">
                        {sub.method === 'gps' ? (
                          <>
                            <MapPin className="w-3.5 h-3.5 text-[#60CE9F]" />
                            Realtime GPS
                          </>
                        ) : (
                          <>
                            <ExternalLink className="w-3.5 h-3.5 text-[#4941EC]" />
                            Link Google Maps
                          </>
                        )}
                      </span>
                      <p className="text-[11px] text-gray-400 font-mono truncate max-w-[220px] mt-0.5">
                        {sub.locationDetail}
                      </p>
                    </div>
                  </td>

                  {/* Status Badge with colored dot */}
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    {sub.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold text-[10px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        Pending
                      </span>
                    ) : sub.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[10px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Disetujui
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-600 font-semibold text-[10px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                        Ditolak
                      </span>
                    )}
                  </td>

                  {/* Aksi Button */}
                  <td className="py-3.5 px-5 sm:px-6 text-right whitespace-nowrap">
                    {sub.status === 'pending' ? (
                      <button
                        type="button"
                        onClick={() => handleOpenInspection(sub)}
                        className="inline-flex items-center px-4 py-1.5 rounded-full bg-[#4941EC] hover:bg-[#3D35DA] active:scale-95 text-white text-[11px] font-semibold transition-all duration-200 cursor-pointer shadow-2xs"
                      >
                        Tinjau & Validasi
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenInspection(sub)}
                        className="inline-flex items-center px-4 py-1.5 rounded-full border border-gray-200 text-gray-700 hover:bg-gray-100 active:scale-95 text-[11px] font-semibold transition-all duration-200 cursor-pointer shadow-2xs"
                      >
                        Lihat Detail
                      </button>
                    )}
                  </td>
                </tr>
              ))}

              {isLoading && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-400">
                    <Loader2 className="w-6 h-6 animate-spin text-[#4941EC] mx-auto mb-2" />
                    <span className="text-xs">Memuat antrean pengajuan dari database...</span>
                  </td>
                </tr>
              )}

              {!isLoading && submissions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <CheckCircle2 className="w-8 h-8 stroke-[1.5] text-emerald-500" />
                      <p className="text-xs font-semibold text-gray-700">
                        Semua Pengajuan Telah Selesai Ditinjau
                      </p>
                      <p className="text-[11px] text-gray-400">
                        Saat ini tidak ada antrean pengajuan tempat baru dari pengguna yang perlu diverifikasi.
                      </p>
                    </div>
                  </td>
                </tr>
              )}

              {!isLoading && submissions.length > 0 && paginatedSubmissions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Search className="w-8 h-8 stroke-[1.5] text-gray-300" />
                      <p className="text-xs font-semibold text-gray-700">
                        Tidak Ada Pengajuan yang Sesuai Filter
                      </p>
                      <p className="text-[11px] text-gray-400">
                        Coba sesuaikan kata kunci pencarian atau ubah filter status/metode.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ========================================================================= */}
        {/* Pagination Footer: Left info, Right custom dropdown & sliding numbers    */}
        {/* ========================================================================= */}
        <div className="px-5 sm:px-6 py-4 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-600">
          {/* Left: Menampilkan ... - ... dari ... data */}
          <div className="text-gray-500 font-medium">
            {totalItems > 0 ? (
              <span>
                Menampilkan <strong className="font-semibold text-gray-900">{startItem}</strong> -{' '}
                <strong className="font-semibold text-gray-900">{endItem}</strong> dari{' '}
                <strong className="font-semibold text-gray-900">{totalItems}</strong> data
              </span>
            ) : (
              <span>Menampilkan 0 data</span>
            )}
          </div>

          {/* Right: Custom Limit Dropdown & Interactive Page Numbers */}
          <div className="flex items-center gap-3">
            {/* Custom Styled "Tampilkan: X Data" Dropdown */}
            <div className="relative" data-dropdown>
              <button
                type="button"
                onClick={() => {
                  setIsLimitDropdownOpen(!isLimitDropdownOpen);
                  setIsStatusDropdownOpen(false);
                  setIsMethodDropdownOpen(false);
                }}
                className="px-3 py-1.5 rounded-full bg-[#F6F7FB] border border-gray-200/80 hover:bg-white text-xs font-semibold text-gray-700 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <span>{itemsPerPage} / hal</span>
                <ChevronDown
                  className={`w-3 h-3 text-gray-400 transition-transform duration-200 ${
                    isLimitDropdownOpen ? 'rotate-180 text-[#4941EC]' : ''
                  }`}
                />
              </button>

              {isLimitDropdownOpen && (
                <div className="absolute right-0 bottom-full mb-2 w-32 bg-white/95 backdrop-blur-xl border border-gray-100 shadow-[0_10px_30px_rgba(0,0,0,0.08)] rounded-2xl p-1 z-30 animate-in fade-in zoom-in-95 duration-150">
                  {[5, 10, 20].map((num) => (
                    <button
                      type="button"
                      key={num}
                      onClick={() => {
                        setItemsPerPage(num);
                        setIsLimitDropdownOpen(false);
                        setCurrentPage(1);
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                        itemsPerPage === num
                          ? 'bg-[#EEF2FF] text-[#4941EC] font-semibold'
                          : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <span>{num} Data</span>
                      {itemsPerPage === num && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Pagination Controls with Page Numbers */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-full border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                title="Halaman Sebelumnya"
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {/* Page Number Buttons */}
              <div className="hidden sm:flex items-center gap-1">
                {pageNumbers.map((p, index) => {
                  if (typeof p === 'string') {
                    return (
                      <span
                        key={`ellipsis-${index}`}
                        className="w-7 text-center text-gray-400 select-none text-xs"
                      >
                        &hellip;
                      </span>
                    );
                  }

                  const isActive = p === currentPage;
                  return (
                    <button
                      type="button"
                      key={p}
                      onClick={() => setCurrentPage(p)}
                      className={`w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#4941EC] text-white shadow-2xs'
                          : 'text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>

              {/* Mobile compact indicator */}
              <span className="sm:hidden text-xs font-semibold text-gray-700 px-1">
                {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-full border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                title="Halaman Berikutnya"
                aria-label="Halaman berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Reusable Inspection Modal (Shared with Overview & Analitik) */}
      <InspectionModal
        isOpen={Boolean(inspectingSub)}
        submission={inspectingSub}
        isLoading={isActionLoading}
        onClose={() => setInspectingSub(null)}
        onApprove={handleApprove}
        onReject={handleReject}
      />
    </div>
  );
}
