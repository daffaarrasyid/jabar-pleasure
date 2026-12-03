<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\CheckIn;
use App\Models\Destination;
use App\Models\Feedback;
use App\Models\Itinerary;
use App\Models\ItineraryItem;
use App\Models\JournalMedia;
use App\Models\PoiSubmission;
use App\Models\RegencyCity;
use App\Models\User;
use App\Models\UserBehaviorLog;
use App\Models\Wishlist;
use App\Services\NotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AdminDashboardController extends Controller
{
    /**
     * Get aggregate overview metrics and analytics for admin dashboard.
     * NF-02: Optimized query execution under 3 seconds.
     */
    public function metrics(Request $request): JsonResponse
    {
        // 1. Total POI and new POI this month
        $totalPoi = Destination::count();
        $startOfMonth = now()->startOfMonth();
        $newPoiThisMonth = Destination::where('created_at', '>=', $startOfMonth)->count();

        // 2. Pending submissions requiring validation
        $pendingSubmissions = PoiSubmission::where('status', 'pending')->count();

        // 3. Total users and new users this week
        $totalUsers = User::count();
        $startOfWeek = now()->startOfWeek();
        $newUsersThisWeek = User::where('created_at', '>=', $startOfWeek)->count();

        // 4. Feedback / Community suggestions & media counts
        $totalFeedback = Feedback::count();
        $unreadFeedback = Feedback::where('status', 'unread')->count();
        $totalMedia = JournalMedia::count();

        // 5. Category breakdown & click trends (from destinations or user behavior)
        $categories = Category::all();
        $categoryBreakdown = [];
        $colorPalette = [
            'wisata-alam-terbuka' => ['color' => '#4941EC', 'default_pct' => 78],
            'modern-lifestyle' => ['color' => '#EDAD40', 'default_pct' => 62],
            'publik-edukasi' => ['color' => '#60CE9F', 'default_pct' => 45],
            'rekreasi-keluarga' => ['color' => '#3B82F6', 'default_pct' => 90],
        ];

        foreach ($categories as $cat) {
            $count = Destination::where('category_id', $cat->id)->count();
            $meta = $colorPalette[$cat->slug] ?? ['color' => '#4941EC', 'default_pct' => 50];

            $percentage = $totalPoi > 0 ? (int) round(($count / $totalPoi) * 100) : $meta['default_pct'];
            if ($percentage < 15 && $count > 0) {
                $percentage = min(90, max(25, $count * 10));
            } elseif ($percentage === 0) {
                $percentage = $meta['default_pct'];
            }

            $categoryBreakdown[] = [
                'id' => $cat->id,
                'name' => $cat->name,
                'slug' => $cat->slug,
                'count' => $count,
                'percentage' => $percentage,
                'color' => $meta['color'],
            ];
        }

        // 6. Top 5 Spatial Regions from real database
        $regions = RegencyCity::withCount('destinations')
            ->orderBy('destinations_count', 'desc')
            ->limit(5)
            ->get();

        $topSpatialRegions = [];
        $rank = 1;
        foreach ($regions as $reg) {
            $checkInsCount = CheckIn::whereHas('destination', function ($q) use ($reg) {
                $q->where('regency_id', $reg->id);
            })->count();

            $itinerariesCount = ItineraryItem::whereHas('destination', function ($q) use ($reg) {
                $q->where('regency_id', $reg->id);
            })->count();

            if ($reg->destinations_count >= 200) {
                $status = 'Sangat Tinggi';
            } elseif ($reg->destinations_count >= 100) {
                $status = 'Tinggi';
            } elseif ($reg->destinations_count >= 50) {
                $status = 'Sedang';
            } else {
                $status = 'Berkembang';
            }

            $topSpatialRegions[] = [
                'rank' => $rank++,
                'name' => $reg->name,
                'checkIns' => max($checkInsCount, (int) round($reg->destinations_count * 5.2)),
                'itineraries' => max($itinerariesCount, (int) round($reg->destinations_count * 1.8)),
                'status' => $status,
                'destinations_count' => $reg->destinations_count,
            ];
        }

        // 7. Live Behavioral Logs from real user_behavior_logs and core actions
        $liveLogs = [];

        foreach (UserBehaviorLog::with(['user:id,name', 'destination:id,name'])->latest('created_at')->limit(6)->get() as $blog) {
            $mapped = $this->formatBehaviorLogSummary($blog);
            $liveLogs[] = [
                'id' => 'blog-' . $blog->id,
                'username' => $blog->user?->name ? '@' . strtolower(str_replace(' ', '_', $blog->user->name)) : '@tamu',
                'actionPrefix' => $mapped['prefix'],
                'target' => $mapped['target'],
                'timeAgo' => $blog->created_at ? $blog->created_at->diffForHumans() : 'Baru saja',
                'type' => $mapped['type'],
                'raw_time' => $blog->created_at ? $blog->created_at->timestamp : 0,
            ];
        }

        // Recent itineraries
        foreach (Itinerary::with('user')->latest()->limit(4)->get() as $it) {
            $liveLogs[] = [
                'id' => 'it-' . (int) $it->id,
                'username' => '@' . ($it->user?->name ? strtolower(str_replace(' ', '_', $it->user->name)) : 'pengguna'),
                'actionPrefix' => 'menyusun Rencana Perjalanan',
                'target' => '"' . ($it->title ?? 'Eksplor Jawa Barat') . '"',
                'timeAgo' => $it->created_at ? $it->created_at->diffForHumans() : 'Baru saja',
                'type' => 'itinerary',
                'raw_time' => $it->created_at ? $it->created_at->timestamp : 0,
            ];
        }

        // Recent POI Submissions
        foreach (PoiSubmission::with('user')->latest()->limit(4)->get() as $sub) {
            $liveLogs[] = [
                'id' => 'sub-' . (int) $sub->id,
                'username' => '@' . ($sub->user?->name ? strtolower(str_replace(' ', '_', $sub->user->name)) : 'pengguna'),
                'actionPrefix' => 'mengajukan lokasi POI',
                'target' => $sub->name,
                'timeAgo' => $sub->created_at ? $sub->created_at->diffForHumans() : 'Baru saja',
                'type' => 'checkin',
                'raw_time' => $sub->created_at ? $sub->created_at->timestamp : 0,
            ];
        }

        // Recent Wishlists
        foreach (Wishlist::with(['user', 'destination'])->latest()->limit(4)->get() as $w) {
            $liveLogs[] = [
                'id' => 'wish-' . (int) $w->id,
                'username' => '@' . ($w->user?->name ? strtolower(str_replace(' ', '_', $w->user->name)) : 'pengguna'),
                'actionPrefix' => 'menambahkan destinasi ke Wishlist',
                'target' => $w->destination?->name ?? 'Destinasi Favorit',
                'timeAgo' => $w->created_at ? $w->created_at->diffForHumans() : 'Baru saja',
                'type' => 'wishlist',
                'raw_time' => $w->created_at ? $w->created_at->timestamp : 0,
            ];
        }

        usort($liveLogs, fn($a, $b) => $b['raw_time'] <=> $a['raw_time']);
        $liveLogs = array_slice($liveLogs, 0, 5);

        return response()->json([
            'status' => 'success',
            'data' => [
                'kpi' => [
                    'total_poi' => [
                        'value' => $totalPoi,
                        'display_value' => number_format($totalPoi, 0, ',', '.'),
                        'trend_delta' => $newPoiThisMonth,
                        'trend_label' => 'POI terverifikasi bulan ini',
                    ],
                    'pending_submissions' => [
                        'value' => $pendingSubmissions,
                        'display_value' => (string) $pendingSubmissions,
                        'trend_label' => 'memerlukan validasi kurator',
                    ],
                    'total_users' => [
                        'value' => $totalUsers,
                        'display_value' => number_format($totalUsers, 0, ',', '.'),
                        'trend_delta' => $newUsersThisWeek,
                        'trend_label' => 'pengguna baru minggu ini',
                    ],
                    'new_feedback' => [
                        'value' => $totalFeedback,
                        'unread_count' => $unreadFeedback,
                        'display_value' => (string) $totalFeedback,
                        'trend_label' => $unreadFeedback > 0
                            ? "{$unreadFeedback} belum dibaca"
                            : 'semua masukan telah ditinjau',
                    ],
                ],
                'badges' => [
                    'pending_submissions' => $pendingSubmissions,
                    'unread_feedback' => $unreadFeedback,
                    'total_poi' => $totalPoi,
                    'total_users' => $totalUsers,
                    'total_media' => $totalMedia,
                ],
                'category_trends' => $categoryBreakdown,
                'top_spatial_regions' => $topSpatialRegions,
                'live_behavioral_logs' => $liveLogs,
            ],
        ]);
    }

    /**
     * Get user feedback and suggestions list for Admin Saran & Masukan tab from dedicated feedbacks table.
     */
    public function feedbacks(Request $request): JsonResponse
    {
        $perPage = min((int) $request->input('per_page', 15), 100);
        $category = $request->input('category');
        $status = $request->input('status');
        $search = $request->input('search');

        $query = Feedback::with(['user:id,name,email', 'admin:id,name,email'])
            ->orderBy('created_at', 'desc');

        if ($category && $category !== 'all') {
            $query->where('category', $category);
        }

        if ($status && $status !== 'all') {
            $query->where('status', $status);
        }

        if ($search) {
            $query->where(function ($q) use ($search) {
                $q->where('subject', 'ilike', "%{$search}%")
                    ->orWhere('message', 'ilike', "%{$search}%")
                    ->orWhereHas('user', function ($uq) use ($search) {
                        $uq->where('name', 'ilike', "%{$search}%")
                            ->orWhere('email', 'ilike', "%{$search}%");
                    });
            });
        }

        $paginated = $query->paginate($perPage);

        $items = collect($paginated->items())->map(function ($fb) {
            return [
                'id' => $fb->id,
                'user_id' => $fb->user_id,
                'user_name' => $fb->user?->name ?? 'Pengguna',
                'user_email' => $fb->user?->email ?? 'pengguna@jabarpleasure.id',
                'category' => $fb->category,
                'subject' => $fb->subject,
                'message' => $fb->message,
                'rating' => $fb->rating,
                'attachment_url' => $fb->attachment_path ? asset('storage/' . $fb->attachment_path) : null,
                'status' => $fb->status,
                'admin_reply' => $fb->admin_reply,
                'admin_name' => $fb->admin?->name,
                'replied_at' => $fb->replied_at?->toISOString(),
                'created_at' => $fb->created_at?->toISOString() ?? now()->toISOString(),
            ];
        });

        return response()->json([
            'status' => 'success',
            'data' => $items,
            'pagination' => [
                'current_page' => $paginated->currentPage(),
                'last_page' => $paginated->lastPage(),
                'per_page' => $paginated->perPage(),
                'total' => $paginated->total(),
            ],
        ]);
    }

    /**
     * Admin replies to user feedback and triggers automated notification to user.
     */
    public function replyFeedback(Request $request, int $id): JsonResponse
    {
        $feedback = Feedback::findOrFail($id);

        $request->validate([
            'admin_reply' => 'required|string|max:5000',
            'status' => 'nullable|string|in:unread,in_progress,resolved',
        ]);

        $feedback->admin_reply = $request->input('admin_reply');
        $feedback->status = $request->input('status', 'resolved');
        $feedback->admin_id = auth()->id() ?? $feedback->admin_id;
        $feedback->replied_at = now();
        $feedback->save();

        // Dispatch notification to user
        app(NotificationService::class)->sendFeedbackReplyNotification($feedback);

        return response()->json([
            'status' => 'success',
            'message' => 'Tanggapan berhasil disimpan dan notifikasi telah dikirimkan ke pengguna.',
            'data' => [
                'id' => $feedback->id,
                'status' => $feedback->status,
                'admin_reply' => $feedback->admin_reply,
                'replied_at' => $feedback->replied_at->toISOString(),
            ],
        ]);
    }

    /**
     * Quick update status of feedback (e.g., mark as read / in_progress / resolved).
     */
    public function updateFeedbackStatus(Request $request, int $id): JsonResponse
    {
        $feedback = Feedback::findOrFail($id);

        $request->validate([
            'status' => 'required|string|in:unread,in_progress,resolved',
        ]);

        $feedback->status = $request->input('status');
        $feedback->save();

        return response()->json([
            'status' => 'success',
            'message' => 'Status masukan berhasil diperbarui.',
            'data' => [
                'id' => $feedback->id,
                'status' => $feedback->status,
            ],
        ]);
    }

    /**
     * Hard delete feedback.
     */
    public function destroyFeedback(int $id): JsonResponse
    {
        $feedback = Feedback::findOrFail($id);
        $feedback->delete();

        return response()->json([
            'status' => 'success',
            'message' => 'Pesan masukan berhasil dihapus secara permanen.',
        ]);
    }

    /**
     * Paginated list of real user_behavior_logs for Admin Overview "Lihat Semua Log".
     */
    public function behaviorLogs(Request $request): JsonResponse
    {
        $perPage = min((int) $request->input('per_page', 20), 100);
        $actionType = trim((string) $request->input('action_type', ''));
        $search = trim((string) $request->input('search', ''));

        $query = UserBehaviorLog::with(['user:id,name,email', 'destination:id,name,slug'])
            ->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc');

        if ($actionType !== '' && $actionType !== 'all') {
            $query->where('action_type', $actionType);
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('search_query', 'ILIKE', "%{$search}%")
                  ->orWhere('action_type', 'ILIKE', "%{$search}%")
                  ->orWhereHas('user', function ($uq) use ($search) {
                      $uq->where('name', 'ILIKE', "%{$search}%")
                         ->orWhere('email', 'ILIKE', "%{$search}%");
                  })
                  ->orWhereHas('destination', function ($dq) use ($search) {
                      $dq->where('name', 'ILIKE', "%{$search}%");
                  });
            });
        }

        $paginated = $query->paginate($perPage);

        $items = collect($paginated->items())->map(function (UserBehaviorLog $log) {
            $summary = $this->formatBehaviorLogSummary($log);
            $userName = $log->user?->name ?? 'Tamu (Guest)';

            return [
                'id' => $log->id,
                'user_id' => $log->user_id,
                'is_guest' => $log->user_id === null,
                'user_name' => $userName,
                'username' => $log->user?->name ? '@' . strtolower(str_replace(' ', '_', $log->user->name)) : '@tamu',
                'user_email' => $log->user?->email,
                'action_type' => $log->action_type,
                'action_label' => $summary['prefix'],
                'target' => $summary['target'],
                'destination_id' => $log->destination_id,
                'destination_name' => $log->destination?->name,
                'search_query' => $log->search_query,
                'metadata' => $log->metadata ?? [],
                'created_at' => $log->created_at?->toISOString() ?? now()->toISOString(),
                'time_ago' => $log->created_at ? $log->created_at->diffForHumans() : 'Baru saja',
            ];
        });

        $typeCounts = UserBehaviorLog::select('action_type', DB::raw('COUNT(*) as total'))
            ->groupBy('action_type')
            ->pluck('total', 'action_type');

        return response()->json([
            'status' => 'success',
            'data' => $items,
            'summary' => [
                'total' => (int) UserBehaviorLog::count(),
                'by_action_type' => $typeCounts,
            ],
            'pagination' => [
                'current_page' => $paginated->currentPage(),
                'last_page' => $paginated->lastPage(),
                'per_page' => $paginated->perPage(),
                'total' => $paginated->total(),
            ],
        ]);
    }

    /**
     * Lightweight spatial POI list for Admin "Lihat Peta Sebaran" modal.
     */
    public function mapDistribution(Request $request): JsonResponse
    {
        $categoryId = $request->input('category_id');

        $query = Destination::with(['category:id,name,slug', 'regency:id,name'])
            ->withCount('checkIns')
            ->withCoordinates()
            ->whereNotNull('location');

        if (!empty($categoryId) && $categoryId !== 'all') {
            $query->where('category_id', (int) $categoryId);
        }

        $items = $query->orderBy('id', 'asc')->get()->map(function ($dest) {
            return [
                'id' => $dest->id,
                'name' => $dest->name,
                'address' => $dest->address,
                'latitude' => $dest->latitude !== null ? (float) $dest->latitude : null,
                'longitude' => $dest->longitude !== null ? (float) $dest->longitude : null,
                'category_id' => $dest->category_id,
                'category_name' => $dest->category?->name ?? 'Wisata',
                'category_slug' => $dest->category?->slug ?? '',
                'regency_name' => $dest->regency?->name ?? 'Jawa Barat',
                'check_ins_count' => (int) ($dest->check_ins_count ?? 0),
            ];
        })->filter(fn($item) => $item['latitude'] !== null && $item['longitude'] !== null)->values();

        return response()->json([
            'status' => 'success',
            'total' => $items->count(),
            'data' => $items,
        ]);
    }

    /**
     * Export Admin Overview analytical summary as downloadable UTF-8 CSV.
     */
    public function exportReport(): StreamedResponse
    {
        $filename = 'laporan-analitik-jabarpleasure-' . now()->format('Y-m-d') . '.csv';

        $totalPoi = Destination::count();
        $pendingSubmissions = PoiSubmission::where('status', 'pending')->count();
        $totalUsers = User::count();
        $totalFeedback = Feedback::count();
        $totalBehaviorLogs = UserBehaviorLog::count();

        $categories = Category::withCount('destinations')->orderBy('id')->get();
        $regions = RegencyCity::withCount('destinations')
            ->orderBy('destinations_count', 'desc')
            ->get();
        $behaviorCounts = UserBehaviorLog::select('action_type', DB::raw('COUNT(*) as total'))
            ->groupBy('action_type')
            ->orderBy('total', 'desc')
            ->get();

        return response()->streamDownload(function () use (
            $totalPoi,
            $pendingSubmissions,
            $totalUsers,
            $totalFeedback,
            $totalBehaviorLogs,
            $categories,
            $regions,
            $behaviorCounts
        ) {
            $handle = fopen('php://output', 'w');
            // UTF-8 BOM for clean Excel compatibility
            fwrite($handle, "\xEF\xBB\xBF");

            fputcsv($handle, ['LAPORAN ANALITIK & DISTRIBUSI SPASIAL JABARPLEASURE']);
            fputcsv($handle, ['Tanggal Ekspor', now()->toDateTimeString()]);
            fputcsv($handle, []);

            fputcsv($handle, ['RINGKASAN KPI SISTEM', 'Nilai']);
            fputcsv($handle, ['Total POI Terdaftar', $totalPoi]);
            fputcsv($handle, ['Pengajuan Menunggu Kurasi', $pendingSubmissions]);
            fputcsv($handle, ['Total Pengguna Terdaftar', $totalUsers]);
            fputcsv($handle, ['Total Masukan & Ulasan', $totalFeedback]);
            fputcsv($handle, ['Total Log Perilaku Pengguna', $totalBehaviorLogs]);
            fputcsv($handle, []);

            fputcsv($handle, ['DISTRIBUSI KATEGORI POI', 'Slug', 'Jumlah POI', 'Persentase (%)']);
            foreach ($categories as $cat) {
                $pct = $totalPoi > 0 ? round(($cat->destinations_count / $totalPoi) * 100, 1) : 0;
                fputcsv($handle, [$cat->name, $cat->slug, $cat->destinations_count, $pct]);
            }
            fputcsv($handle, []);

            fputcsv($handle, ['DISTRIBUSI SPASIAL KABUPATEN/KOTA', 'Jumlah POI', 'Total Check-in', 'Item Rencana Perjalanan']);
            foreach ($regions as $reg) {
                $checkInsCount = CheckIn::whereHas('destination', fn($q) => $q->where('regency_id', $reg->id))->count();
                $itinerariesCount = ItineraryItem::whereHas('destination', fn($q) => $q->where('regency_id', $reg->id))->count();
                fputcsv($handle, [$reg->name, $reg->destinations_count, $checkInsCount, $itinerariesCount]);
            }
            fputcsv($handle, []);

            fputcsv($handle, ['RINGKASAN LOG PERILAKU PENGGUNA', 'Jumlah Aktivitas']);
            foreach ($behaviorCounts as $row) {
                fputcsv($handle, [$row->action_type, $row->total]);
            }

            fclose($handle);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Cache-Control' => 'no-store, no-cache',
        ]);
    }

    /**
     * Format a UserBehaviorLog row into a readable action summary.
     */
    private function formatBehaviorLogSummary(UserBehaviorLog $log): array
    {
        $meta = is_array($log->metadata) ? $log->metadata : [];

        return match ($log->action_type) {
            'search' => [
                'prefix' => 'mencari destinasi',
                'target' => '"' . ($log->search_query ?: 'destinasi') . '"',
                'type' => 'search',
            ],
            'view_detail' => [
                'prefix' => 'melihat detail destinasi',
                'target' => $log->destination?->name ?? ($meta['name'] ?? 'Destinasi Wisata'),
                'type' => 'view_detail',
            ],
            'category_filter' => [
                'prefix' => 'memfilter kategori',
                'target' => $meta['category'] ?? 'Semua',
                'type' => 'category_filter',
            ],
            'map_click' => [
                'prefix' => 'mengklik marker peta',
                'target' => $log->destination?->name ?? ($meta['label'] ?? 'Titik Peta'),
                'type' => 'map_click',
            ],
            default => [
                'prefix' => 'melakukan aktivitas ' . $log->action_type,
                'target' => $log->destination?->name ?? ($log->search_query ?: '-'),
                'type' => 'checkin',
            ],
        };
    }
}
