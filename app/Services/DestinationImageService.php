<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class DestinationImageService
{
    /**
     * Store uploaded POI cover image (Supabase if configured, otherwise local public storage).
     */
    public function storeCoverImage(UploadedFile $file, ?string $previousCoverImage = null): string
    {
        $supabaseUrl = rtrim((string) config('services.supabase.url'), '/');
        $supabaseKey = (string) config('services.supabase.key');
        $bucket = (string) config('services.supabase.bucket', 'destinations');

        $hasValidSupabase = $supabaseUrl !== ''
            && $supabaseKey !== ''
            && $supabaseKey !== 'your_supabase_service_role_key';

        if ($hasValidSupabase) {
            try {
                $ext = $file->getClientOriginalExtension() ?: 'jpg';
                $objectPath = sprintf('covers/poi_%d_%s.%s', time(), Str::lower(Str::random(8)), $ext);
                $uploadEndpoint = "{$supabaseUrl}/storage/v1/object/{$bucket}/{$objectPath}";
                $mime = $file->getMimeType() ?: 'image/jpeg';
                $raw = file_get_contents($file->getRealPath());

                if ($raw !== false) {
                    $response = Http::withHeaders([
                        'apikey' => $supabaseKey,
                        'Authorization' => 'Bearer ' . $supabaseKey,
                        'Content-Type' => $mime,
                        'x-upsert' => 'true',
                    ])->withBody($raw, $mime)->timeout(15)->post($uploadEndpoint);

                    if ($response->successful()) {
                        return "{$supabaseUrl}/storage/v1/object/public/{$bucket}/{$objectPath}";
                    }

                    Log::warning('Supabase POI cover upload failed, falling back to local storage', [
                        'status' => $response->status(),
                        'body' => $response->body(),
                    ]);
                }
            } catch (\Throwable $e) {
                Log::warning('Supabase POI cover upload exception, falling back to local storage', [
                    'error' => $e->getMessage(),
                ]);
            }
        }

        // Local public disk storage
        $path = $file->store('destinations', 'public');

        if ($previousCoverImage && str_starts_with($previousCoverImage, '/storage/destinations/')) {
            $oldRelative = ltrim(substr($previousCoverImage, strlen('/storage/')), '/');
            Storage::disk('public')->delete($oldRelative);
        }

        return "/storage/{$path}";
    }
}
