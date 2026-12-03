import { getAuthToken, removeAuthToken, getAdminSession } from './auth';

/**
 * Standard API Client for JabarPleasure Backend
 */

export interface ApiResponse<T = any> {
  status: 'success' | 'error';
  message?: string;
  data: T;
  pagination?: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
}

export interface ApiDestination {
  id: number;
  name: string;
  slug: string;
  osm_id: string | null;
  osm_type: string | null;
  description: string | null;
  address: string | null;
  postal_code: string | null;
  elevation: number | null;
  price_range: string | null;
  opening_hours: string | null;
  website: string | null;
  phone: string | null;
  wheelchair: string | null;
  wikidata_id: string | null;
  operator_name: string | null;
  cover_image: string | null;
  cover_image_url: string | null;
  latitude: number | null;
  longitude: number | null;
  distance_km?: number | null;
  check_ins_count?: number | null;
  category?: {
    id: number;
    name: string;
    slug: string;
  };
  regency?: {
    id: number;
    name: string;
  };
}

export interface ApiCategory {
  id: number;
  name: string;
  slug: string;
  icon_url: string | null;
}

export interface ApiRegency {
  id: number;
  name: string;
  alt_name?: string | null;
}

/**
 * Clear cached destination lists in sessionStorage so newly approved/edited POIs appear immediately.
 */
export function invalidateDestinationCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith('jp_cached_') || k.startsWith('jp_destinations'))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore
  }
}

function shouldFallbackToPublic(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  // Never mask 422 validation errors or 404 resource-not-found with a blind fallback
  return status === undefined || status === 401 || status === 403 || status >= 500;
}

