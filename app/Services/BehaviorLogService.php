<?php

namespace App\Services;

use App\Models\Destination;
use App\Models\UserBehaviorLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class BehaviorLogService
{
    /**
     * Record a user behavior event safely without interrupting the primary user flow.
     */
    public function log(
        Request $request,
        string $actionType,
        int|string|null $destinationId = null,
        ?string $searchQuery = null,
        array $metadata = []
    ): ?UserBehaviorLog {
        try {
            $user = $request->user('sanctum') ?? auth('sanctum')->user() ?? $request->user();
            $normalizedDestId = $this->resolveValidDestinationId($destinationId);
            $cleanQuery = $searchQuery !== null ? Str::limit(trim($searchQuery), 200, '') : null;
            if ($cleanQuery === '') {
                $cleanQuery = null;
            }

            return UserBehaviorLog::create([
                'user_id' => $user?->id,
                'action_type' => Str::limit(trim($actionType), 30, ''),
                'destination_id' => $normalizedDestId,
                'search_query' => $cleanQuery,
                'metadata' => !empty($metadata) ? $metadata : null,
                'created_at' => now(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('Non-blocking user behavior logging failed', [
                'action_type' => $actionType,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * Ensure destination_id references an existing destination before inserting FK.
     */
    private function resolveValidDestinationId(int|string|null $destinationId): ?int
    {
        if ($destinationId === null || $destinationId === '' || !is_numeric($destinationId)) {
            return null;
        }

        $id = (int) $destinationId;
        if ($id <= 0) {
            return null;
        }

        return Destination::whereKey($id)->exists() ? $id : null;
    }
}
