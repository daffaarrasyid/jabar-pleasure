<?php

namespace App\Http\Controllers;

use App\Services\BehaviorLogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class UserBehaviorLogController extends Controller
{
    /**
     * Store a client-side behavioral event (non-blocking telemetry).
     * Supports both authenticated users and guest visitors.
     */
    public function store(Request $request, BehaviorLogService $behaviorLogService): JsonResponse
    {
        $validated = $request->validate([
            'action_type' => 'required|string|max:30',
            'destination_id' => 'nullable',
            'search_query' => 'nullable|string|max:200',
            'metadata' => 'nullable|array',
        ]);

        $log = $behaviorLogService->log(
            $request,
            $validated['action_type'],
            $validated['destination_id'] ?? null,
            $validated['search_query'] ?? null,
            $validated['metadata'] ?? []
        );

        return response()->json([
            'status' => 'success',
            'recorded' => $log !== null,
        ], 201);
    }
}
