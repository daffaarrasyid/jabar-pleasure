<?php

namespace App\Http\Controllers;

use App\Models\SystemSetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class SystemSettingController extends Controller
{
    /**
     * Publicly readable GPS policy configuration so user pages can honor Admin settings.
     */
    public function getGpsPolicy(): JsonResponse
    {
        return response()->json([
            'status' => 'success',
            'data' => SystemSetting::getGpsPolicy(),
        ]);
    }

    /**
     * Update Strict GPS policy and check-in geofence radius (Admin only).
     */
    public function updateGpsPolicy(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'strict_gps_enabled' => 'required|boolean',
            'checkin_radius_meters' => 'required|integer|min:50|max:5000',
        ], [
            'strict_gps_enabled.required' => 'Status Strict GPS wajib diisi.',
            'strict_gps_enabled.boolean' => 'Status Strict GPS harus berupa boolean.',
            'checkin_radius_meters.required' => 'Radius check-in wajib diisi.',
            'checkin_radius_meters.integer' => 'Radius check-in harus berupa angka bulat (meter).',
            'checkin_radius_meters.min' => 'Radius check-in minimal 50 meter.',
            'checkin_radius_meters.max' => 'Radius check-in maksimal 5000 meter.',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'status' => 'error',
                'message' => 'Validasi pengaturan Strict GPS gagal.',
                'errors' => $validator->errors(),
            ], 422);
        }

        $admin = $request->user();
        $updated = SystemSetting::updateGpsPolicy(
            (bool) $request->boolean('strict_gps_enabled'),
            (int) $request->input('checkin_radius_meters'),
            $admin?->id
        );

        return response()->json([
            'status' => 'success',
            'message' => $updated['strict_gps_enabled']
                ? "Mode Strict GPS diaktifkan (radius check-in {$updated['checkin_radius_meters']} m)."
                : 'Mode Strict GPS dinonaktifkan. Pengguna kembali menggunakan mode normal.',
            'data' => $updated,
        ]);
    }
}
