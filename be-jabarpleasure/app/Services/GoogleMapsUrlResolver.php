<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class GoogleMapsUrlResolver
{
    /**
     * Bounding box covering West Java Province (with slight border margin).
     */
    private const JABAR_MIN_LAT = -8.3;
    private const JABAR_MAX_LAT = -5.7;
    private const JABAR_MIN_LNG = 106.0;
    private const JABAR_MAX_LNG = 109.2;

    /**
     * Resolve a Google Maps URL (including shortlinks like maps.app.goo.gl)
     * into validated coordinates inside West Java.
     *
     * @return array{
     *   success: bool,
     *   latitude?: float,
     *   longitude?: float,
     *   resolved_url?: string,
     *   message?: string
     * }
     */
    public function resolve(string $rawUrl): array
    {
        $url = trim($rawUrl);
        if ($url === '' || !filter_var($url, FILTER_VALIDATE_URL)) {
            return [
                'success' => false,
                'message' => 'Format tautan Google Maps tidak valid. Pastikan URL diawali dengan https://.',
            ];
        }

        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $allowedHosts = [
            'maps.app.goo.gl',
            'goo.gl',
            'maps.google.com',
            'maps.google.co.id',
            'www.google.com',
            'google.com',
            'www.google.co.id',
            'google.co.id',
            'g.co',
        ];

        $isAllowedHost = false;
        foreach ($allowedHosts as $allowed) {
            if ($host === $allowed || str_ends_with($host, '.' . $allowed)) {
                $isAllowedHost = true;
                break;
            }
        }

        if (!$isAllowedHost && !str_contains($url, 'maps')) {
            return [
                'success' => false,
                'message' => 'Tautan harus berasal dari Google Maps (contoh: https://maps.app.goo.gl/... atau https://www.google.com/maps/...).',
            ];
        }

        // 1. Try direct extraction from URL first
        $coords = $this->extractCoordinatesFromText($url);
        $resolvedUrl = $url;

        // 2. If not found directly (e.g. shortlink maps.app.goo.gl), follow redirects on server
        if ($coords === null) {
            $fetched = $this->followAndInspectUrl($url);
            $resolvedUrl = $fetched['resolved_url'] ?? $url;

            if (!empty($fetched['resolved_url'])) {
                $coords = $this->extractCoordinatesFromText($fetched['resolved_url']);
            }

            if ($coords === null && !empty($fetched['body'])) {
                $coords = $this->extractCoordinatesFromHtml($fetched['body']);
            }
        }

        if ($coords === null) {
            return [
                'success' => false,
                'resolved_url' => $resolvedUrl,
                'message' => 'Tidak dapat menemukan titik koordinat dari tautan Google Maps tersebut. Gunakan tautan pin lokasi Google Maps yang valid atau masukkan koordinat GPS.',
            ];
        }

        [$lat, $lng] = $coords;

        if (!$this->isWithinWestJava($lat, $lng)) {
            return [
                'success' => false,
                'resolved_url' => $resolvedUrl,
                'message' => sprintf(
                    'Koordinat lokasi dari Google Maps (%.4f, %.4f) terdeteksi berada di luar wilayah Provinsi Jawa Barat.',
                    $lat,
                    $lng
                ),
            ];
        }

        return [
            'success' => true,
            'latitude' => round($lat, 6),
            'longitude' => round($lng, 6),
            'resolved_url' => $resolvedUrl,
        ];
    }

    /**
     * Extract [lat, lng] from a Google Maps URL string.
     *
     * @return array{0: float, 1: float}|null
     */
    public function extractCoordinatesFromText(string $text): ?array
    {
        $decoded = urldecode($text);

        // Priority 1: Exact pin coordinates in data param (!3dLAT!4dLNG)
        if (preg_match('/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/', $decoded, $m)) {
            return $this->validatePair((float) $m[1], (float) $m[2]);
        }

        // Priority 2: @lat,lng pattern (e.g. /@ -6.9175,107.6191,17z)
        if (preg_match('/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/', $decoded, $m)) {
            return $this->validatePair((float) $m[1], (float) $m[2]);
        }

        // Priority 3: Query parameters q=, query=, ll=, center=, sll=, destination=
        if (preg_match('/(?:[?&](?:q|query|ll|center|sll|destination)=(?:loc:)?)\s*(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/i', $decoded, $m)) {
            return $this->validatePair((float) $m[1], (float) $m[2]);
        }

        // Priority 4: Path segment /search/lat,lng or /place/lat,lng or /dir/.../lat,lng
        if (preg_match('/\/(?:search|place|dir\/[^\/]*)\/(-?\d{1,2}\.\d+),\s*\+?(-?\d{1,3}\.\d+)/i', $decoded, $m)) {
            return $this->validatePair((float) $m[1], (float) $m[2]);
        }

        return null;
    }

    /**
     * Follow redirects for shortlinks and return final URL + response body.
     *
     * @return array{resolved_url?: string, body?: string}
     */
    protected function followAndInspectUrl(string $url): array
    {
        try {
            $response = Http::withHeaders([
                'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Accept-Language' => 'id-ID,id;q=0.9,en;q=0.8',
            ])->withOptions([
                'allow_redirects' => [
                    'max' => 10,
                    'track_redirects' => true,
                ],
            ])->timeout(10)->get($url);

            $redirectHistory = $response->header('X-Guzzle-Redirect-History');
            $finalUrl = $url;
            if (!empty($redirectHistory)) {
                $parts = array_filter(array_map('trim', explode(',', $redirectHistory)));
                if (!empty($parts)) {
                    $finalUrl = end($parts);
                }
            } elseif (method_exists($response, 'effectiveUri') && $response->effectiveUri()) {
                $finalUrl = (string) $response->effectiveUri();
            }

            return [
                'resolved_url' => $finalUrl,
                'body' => $response->body(),
            ];
        } catch (\Throwable $e) {
            Log::warning('Failed to resolve Google Maps shortlink', [
                'url' => $url,
                'error' => $e->getMessage(),
            ]);

            return [];
        }
    }

    /**
     * Inspect resolved HTML page for canonical URL, staticmap center, or embedded coords.
     *
     * @return array{0: float, 1: float}|null
     */
    protected function extractCoordinatesFromHtml(string $html): ?array
    {
        if ($html === '') {
            return null;
        }

        // Check staticmap center/markers URL inside meta og:image or HTML
        if (preg_match('/maps\.google\.com\/maps\/api\/staticmap\?[^"\']*center=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i', $html, $m)) {
            $pair = $this->validatePair((float) $m[1], (float) $m[2]);
            if ($pair !== null) {
                return $pair;
            }
        }

        // Check canonical or og:url meta tag
        if (preg_match('/<meta[^>]+property=["\']og:url["\'][^>]+content=["\']([^"\']+)["\']/i', $html, $m)) {
            $pair = $this->extractCoordinatesFromText(html_entity_decode($m[1]));
            if ($pair !== null) {
                return $pair;
            }
        }

        // Check !3d...!4d... or @lat,lng anywhere in HTML payload
        return $this->extractCoordinatesFromText($html);
    }

    /**
     * Validate global coordinate range.
     *
     * @return array{0: float, 1: float}|null
     */
    private function validatePair(float $lat, float $lng): ?array
    {
        if ($lat < -90.0 || $lat > 90.0 || $lng < -180.0 || $lng > 180.0) {
            return null;
        }

        return [$lat, $lng];
    }

    private function isWithinWestJava(float $lat, float $lng): bool
    {
        return $lat >= self::JABAR_MIN_LAT
            && $lat <= self::JABAR_MAX_LAT
            && $lng >= self::JABAR_MIN_LNG
            && $lng <= self::JABAR_MAX_LNG;
    }
}
