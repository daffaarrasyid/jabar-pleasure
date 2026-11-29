<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Destination;
use App\Models\PoiSubmission;
use App\Models\User;
use App\Services\GoogleMapsUrlResolver;
use App\Services\NotificationService;
use App\Services\RegencyResolverService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class PoiSubmissionController extends Controller
{
    protected NotificationService $notificationService;

    public function __construct(NotificationService $notificationService)
    {
        $this->notificationService = $notificationService;
    }

    /**
     * Resolve a Google Maps URL (including maps.app.goo.gl shortlinks) into coordinates.
     */
    public function resolveGmapsUrl(Request $request, GoogleMapsUrlResolver $resolver): JsonResponse
    {
        $validated = $request->validate([
            'url' => 'required|string|max:1000',
        ]);

        $result = $resolver->resolve($validated['url']);

        if (!$result['success']) {
            return response()->json([
                'status' => 'error',
                'message' => $result['message'] ?? 'Gagal memproses tautan Google Maps.',
            ], 422);
        }

        return response()->json([
            'status' => 'success',
            'data' => [
                'latitude' => $result['latitude'],
                'longitude' => $result['longitude'],
                'resolved_url' => $result['resolved_url'] ?? $validated['url'],
            ],
        ]);
    }

    /**
     * Submit a new destination for admin review (User action).
     */
    public function store(
        Request $request,
        GoogleMapsUrlResolver $gmapsResolver,
        RegencyResolverService $regencyResolver
    ): JsonResponse {
        $user = $request->user() ?? auth('sanctum')->user();
        if (!$user) {
            return response()->json([
                'status' => 'error',
                'message' => 'Silakan login terlebih dahulu untuk mengajukan destinasi.',
            ], 401);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:200',
            'category_id' => 'nullable|integer',
            'category_name' => 'nullable|string',
            'regency_id' => 'nullable|integer|exists:regencies_cities,id',
            'description' => 'nullable|string|max:2000',
            'price_range' => 'nullable|string|max:50',
            'opening_hours' => 'nullable|string|max:100',
            'location_method' => 'nullable|string|in:gps,gmaps',
            'gmaps_url' => 'nullable|string|max:1000',
            'latitude' => 'nullable|numeric|between:-11.0,6.0',
            'longitude' => 'nullable|numeric|between:95.0,141.0',
            'evidence_image' => 'nullable|string|max:500',
            'image' => 'nullable|image|max:2048',
        ], [
            'image.max' => 'Ukuran gambar maksimal 2MB.',
            'image.image' => 'File lampiran harus berupa gambar (JPG, PNG, WebP).',
        ]);

        $locationMethod = $validated['location_method'] ?? (!empty($validated['gmaps_url']) ? 'gmaps' : 'gps');
        $gmapsUrl = !empty($validated['gmaps_url']) ? trim($validated['gmaps_url']) : null;

        $lat = isset($validated['latitude']) && $validated['latitude'] !== '' ? (float) $validated['latitude'] : null;
        $lng = isset($validated['longitude']) && $validated['longitude'] !== '' ? (float) $validated['longitude'] : null;

        // If submitted via Google Maps link, strictly parse/resolve coordinates on backend if missing
        // NEVER silently fall back to GPS or default Bandung coordinates
        if ($locationMethod === 'gmaps') {
            if (empty($gmapsUrl)) {
                return response()->json([
                    'status' => 'error',
                    'message' => 'Tautan Google Maps wajib diisi.',
                ], 422);
            }

            $resolved = $gmapsResolver->resolve($gmapsUrl);
            if (!$resolved['success']) {
                return response()->json([
                    'status' => 'error',
                    'message' => $resolved['message'] ?? 'Tautan Google Maps tidak valid atau gagal di-resolve.',
                ], 422);
            }

            $lat = (float) $resolved['latitude'];
            $lng = (float) $resolved['longitude'];
        }

        if ($lat === null || $lng === null) {
            return response()->json([
                'status' => 'error',
                'message' => 'Koordinat lokasi tidak valid atau tidak ditemukan. Pastikan GPS aktif atau tautan Google Maps valid.',
            ], 422);
        }

        // Resolve category strictly from existing categories in database (4 official clusters)
        $categoryId = $validated['category_id'] ?? null;
        if ($categoryId && !Category::where('id', $categoryId)->exists()) {
            $categoryId = null;
        }

        if (!$categoryId && !empty($validated['category_name'])) {
            $cat = Category::where('name', 'ILIKE', "%{$validated['category_name']}%")
                ->orWhere('slug', 'ILIKE', '%' . Str::slug($validated['category_name']) . '%')
                ->first();
            $categoryId = $cat?->id;
        }

        if (!$categoryId) {
            return response()->json([
                'status' => 'error',
                'message' => 'Kategori yang dipilih tidak valid. Destinasi harus diklasifikasikan ke dalam salah satu dari 4 kategori resmi yang tersedia di JabarPleasure.',
            ], 422);
        }

        // Resolve regency using PostGIS ST_Contains / spatial fallback
        $regencyId = $validated['regency_id'] ?? $regencyResolver->resolveRegencyId($lng, $lat);

        $evidenceImage = $validated['evidence_image'] ?? null;
        if ($request->hasFile('image')) {
            $path = $request->file('image')->store('submissions', 'public');
            $evidenceImage = "/storage/{$path}";
        }

        $cleanDesc = trim((string) ($validated['description'] ?? ''));
        if ($cleanDesc === '') {
            $cleanDesc = "Destinasi diajukan oleh pengguna {$user->name}";
        }
        if ($gmapsUrl) {
            $cleanDesc = trim($cleanDesc) . "\n[Tautan Google Maps: {$gmapsUrl}]";
        }

        $priceRange = !empty(trim((string) ($validated['price_range'] ?? '')))
            ? trim((string) $validated['price_range'])
            : 'Gratis / Menyesuaikan';

        $openingHours = !empty(trim((string) ($validated['opening_hours'] ?? '')))
            ? trim((string) $validated['opening_hours'])
            : 'Setiap Hari';

        $submission = new PoiSubmission();
        $submission->user_id = $user->id;
        $submission->category_id = $categoryId;
        $submission->regency_id = $regencyId;
        $submission->name = trim($validated['name']);
        $submission->description = $cleanDesc;
        $submission->price_range = $priceRange;
        $submission->opening_hours = $openingHours;
        $submission->evidence_image = $evidenceImage;
        $submission->status = 'pending';
        $submission->proposed_location = DB::raw("ST_SetSRID(ST_MakePoint({$lng}, {$lat}), 4326)");
        $submission->save();

        return response()->json([
            'status' => 'success',
            'message' => 'Pengajuan destinasi berhasil dikirim dan akan segera ditinjau oleh kurator.',
            'data' => [
                'id' => $submission->id,
                'name' => $submission->name,
                'status' => $submission->status,
                'price_range' => $submission->price_range,
                'opening_hours' => $submission->opening_hours,
                'latitude' => $lat,
                'longitude' => $lng,
            ],
        ], 201);
    }

    /**
     * List submissions for admin inspection or moderation.
     */
    public function index(Request $request): JsonResponse
    {
        $status = $request->input('status'); // 'pending', 'approved', 'rejected', or null for all
        $perPage = min((int) $request->input('per_page', 20), 50);

        $query = PoiSubmission::with([
            'user:id,name,email',
            'category:id,name',
            'regency:id,name',
            'reviewer:id,name',
        ])->withCoordinates();

        if ($status && in_array($status, ['pending', 'approved', 'rejected'])) {
            $query->where('status', $status);
        }

        if ($search = $request->input('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'ILIKE', "%{$search}%")
                  ->orWhereHas('user', function ($uq) use ($search) {
                      $uq->where('name', 'ILIKE', "%{$search}%");
                  });
            });
        }

        $submissions = $query->orderBy('created_at', 'desc')->paginate($perPage);

        return response()->json([
            'status' => 'success',
            'data' => $submissions->items(),
            'pagination' => [
                'current_page' => $submissions->currentPage(),
                'last_page' => $submissions->lastPage(),
                'per_page' => $submissions->perPage(),
                'total' => $submissions->total(),
            ],
        ]);
    }

    /**
     * Approve a POI submission inside a DB transaction.
     * 1. Updates submission status to 'approved'.
     * 2. Publishes new Destination to the database (with Point geometry & regency_id via ST_Contains).
     * 3. Sends confirmation notification to the submitter.
     * 4. Broadcasts new destination notification to ALL users.
     */
    public function approve(
        Request $request,
        int|string $id,
        RegencyResolverService $regencyResolver
    ): JsonResponse {
        $admin = $request->user() ?? User::where('role', 'admin')->first() ?? User::first();

        $validated = $request->validate([
            'admin_note' => 'nullable|string|max:1000',
            'latitude' => 'nullable|numeric|between:-11.0,6.0',
            'longitude' => 'nullable|numeric|between:95.0,141.0',
            'price_range' => 'nullable|string|max:50',
            'opening_hours' => 'nullable|string|max:100',
        ]);

        $adminNote = $validated['admin_note'] ?? 'Disetujui dan telah memenuhi kriteria kurasi lokasi.';

        $result = DB::transaction(function () use ($id, $admin, $validated, $adminNote, $regencyResolver) {
            $submission = PoiSubmission::withCoordinates()->lockForUpdate()->find($id);
            if (!$submission) {
                return ['error' => 'not_found'];
            }

            if ($submission->status === 'approved') {
                return ['error' => 'already_approved'];
            }

            $coordsProvided = isset($validated['latitude']) && isset($validated['longitude']);
            $lat = $coordsProvided ? (float) $validated['latitude'] : (float) ($submission->latitude ?? -6.9175);
            $lng = $coordsProvided ? (float) $validated['longitude'] : (float) ($submission->longitude ?? 107.6191);

            if ($coordsProvided) {
                $submission->proposed_location = DB::raw("ST_SetSRID(ST_MakePoint({$lng}, {$lat}), 4326)");
            }

            // Resolve regency_id via PostGIS ST_Contains (with spatial fallbacks)
            $regencyId = $regencyResolver->resolveRegencyId($lng, $lat);

            if (!empty($validated['price_range'])) {
                $submission->price_range = trim($validated['price_range']);
            }
            if (!empty($validated['opening_hours'])) {
                $submission->opening_hours = trim($validated['opening_hours']);
            }

            $submission->regency_id = $regencyId;
            $submission->status = 'approved';
            $submission->admin_note = $adminNote;
            $submission->reviewed_by = $admin?->id;
            $submission->reviewed_at = now();
            $submission->save();

            // Generate unique slug for Destination
            $baseSlug = Str::slug($submission->name) ?: 'destinasi-jabar';
            $slug = $baseSlug;
            $counter = 1;
            while (Destination::where('slug', $slug)->exists()) {
                $slug = "{$baseSlug}-{$counter}";
                $counter++;
            }

            // Strip internal Google Maps link tag from public description
            $cleanDescription = preg_replace(
                '/\s*\[(?:Tautan\s+)?Google\s+Maps:\s*https?:\/\/[^\]]+\]/i',
                '',
                (string) ($submission->description ?? '')
            );
            $cleanDescription = trim((string) $cleanDescription);
            if ($cleanDescription === '') {
                $cleanDescription = "Destinasi wisata {$submission->name} di Jawa Barat.";
            }

            // Create new published destination atomically inside the same transaction
            $destination = Destination::create([
                'name' => $submission->name,
                'slug' => $slug,
                'category_id' => $submission->category_id,
                'regency_id' => $regencyId,
                'description' => $cleanDescription,
                'price_range' => $submission->price_range ?? 'Gratis / Menyesuaikan',
                'opening_hours' => $submission->opening_hours ?? 'Setiap Hari',
                'cover_image' => $submission->evidence_image,
                'location' => DB::raw("ST_SetSRID(ST_MakePoint({$lng}, {$lat}), 4326)"),
            ]);

            return [
                'submission' => $submission,
                'destination' => $destination,
            ];
        });

        if (isset($result['error'])) {
            if ($result['error'] === 'not_found') {
                return response()->json([
                    'status' => 'error',
                    'message' => 'Data pengajuan destinasi tidak ditemukan.',
                ], 404);
            }

            return response()->json([
                'status' => 'error',
                'message' => 'Pengajuan ini sudah pernah disetujui sebelumnya.',
            ], 422);
        }

        /** @var PoiSubmission $submission */
        $submission = $result['submission'];
        /** @var Destination $destination */
        $destination = $result['destination'];

        $broadcastCount = 0;
        try {
            $this->notificationService->sendSubmissionConfirmation($submission, 'approved', $adminNote);
            $broadcastCount = $this->notificationService->broadcastNewDestination($destination);
        } catch (\Throwable $e) {
            Log::warning('Notification dispatch failed after approval', [
                'submission_id' => $submission->id,
                'destination_id' => $destination->id,
                'error' => $e->getMessage(),
            ]);
        }

        $freshDestination = Destination::withCoordinates()
            ->with(['category', 'regency'])
            ->find($destination->id);

        return response()->json([
            'status' => 'success',
            'message' => "Pengajuan '{$submission->name}' berhasil disetujui, dipublikasikan ke peta, dan notifikasi disiarkan ke {$broadcastCount} pengguna.",
            'data' => [
                'submission' => PoiSubmission::withCoordinates()->with(['user:id,name,email', 'category:id,name', 'regency:id,name'])->find($submission->id),
                'destination' => $freshDestination,
                'broadcast_count' => $broadcastCount,
            ],
        ]);
    }

    /**
     * Reject a POI submission.
     * 1. Updates submission status to 'rejected' with admin note.
     * 2. Sends confirmation notification to the submitter explaining the rejection.
     */
    public function reject(Request $request, int|string $id): JsonResponse
    {
        $admin = $request->user() ?? User::where('role', 'admin')->first() ?? User::first();

        $submission = PoiSubmission::find($id);
        if (!$submission) {
            return response()->json([
                'status' => 'error',
                'message' => 'Data pengajuan destinasi tidak ditemukan.',
            ], 404);
        }

        $adminNote = $request->input('admin_note', 'Tidak memenuhi kriteria kurasi lokasi atau koordinat tidak valid.');

        $submission->update([
            'status' => 'rejected',
            'admin_note' => $adminNote,
            'reviewed_by' => $admin?->id,
            'reviewed_at' => now(),
        ]);

        try {
            $this->notificationService->sendSubmissionConfirmation($submission, 'rejected', $adminNote);
        } catch (\Throwable $e) {
            Log::warning('Notification dispatch failed after rejection', [
                'submission_id' => $submission->id,
                'error' => $e->getMessage(),
            ]);
        }

        return response()->json([
            'status' => 'success',
            'message' => "Pengajuan '{$submission->name}' telah ditolak dan notifikasi konfirmasi dikirim ke pengaju.",
            'data' => [
                'submission' => $submission,
            ],
        ]);
    }
}
