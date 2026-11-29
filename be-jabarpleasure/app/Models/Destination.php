<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

class Destination extends Model
{
    use HasFactory;

    protected $table = 'destinations';

    protected $fillable = [
        'regency_id',
        'category_id',
        'osm_id',
        'osm_type',
        'kategori_osm',
        'sub_kategori_osm',
        'tag_tambahan',
        'name',
        'slug',
        'description',
        'address',
        'postal_code',
        'elevation',
        'price_range',
        'opening_hours',
        'website',
        'phone',
        'wheelchair',
        'wikidata_id',
        'operator_name',
        'facilities',
        'cover_image',
        'location',
    ];

    protected $casts = [
        'facilities' => 'array',
        'elevation' => 'float',
    ];

    protected $appends = [
        'cover_image_url',
    ];

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class, 'category_id');
    }

    public function regency(): BelongsTo
    {
        return $this->belongsTo(RegencyCity::class, 'regency_id');
    }

    public function checkIns(): HasMany
    {
        return $this->hasMany(CheckIn::class, 'destination_id');
    }

    /**
     * Get computed cover image URL from local storage, external URL, or Supabase,
     * with a cache-buster query param based on updated_at so edits reflect immediately.
     */
    public function getCoverImageUrlAttribute(): ?string
    {
        if (empty($this->cover_image)) {
            return null;
        }

        $raw = trim($this->cover_image);

        // Local public storage paths (e.g. /storage/destinations/... or /storage/submissions/...)
        if (str_starts_with($raw, '/storage/') || str_starts_with($raw, 'storage/')) {
            $url = '/' . ltrim($raw, '/');
        } elseif (str_starts_with($raw, 'http://') || str_starts_with($raw, 'https://')) {
            $url = $raw;
        } else {
            $supabaseUrl = rtrim(config('services.supabase.url', 'https://nruydgxivzixylaxoced.supabase.co'), '/');
            $bucket = config('services.supabase.bucket', 'destinations');
            $url = "{$supabaseUrl}/storage/v1/object/public/{$bucket}/" . ltrim($raw, '/');
        }

        if ($this->updated_at) {
            $separator = str_contains($url, '?') ? '&' : '?';
            return "{$url}{$separator}v={$this->updated_at->timestamp}";
        }

        return $url;
    }

    /**
     * Scope query to select latitude and longitude from PostGIS Point.
     */
    public function scopeWithCoordinates(Builder $query): Builder
    {
        return $query->addSelect([
            'destinations.*',
            DB::raw('ST_Y(location::geometry) as latitude'),
            DB::raw('ST_X(location::geometry) as longitude'),
        ]);
    }

    /**
     * Scope query to search case-insensitively across name, address, description, regency, and category.
     */
    public function scopeSearch(Builder $query, ?string $keyword): Builder
    {
        $trimmed = trim((string) $keyword);
        if ($trimmed === '') {
            return $query;
        }

        return $query->where(function ($q) use ($trimmed) {
            $q->where('destinations.name', 'ILIKE', "%{$trimmed}%")
              ->orWhere('destinations.address', 'ILIKE', "%{$trimmed}%")
              ->orWhere('destinations.description', 'ILIKE', "%{$trimmed}%")
              ->orWhereHas('regency', function ($rq) use ($trimmed) {
                  $rq->where('name', 'ILIKE', "%{$trimmed}%");
              })
              ->orWhereHas('category', function ($cq) use ($trimmed) {
                  $cq->where('name', 'ILIKE', "%{$trimmed}%");
              });
        });
    }

    /**
     * Scope query by category slug, id, or case-insensitive name.
     */
    public function scopeFilterCategory(Builder $query, ?string $category): Builder
    {
        $trimmed = trim((string) $category);
        if ($trimmed === '' || strtolower($trimmed) === 'semua') {
            return $query;
        }

        return $query->whereHas('category', function ($q) use ($trimmed) {
            if (is_numeric($trimmed)) {
                $q->where('id', (int) $trimmed);
            } else {
                $q->where('slug', 'ILIKE', $trimmed)
                  ->orWhere('name', 'ILIKE', $trimmed)
                  ->orWhere('name', 'ILIKE', "%{$trimmed}%");
            }
        });
    }

    /**
     * Scope query to destinations within radius in KM from user coordinates.
     */
    public function scopeNearby(Builder $query, float $latitude, float $longitude, float $radiusKm = 5.0): Builder
    {
        // SRID 4326 uses geography for meter distance
        $radiusMeters = $radiusKm * 1000;

        return $query
            ->whereRaw(
                "ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)",
                [$longitude, $latitude, $radiusMeters]
            )
            ->selectRaw(
                "ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography) as distance_meters",
                [$longitude, $latitude]
            )
            ->orderBy('distance_meters', 'asc');
    }
}

