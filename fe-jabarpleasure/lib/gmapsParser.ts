export type GmapsParseResult =
  | { status: 'parsed'; latitude: number; longitude: number }
  | { status: 'needs_backend_resolve' }
  | { status: 'out_of_bounds'; latitude: number; longitude: number; message: string }
  | { status: 'invalid'; message: string };

const JABAR_MIN_LAT = -8.3;
const JABAR_MAX_LAT = -5.7;
const JABAR_MIN_LNG = 106.0;
const JABAR_MAX_LNG = 109.2;

export function isWithinWestJava(lat: number, lng: number): boolean {
  return (
    lat >= JABAR_MIN_LAT &&
    lat <= JABAR_MAX_LAT &&
    lng >= JABAR_MIN_LNG &&
    lng <= JABAR_MAX_LNG
  );
}

function validateCoordPair(lat: number, lng: number): { lat: number; lng: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

/**
 * Parse coordinates directly from a Google Maps URL on the client.
 * Returns 'needs_backend_resolve' for shortlinks (maps.app.goo.gl, goo.gl/maps, g.co)
 * or full URLs without explicit coordinates in the URL string.
 */
export function parseGoogleMapsUrl(rawUrl: string): GmapsParseResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      status: 'invalid',
      message: 'Mohon masukkan tautan (link) Google Maps lokasi destinasi.',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return {
      status: 'invalid',
      message: 'Format URL tidak valid. Pastikan tautan diawali dengan https:// (contoh: https://maps.app.goo.gl/...).',
    };
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isGoogleMapsHost =
    host === 'maps.app.goo.gl' ||
    host === 'goo.gl' ||
    host === 'g.co' ||
    host.includes('google.');

  if (!isGoogleMapsHost) {
    return {
      status: 'invalid',
      message: 'Tautan harus berasal dari Google Maps (contoh: https://maps.app.goo.gl/... atau https://www.google.com/maps/...).',
    };
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }

  let pair: { lat: number; lng: number } | null = null;

  // Priority 1: Exact pin coordinates !3dLAT!4dLNG
  const dataMatch = decoded.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (dataMatch) {
    pair = validateCoordPair(parseFloat(dataMatch[1]), parseFloat(dataMatch[2]));
  }

  // Priority 2: @lat,lng pattern
  if (!pair) {
    const atMatch = decoded.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
    if (atMatch) {
      pair = validateCoordPair(parseFloat(atMatch[1]), parseFloat(atMatch[2]));
    }
  }

  // Priority 3: Query parameters q=, query=, ll=, center=, sll=, destination=
  if (!pair) {
    const queryMatch = decoded.match(
      /(?:[?&](?:q|query|ll|center|sll|destination)=(?:loc:)?)\s*(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/i
    );
    if (queryMatch) {
      pair = validateCoordPair(parseFloat(queryMatch[1]), parseFloat(queryMatch[2]));
    }
  }

  // Priority 4: Path coordinates /search/lat,lng or /place/lat,lng or /dir/.../lat,lng
  if (!pair) {
    const pathMatch = decoded.match(
      /\/(?:search|place|dir\/[^/]*)\/(-?\d{1,2}\.\d+),\s*\+?(-?\d{1,3}\.\d+)/i
    );
    if (pathMatch) {
      pair = validateCoordPair(parseFloat(pathMatch[1]), parseFloat(pathMatch[2]));
    }
  }

  if (pair) {
    if (!isWithinWestJava(pair.lat, pair.lng)) {
      return {
        status: 'out_of_bounds',
        latitude: pair.lat,
        longitude: pair.lng,
        message: `Koordinat dari Google Maps (${pair.lat}, ${pair.lng}) berada di luar wilayah Provinsi Jawa Barat.`,
      };
    }

    return {
      status: 'parsed',
      latitude: pair.lat,
      longitude: pair.lng,
    };
  }

  // Shortlinks or share links that require server-side redirect resolution
  return { status: 'needs_backend_resolve' };
}

/**
 * Extract Google Maps URL tag from submission description if present.
 */
export function extractGmapsUrlFromDescription(description?: string | null): string | undefined {
  if (!description) return undefined;
  const match = description.match(/\[(?:Tautan\s+)?Google\s+Maps:\s*(https?:\/\/[^\]]+)\]/i);
  return match?.[1]?.trim();
}

/**
 * Remove internal Google Maps URL tag so admin/user sees clean description text.
 */
export function stripGmapsTagFromDescription(description?: string | null): string {
  if (!description) return '';
  return description
    .replace(/\s*\[(?:Tautan\s+)?Google\s+Maps:\s*https?:\/\/[^\]]+\]/gi, '')
    .trim();
}
