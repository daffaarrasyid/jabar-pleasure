<?php

namespace App\Http\Controllers;

use App\Models\CheckIn;
use App\Models\Destination;
use App\Models\Itinerary;
use App\Models\SystemSetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class CheckInController extends Controller
{
    /**
     * Record a destination check-in with PostGIS geofence validation when Strict GPS is enabled.
     */
    public function store(Request $request): JsonResponse
    {
        $user = $request->user() ?? auth('sanctum')->user();
        if (!$user) {
            return response()->json([
                'status' => 'error',
                'message' => 'Sesi autentikasi tidak valid. Silakan masuk kembali.',
            ], 401);
        }

        $validator = Validator::make($request->all(), [
            'destination_id' => 'required',
            'itinerary_id' => 'nullable',
            'latitude' => 'nullable|numeric|between:-90,90',
            'longitude' => 'nullable|numeric|between:-180,180',
            'accuracy' => 'nullable|numeric|min:0',
            'is_synced_from_offline' => 'nullable|boolean',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => 'Data check-in tidak valid.',
                'errors' => $validator->errors(),
            ], 422);
        }

        // Resolve destination by numeric ID or slug
        $rawDestId = $request->input('destination_id');
        $destination = is_numeric($rawDestId)
            ? Destination::withCoordinates()->find((int) $rawDestId)
            : Destination::withCoordinates()->where('slug', (string) $rawDestId)->first();

        if (!$destination) {
            return response()->json([
                'status' => 'error',
                'message' => 'Destinasi tidak ditemukan.',
            ], 404);
        }

        $policy = SystemSetting::getGpsPolicy();
        $strictEnabled = (bool) $policy['strict_gps_enabled'];
        $allowedRadius = (int) $policy['checkin_radius_meters'];

        $lat = $request->input('latitude');
        $lng = $request->input('longitude');
        $hasCoords = is_numeric($lat) && is_numeric($lng);

        if ($strictEnabled && !$hasCoords) {
            return response()->json([
                'status' => 'error',
                'code' => 'GPS_COORDINATES_REQUIRED',
                'message' => 'Mode Strict GPS aktif. Koordinat GPS perangkat wajib tersedia untuk melakukan check-in.',
                'data' => [
                    'strict_gps_enabled' => true,
                    'allowed_radius_meters' => $allowedRadius,
                ],
            ], 422);
        }

        $distanceMeters = 0.0;
        if ($hasCoords) {
            $userLat = (float) $lat;
            $userLng = (float) $lng;

            $distRow = DB::selectOne(
                'SELECT ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) AS distance_meters FROM destinations WHERE id = ?',
                [$userLng, $userLat, $destination->id]
            );
            $distanceMeters = $distRow && $distRow->distance_meters !== null
                ? round((float) $distRow->distance_meters, 2)
                : 0.0;

            if ($strictEnabled && $distanceMeters > $allowedRadius) {
                $formattedDistance = $distanceMeters >= 1000
                    ? number_format($distanceMeters / 1000, 2, ',', '.') . ' km'
                    : round($distanceMeters) . ' m';

                return response()->json([
                    'status' => 'error',
                    'code' => 'OUT_OF_GEOFENCE_RADIUS',
                    'message' => "Posisi Anda masih {$formattedDistance} dari {$destination->name}. Dekati lokasi hingga dalam radius {$allowedRadius} m untuk melakukan check-in.",
                    'data' => [
                        'strict_gps_enabled' => true,
                        'distance_meters' => $distanceMeters,
                        'allowed_radius_meters' => $allowedRadius,
                        'destination_name' => $destination->name,
                    ],
                ], 422);
            }
        }

        // Normalize optional itinerary_id (supports "trip-14" or numeric 14)
        $validItineraryId = null;
        $rawItinId = $request->input('itinerary_id');
        if ($rawItinId !== null && $rawItinId !== '') {
            $cleanItinId = is_string($rawItinId)
                ? preg_replace('/^trip-/i', '', trim($rawItinId))
                : $rawItinId;
            if (is_numeric($cleanItinId) && Itinerary::where('id', (int) $cleanItinId)->exists()) {
                $validItineraryId = (int) $cleanItinId;
            }
        }

        $recordLat = $hasCoords ? (float) $lat : (float) ($destination->latitude ?? -6.6009);
        $recordLng = $hasCoords ? (float) $lng : (float) ($destination->longitude ?? 106.8058);

        $checkIn = new CheckIn();
        $checkIn->user_id = $user->id;
        $checkIn->destination_id = $destination->id;
        $checkIn->itinerary_id = $validItineraryId;
        $checkIn->check_in_coord = DB::raw("ST_SetSRID(ST_MakePoint({$recordLng}, {$recordLat}), 4326)");
        $checkIn->distance_deviation = min(999999.99, max(0.0, $distanceMeters));
        $checkIn->checked_in_at = now();
        $checkIn->is_synced_from_offline = (bool) $request->boolean('is_synced_from_offline', false);
        $checkIn->created_at = now();
        $checkIn->save();

        return response()->json([
            'status' => 'success',
            'message' => "Check-in di {$destination->name} berhasil dicatat.",
            'data' => [
                'id' => $checkIn->id,
                'destination_id' => $destination->id,
                'itinerary_id' => $validItineraryId,
                'distance_meters' => $distanceMeters,
                'allowed_radius_meters' => $allowedRadius,
                'strict_gps_enabled' => $strictEnabled,
                'checked_in_at' => $checkIn->checked_in_at,
            ],
        ], 201);
    }
}
