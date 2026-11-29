import { ApiItineraryItem, ApiWishlist } from '@/lib/api';
import { getCategoryMeta } from '@/lib/categoryMeta';
import type { DestinationOption } from '@/components/itinerary/DestinationSelectionScreen';
import type { RouteWaypoint } from '@/components/itinerary/ItinerarySummaryScreen';

export const WISHLIST_ITINERARY_SEED_KEY = 'jabarpleasure_wishlist_itinerary_seed';
export const MAX_ITINERARY_DESTINATIONS = 5;

/**
 * Convert saved ApiWishlist records into DestinationOption items
 * ready to pre-populate DestinationSelectionScreen.
 */
export function mapWishlistsToDestinationOptions(
  wishlists: ApiWishlist[],
  selectedDestinationIds?: Set<number>
): DestinationOption[] {
  return wishlists
    .filter((w) => {
      if (!w.destination) return false;
      if (!selectedDestinationIds) return true;
      return selectedDestinationIds.has(w.destination.id);
    })
    .map((w, idx) => {
      const dest = w.destination!;
      const meta = getCategoryMeta(dest.category?.name, idx);
      const checkIns = dest.check_ins_count || 0;
      const visitorsText =
        checkIns > 0
          ? `${checkIns.toLocaleString('id-ID')} pengunjung`
          : 'Dari Wishlist';

      return {
        id: String(dest.id),
        name: dest.name,
        category: dest.category?.name || 'Wisata',
        distanceFromStart: dest.regency?.name || 'Jawa Barat',
        distanceKm: dest.distance_km ?? 0,
        inWishlist: true,
        tag: 'Di wishlist',
        description:
          dest.description ||
          dest.address ||
          `Destinasi pilihan di ${dest.regency?.name || 'Jawa Barat'}.`,
        visitsMonth: visitorsText,
        popularityTag: dest.regency?.name || 'Jawa Barat',
        image: dest.cover_image_url || meta.fallbackImage,
        visitorsCount: checkIns,
        lat: typeof dest.latitude === 'string' ? parseFloat(dest.latitude) : dest.latitude,
        lng: typeof dest.longitude === 'string' ? parseFloat(dest.longitude) : dest.longitude,
      };
    });
}

export function saveWishlistItinerarySeed(destinations: DestinationOption[]): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(WISHLIST_ITINERARY_SEED_KEY, JSON.stringify(destinations));
  } catch {
    // ignore storage errors
  }
}

export function consumeWishlistItinerarySeed(): DestinationOption[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(WISHLIST_ITINERARY_SEED_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(WISHLIST_ITINERARY_SEED_KEY);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Convert saved API itinerary items into DestinationOption[] so editing an
 * existing itinerary pre-populates DestinationSelectionScreen without losing selections.
 */
export function mapItineraryItemsToDestinationOptions(
  rawItinerary?: { items?: ApiItineraryItem[] } | null
): DestinationOption[] {
  const items = rawItinerary?.items;
  if (!Array.isArray(items) || items.length === 0) return [];

  return items.map((item: ApiItineraryItem, idx: number) => {
    const dest = item.destination;
    const destId = String(dest?.id ?? item.destination_id ?? idx);
    const meta = getCategoryMeta(dest?.category?.name, idx);
    const checkIns = dest?.check_ins_count || 0;
    const visitorsText =
      checkIns > 0
        ? `${checkIns.toLocaleString('id-ID')} pengunjung`
        : 'Dalam rencana';

    return {
      id: destId,
      name: dest?.name || `Destinasi ${idx + 1}`,
      category: dest?.category?.name || 'Wisata',
      distanceFromStart: dest?.regency?.name || dest?.address || 'Jawa Barat',
      distanceKm: dest?.distance_km ?? 0,
      inWishlist: false,
      tag: `Urutan #${idx + 1}`,
      description: dest?.description || dest?.address || 'Destinasi dalam rencana perjalanan.',
      visitsMonth: visitorsText,
      popularityTag: dest?.regency?.name || 'Jawa Barat',
      image: dest?.cover_image_url || dest?.cover_image || meta.fallbackImage,
      visitorsCount: checkIns,
      lat:
        typeof dest?.latitude === 'number'
          ? dest.latitude
          : dest?.latitude
          ? parseFloat(String(dest.latitude)) || undefined
          : undefined,
      lng:
        typeof dest?.longitude === 'number'
          ? dest.longitude
          : dest?.longitude
          ? parseFloat(String(dest.longitude)) || undefined
          : undefined,
    };
  });
}

/**
 * Sync RouteWaypoint[] (e.g. after reordering in Summary) back into DestinationOption[]
 * while preserving existing rich metadata.
 */
export function mapWaypointsToDestinationOptions(
  waypoints: RouteWaypoint[],
  existingOptions: DestinationOption[] = []
): DestinationOption[] {
  const byId = new Map(existingOptions.map((opt) => [String(opt.id), opt]));

  return waypoints.map((wp, idx) => {
    const existing = byId.get(String(wp.id));
    if (existing) {
      return {
        ...existing,
        lat: wp.lat ?? existing.lat,
        lng: wp.lng ?? existing.lng,
      };
    }

    return {
      id: String(wp.id),
      name: wp.name,
      category: wp.address || 'Wisata',
      distanceFromStart: wp.address || 'Jawa Barat',
      distanceKm: 0,
      inWishlist: false,
      tag: `Urutan #${idx + 1}`,
      description: wp.address || 'Destinasi dalam rencana perjalanan.',
      visitsMonth: 'Dalam rencana',
      popularityTag: wp.address || 'Jawa Barat',
      image: wp.image || '/tugu-kujang.jpg',
      visitorsCount: 0,
      lat: wp.lat,
      lng: wp.lng,
    };
  });
}
