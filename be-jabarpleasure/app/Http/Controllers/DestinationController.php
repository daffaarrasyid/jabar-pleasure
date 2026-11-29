<?php

namespace App\Http\Controllers;

use App\Models\Destination;
use App\Models\RegencyCity;
use App\Models\User;
use App\Services\BehaviorLogService;
use App\Services\DestinationImageService;
use App\Services\NotificationService;
use App\Services\RegencyResolverService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class DestinationController extends Controller
{
    /**
     * Get paginated destinations with optional filters.
     */
    public function index(Request $request): JsonResponse
    {
        $perPage = min((int) $request->input('per_page', 10), 50);
        $category = $request->input('category');
        $regency = $request->input('regency');
        $search = $request->input('search');
        $lat = $request->input('lat');
        $lng = $request->input('lng');
        $radius = $request->input('radius');
        $sortBy = $request->input('sort_by'); // 'visitors' | 'popular' | 'distance' | 'default'

        $query = Destination::with(['category:id,name,slug', 'regency:id,name'])
            ->withCount('checkIns')
            ->withCoordinates();

        if ($category) {
            $query->filterCategory($category);
        }

        if ($regency) {
            $query->whereHas('regency', function ($q) use ($regency) {
                $q->where('name', 'ILIKE', "%{$regency}%")
                  ->orWhere('id', is_numeric($regency) ? $regency : null);
            });
        }

        if ($search) {
            $query->search($search);
        }

        if (is_numeric($lat) && is_numeric($lng)) {
            if (is_numeric($radius) && (float) $radius > 0) {
                $query->whereRaw(
                    "ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)",
                    [(float) $lng, (float) $lat, (float) $radius * 1000]
                );
            }

            $query->selectRaw(
                "ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) / 1000.0)::numeric, 1) as distance_km",
                [(float) $lng, (float) $lat]
            );

            if ($sortBy === 'visitors' || $sortBy === 'popular') {
                $query->orderBy('check_ins_count', 'desc')
                      ->orderBy('distance_km', 'asc');
            } else {
                $query->orderBy('distance_km', 'asc');
            }
        } else {
            if ($sortBy === 'visitors' || $sortBy === 'popular') {
                $query->orderBy('check_ins_count', 'desc')
                      ->orderBy('id', 'asc');
            } else {
                $query->orderBy('id', 'asc');
            }
        }

        $destinations = $query->paginate($perPage);

        return response()->json([
            'status' => 'success',
            'data' => $destinations->items(),
            'pagination' => [
                'current_page' => $destinations->currentPage(),
                'last_page' => $destinations->lastPage(),
                'per_page' => $destinations->perPage(),
                'total' => $destinations->total(),
            ],
        ]);
    }

    /**
     * Get featured destinations for Home screen ("Tempat Hiburan untuk Anda").
     * Displays destinations matching user's registered preferences from user_preferences,
     * ordered by highest visitor count (check_ins_count DESC).
     */
    public function featured(Request $request): JsonResponse
    {
        $limit = min((int) $request->input('limit', 5), 20);
        $category = $request->input('category');
        $regency = $request->input('regency');
        $lat = (float) $request->input('lat', -6.9175);
        $lng = (float) $request->input('lng', 107.6191);

        $user = $request->user('sanctum') ?? $request->user();

        $query = Destination::with(['category:id,name,slug', 'regency:id,name'])
            ->withCount('checkIns')
            ->withCoordinates();

        // 1. Filter by explicit category if selected on frontend
        if ($category && $category !== 'Semua') {
            $query->filterCategory($category);
        } elseif ($user) {
            // 2. Otherwise filter by user's registered preferences from user_preferences
            $preferredCategoryIds = $user->categories()->pluck('categories.id')->toArray();
            if (!empty($preferredCategoryIds)) {
                $query->whereIn('category_id', $preferredCategoryIds);
            }
        }

        // 3. Filter by regency if explicitly provided
        if ($regency) {
            $cleanRegency = trim(str_ireplace(['kota ', 'kabupaten '], '', $regency));
            $query->whereHas('regency', function ($q) use ($regency, $cleanRegency) {
                $q->where('name', 'ILIKE', "%{$cleanRegency}%")
                  ->orWhere('name', 'ILIKE', "%{$regency}%");
            });
        }

        // Calculate distance from reference point
        $query->selectRaw(
            "ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) / 1000.0)::numeric, 1) as distance_km",
            [(float) $lng, (float) $lat]
        );

        // Prioritize destinations closest to the reference point, then highest visitors
        $items = $query->orderBy('distance_km', 'asc')
            ->orderBy('check_ins_count', 'desc')
            ->orderBy('id', 'asc')
            ->limit($limit)
            ->get();

        // Fallback jika belum ada destinasi pada kategori/wilayah preferensi user
        if ($items->isEmpty()) {
            $fallbackQuery = Destination::with(['category:id,name,slug', 'regency:id,name'])
                ->withCount('checkIns')
                ->withCoordinates()
                ->selectRaw(
                    "ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) / 1000.0)::numeric, 1) as distance_km",
                    [(float) $lng, (float) $lat]
                );

            if ($category && $category !== 'Semua') {
                $fallbackQuery->filterCategory($category);
            }

            if ($regency) {
                $cleanRegency = trim(str_ireplace(['kota ', 'kabupaten '], '', $regency));
                $fallbackQuery->whereHas('regency', function ($q) use ($regency, $cleanRegency) {
                    $q->where('name', 'ILIKE', "%{$cleanRegency}%")
                      ->orWhere('name', 'ILIKE', "%{$regency}%");
                });
            }

            $items = $fallbackQuery->orderBy('distance_km', 'asc')
                ->orderBy('check_ins_count', 'desc')
                ->orderBy('id', 'asc')
                ->limit($limit)
                ->get();
        }

        return response()->json([
            'status' => 'success',
            'data' => $items,
        ]);
    }

    /**
     * Get nearby recommendations based on user coordinates ("Rekomendasi Terdekat").
     * Uses highest radius (25km) and ordered from closest to farthest (distance ASC).
     */
    public function nearby(Request $request): JsonResponse
    {
        $lat = (float) $request->input('lat', -6.9175);
        $lng = (float) $request->input('lng', 107.6191);
        $radiusKm = (float) $request->input('radius', 25.0); // Radius tertinggi 25km
        $limit = min((int) $request->input('limit', 5), 20); // Default 5, bisa 10
        $category = $request->input('category');

        $query = Destination::with(['category:id,name,slug', 'regency:id,name'])
            ->withCount('checkIns')
            ->withCoordinates()
            ->nearby($lat, $lng, $radiusKm);

        if ($category && $category !== 'Semua') {
            $query->filterCategory($category);
        }

        // Ordered from closest to farthest (distance_meters ASC)
        $items = $query->limit($limit)->get();

        // Fallback if no destinations within immediate radius
        if ($items->isEmpty()) {
            $fallbackQuery = Destination::with(['category:id,name,slug', 'regency:id,name'])
                ->withCount('checkIns')
                ->withCoordinates()
                ->selectRaw(
                    "ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) / 1000.0)::numeric, 1) as distance_km",
                    [(float) $lng, (float) $lat]
                )
                ->selectRaw(
                    "ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) as distance_meters",
                    [(float) $lng, (float) $lat]
                )
                ->orderBy('distance_meters', 'asc');

            if ($category && $category !== 'Semua') {
                $fallbackQuery->filterCategory($category);
            }

            $items = $fallbackQuery->limit($limit)->get();
        }

        // Map distance to km string format
        $items->transform(function ($item) {
            $distanceKm = isset($item->distance_km)
                ? $item->distance_km
                : (isset($item->distance_meters) ? round($item->distance_meters / 1000, 1) : null);
            $item->distance_km = $distanceKm;
            return $item;
        });

        return response()->json([
            'status' => 'success',
            'data' => $items,
        ]);
    }

    /**
     * Show single destination by slug or ID.
     */
    public function show(
        Request $request,
        string $slugOrId,
        BehaviorLogService $behaviorLogService
    ): JsonResponse {
        $query = Destination::with(['category', 'regency'])
            ->withCount('checkIns')
            ->withCoordinates();

        if (is_numeric($slugOrId)) {
            $destination = $query->where('id', $slugOrId)->first();
        } else {
            $destination = $query->where('slug', $slugOrId)->first();
        }

        if (!$destination) {
            return response()->json([
                'status' => 'error',
                'message' => 'Destinasi wisata tidak ditemukan.',
            ], 404);
        }

        $behaviorLogService->log(
            $request,
            'view_detail',
            $destination->id,
            null,
            [
                'slug' => $destination->slug,
                'name' => $destination->name,
                'source' => 'api_show',
            ]
        );

        return response()->json([
            'status' => 'success',
            'data' => $destination,
        ]);
    }

    /**
     * Global search destinations by keyword and optional category (PostgreSQL ILIKE).
     * Never forces ST_DWithin radius filtering unless a positive radius is explicitly supplied.
     */
    public function search(Request $request, BehaviorLogService $behaviorLogService): JsonResponse
    {
        $queryText = trim((string) $request->input('q', $request->input('search', '')));
        $category = $request->input('category');
        $lat = $request->input('lat');
        $lng = $request->input('lng');
        $radius = $request->input('radius');
        $limit = min((int) $request->input('limit', 20), 50);

        if (empty($queryText) && empty($category)) {
            return response()->json([
                'status' => 'success',
                'data' => [],
            ]);
        }

        $query = Destination::with(['category:id,name,slug', 'regency:id,name'])
            ->withCount('checkIns')
            ->withCoordinates();

        if (!empty($queryText)) {
            $query->search($queryText);
            // Prioritize direct name matches before address/description matches
            $query->orderByRaw(
                "CASE WHEN destinations.name ILIKE ? THEN 0 WHEN destinations.name ILIKE ? THEN 1 ELSE 2 END ASC",
                [$queryText, "%{$queryText}%"]
            );
        }

        if (!empty($category)) {
            $query->filterCategory($category);
        }

        $sortBy = $request->input('sort_by');

        if (is_numeric($lat) && is_numeric($lng)) {
            if (is_numeric($radius) && (float) $radius > 0) {
                $query->whereRaw(
                    "ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)",
                    [(float) $lng, (float) $lat, (float) $radius * 1000]
                );
            }

            $query->selectRaw(
                "ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) / 1000.0)::numeric, 1) as distance_km",
                [(float) $lng, (float) $lat]
            );

            if ($sortBy === 'visitors' || $sortBy === 'popular') {
                $query->orderBy('check_ins_count', 'desc')
                      ->orderBy('distance_km', 'asc');
            } else {
                $query->orderBy('distance_km', 'asc');
            }
        } else {
            if ($sortBy === 'visitors' || $sortBy === 'popular') {
                $query->orderBy('check_ins_count', 'desc')
                      ->orderBy('id', 'desc');
            } else {
                $query->orderBy('id', 'desc');
            }
        }

        $results = $query->limit($limit)->get();

        // Non-blocking search telemetry
        if (!empty($queryText)) {
            $behaviorLogService->log(
                $request,
                'search',
                null,
                $queryText,
                [
                    'category' => $category ?: 'Semua',
                    'results_count' => $results->count(),
                    'radius_km' => is_numeric($radius) && (float) $radius > 0 ? (float) $radius : null,
                ]
            );
        }

        return response()->json([
            'status' => 'success',
            'data' => $results,
        ]);
    }

    /**
     * List all West Java regencies & cities for dynamic dropdowns.
     */
    public function regencies(): JsonResponse
    {
        $regencies = RegencyCity::select('id', 'name', 'alt_name')
            ->orderBy('name', 'asc')
            ->get();

        return response()->json([
            'status' => 'success',
            'data' => $regencies,
        ]);
    }

    /**
     * Store a new destination directly (Admin action) and broadcast to all users.
     */
    public function store(
        Request $request,
        NotificationService $notificationService,
        RegencyResolverService $regencyResolver,
        DestinationImageService $imageService
    ): JsonResponse {
        $validated = $request->validate([
            'name' => 'required|string|max:200',
            'category_id' => 'required|integer|exists:categories,id',
            'regency_id' => 'nullable|integer|exists:regencies_cities,id',
            'description' => 'nullable|string',
            'address' => 'nullable|string',
            'price_range' => 'nullable|string|max:50',
            'opening_hours' => 'nullable|string|max:100',
            'latitude' => 'required|numeric|between:-11.0,6.0',
            'longitude' => 'required|numeric|between:95.0,141.0',
            'cover_image' => 'nullable|string|max:255',
            'image' => 'nullable|image|max:2048',
        ], [
            'image.max' => 'Ukuran foto sampul maksimal 2MB.',
            'image.image' => 'File foto sampul harus berupa gambar (JPG, PNG, WebP).',
        ]);

        $baseSlug = Str::slug($validated['name']) ?: 'destinasi-jabar';
        $slug = $baseSlug;
        $counter = 1;
        while (Destination::where('slug', $slug)->exists()) {
            $slug = "{$baseSlug}-{$counter}";
            $counter++;
        }

        $lng = (float) $validated['longitude'];
        $lat = (float) $validated['latitude'];

        $regencyId = !empty($validated['regency_id'])
            ? (int) $validated['regency_id']
            : $regencyResolver->resolveRegencyId($lng, $lat);

        $coverImage = $validated['cover_image'] ?? null;
        if ($request->hasFile('image')) {
            $coverImage = $imageService->storeCoverImage($request->file('image'));
        }

        $destination = new Destination();
        $destination->name = trim($validated['name']);
        $destination->slug = $slug;
        $destination->category_id = (int) $validated['category_id'];
        $destination->regency_id = $regencyId;
        $destination->description = $validated['description'] ?? null;
        $destination->address = $validated['address'] ?? null;
        $destination->price_range = !empty($validated['price_range']) ? $validated['price_range'] : 'Menyesuaikan';
        $destination->opening_hours = !empty($validated['opening_hours']) ? $validated['opening_hours'] : 'Setiap Hari';
        $destination->cover_image = $coverImage;
        $destination->location = DB::raw("ST_SetSRID(ST_MakePoint({$lng}, {$lat}), 4326)");
        $destination->save();

        // Broadcast to all users safely
        $broadcastCount = 0;
        try {
            $broadcastCount = $notificationService->broadcastNewDestination($destination);
        } catch (\Throwable $e) {
            Log::warning('Broadcast notification failed on destination store', [
                'destination_id' => $destination->id,
                'error' => $e->getMessage(),
            ]);
        }

        $freshDestination = Destination::withCoordinates()
            ->with(['category', 'regency'])
            ->find($destination->id);

        return response()->json([
            'status' => 'success',
            'message' => "Destinasi '{$destination->name}' berhasil ditambahkan dan disiarkan ke {$broadcastCount} pengguna.",
            'data' => $freshDestination,
        ], 201);
    }

    /**
     * Admin index: List destinations with pagination, category/regency filter, and keyword search.
     */
    public function adminIndex(Request $request): JsonResponse
    {
        $perPage = min((int) $request->input('per_page', 15), 50);
        $search = $request->input('search');
        $categoryId = $request->input('category_id');
        $regencyId = $request->input('regency_id');

        $query = Destination::withCoordinates()
            ->with(['category:id,name,slug', 'regency:id,name']);

        if ($search) {
            $query->search($search);
        }

        if ($categoryId && $categoryId !== 'all') {
            $query->where('category_id', $categoryId);
        }

        if ($regencyId && $regencyId !== 'all') {
            $query->where('regency_id', $regencyId);
        }

        $destinations = $query->orderBy('id', 'desc')->paginate($perPage);

        return response()->json([
            'status' => 'success',
            'data' => $destinations->items(),
            'pagination' => [
                'current_page' => $destinations->currentPage(),
                'last_page' => $destinations->lastPage(),
                'per_page' => $destinations->perPage(),
                'total' => $destinations->total(),
            ],
        ]);
    }

    /**
     * Admin update: Update an existing destination.
     */
    public function adminUpdate(
        Request $request,
        int|string $id,
        RegencyResolverService $regencyResolver,
        DestinationImageService $imageService
    ): JsonResponse {
        $destination = Destination::withCoordinates()->find($id);
        if (!$destination) {
            return response()->json([
                'status' => 'error',
                'message' => 'Destinasi wisata tidak ditemukan.',
            ], 404);
        }

        $validated = $request->validate([
            'name' => 'sometimes|required|string|max:200',
            'category_id' => 'sometimes|required|integer|exists:categories,id',
            'regency_id' => 'nullable|integer|exists:regencies_cities,id',
            'auto_detect_regency' => 'nullable|boolean',
            'description' => 'nullable|string',
            'address' => 'nullable|string',
            'price_range' => 'nullable|string|max:50',
            'opening_hours' => 'nullable|string|max:100',
            'latitude' => 'nullable|numeric|between:-11.0,6.0',
            'longitude' => 'nullable|numeric|between:95.0,141.0',
            'cover_image' => 'nullable|string|max:255',
            'image' => 'nullable|image|max:2048',
        ], [
            'image.max' => 'Ukuran foto sampul maksimal 2MB.',
            'image.image' => 'File foto sampul harus berupa gambar (JPG, PNG, WebP).',
        ]);

        if (isset($validated['name'])) {
            $destination->name = trim($validated['name']);
        }
        if (isset($validated['category_id'])) {
            $destination->category_id = (int) $validated['category_id'];
        }
        if (array_key_exists('description', $validated)) {
            $destination->description = $validated['description'];
        }
        if (array_key_exists('address', $validated)) {
            $destination->address = $validated['address'];
        }
        if (array_key_exists('price_range', $validated)) {
            $destination->price_range = $validated['price_range'];
        }
        if (array_key_exists('opening_hours', $validated)) {
            $destination->opening_hours = $validated['opening_hours'];
        }

        $coordsChanged = false;
        if (isset($validated['latitude']) && isset($validated['longitude'])) {
            $lng = (float) $validated['longitude'];
            $lat = (float) $validated['latitude'];
            $prevLat = (float) ($destination->latitude ?? 0);
            $prevLng = (float) ($destination->longitude ?? 0);
            $coordsChanged = abs($lat - $prevLat) > 0.0001 || abs($lng - $prevLng) > 0.0001;
            $destination->location = DB::raw("ST_SetSRID(ST_MakePoint({$lng}, {$lat}), 4326)");
        }

        if (!empty($validated['auto_detect_regency']) && isset($lng, $lat)) {
            $destination->regency_id = $regencyResolver->resolveRegencyId($lng, $lat);
        } elseif (!empty($validated['regency_id'])) {
            $destination->regency_id = (int) $validated['regency_id'];
        } elseif ($coordsChanged && isset($lng, $lat)) {
            $destination->regency_id = $regencyResolver->resolveRegencyId($lng, $lat);
        }

        if ($request->hasFile('image')) {
            $destination->cover_image = $imageService->storeCoverImage(
                $request->file('image'),
                $destination->cover_image
            );
        } elseif (array_key_exists('cover_image', $validated)) {
            $destination->cover_image = $validated['cover_image'];
        }

        $destination->save();

        return response()->json([
            'status' => 'success',
            'message' => "Destinasi '{$destination->name}' berhasil diperbarui.",
            'data' => Destination::withCoordinates()->with(['category', 'regency'])->find($destination->id),
        ]);
    }

    /**
     * Admin destroy: Delete a destination.
     */
    public function adminDestroy(int|string $id): JsonResponse
    {
        $destination = Destination::find($id);
        if (!$destination) {
            return response()->json([
                'status' => 'error',
                'message' => 'Destinasi wisata tidak ditemukan.',
            ], 404);
        }

        $name = $destination->name;
        $destination->delete();

        return response()->json([
            'status' => 'success',
            'message' => "Destinasi '{$name}' berhasil dihapus.",
        ]);
    }
}

