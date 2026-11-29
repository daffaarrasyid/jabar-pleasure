import { ApiWishlist } from '@/lib/api';
import { getCategoryMeta } from '@/lib/categoryMeta';
import type { DestinationOption } from '@/components/itinerary/DestinationSelectionScreen';

export const WISHLIST_ITINERARY_SEED_KEY = 'jabarpleasure_wishlist_itinerary_seed';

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