export async function fetchApi<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const isAdminEndpoint = cleanEndpoint.startsWith('/admin');
  const token = isAdminEndpoint
    ? (getAdminSession()?.token || getAuthToken())
    : (getAuthToken() || getAdminSession()?.token);
  const headers = new Headers(options.headers || {});

  headers.set('Accept', 'application/json');
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = cleanEndpoint.startsWith('/api') ? cleanEndpoint : `/api${cleanEndpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 1;

  let response: Response | null = null;
  let lastNetworkError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        headers,
      });

      const contentType = res.headers.get('content-type') || '';
      const isTransientProxyError =
        method === 'GET' &&
        res.status >= 500 &&
        !contentType.includes('application/json');

      if (isTransientProxyError && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 350));
        continue;
      }

      response = res;
      break;
    } catch (err) {
      lastNetworkError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 350));
        continue;
      }
      throw err;
    }
  }

  if (!response) {
    throw lastNetworkError ?? new Error('Gagal terhubung ke server.');
  }

  const data = await response.json().catch(() => ({
    status: 'error',
    message: 'Gagal memproses respon dari server.',
    data: null,
  }));

  if (!response.ok) {
    if (response.status === 401) {
      removeAuthToken();
      if (
        typeof window !== 'undefined' &&
        !window.location.pathname.startsWith('/auth') &&
        !window.location.pathname.startsWith('/login') &&
        !window.location.pathname.startsWith('/admin')
      ) {
        window.location.href = '/auth';
      }
    }
    throw Object.assign(
      new Error(data.message || `Request failed with status ${response.status}`),
      { status: response.status }
    );
  }

  return data;
}

/**
 * Fetch featured destinations for Home screen ("Tempat Hiburan untuk Anda")
 */
export async function getFeaturedDestinations(params: {
  category?: string;
  regency?: string;
  lat?: number;
  lng?: number;
  limit?: number;
} = {}): Promise<ApiDestination[]> {
  const query = new URLSearchParams();
  if (params.category && params.category !== 'Semua') query.set('category', params.category);
  if (params.regency) query.set('regency', params.regency);
  if (params.lat !== undefined) query.set('lat', params.lat.toString());
  if (params.lng !== undefined) query.set('lng', params.lng.toString());
  if (params.limit !== undefined) query.set('limit', params.limit.toString());

  const res = await fetchApi<ApiDestination[]>(`/destinations/featured?${query.toString()}`);
  return res.data || [];
}

/**
 * Fetch nearby destinations for Home screen ("Rekomendasi Terdekat")
 */
export async function getNearbyDestinations(params: {
  category?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  limit?: number;
} = {}): Promise<ApiDestination[]> {
  const query = new URLSearchParams();
  if (params.category && params.category !== 'Semua') query.set('category', params.category);
  if (params.lat !== undefined) query.set('lat', params.lat.toString());
  if (params.lng !== undefined) query.set('lng', params.lng.toString());
  if (params.radius !== undefined) query.set('radius', params.radius.toString());
  if (params.limit !== undefined) query.set('limit', params.limit.toString());

  const res = await fetchApi<ApiDestination[]>(`/destinations/nearby?${query.toString()}`);
  return res.data || [];
}

/**
 * Fetch paginated list of destinations (Top Destinations View / Explore)
 */
export async function getDestinations(params: {
  page?: number;
  per_page?: number;
  category?: string;
  regency?: string;
  search?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  sort_by?: 'visitors' | 'popular' | 'distance' | 'default';
} = {}): Promise<ApiResponse<ApiDestination[]>> {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set('page', params.page.toString());
  if (params.per_page !== undefined) query.set('per_page', params.per_page.toString());
  if (params.category && params.category !== 'Semua') query.set('category', params.category);
  if (params.regency) query.set('regency', params.regency);
  if (params.search) query.set('search', params.search);
  if (params.lat !== undefined) query.set('lat', params.lat.toString());
  if (params.lng !== undefined) query.set('lng', params.lng.toString());
  if (params.radius !== undefined) query.set('radius', params.radius.toString());
  if (params.sort_by) query.set('sort_by', params.sort_by);

  return await fetchApi<ApiDestination[]>(`/destinations?${query.toString()}`);
}

/**
 * Fetch categories list
 */
export async function getCategories(): Promise<ApiCategory[]> {
  const res = await fetchApi<ApiCategory[]>('/categories');
  return res.data || [];
}

/**
 * Fetch all West Java regencies/cities list
 */
export async function getRegencies(): Promise<ApiRegency[]> {
  const res = await fetchApi<ApiRegency[]>('/regencies');
  return res.data || [];
}

/**
 * Resolve a Google Maps URL (including shortlinks like maps.app.goo.gl) via backend
 */
export async function resolveGoogleMapsUrl(url: string): Promise<{
  latitude: number;
  longitude: number;
  resolved_url: string;
}> {
  const res = await fetchApi<{
    latitude: number;
    longitude: number;
    resolved_url: string;
  }>('/submissions/resolve-gmaps', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return res.data;
}

/**
 * Search destinations by query keyword and optional category
 */
export async function searchDestinations(
  query: string,
  options: {
    category?: string;
    lat?: number;
    lng?: number;
    limit?: number;
    sort_by?: 'visitors' | 'popular' | 'distance';
  } = {}
): Promise<ApiDestination[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (options.category && options.category !== 'Semua') params.set('category', options.category);
  if (options.lat !== undefined) params.set('lat', options.lat.toString());
  if (options.lng !== undefined) params.set('lng', options.lng.toString());
  if (options.limit !== undefined) params.set('limit', options.limit.toString());
  if (options.sort_by) params.set('sort_by', options.sort_by);

  const res = await fetchApi<ApiDestination[]>(`/destinations/search?${params.toString()}`);
  return res.data || [];
}

export interface ApiItineraryItem {
  id: number;
  itinerary_id: number;
  destination_id: number;
  visit_order: number;
  estimated_time_arrival?: string | null;
  destination?: ApiDestination;
}

export interface ApiItinerary {
  id: number;
  user_id: number;
  title: string;
  start_date: string;
  end_date: string;
  departure_lat?: number | null;
  departure_lng?: number | null;
  route_geojson?: any;
  status: string;
  created_at: string;
  updated_at?: string;
  items?: ApiItineraryItem[];
}

export interface CreateItineraryPayload {
  title: string;
  start_date?: string;
  end_date?: string;
  departure_lat?: number;
  departure_lng?: number;
  departure_name?: string;
  route_geojson?: any;
  status?: string;
  destinations: (number | { id: number; estimated_time_arrival?: string })[];
}

/**
 * Fetch list of user's saved itineraries
 */
export async function getItineraries(status?: string): Promise<ApiItinerary[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  try {
    const res = await fetchApi<ApiItinerary[]>(`/itineraries${query}`);
    return res.data || [];
  } catch {
    // Fallback to public route if unauthenticated
    try {
      const res = await fetchApi<ApiItinerary[]>(`/itineraries-public${query}`);
      return res.data || [];
    } catch {
      return [];
    }
  }
}

/**
 * Fetch a single itinerary by ID
 */
export async function getItinerary(id: number): Promise<ApiItinerary | null> {
  const res = await fetchApi<ApiItinerary>(`/itineraries/${id}`);
  return res.data || null;
}

/**
 * Save / Create a new itinerary in database
 */
export async function createItinerary(payload: CreateItineraryPayload): Promise<ApiItinerary> {
  try {
    const res = await fetchApi<ApiItinerary>('/itineraries', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  } catch (err: any) {
    // Try public fallback route if auth failed
    const res = await fetchApi<ApiItinerary>('/itineraries-public', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  }
}

/**
 * Update an existing itinerary in database
 */
export async function updateItinerary(
  id: number | string,
  payload: Partial<CreateItineraryPayload>
): Promise<ApiItinerary | null> {
  try {
    const res = await fetchApi<ApiItinerary>(`/itineraries/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data;
  } catch {
    try {
      const res = await fetchApi<ApiItinerary>(`/itineraries-public/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      return res.data;
    } catch {
      return null;
    }
  }
}

/**
 * Delete an itinerary by ID
 */
export async function deleteItinerary(id: number | string): Promise<boolean> {
  try {
    const res = await fetchApi(`/itineraries/${id}`, {
      method: 'DELETE',
    });
    return res.status === 'success';
  } catch {
    try {
      const res = await fetchApi(`/itineraries-public/${id}`, {
        method: 'DELETE',
      });
      return res.status === 'success';
    } catch {
      return false;
    }
  }
}

/**
 * Mark an itinerary as completed (moves from Rencana to Riwayat)
 */
export async function completeItinerary(id: number | string): Promise<ApiItinerary | null> {
  try {
    const res = await fetchApi<ApiItinerary>(`/itineraries/${id}/complete`, {
      method: 'POST',
    });
    return res.data;
  } catch {
    try {
      const res = await fetchApi<ApiItinerary>(`/itineraries-public/${id}/complete`, {
        method: 'POST',
      });
      return res.data;
    } catch {
      return null;
    }
  }
}

export interface ApiJournalUploadResponse {
  id: number;
  check_in_id: number;
  file_path: string;
  public_url: string;
  media_type: 'photo' | 'video';
  file_size_kb: number;
  caption?: string;
  destination_id?: number | string;
  itinerary_id?: number | string;
  created_at: string;
}

/**
 * Upload compressed media (WebP/WebM) to Supabase Storage via backend
 */
export async function uploadJournalMedia(formData: FormData): Promise<ApiJournalUploadResponse | null> {
  try {
    const res = await fetchApi<ApiJournalUploadResponse>('/journal/upload', {
      method: 'POST',
      body: formData,
    });
    return res.data;
  } catch (err) {
    console.error('Failed to upload journal media:', err);
    return null;
  }
}

/**
 * Get media items attached to an itinerary
 */
export async function getItineraryJournal(itineraryId: number | string): Promise<any[]> {
  try {
    const res = await fetchApi<any[]>(`/itineraries/${itineraryId}/journal`);
    return res.data || [];
  } catch {
    try {
      const res = await fetchApi<any[]>(`/itineraries-public/${itineraryId}/journal`);
      return res.data || [];
    } catch {
      return [];
    }
  }
}

/*
|--------------------------------------------------------------------------
| Wishlist API Endpoints
|--------------------------------------------------------------------------
*/

export interface ApiWishlist {
  id: number;
  user_id: number;
  destination_id: number;
  created_at?: string;
  destination?: ApiDestination;
}

/**
 * Fetch all wishlists of current user
 */
export async function getWishlists(): Promise<ApiWishlist[]> {
  try {
    const res = await fetchApi<ApiWishlist[]>('/wishlists');
    return res.data || [];
  } catch {
    try {
      const res = await fetchApi<ApiWishlist[]>('/wishlists-public');
      return res.data || [];
    } catch {
      return [];
    }
  }
}

/**
 * Toggle add / remove a destination in user's wishlist
 */
export async function toggleWishlist(
  destinationId: number | string
): Promise<{ is_wishlisted: boolean; destination_id: number; message?: string }> {
  const id = typeof destinationId === 'string' ? parseInt(destinationId, 10) : destinationId;
  try {
    const res = await fetchApi<{ is_wishlisted: boolean; destination_id: number; message?: string }>(
      '/wishlists/toggle',
      {
        method: 'POST',
        body: JSON.stringify({ destination_id: id }),
      }
    );
    return res.data;
  } catch {
    const res = await fetchApi<{ is_wishlisted: boolean; destination_id: number; message?: string }>(
      '/wishlists-public/toggle',
      {
        method: 'POST',
        body: JSON.stringify({ destination_id: id }),
      }
    );
    return res.data;
  }
}

/**
 * Remove a destination from wishlist
 */
export async function deleteWishlist(
  destinationId: number | string
): Promise<boolean> {
  const id = typeof destinationId === 'string' ? parseInt(destinationId, 10) : destinationId;
  try {
    const res = await fetchApi(`/wishlists/${id}`, {
      method: 'DELETE',
    });
    return res.status === 'success';
  } catch {
    const res = await fetchApi(`/wishlists-public/${id}`, {
      method: 'DELETE',
    });
    return res.status === 'success';
  }
}

/**
 * App In-App Notification Interfaces & Methods
 */
export interface AppNotification {
  id: number;
  user_id: number;
  type: 'submission_approved' | 'submission_rejected' | 'new_destination' | 'feedback_reply';
  title: string;
  message: string;
  data: {
    submission_id?: number;
    destination_id?: number;
    destination_name?: string;
    slug?: string;
    name?: string;
    status?: string;
    admin_note?: string | null;
    cover_image?: string | null;
    category?: string | null;
    regency?: string | null;
    feedback_id?: number;
    subject?: string;
    admin_reply?: string | null;
    replied_at?: string | null;
  } | null;
  read_at: string | null;
  created_at: string;
}

/**
 * Fetch notifications list for current user
 */
export async function getNotifications(unreadOnly = false): Promise<{
  notifications: AppNotification[];
  unreadCount: number;
}> {
  const qs = unreadOnly ? '?unread_only=1' : '';
  try {
    const res = await fetchApi<AppNotification[]>(`/notifications${qs}`);
    return {
      notifications: res.data || [],
      unreadCount: (res as any).unread_count || 0,
    };
  } catch {
    try {
      const res = await fetchApi<AppNotification[]>(`/notifications-public${qs}`);
      return {
        notifications: res.data || [],
        unreadCount: (res as any).unread_count || 0,
      };
    } catch {
      return {
        notifications: [],
        unreadCount: 0,
      };
    }
  }
}

/**
 * Fetch unread notification count for badge
 */
export async function getUnreadNotificationCount(): Promise<number> {
  try {
    const res = await fetchApi<{ unread_count: number }>('/notifications/unread-count');
    return res.data?.unread_count ?? (res as any).unread_count ?? 0;
  } catch {
    try {
      const res = await fetchApi<{ unread_count: number }>('/notifications-public/unread-count');
      return res.data?.unread_count ?? (res as any).unread_count ?? 0;
    } catch {
      return 0;
    }
  }
}

/**
 * Mark a single notification as read
 */
export async function markNotificationAsRead(id: number | string): Promise<{ unreadCount: number }> {
  try {
    const res = await fetchApi(`/notifications/${id}/read`, {
      method: 'PATCH',
    });
    return { unreadCount: (res as any).unread_count ?? 0 };
  } catch {
    const res = await fetchApi(`/notifications-public/${id}/read`, {
      method: 'PATCH',
    });
    return { unreadCount: (res as any).unread_count ?? 0 };
  }
}

/**
 * Mark all notifications as read
 */
export async function markAllNotificationsAsRead(): Promise<boolean> {
  try {
    const res = await fetchApi('/notifications/read-all', {
      method: 'POST',
    });
    return res.status === 'success';
  } catch {
    const res = await fetchApi('/notifications-public/read-all', {
      method: 'POST',
    });
    return res.status === 'success';
  }
}

/**
 * Submit a POI destination suggestion (User action)
 */
export async function submitPoiDestination(payload: {
  name: string;
  category_name?: string;
  category_id?: number;
  location_method?: 'gps' | 'gmaps';
  gmaps_url?: string;
  latitude?: number;
  longitude?: number;
  description?: string;
  price_range?: string;
  opening_hours?: string;
  evidence_image?: string;
  image?: File | null;
}): Promise<any> {
  const buildBody = (): BodyInit => {
    if (payload.image instanceof File) {
      const formData = new FormData();
      formData.append('name', payload.name);
      if (payload.category_name) formData.append('category_name', payload.category_name);
      if (payload.category_id) formData.append('category_id', String(payload.category_id));
      if (payload.location_method) formData.append('location_method', payload.location_method);
      if (payload.gmaps_url) formData.append('gmaps_url', payload.gmaps_url);
      if (payload.latitude !== undefined) formData.append('latitude', String(payload.latitude));
      if (payload.longitude !== undefined) formData.append('longitude', String(payload.longitude));
      if (payload.description) formData.append('description', payload.description);
      if (payload.price_range) formData.append('price_range', payload.price_range);
      if (payload.opening_hours) formData.append('opening_hours', payload.opening_hours);
      formData.append('image', payload.image);
      return formData;
    }
    return JSON.stringify(payload);
  };

  try {
    const res = await fetchApi('/submissions', {
      method: 'POST',
      body: buildBody(),
    });
    return res.data;
  } catch (err) {
    if (!shouldFallbackToPublic(err)) {
      throw err;
    }
    const res = await fetchApi('/submissions-public', {
      method: 'POST',
      body: buildBody(),
    });
    return res.data;
  }
}

/**
 * Get POI submissions for admin inspection
 */
export async function getAdminSubmissions(status?: string): Promise<any[]> {
  const qs = status ? `?status=${status}` : '';
  try {
    const res = await fetchApi<any[]>(`/admin/submissions${qs}`);
    return res.data || [];
  } catch {
    try {
      const res = await fetchApi<any[]>(`/admin/submissions-public${qs}`);
      return res.data || [];
    } catch {
      return [];
    }
  }
}

/**
 * Get paginated & filtered POI submissions for dedicated admin tab
 */
export async function getAdminSubmissionsPaginated(params: {
  status?: string;
  search?: string;
  page?: number;
  per_page?: number;
}): Promise<{ data: any[]; pagination?: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const query = new URLSearchParams();
  if (params.status && params.status !== 'all') query.set('status', params.status);
  if (params.search) query.set('search', params.search);
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));

  const qs = query.toString() ? `?${query.toString()}` : '';
  try {
    const res = await fetchApi<any[]>(`/admin/submissions${qs}`);
    return { data: res.data || [], pagination: res.pagination };
  } catch {
    try {
      const res = await fetchApi<any[]>(`/admin/submissions-public${qs}`);
      return { data: res.data || [], pagination: res.pagination };
    } catch {
      return { data: [], pagination: undefined };
    }
  }
}

/**
 * Approve submission (Admin action - triggers confirmation & broadcast notifications)
 */
export async function approveSubmission(
  id: number | string,
  optionsOrNote?: string | {
    adminNote?: string;
    latitude?: number;
    longitude?: number;
    price_range?: string;
    opening_hours?: string;
  }
): Promise<any> {
  const payload: Record<string, any> = {};
  if (typeof optionsOrNote === 'string') {
    payload.admin_note = optionsOrNote;
  } else if (optionsOrNote) {
    if (optionsOrNote.adminNote !== undefined) payload.admin_note = optionsOrNote.adminNote;
    if (optionsOrNote.latitude !== undefined) payload.latitude = optionsOrNote.latitude;
    if (optionsOrNote.longitude !== undefined) payload.longitude = optionsOrNote.longitude;
    if (optionsOrNote.price_range !== undefined) payload.price_range = optionsOrNote.price_range;
    if (optionsOrNote.opening_hours !== undefined) payload.opening_hours = optionsOrNote.opening_hours;
  }

  try {
    const res = await fetchApi(`/admin/submissions/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateDestinationCaches();
    return res.data;
  } catch (err) {
    if (!shouldFallbackToPublic(err)) {
      throw err;
    }
    const res = await fetchApi(`/admin/submissions-public/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateDestinationCaches();
    return res.data;
  }
}

/**
 * Reject submission (Admin action - triggers confirmation notification to submitter)
 */
export async function rejectSubmission(id: number | string, adminNote?: string): Promise<any> {
  try {
    const res = await fetchApi(`/admin/submissions/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ admin_note: adminNote }),
    });
    return res.data;
  } catch {
    const res = await fetchApi(`/admin/submissions-public/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ admin_note: adminNote }),
    });
    return res.data;
  }
}

export interface AdminOverviewMetrics {
  kpi: {
    total_poi: {
      value: number;
      display_value: string;
      trend_delta: number;
      trend_label: string;
    };
    pending_submissions: {
      value: number;
      display_value: string;
      trend_label: string;
    };
    total_users: {
      value: number;
      display_value: string;
      trend_delta: number;
      trend_label: string;
    };
    new_feedback: {
      value: number;
      unread_count?: number;
      display_value: string;
      trend_label: string;
    };
  };
  badges?: {
    pending_submissions: number;
    unread_feedback: number;
    total_poi: number;
    total_users: number;
    total_media: number;
  };
  category_trends: Array<{
    id: number;
    name: string;
    slug: string;
    count: number;
    percentage: number;
    color: string;
  }>;
  top_spatial_regions?: Array<{
    rank: number;
    name: string;
    checkIns: number;
    itineraries: number;
    status: 'Sangat Tinggi' | 'Tinggi' | 'Sedang' | 'Berkembang';
    destinations_count?: number;
  }>;
  live_behavioral_logs?: Array<{
    id: number | string;
    username: string;
    actionPrefix: string;
    target: string;
    timeAgo: string;
    type:
      | 'search'
      | 'view_detail'
      | 'category_filter'
      | 'map_click'
      | 'checkin'
      | 'itinerary'
      | 'journal'
      | 'wishlist';
  }>;
}

/**
 * Fetch overview metrics and analytics for admin dashboard
 */
export async function getAdminOverviewMetrics(): Promise<AdminOverviewMetrics | null> {
  try {
    const res = await fetchApi<AdminOverviewMetrics>('/admin/metrics');
    return res.data;
  } catch {
    try {
      const res = await fetchApi<AdminOverviewMetrics>('/admin/metrics-public');
      return res.data;
    } catch {
      return null;
    }
  }
}

export interface AdminBehaviorLogItem {
  id: number;
  user_id: number | null;
  is_guest: boolean;
  user_name: string;
  username: string;
  user_email?: string | null;
  action_type: string;
  action_label: string;
  target: string;
  destination_id?: number | null;
  destination_name?: string | null;
  search_query?: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
  time_ago: string;
}

export interface AdminBehaviorLogsResponse {
  data: AdminBehaviorLogItem[];
  summary: {
    total: number;
    by_action_type: Record<string, number>;
  };
  pagination?: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
}

/**
 * Fetch paginated real behavioral telemetry logs from user_behavior_logs
 */
export async function getAdminBehaviorLogs(params: {
  page?: number;
  per_page?: number;
  action_type?: string;
  search?: string;
} = {}): Promise<AdminBehaviorLogsResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));
  if (params.action_type && params.action_type !== 'all') query.set('action_type', params.action_type);
  if (params.search?.trim()) query.set('search', params.search.trim());
  const qs = query.toString() ? `?${query.toString()}` : '';

  const parseRes = (res: ApiResponse<AdminBehaviorLogItem[]> & { summary?: AdminBehaviorLogsResponse['summary'] }): AdminBehaviorLogsResponse => ({
    data: res.data || [],
    summary: res.summary || { total: 0, by_action_type: {} },
    pagination: res.pagination,
  });

  try {
    const res = await fetchApi<AdminBehaviorLogItem[]>(`/admin/behavior-logs${qs}`);
    return parseRes(res as ApiResponse<AdminBehaviorLogItem[]> & { summary?: AdminBehaviorLogsResponse['summary'] });
  } catch {
    const res = await fetchApi<AdminBehaviorLogItem[]>(`/admin/behavior-logs-public${qs}`);
    return parseRes(res as ApiResponse<AdminBehaviorLogItem[]> & { summary?: AdminBehaviorLogsResponse['summary'] });
  }
}

export interface AdminMapPoiItem {
  id: number;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  category_id: number;
  category_name: string;
  category_slug: string;
  regency_name: string;
  check_ins_count: number;
}

/**
 * Fetch all POI coordinates across West Java for Admin spatial distribution map
 */
export async function getAdminMapDistribution(categoryId?: number | string): Promise<AdminMapPoiItem[]> {
  const qs = categoryId && categoryId !== 'all' ? `?category_id=${categoryId}` : '';
  try {
    const res = await fetchApi<AdminMapPoiItem[]>(`/admin/destinations-map${qs}`);
    return res.data || [];
  } catch {
    const res = await fetchApi<AdminMapPoiItem[]>(`/admin/destinations-map-public${qs}`);
    return res.data || [];
  }
}

/**
 * Download CSV analytical summary report from Admin Overview
 */
export async function downloadAdminAnalyticsReport(): Promise<string> {
  const token = getAdminSession()?.token || getAuthToken();
  const headers: Record<string, string> = { Accept: 'text/csv' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response = await fetch('/api/admin/report-export', { headers, cache: 'no-store' });
  if (!response.ok) {
    response = await fetch('/api/admin/report-export-public', { headers, cache: 'no-store' });
  }
  if (!response.ok) {
    throw new Error(`Gagal mengunduh laporan (${response.status})`);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || `laporan-analitik-jabarpleasure-${new Date().toISOString().slice(0, 10)}.csv`;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return filename;
}

export interface TimelapseMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  caption?: string;
}

export interface TimelapseStop {
  id: string | number;
  name: string;
  category: string;
  coordinates: [number, number]; // [lng, lat]
  is_start_point: boolean;
  media: TimelapseMediaItem[];
}

export interface TimelapseData {
  trip_id: string;
  title: string;
  boundary_geojson: {
    type: 'Feature';
    properties?: Record<string, any>;
    geometry: {
      type: 'Polygon' | 'MultiPolygon';
      coordinates: any;
    };
  };
  city_center: [number, number]; // [lng, lat]
  route_polyline: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  stops: TimelapseStop[];
}

/**
 * Fetch 3D interactive timelapse replay data for an itinerary / trip
 */
export async function getTripTimelapse(tripId: string | number): Promise<TimelapseData | null> {
  const cleanId = String(tripId).replace('trip-', '');
  try {
    const res = await fetchApi<TimelapseData>(`/trips/${cleanId}/timelapse`);
    return res.data;
  } catch {
    try {
      const res = await fetchApi<TimelapseData>(`/itineraries/${cleanId}/timelapse`);
      return res.data;
    } catch (e) {
      console.warn('Failed to fetch trip timelapse from backend:', e);
      return null;
    }
  }
}
/**
 * Get paginated destinations for admin POI tab
 */
export async function getAdminDestinationsPaginated(params: {
  page?: number;
  per_page?: number;
  search?: string;
  category_id?: number | string;
  regency_id?: number | string;
} = {}): Promise<{ data: ApiDestination[]; pagination?: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));
  if (params.search) query.set('search', params.search);
  if (params.category_id && params.category_id !== 'all') query.set('category_id', String(params.category_id));
  if (params.regency_id && params.regency_id !== 'all') query.set('regency_id', String(params.regency_id));

  const qs = query.toString() ? `?${query.toString()}` : '';
  try {
    const res = await fetchApi<ApiDestination[]>(`/admin/destinations${qs}`);
    return { data: res.data || [], pagination: res.pagination };
  } catch {
    try {
      const res = await fetchApi<ApiDestination[]>(`/admin/destinations-public${qs}`);
      return { data: res.data || [], pagination: res.pagination };
    } catch {
      return { data: [], pagination: undefined };
    }
  }
}

export interface AdminDestinationPayload {
  name: string;
  category_id: number;
  regency_id?: number;
  auto_detect_regency?: boolean;
  description?: string;
  address?: string;
  price_range?: string;
  opening_hours?: string;
  latitude: number;
  longitude: number;
  cover_image?: string;
  image?: File | null;
}

function buildAdminDestinationRequest(
  payload: Partial<AdminDestinationPayload>,
  isUpdate = false
): { method: string; body: BodyInit } {
  if (payload.image instanceof File) {
    const formData = new FormData();
    if (isUpdate) formData.append('_method', 'PUT');
    if (payload.name !== undefined) formData.append('name', payload.name);
    if (payload.category_id !== undefined) formData.append('category_id', String(payload.category_id));
    if (payload.regency_id !== undefined) formData.append('regency_id', String(payload.regency_id));
    if (payload.auto_detect_regency !== undefined) {
      formData.append('auto_detect_regency', payload.auto_detect_regency ? '1' : '0');
    }
    if (payload.description !== undefined) formData.append('description', payload.description);
    if (payload.address !== undefined) formData.append('address', payload.address);
    if (payload.price_range !== undefined) formData.append('price_range', payload.price_range);
    if (payload.opening_hours !== undefined) formData.append('opening_hours', payload.opening_hours);
    if (payload.latitude !== undefined) formData.append('latitude', String(payload.latitude));
    if (payload.longitude !== undefined) formData.append('longitude', String(payload.longitude));
    formData.append('image', payload.image);
    return { method: 'POST', body: formData };
  }

  const jsonPayload = { ...payload };
  delete jsonPayload.image;
  return {
    method: isUpdate ? 'PUT' : 'POST',
    body: JSON.stringify(jsonPayload),
  };
}

/**
 * Create a new destination (Admin action)
 */
export async function createAdminDestination(payload: AdminDestinationPayload): Promise<ApiDestination> {
  const req = buildAdminDestinationRequest(payload, false);
  try {
    const res = await fetchApi<ApiDestination>('/admin/destinations', req);
    invalidateDestinationCaches();
    return res.data;
  } catch (err) {
    if (!shouldFallbackToPublic(err)) {
      throw err;
    }
    const retryReq = buildAdminDestinationRequest(payload, false);
    const res = await fetchApi<ApiDestination>('/admin/destinations-public', retryReq);
    invalidateDestinationCaches();
    return res.data;
  }
}

/**
 * Update an existing destination (Admin action)
 */
export async function updateAdminDestination(
  id: number | string,
  payload: Partial<AdminDestinationPayload>
): Promise<ApiDestination> {
  const req = buildAdminDestinationRequest(payload, true);
  try {
    const res = await fetchApi<ApiDestination>(`/admin/destinations/${id}`, req);
    invalidateDestinationCaches();
    return res.data;
  } catch (err) {
    if (!shouldFallbackToPublic(err)) {
      throw err;
    }
    const retryReq = buildAdminDestinationRequest(payload, true);
    const res = await fetchApi<ApiDestination>(`/admin/destinations-public/${id}`, retryReq);
    invalidateDestinationCaches();
    return res.data;
  }
}

/**
 * Delete a destination (Admin action)
 */
export async function deleteAdminDestination(id: number | string): Promise<boolean> {
  try {
    const res = await fetchApi(`/admin/destinations/${id}`, {
      method: 'DELETE',
    });
    invalidateDestinationCaches();
    return res.status === 'success';
  } catch (err) {
    if (!shouldFallbackToPublic(err)) {
      throw err;
    }
    const res = await fetchApi(`/admin/destinations-public/${id}`, {
      method: 'DELETE',
    });
    invalidateDestinationCaches();
    return res.status === 'success';
  }
}

export interface ApiAdminUser {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  city?: string | null;
  avatar_url?: string | null;
  travel_style?: string | null;
  role: 'admin' | 'user';
  is_blocked: boolean;
  created_at: string;
}

export interface ApiAdminMedia {
  id: number;
  check_in_id: number;
  file_path: string;
  media_type: 'photo' | 'video';
  file_size_kb?: number;
  caption?: string | null;
  created_at: string;
  url: string;
  check_in?: {
    user?: { id: number; name: string; email: string };
    destination?: { id: number; name: string; slug: string };
  };
}

/**
 * Get paginated users for admin account management tab
 */
export async function getAdminUsersPaginated(params: {
  page?: number;
  per_page?: number;
  search?: string;
  role?: string;
  status?: string;
} = {}): Promise<{ data: ApiAdminUser[]; pagination?: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));
  if (params.search) query.set('search', params.search);
  if (params.role && params.role !== 'all') query.set('role', params.role);
  if (params.status && params.status !== 'all') query.set('status', params.status);

  const qs = query.toString() ? `?${query.toString()}` : '';
  try {
    const res = await fetchApi<ApiAdminUser[]>(`/admin/users${qs}`);
    return { data: res.data || [], pagination: res.pagination };
  } catch {
    try {
      const res = await fetchApi<ApiAdminUser[]>(`/admin/users-public${qs}`);
      return { data: res.data || [], pagination: res.pagination };
    } catch {
      return { data: [], pagination: undefined };
    }
  }
}

/**
 * Toggle block status for a user (Admin action)
 */
export async function toggleBlockUser(id: number | string): Promise<{ is_blocked: boolean; message: string }> {
  try {
    const res = await fetchApi<{ is_blocked: boolean; message: string }>(`/admin/users/${id}/toggle-block`, {
      method: 'PATCH',
    });
    return { is_blocked: res.data?.is_blocked ?? false, message: res.message || 'Status blokir berhasil diubah.' };
  } catch {
    const res = await fetchApi<{ is_blocked: boolean; message: string }>(`/admin/users-public/${id}/toggle-block`, {
      method: 'PATCH',
    });
    return { is_blocked: res.data?.is_blocked ?? false, message: res.message || 'Status blokir berhasil diubah.' };
  }
}

/**
 * Get paginated user journal media for moderation tab
 */
export async function getAdminMediaPaginated(params: {
  page?: number;
  per_page?: number;
  type?: string;
} = {}): Promise<{ data: ApiAdminMedia[]; pagination?: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));
  if (params.type && params.type !== 'all') query.set('type', params.type);

  const qs = query.toString() ? `?${query.toString()}` : '';
  try {
    const res = await fetchApi<ApiAdminMedia[]>(`/admin/media${qs}`);
    return { data: res.data || [], pagination: res.pagination };
  } catch {
    try {
      const res = await fetchApi<ApiAdminMedia[]>(`/admin/media-public${qs}`);
      return { data: res.data || [], pagination: res.pagination };
    } catch {
      return { data: [], pagination: undefined };
    }
  }
}

/**
 * Delete a media item (Admin moderation action)
 */
export async function deleteAdminMedia(id: number | string): Promise<boolean> {
  try {
    const res = await fetchApi(`/admin/media/${id}`, {
      method: 'DELETE',
    });
    return res.status === 'success';
  } catch {
    const res = await fetchApi(`/admin/media-public/${id}`, {
      method: 'DELETE',
    });
    return res.status === 'success';
  }
}

export interface ApiAdminFeedback {
  id: number;
  user_id?: number;
  user_name: string;
  user_email: string;
  subject: string;
  message: string;
  category: string;
  rating?: number;
  attachment_url?: string | null;
  status: string;
  admin_reply?: string | null;
  admin_name?: string | null;
  replied_at?: string | null;
  created_at: string;
}

/**
 * Get feedback and suggestions for admin feedback tab
 */
export async function getAdminFeedbacksPaginated(params: {
  page?: number;
  per_page?: number;
} = {}): Promise<{ data: ApiAdminFeedback[]; pagination?: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.per_page) query.set('per_page', String(params.per_page));

  const qs = query.toString() ? `?${query.toString()}` : '';
  try {
    const res = await fetchApi<ApiAdminFeedback[]>(`/admin/feedbacks${qs}`);
    return { data: res.data || [], pagination: res.pagination };
  } catch {
    try {
      const res = await fetchApi<ApiAdminFeedback[]>(`/admin/feedbacks-public${qs}`);
      return { data: res.data || [], pagination: res.pagination };
    } catch {
      return { data: [], pagination: undefined };
    }
  }
}

/**
 * Admin replies to user feedback and triggers automated notification to submitter
 */
export async function replyAdminFeedback(
  id: number | string,
  adminReply: string,
  status: string = 'resolved'
): Promise<any> {
  try {
    return await fetchApi(`/admin/feedbacks/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ admin_reply: adminReply, status }),
    });
  } catch {
    return await fetchApi(`/admin/feedbacks-public/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ admin_reply: adminReply, status }),
    });
  }
}

/**
 * Quick update feedback status (unread / in_progress / resolved)
 */
export async function updateAdminFeedbackStatus(
  id: number | string,
  status: string
): Promise<any> {
  try {
    return await fetchApi(`/admin/feedbacks/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  } catch {
    return await fetchApi(`/admin/feedbacks-public/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }
}

/**
 * Hard delete feedback
 */
export async function deleteAdminFeedback(id: number | string): Promise<any> {
  try {
    return await fetchApi(`/admin/feedbacks/${id}`, {
      method: 'DELETE',
    });
  } catch {
    return await fetchApi(`/admin/feedbacks-public/${id}`, {
      method: 'DELETE',
    });
  }
}

/**
 * Submit feedback as authenticated user
 */
export async function submitUserFeedback(payload: {
  category: 'bug' | 'feature' | 'question' | 'other';
  subject: string;
  message: string;
  email?: string;
  name?: string;
  rating?: number;
  attachment?: File;
}): Promise<any> {
  if (payload.attachment) {
    const formData = new FormData();
    formData.append('category', payload.category);
    formData.append('subject', payload.subject);
    formData.append('message', payload.message);
    if (payload.email) formData.append('email', payload.email);
    if (payload.name) formData.append('name', payload.name);
    if (payload.rating) formData.append('rating', String(payload.rating));
    formData.append('attachment', payload.attachment);

    try {
      return await fetchApi('/feedbacks', {
        method: 'POST',
        body: formData,
      });
    } catch {
      return await fetchApi('/feedbacks-public', {
        method: 'POST',
        body: formData,
      });
    }
  }

  try {
    return await fetchApi('/feedbacks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch {
    return await fetchApi('/feedbacks-public', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}

// Aliases for unified admin dashboard integrations
export const getAdminDestinations = getAdminDestinationsPaginated;
export const getAdminUsers = async (params: any = {}) => {
  const res = await getAdminUsersPaginated(params);
  return res.data;
};
export const toggleAdminUserStatus = toggleBlockUser;
export const getAdminMedia = async (params: any = {}) => {
  const res = await getAdminMediaPaginated(params);
  return res.data;
};
export const getAdminFeedback = async (params: any = {}) => {
  const res = await getAdminFeedbacksPaginated(params);
  return res.data;
};

export type BehaviorActionType =
  | 'search'
  | 'view_detail'
  | 'category_filter'
  | 'map_click'
  | (string & {});

export interface UserBehaviorPayload {
  action_type: BehaviorActionType;
  destination_id?: number | string | null;
  search_query?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Send non-blocking user behavioral telemetry to /api/behavior-logs.
 * Never throws or interrupts user flows.
 */
export function logUserBehavior(payload: UserBehaviorPayload): void {
  if (typeof window === 'undefined') return;
  try {
    const token = getAuthToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const numericDestId =
      payload.destination_id !== undefined &&
      payload.destination_id !== null &&
      !Number.isNaN(Number(payload.destination_id))
        ? Number(payload.destination_id)
        : null;

    void fetch('/api/behavior-logs', {
      method: 'POST',
      headers,
      keepalive: true,
      body: JSON.stringify({
        action_type: payload.action_type,
        destination_id: numericDestId,
        search_query: payload.search_query ?? null,
        metadata: payload.metadata ?? {},
      }),
    }).catch(() => {
      // Non-blocking telemetry: silently ignore network failures
    });
  } catch {
    // Non-blocking telemetry: silently ignore unexpected failures
  }
}

export interface GpsPolicyConfig {
  strict_gps_enabled: boolean;
  checkin_radius_meters: number;
}

export const DEFAULT_GPS_POLICY: GpsPolicyConfig = {
  strict_gps_enabled: false,
  checkin_radius_meters: 200,
};

/**
 * Fetch global Strict GPS & check-in geofence policy configured by Admin.
 * Falls back safely to strict_gps_enabled: false so existing behavior stays intact offline.
 */
export async function getGpsPolicy(): Promise<GpsPolicyConfig> {
  try {
    const res = await fetchApi<GpsPolicyConfig>('/settings/gps');
    if (res?.data) {
      return {
        strict_gps_enabled: Boolean(res.data.strict_gps_enabled),
        checkin_radius_meters:
          typeof res.data.checkin_radius_meters === 'number' &&
          Number.isFinite(res.data.checkin_radius_meters)
            ? res.data.checkin_radius_meters
            : 200,
      };
    }
    return DEFAULT_GPS_POLICY;
  } catch {
    return DEFAULT_GPS_POLICY;
  }
}

/**
 * Update Strict GPS policy and check-in radius (Admin only).
 */
export async function updateAdminGpsPolicy(
  payload: GpsPolicyConfig
): Promise<{ status: string; message?: string; data: GpsPolicyConfig }> {
  const body = JSON.stringify({
    strict_gps_enabled: Boolean(payload.strict_gps_enabled),
    checkin_radius_meters: Math.round(payload.checkin_radius_meters),
  });

  try {
    const res = await fetchApi<GpsPolicyConfig>('/admin/settings/gps', {
      method: 'PUT',
      body,
    });
    return {
      status: res.status || 'success',
      message: res.message,
      data: res.data || payload,
    };
  } catch (err) {
    if (!shouldFallbackToPublic(err)) throw err;
    const res = await fetchApi<GpsPolicyConfig>('/admin/settings/gps-public', {
      method: 'PUT',
      body,
    });
    return {
      status: res.status || 'success',
      message: res.message,
      data: res.data || payload,
    };
  }
}

export interface CheckInSubmitPayload {
  destination_id: number | string;
  itinerary_id?: number | string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  is_synced_from_offline?: boolean;
}

export interface CheckInSubmitResult {
  ok: boolean;
  code?: string;
  message: string;
  distance_meters?: number;
  allowed_radius_meters?: number;
  strict_gps_enabled?: boolean;
}

/**
 * Submit a destination check-in to backend with PostGIS geofence validation when Strict GPS is enabled.
 */
export async function submitDestinationCheckIn(
  payload: CheckInSubmitPayload
): Promise<CheckInSubmitResult> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch('/api/check-ins', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const json = await response.json().catch(() => ({}));

  if (!response.ok) {
    return {
      ok: false,
      code: json?.code,
      message: json?.message || 'Gagal melakukan check-in destinasi.',
      distance_meters: json?.data?.distance_meters,
      allowed_radius_meters: json?.data?.allowed_radius_meters,
      strict_gps_enabled: json?.data?.strict_gps_enabled,
    };
  }

  return {
    ok: true,
    message: json?.message || 'Check-in berhasil dicatat.',
    distance_meters: json?.data?.distance_meters,
    allowed_radius_meters: json?.data?.allowed_radius_meters,
    strict_gps_enabled: json?.data?.strict_gps_enabled,
  };
}



