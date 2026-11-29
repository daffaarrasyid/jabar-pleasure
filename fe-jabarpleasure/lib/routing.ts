/**
 * Road Network Routing & Waypoint Optimization Engine for JabarPleasure WebGIS
 * Utilizes OpenStreetMap OSRM Driving & Trip Services.
 * All OSRM requests strictly enforce [longitude, latitude] coordinate order.
 */

export interface RoadRouteResult {
  coordinates: [number, number][]; // Array of [lat, lng] points following the road network
  distanceKm: number; // Total road distance in kilometers
  durationMinutes: number; // Estimated driving duration in minutes
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  geojson: any; // Raw GeoJSON LineString geometry
}

export interface RouteSegmentResult {
  coordinates: [number, number][]; // [lat, lng][]
  distanceKm: number;
  durationMinutes: number;
}

export interface OptimizedRoadRouteResult {
  orderedIndices: number[]; // Indices into input stops array in optimal visit order
  coordinates: [number, number][]; // Combined [lat, lng][]
  segments: RouteSegmentResult[];
  distanceKm: number;
  durationMinutes: number;
  geojson: {
    type: 'LineString';
    coordinates: [number, number][];
  } | null;
  optimizedBy: 'osrm-trip' | 'nearest-neighbor' | 'direct';
}

/**
 * Validate and normalize a [lat, lng] pair.
 * Guards against NaN/Infinity and accidentally swapped Indonesia coordinates
 * (where latitude ~ -8..-5 and longitude ~ 105..109).
 */
export function normalizeLatLngPair(point: [number, number]): [number, number] | null {
  if (!Array.isArray(point) || point.length < 2) return null;
  let lat = Number(point[0]);
  let lng = Number(point[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  // Detect swapped [lng, lat] for Indonesia region (lat in 95..141, lng in -11..6)
  if (lat > 90 && lat <= 180 && lng >= -90 && lng <= 90) {
    const tmp = lat;
    lat = lng;
    lng = tmp;
  }

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

/**
 * Convert validated [lat, lng] pairs into OSRM "longitude,latitude;..." string.
 */
export function formatOsrmCoordinates(waypoints: [number, number][]): string {
  return waypoints
    .map((pt) => normalizeLatLngPair(pt))
    .filter((pt): pt is [number, number] => pt !== null)
    .map(([lat, lng]) => `${lng},${lat}`)
    .join(';');
}

export function haversineDistanceKm(
  [lat1, lon1]: [number, number],
  [lat2, lon2]: [number, number]
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Optimize stop visit order starting from fixed origin using Nearest-Neighbor + 2-opt refinement.
 * Returns array of indices into `stops`.
 */
export function optimizeWaypointsNearestNeighbor(
  origin: [number, number],
  stops: [number, number][]
): number[] {
  if (stops.length <= 1) {
    return stops.map((_, idx) => idx);
  }

  const remaining = new Set<number>(stops.map((_, idx) => idx));
  const order: number[] = [];
  let current = origin;

  // Step 1: Greedy Nearest-Neighbor from fixed origin
  while (remaining.size > 0) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (const idx of remaining) {
      const d = haversineDistanceKm(current, stops[idx]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    }
    if (bestIdx === -1) break;
    order.push(bestIdx);
    remaining.delete(bestIdx);
    current = stops[bestIdx];
  }

  // Step 2: 2-opt open-path refinement (keeping origin fixed before order[0])
  if (order.length >= 3) {
    const totalPathCost = (seq: number[]): number => {
      let sum = haversineDistanceKm(origin, stops[seq[0]]);
      for (let i = 0; i < seq.length - 1; i++) {
        sum += haversineDistanceKm(stops[seq[i]], stops[seq[i + 1]]);
      }
      return sum;
    };

    let improved = true;
    let guard = 0;
    while (improved && guard < 25) {
      improved = false;
      guard++;
      let bestCost = totalPathCost(order);
      for (let i = 0; i < order.length - 1; i++) {
        for (let k = i + 1; k < order.length; k++) {
          const candidate = [
            ...order.slice(0, i),
            ...order.slice(i, k + 1).reverse(),
            ...order.slice(k + 1),
          ];
          const candidateCost = totalPathCost(candidate);
          if (candidateCost + 1e-6 < bestCost) {
            order.splice(0, order.length, ...candidate);
            bestCost = candidateCost;
            improved = true;
          }
        }
      }
    }
  }

  return order;
}

function buildFallbackRoute(waypoints: [number, number][]): RoadRouteResult {
  let approxDistance = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    approxDistance += haversineDistanceKm(waypoints[i], waypoints[i + 1]);
  }

  return {
    coordinates: waypoints,
    distanceKm: Math.round(approxDistance * 10) / 10,
    durationMinutes: Math.round((approxDistance / 35) * 60),
    geojson: {
      type: 'LineString',
      coordinates: waypoints.map(([lat, lng]) => [lng, lat]),
    },
  };
}

/**
 * Fetch a driving route following actual roads between two or more waypoints in exact order.
 * @param waypoints Array of [latitude, longitude] points
 */
export async function fetchRoadRoute(
  waypoints: [number, number][]
): Promise<RoadRouteResult> {
  const validWaypoints = (waypoints || [])
    .map((pt) => normalizeLatLngPair(pt))
    .filter((pt): pt is [number, number] => pt !== null);

  if (validWaypoints.length < 2) {
    return {
      coordinates: validWaypoints,
      distanceKm: 0,
      durationMinutes: 0,
      geojson: null,
    };
  }

  try {
    // OSRM strictly expects "longitude,latitude" separated by semicolons
    const coordinatesString = formatOsrmCoordinates(validWaypoints);
    const url = `https://router.project-osrm.org/route/v1/driving/${coordinatesString}?overview=full&geometries=geojson`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`OSRM routing failed with status: ${response.status}`);
    }

    const data = await response.json();
    if (!data.routes || data.routes.length === 0) {
      throw new Error('No route found in OSRM response');
    }

    const route = data.routes[0];
    const geometry = route.geometry; // GeoJSON LineString with [lng, lat] coordinates

    const leafletCoordinates: [number, number][] = geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng]
    );

    return {
      coordinates: leafletCoordinates,
      distanceKm: Math.round((route.distance / 1000) * 10) / 10,
      durationMinutes: Math.round(route.duration / 60),
      geojson: geometry,
    };
  } catch (error) {
    console.warn(
      'OSRM road routing unavailable or timed out, falling back to direct waypoints:',
      error
    );
    return buildFallbackRoute(validWaypoints);
  }
}

