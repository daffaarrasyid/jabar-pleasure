'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Search,
  Eye,
  Filter,
  MapPin,
  Activity,
  Loader2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { getAdminBehaviorLogs, AdminBehaviorLogItem } from '@/lib/api';

interface AdminBehaviorLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ACTION_FILTERS = [
  { key: 'all', label: 'Semua Aktivitas' },
  { key: 'search', label: 'Pencarian' },
  { key: 'view_detail', label: 'Lihat Detail' },
  { key: 'category_filter', label: 'Filter Kategori' },
  { key: 'map_click', label: 'Klik Marker Peta' },
];

function getActionBadge(actionType: string) {
  switch (actionType) {
    case 'search':
      return {
        label: 'search',
        bg: 'bg-[#EEF2FF] text-[#4941EC]',
        icon: <Search className="w-3.5 h-3.5" />,
      };
    case 'view_detail':
      return {
        label: 'view_detail',
        bg: 'bg-emerald-50 text-emerald-700',
        icon: <Eye className="w-3.5 h-3.5" />,
      };
    case 'category_filter':
      return {
        label: 'category_filter',
        bg: 'bg-amber-50 text-amber-700',
        icon: <Filter className="w-3.5 h-3.5" />,
      };
    case 'map_click':
      return {
        label: 'map_click',
        bg: 'bg-sky-50 text-sky-700',
        icon: <MapPin className="w-3.5 h-3.5" />,
      };
    default:
      return {
        label: actionType,
        bg: 'bg-gray-100 text-gray-700',
        icon: <Activity className="w-3.5 h-3.5" />,
      };
  }
}

export default function AdminBehaviorLogsModal({ isOpen, onClose }: AdminBehaviorLogsModalProps) {
  const [logs, setLogs] = useState<AdminBehaviorLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [lastPage, setLastPage] = useState<number>(1);
  const [totalLogs, setTotalLogs] = useState<number>(0);
  const [byActionType, setByActionType] = useState<Record<string, number>>({});
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAdminBehaviorLogs({
        page,
        per_page: 20,
        action_type: actionFilter,
        search: debouncedSearch,
      });
      setLogs(res.data);
      setTotalLogs(res.summary?.total ?? res.pagination?.total ?? res.data.length);
      setByActionType(res.summary?.by_action_type ?? {});
      setLastPage(res.pagination?.last_page ?? 1);
    } catch (err) {
      console.error('Failed to load user behavior logs:', err);
      setErrorMsg('Gagal memuat data user_behavior_logs dari server.');
    } finally {
      setIsLoading(false);
    }
  }, [page, actionFilter, debouncedSearch]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const timer = setTimeout(async () => {
      if (cancelled) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await getAdminBehaviorLogs({
          page,
          per_page: 20,
          action_type: actionFilter,
          search: debouncedSearch,
        });
        if (cancelled) return;
        setLogs(res.data);
        setTotalLogs(res.summary?.total ?? res.pagination?.total ?? res.data.length);
        setByActionType(res.summary?.by_action_type ?? {});
        setLastPage(res.pagination?.last_page ?? 1);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load user behavior logs:', err);
        setErrorMsg('Gagal memuat data user_behavior_logs dari server.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, page, actionFilter, debouncedSearch]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[86vh] shadow-2xl border border-gray-100 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Semua Log Perilaku Pengguna
              </h2>
              <p className="text-xs text-gray-500">
                Data riil dari tabel <span className="font-mono">user_behavior_logs</span> ({totalLogs.toLocaleString('id-ID')} event tercatat)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLogs}
              disabled={isLoading}
              className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup semua log"
              className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search & Action Type Filters */}
        <div className="px-6 py-3 border-b border-gray-100 bg-gray-50/70 space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari kata kunci pencarian, nama destinasi, atau nama pengguna..."
              className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-gray-200 rounded-xl focus:border-[#4941EC] outline-none text-gray-800 placeholder-gray-400"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {ACTION_FILTERS.map((f) => {
              const count = f.key === 'all' ? totalLogs : (byActionType[f.key] ?? 0);
              const isActive = actionFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    setActionFilter(f.key);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap border ${
                    isActive
                      ? 'bg-[#4941EC] text-white border-[#4941EC]'
                      : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Table / List Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#4941EC]" />
              <span>Memuat rekaman aktivitas pengguna...</span>
            </div>
          ) : errorMsg ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-sm font-semibold text-red-600">{errorMsg}</p>
              <button
                type="button"
                onClick={loadLogs}
                className="px-4 py-2 bg-[#4941EC] text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className="py-16 text-center text-xs text-gray-400">
              Belum ada catatan aktivitas untuk filter yang dipilih.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-700 font-semibold">
                    <th className="py-2.5 pr-3">Pengguna</th>
                    <th className="py-2.5 px-3">Aksi</th>
                    <th className="py-2.5 px-3">Target / Kueri</th>
                    <th className="py-2.5 px-3">Metadata</th>
                    <th className="py-2.5 pl-3 text-right">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {logs.map((log) => {
                    const badge = getActionBadge(log.action_type);
                    const metaEntries = Object.entries(log.metadata || {}).filter(
                      ([, v]) => v !== null && v !== undefined && v !== ''
                    );

                    return (
                      <tr key={log.id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <div className="font-semibold text-gray-900">{log.user_name}</div>
                          <div className="text-[10px] text-gray-400">
                            {log.is_guest ? 'Pengunjung Tamu' : log.username}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold ${badge.bg}`}
                          >
                            {badge.icon}
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 max-w-[220px]">
                          <div className="font-medium text-gray-800 truncate" title={log.target}>
                            {log.target}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate">
                            {log.action_label}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[220px]">
                          {metaEntries.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {metaEntries.slice(0, 3).map(([k, v]) => (
                                <span
                                  key={k}
                                  className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-md text-[10px] font-mono truncate max-w-[160px]"
                                  title={`${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`}
                                >
                                  {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="text-gray-700 font-medium">{log.time_ago}</div>
                          <div className="text-[10px] text-gray-400 font-mono">
                            {new Date(log.created_at).toLocaleString('id-ID')}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Pagination */}
        <div className="px-6 py-3 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between text-xs text-gray-600 shrink-0">
          <span>
            Halaman {page} dari {lastPage}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-40 flex items-center gap-1 font-semibold cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={page >= lastPage || isLoading}
              onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
              className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-40 flex items-center gap-1 font-semibold cursor-pointer"
            >
              <span>Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
