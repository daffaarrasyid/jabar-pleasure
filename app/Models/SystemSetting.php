<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Schema;

class SystemSetting extends Model
{
    protected $table = 'system_settings';

    protected $fillable = [
        'key',
        'value',
        'updated_by',
    ];

    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public static function getGpsPolicy(): array
    {
        $defaults = [
            'strict_gps_enabled' => false,
            'checkin_radius_meters' => 200,
        ];

        try {
            if (!Schema::hasTable('system_settings')) {
                return $defaults;
            }

            $rows = static::whereIn('key', ['strict_gps_enabled', 'checkin_radius_meters'])
                ->pluck('value', 'key');

            $strictRaw = $rows->get('strict_gps_enabled', 'false');
            $strictEnabled = filter_var($strictRaw, FILTER_VALIDATE_BOOLEAN);

            $radiusRaw = $rows->get('checkin_radius_meters', '200');
            $radiusMeters = is_numeric($radiusRaw) ? (int) $radiusRaw : 200;
            $radiusMeters = max(50, min(5000, $radiusMeters));

            return [
                'strict_gps_enabled' => $strictEnabled,
                'checkin_radius_meters' => $radiusMeters,
            ];
        } catch (\Throwable) {
            return $defaults;
        }
    }

    public static function updateGpsPolicy(bool $strictEnabled, int $radiusMeters, ?int $adminId = null): array
    {
        $clampedRadius = max(50, min(5000, $radiusMeters));

        static::updateOrCreate(
            ['key' => 'strict_gps_enabled'],
            [
                'value' => $strictEnabled ? 'true' : 'false',
                'updated_by' => $adminId,
            ]
        );

        static::updateOrCreate(
            ['key' => 'checkin_radius_meters'],
            [
                'value' => (string) $clampedRadius,
                'updated_by' => $adminId,
            ]
        );

        return [
            'strict_gps_enabled' => $strictEnabled,
            'checkin_radius_meters' => $clampedRadius,
        ];
    }
}
