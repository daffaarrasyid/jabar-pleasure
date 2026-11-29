<?php

namespace App\Services;

use App\Models\Destination;
use App\Models\RegencyCity;

class RegencyResolverService
{
    /**
     * Resolve regency_id from spatial coordinates (lng, lat) using PostGIS ST_Contains
     * on regencies_cities polygons, with distance fallbacks if polygons are unavailable.
     */
    public function resolveRegencyId(float $lng, float $lat): int
    {
        // 1. Primary spatial check: ST_Contains against MultiPolygon boundary in regencies_cities
        $contained = RegencyCity::select('id')
            ->whereNotNull('geom')
            ->whereRaw(
                'ST_Contains(geom, ST_SetSRID(ST_MakePoint(?, ?), 4326))',
                [$lng, $lat]
            )
            ->first();

        if ($contained) {
            return (int) $contained->id;
        }

        // 2. Fallback: Nearest regency polygon (if point lies just outside border)
        $nearestPolygon = RegencyCity::select('id')
            ->whereNotNull('geom')
            ->orderByRaw(
                'ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) ASC',
                [$lng, $lat]
            )
            ->first();

        if ($nearestPolygon) {
            return (int) $nearestPolygon->id;
        }

        // 3. Fallback when regency polygons are null: infer from nearest geocoded destination
        $nearestDestination = Destination::select('regency_id')
            ->whereNotNull('regency_id')
            ->whereNotNull('location')
            ->orderByRaw(
                'ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) ASC',
                [$lng, $lat]
            )
            ->first();

        if ($nearestDestination && $nearestDestination->regency_id) {
            return (int) $nearestDestination->regency_id;
        }

        return (int) (RegencyCity::orderBy('id')->value('id') ?? 1);
    }
}