/**
 * Compute an optimal non-zig-zag road route starting from `origin` and visiting all `stops`.
 * Uses OSRM Trip API (/trip/v1/driving/...?source=first&roundtrip=false) first,
 * falling back to Nearest-Neighbor + 2-opt ordering + OSRM Route API.
 */
export async function fetchOptimizedRoadRoute(
  origin: [number, number],
  stops: [number, number][]
): Promise<OptimizedRoadRouteResult> {
  const validOrigin = normalizeLatLngPair(origin);
  const validStops = (stops || []).map((s) => normalizeLatLngPair(s));

  if (!validOrigin || validStops.length === 0 || validStops.some((s) => s === null)) {
    const fallbackStops = validStops.filter((s): s is [number, number] => s !== null);
    const pts = validOrigin ? [validOrigin, ...fallbackStops] : fallbackStops;
    const direct = buildFallbackRoute(pts);
    return {
      orderedIndices: fallbackStops.map((_, idx) => idx),
      coordinates: direct.coordinates,
      segments:
        pts.length >= 2
          ? pts.slice(0, -1).map((start, idx) => ({
              coordinates: [start, pts[idx + 1]],
              distanceKm: Math.round(haversineDistanceKm(start, pts[idx + 1]) * 10) / 10,
              durationMinutes: Math.round((haversineDistanceKm(start, pts[idx + 1]) / 35) * 60),
            }))
          : [],
      distanceKm: direct.distanceKm,
      durationMinutes: direct.durationMinutes,
      geojson: direct.geojson,
      optimizedBy: 'direct',
    };
  }

  const cleanStops = validStops as [number, number][];

  // For a single stop, direct OSRM route is already optimal
  if (cleanStops.length === 1) {
    const res = await fetchRoadRoute([validOrigin, cleanStops[0]]);
    return {
      orderedIndices: [0],
      coordinates: res.coordinates,
      segments: [
        {
          coordinates: res.coordinates,
          distanceKm: res.distanceKm,
          durationMinutes: res.durationMinutes,
        },
      ],
      distanceKm: res.distanceKm,
      durationMinutes: res.durationMinutes,
      geojson: res.geojson,
      optimizedBy: 'osrm-trip',
    };
  }

  // 1. Try OSRM Trip Optimization API (/trip/v1/driving/) with [lng, lat] order
  try {
    const allInputPoints: [number, number][] = [validOrigin, ...cleanStops];
    const coordinatesString = formatOsrmCoordinates(allInputPoints);
    const url = `https://router.project-osrm.org/trip/v1/driving/${coordinatesString}?source=first&roundtrip=false&steps=true&overview=full&geometries=geojson`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`OSRM trip failed with status: ${response.status}`);
    }

    const data = await response.json();
    if (
      data.code === 'Ok' &&
      Array.isArray(data.trips) &&
      data.trips.length > 0 &&
      Array.isArray(data.waypoints) &&
      data.waypoints.length === allInputPoints.length
    ) {
      const trip = data.trips[0];

      // Determine optimal stop ordering from OSRM waypoint_index (excluding origin index 0)
      const indexedStops = cleanStops.map((_, stopIdx) => ({
        stopIdx,
        tripOrder: Number(data.waypoints[stopIdx + 1]?.waypoint_index ?? stopIdx + 1),
      }));
      indexedStops.sort((a, b) => a.tripOrder - b.tripOrder);
      const orderedIndices = indexedStops.map((s) => s.stopIdx);

      // Build per-leg segments from trip legs if available
      const segments: RouteSegmentResult[] = [];
      if (Array.isArray(trip.legs) && trip.legs.length > 0) {
        for (const leg of trip.legs) {
          const legCoords: [number, number][] = [];
          if (Array.isArray(leg.steps)) {
            for (const step of leg.steps) {
              if (Array.isArray(step.geometry?.coordinates)) {
                for (const [lng, lat] of step.geometry.coordinates) {
                  legCoords.push([lat, lng]);
                }
              }
            }
          }
          segments.push({
            coordinates: legCoords,
            distanceKm: Math.round(((leg.distance || 0) / 1000) * 10) / 10,
            durationMinutes: Math.round((leg.duration || 0) / 60),
          });
        }
      }

      const fullCoords: [number, number][] = (trip.geometry?.coordinates || []).map(
        ([lng, lat]: [number, number]) => [lat, lng]
      );

      // Ensure every segment has valid coordinates; fallback to fullCoords if steps empty
      const hasValidSegments =
        segments.length === cleanStops.length &&
        segments.every((seg) => seg.coordinates.length >= 2);

      return {
        orderedIndices,
        coordinates: fullCoords,
        segments: hasValidSegments
          ? segments
          : [
              {
                coordinates: fullCoords,
                distanceKm: Math.round(((trip.distance || 0) / 1000) * 10) / 10,
                durationMinutes: Math.round((trip.duration || 0) / 60),
              },
            ],
        distanceKm: Math.round(((trip.distance || 0) / 1000) * 10) / 10,
        durationMinutes: Math.round((trip.duration || 0) / 60),
        geojson: trip.geometry || null,
        optimizedBy: 'osrm-trip',
      };
    }
  } catch (err) {
    console.warn('OSRM trip optimization unavailable, falling back to nearest-neighbor:', err);
  }

  // 2. Fallback: Nearest-Neighbor + 2-opt ordering + OSRM Route per segment
  const orderedIndices = optimizeWaypointsNearestNeighbor(validOrigin, cleanStops);
  const orderedPoints: [number, number][] = [
    validOrigin,
    ...orderedIndices.map((idx) => cleanStops[idx]),
  ];

  const segmentResults = await Promise.all(
    orderedPoints.slice(0, -1).map((start, idx) =>
      fetchRoadRoute([start, orderedPoints[idx + 1]])
    )
  );

  const combinedCoords: [number, number][] = [];
  const segments: RouteSegmentResult[] = segmentResults.map((seg) => {
    seg.coordinates.forEach((pt, i) => {
      if (i === 0 && combinedCoords.length > 0) return;
      combinedCoords.push(pt);
    });
    return {
      coordinates: seg.coordinates,
      distanceKm: seg.distanceKm,
      durationMinutes: seg.durationMinutes,
    };
  });

  const totalDistanceKm =
    Math.round(segmentResults.reduce((acc, s) => acc + s.distanceKm, 0) * 10) / 10;
  const totalDurationMinutes = segmentResults.reduce((acc, s) => acc + s.durationMinutes, 0);

  return {
    orderedIndices,
    coordinates: combinedCoords,
    segments,
    distanceKm: totalDistanceKm,
    durationMinutes: totalDurationMinutes,
    geojson: {
      type: 'LineString',
      coordinates: combinedCoords.map(([lat, lng]) => [lng, lat]),
    },
    optimizedBy: 'nearest-neighbor',
  };
}
