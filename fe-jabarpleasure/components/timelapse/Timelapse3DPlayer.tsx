'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { lineString, point } from '@turf/helpers';
import { length } from '@turf/length';
import { nearestPointOnLine } from '@turf/nearest-point-on-line';
import { bearing } from '@turf/bearing';
import { along } from '@turf/along';
import { lineSliceAlong } from '@turf/line-slice-along';

const turf = {
  lineString,
  point,
  length,
  nearestPointOnLine,
  bearing,
  along,
  lineSliceAlong,
};
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Play,
  Pause,
  FastForward,
  Compass,
  Download,
  Square,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { TimelapseData, TimelapseStop } from '@/lib/api';
import {
  TimelapseVideoRecorder,
  isTimelapseRecordingSupported,
} from '@/lib/timelapseRecorder';
import { WEST_JAVA_BOUNDARY_GEOJSON } from './westJavaBoundary';
import TimelapseFloatingCard from './TimelapseFloatingCard';
import TimelapseCelebration from './TimelapseCelebration';
import { ThreeCarMarker } from './ThreeCarMarker';
import { GlbCarMarker, CarMarkerInstance } from './GlbCarMarker';

// Switchable: true uses external .glb 3D car model, false falls back to procedural ThreeCarMarker
export const USE_GLB_CAR_MODEL = true;

export type TimelapseStage =
  | 'INTRO_JABAR'
  | 'ZOOM_CITY'
  | 'ZOOM_START'
  | 'CAR_SPAWN'
  | 'DRIVING_SEGMENT'
  | 'DESTINATION_ARRIVED'
  | 'RETURN_TO_CAR'
  | 'FINISH_CELEBRATION';

interface Timelapse3DPlayerProps {
  data: TimelapseData;
  onBack?: () => void;
  autoStartDownload?: boolean;
  className?: string;
}

const MAP_STYLE_URL = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';

// Configure self-hosted MapLibre worker to prevent Next.js Turbopack chunk failure
if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
  try {
    maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');
  } catch {
    // Ignore fallback
  }
}

/**
 * Strictly normalizes degrees to [-180, 180] to match MapLibre's internal getBearing()
 * and prevent 360-degree spin flips across South (180 deg) boundary
 */
function normalizeAngle(deg: number): number {
  return ((deg + 180) % 360 + 360) % 360 - 180;
}

export default function Timelapse3DPlayer({
  data,
  onBack,
  autoStartDownload = false,
  className = '',
}: Timelapse3DPlayerProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const carMarkerRef = useRef<maplibregl.Marker | null>(null);
  const threeCarRef = useRef<CarMarkerInstance | null>(null);
  const stopMarkersRef = useRef<maplibregl.Marker[]>([]);

  // Animation RAF refs
  const animFrameIdRef = useRef<number | null>(null);
  const distanceProgressRef = useRef<number>(0);
  const currentStopIndexRef = useRef<number>(0);
  const stopDistancesRef = useRef<number[]>([]);
  const isPlayingRef = useRef<boolean>(true);
  const speedMultiplierRef = useRef<number>(1);
  const lastTimestampRef = useRef<number | null>(null);
  const currentBearingRef = useRef<number>(0);
  const camBearingRef = useRef<number>(0);
  const camZoomRef = useRef<number>(15.8);
  const routeLineStringRef = useRef<GeoJSON.Feature<GeoJSON.LineString> | null>(null);
  const totalRouteLengthKmRef = useRef<number>(1);
  const carRoadStopCoordRef = useRef<[number, number] | null>(null);

  // Pending arrivals to defer setState safely outside RAF
  const pendingArrivalRef = useRef<{ stopIdx: number } | null>(null);
  const pendingFinishRef = useRef<boolean>(false);

  // React UI States
  const [stage, setStage] = useState<TimelapseStage>('INTRO_JABAR');
  const [currentStopIndex, setCurrentStopIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [activeStop, setActiveStop] = useState<TimelapseStop | null>(null);
  const [pinScreenPos, setPinScreenPos] = useState<{ x: number; y: number } | null>(null);
  const [containerBounds, setContainerBounds] = useState<{ width: number; height: number } | null>(null);
  const [isMapLoaded, setIsMapLoaded] = useState<boolean>(false);

  // Video Recording States & Refs
  const recorderRef = useRef<TimelapseVideoRecorder | null>(null);
  const carCoordRef = useRef<[number, number] | null>(null);
  const visitedStopIndicesRef = useRef<number[]>([]);
  const stageRef = useRef<TimelapseStage>('INTRO_JABAR');
  const activeStopRef = useRef<TimelapseStop | null>(null);
  const autoDownloadTriggeredRef = useRef<boolean>(false);
  const [recordingStatus, setRecordingStatus] = useState<'idle' | 'preparing' | 'recording' | 'saving'>('idle');
  const [recordingProgress, setRecordingProgress] = useState<number>(0);
  const [recordingNotice, setRecordingNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    activeStopRef.current = activeStop;
  }, [activeStop]);

  // Total km for celebration
  const totalDistanceKm = React.useMemo(() => {
    if (!data.route_polyline?.coordinates || data.route_polyline.coordinates.length < 2) return 10;
    try {
      const line = turf.lineString(data.route_polyline.coordinates);
      return Math.max(1, Math.round(turf.length(line, { units: 'kilometers' })));
    } catch {
      return 10;
    }
  }, [data.route_polyline]);

  // Pre-calculate stops distance markers along polyline
  useEffect(() => {
    if (!data.route_polyline?.coordinates || data.route_polyline.coordinates.length < 2) {
      return;
    }

    const line = turf.lineString(data.route_polyline.coordinates);
    routeLineStringRef.current = line;
    const totalLen = turf.length(line, { units: 'kilometers' });
    totalRouteLengthKmRef.current = Math.max(0.1, totalLen);

    const stopsDistances: number[] = [];
    data.stops.forEach((stop, idx) => {
      if (idx === 0) {
        stopsDistances.push(0);
      } else {
        const prevDist = stopsDistances[idx - 1] ?? 0;
        let dist: number;
        try {
          const pt = turf.point(stop.coordinates);
          const snapped = turf.nearestPointOnLine(line, pt, { units: 'kilometers' });
          dist = snapped.properties.location ?? (idx / Math.max(1, data.stops.length - 1)) * totalLen;
        } catch {
          dist = (idx / Math.max(1, data.stops.length - 1)) * totalLen;
        }
        // Guarantee monotonic order along route polyline even on multi-stop loops
        const minAllowed = Math.min(totalLen, prevDist + 0.02);
        stopsDistances.push(Math.min(totalLen, Math.max(minAllowed, dist)));
      }
    });

    stopDistancesRef.current = stopsDistances;
  }, [data]);

  /**
   * 1. Initialize MapLibre GL Map
   */
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE_URL,
      center: [107.6098, -6.9175], // Top-down view of West Java center
      zoom: 7.2,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      maxPitch: 75,
      canvasContextAttributes: {
        preserveDrawingBuffer: true,
      },
    });

    mapRef.current = map;

    map.on('load', () => {
      setIsMapLoaded(true);

      // Add West Java Boundary Layer
      const boundaryData = data.boundary_geojson || WEST_JAVA_BOUNDARY_GEOJSON;
      map.addSource('west-java-boundary', {
        type: 'geojson',
        data: boundaryData as unknown as GeoJSON.GeoJSON,
      });

      map.addLayer({
        id: 'west-java-fill',
        type: 'fill',
        source: 'west-java-boundary',
        paint: {
          'fill-color': '#4941EC',
          'fill-opacity': 0.08,
        },
      });

      map.addLayer({
        id: 'west-java-border',
        type: 'line',
        source: 'west-java-boundary',
        paint: {
          'line-color': '#4941EC',
          'line-width': 2.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.7,
        },
      });

      // Add Base Route Polyline (Muted Gray, 0.35 opacity)
      if (data.route_polyline?.coordinates && data.route_polyline.coordinates.length >= 2) {
        map.addSource('route-base', {
          type: 'geojson',
          data: turf.lineString(data.route_polyline.coordinates) as unknown as GeoJSON.GeoJSON,
        });

        map.addLayer({
          id: 'route-base-layer',
          type: 'line',
          source: 'route-base',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#9CA3AF',
            'line-width': 6,
            'line-opacity': 0.35,
          },
        });
      }

      // Add Traveled Progress Route Polyline (#4941EC Primary Blue)
      map.addSource('route-progress', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [],
        },
      });

      map.addLayer({
        id: 'route-progress-layer',
        type: 'line',
        source: 'route-progress',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#4941EC',
          'line-width': 7,
          'line-opacity': 0.95,
        },
      });

      // Add Destination Pin Markers
      const createdMarkers: maplibregl.Marker[] = [];
      data.stops.forEach((stop, idx) => {
        const el = document.createElement('div');
        el.className = 'timelapse-stop-marker transition-all duration-300';
        el.dataset.stopIndex = String(idx);
        Object.assign(el.style, {
          width: '32px',
          height: '32px',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#FFFFFF',
          fontWeight: 'bold',
          fontSize: '12px',
          boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
          border: '2.5px solid #FFFFFF',
          cursor: 'pointer',
          backgroundColor: stop.is_start_point ? '#10B981' : '#4941EC',
        });

        el.innerHTML = stop.is_start_point ? '🚩' : `${idx}`;

        const markerCoord =
          idx === 0 && data.route_polyline?.coordinates?.[0]
            ? data.route_polyline.coordinates[0]
            : stop.coordinates;

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat(markerCoord)
          .addTo(map);

        createdMarkers.push(marker);
      });
      stopMarkersRef.current = createdMarkers;

      // Instantiate 3D Car Marker (GLB model or procedural Three.js; stays hidden until CAR_SPAWN)
      const carInstance: CarMarkerInstance = USE_GLB_CAR_MODEL
        ? new GlbCarMarker(92, '/models/low_poly_car.glb')
        : new ThreeCarMarker(88);
      threeCarRef.current = carInstance;
      carInstance.setScale(0);

      const carMarker = new maplibregl.Marker({
        element: carInstance.domElement,
        rotationAlignment: 'map',
        pitchAlignment: 'viewport',
      });
      carMarkerRef.current = carMarker;
    });

    return () => {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
      if (threeCarRef.current) {
        threeCarRef.current.dispose();
        threeCarRef.current = null;
      }
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [data]);

  /**
   * Keep floating card anchored on the map pin when map moves or renders
   */
  const updatePinScreenPos = useCallback(() => {
    const map = mapRef.current;
    if (!map || !activeStop) return;
    const anchorCoord = carRoadStopCoordRef.current || activeStop.coordinates;
    const pos = map.project(anchorCoord);
    setPinScreenPos({ x: pos.x, y: pos.y });
    if (mapContainerRef.current) {
      const rect = mapContainerRef.current.getBoundingClientRect();
      setContainerBounds({ width: rect.width, height: rect.height });
    }
  }, [activeStop]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeStop) {
      setPinScreenPos(null);
      return;
    }

    updatePinScreenPos();

    map.on('move', updatePinScreenPos);
    map.on('render', updatePinScreenPos);

    return () => {
      map.off('move', updatePinScreenPos);
      map.off('render', updatePinScreenPos);
    };
  }, [activeStop, updatePinScreenPos]);

  /**
   * 2. Orchestration & State Machine Sequences
   */

  // Phase 1 -> Phase 2: INTRO_JABAR -> ZOOM_CITY after 1.2s
  useEffect(() => {
    if (!isMapLoaded || stage !== 'INTRO_JABAR') return;

    const timer = setTimeout(() => {
      setStage('ZOOM_CITY');
    }, 1200);

    return () => clearTimeout(timer);
  }, [isMapLoaded, stage]);

  // Phase 2: ZOOM_CITY -> flyTo city center
  useEffect(() => {
    const map = mapRef.current;
    if (!map || stage !== 'ZOOM_CITY') return;

    map.flyTo({
      center: data.city_center || [107.6098, -6.9175],
      zoom: 11.5,
      pitch: 35,
      bearing: -15,
      duration: 2000,
      essential: true,
    });

    const onMoveEnd = () => {
      map.off('moveend', onMoveEnd);
      setStage('ZOOM_START');
    };

    map.once('moveend', onMoveEnd);
  }, [stage, data.city_center]);

  // Phase 3: ZOOM_START -> flyTo start point with menukik 3D pitch & initial bearing
  useEffect(() => {
    const map = mapRef.current;
    if (!map || stage !== 'ZOOM_START') return;

    const startCoord =
      data.route_polyline?.coordinates?.[0] || data.stops[0]?.coordinates || [106.7972, -6.5950];
    const secondCoord =
      data.route_polyline?.coordinates?.[1] || [startCoord[0] + 0.001, startCoord[1]];
    const initialBearing = normalizeAngle(
      turf.bearing(turf.point(startCoord), turf.point(secondCoord))
    );

    currentBearingRef.current = initialBearing;

    map.flyTo({
      center: startCoord,
      zoom: 16.5,
      pitch: 65,
      bearing: initialBearing,
      duration: 2000,
      essential: true,
    });

    const onMoveEnd = () => {
      map.off('moveend', onMoveEnd);
      setStage('CAR_SPAWN');
    };

    map.once('moveend', onMoveEnd);
  }, [stage, data.stops, data.route_polyline]);

  // Phase 4: CAR_SPAWN -> Spawn 3D Car emerging from beneath the departure point ground
  useEffect(() => {
    if (stage !== 'CAR_SPAWN') return;

    const map = mapRef.current;
    const startCoord =
      data.route_polyline?.coordinates?.[0] || data.stops[0]?.coordinates || [106.7972, -6.5950];

    // Add 3D Car Marker to map at start position
    carCoordRef.current = startCoord;
    if (map && carMarkerRef.current) {
      carMarkerRef.current
        .setLngLat(startCoord)
        .setRotation(currentBearingRef.current)
        .addTo(map);
    }

    if (threeCarRef.current) {
      threeCarRef.current.update(currentBearingRef.current, 0, false);
      threeCarRef.current.spawnFromBelow(() => {
        setTimeout(() => {
          setStage('DRIVING_SEGMENT');
        }, 350);
      });
    } else {
      const timer = setTimeout(() => {
        setStage('DRIVING_SEGMENT');
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [stage, data.stops, data.route_polyline]);

  /**
   * Safe bridge to process RAF arrivals and finish outside React render cycle
   */
  useEffect(() => {
    if (stage !== 'DRIVING_SEGMENT') return;

    const interval = setInterval(() => {
      if (pendingFinishRef.current) {
        pendingFinishRef.current = false;
        setStage('FINISH_CELEBRATION');
        return;
      }

      if (pendingArrivalRef.current !== null) {
        const { stopIdx } = pendingArrivalRef.current;
        pendingArrivalRef.current = null;

        const stop = data.stops[stopIdx];
        if (!visitedStopIndicesRef.current.includes(stopIdx)) {
          visitedStopIndicesRef.current = [...visitedStopIndicesRef.current, stopIdx];
        }
        setCurrentStopIndex(stopIdx);
        setActiveStop(stop || null);
        setStage('DESTINATION_ARRIVED');

        // Update stop pin marker to Teal checkmark
        const targetMarker = stopMarkersRef.current[stopIdx];
        if (targetMarker) {
          const el = targetMarker.getElement();
          el.style.backgroundColor = '#60CE9F';
          el.innerHTML = '✓';
        }

        // Ease camera to keep the car icon centered horizontally in lower-middle so popup sits centered above it
        const map = mapRef.current;
        if (map && stop) {
          const focusCoord = carRoadStopCoordRef.current || stop.coordinates;
          map.flyTo({
            center: focusCoord,
            zoom: 15.8,
            pitch: 45,
            bearing: camBearingRef.current,
            offset: [0, 85],
            duration: 850,
            essential: true,
          });
        }
      }
    }, 40);

    return () => clearInterval(interval);
  }, [stage, data.stops]);

  /**
   * 3. Phase 5: DRIVING_SEGMENT -> TravelBoast-Style 60fps RequestAnimationFrame Loop
   */
  const startDrivingLoop = useCallback(() => {
    const map = mapRef.current;
    const line = routeLineStringRef.current;
    if (!map || !line) return;

    const totalLengthKm = totalRouteLengthKmRef.current;
    lastTimestampRef.current = null;

    const animateDriving = (now: number) => {
      if (!isPlayingRef.current) {
        lastTimestampRef.current = null;
        animFrameIdRef.current = requestAnimationFrame(animateDriving);
        return;
      }

      if (lastTimestampRef.current === null) {
        lastTimestampRef.current = now;
      }

      const deltaSeconds = Math.min((now - lastTimestampRef.current) / 1000, 0.05);
      lastTimestampRef.current = now;

      // Per-segment adaptive pacing so multi-stop (up to 5 destinations) stays smooth and readable along curves
      const currIdx = currentStopIndexRef.current;
      const nextStopIdx = currIdx + 1;
      const segStartDist = stopDistancesRef.current[currIdx] ?? 0;
      const targetStopDist = stopDistancesRef.current[nextStopIdx] ?? totalLengthKm;
      const segLenKm = Math.max(0.05, targetStopDist - segStartDist);
      const segDurationSec = Math.min(11.5, Math.max(4.5, 4.0 + segLenKm * 0.14));
      const baseSpeedKmPerSec = segLenKm / segDurationSec;

      const currentDist = distanceProgressRef.current;
      const clampedCurrent = Math.min(totalLengthKm - 0.001, Math.max(0, currentDist));

      // Adaptive lookahead scales with speed so turns anticipate road geometry cleanly
      const lookaheadStep = Math.min(0.28, Math.max(0.035, baseSpeedKmPerSec * 0.055));
      let lookaheadBearing = currentBearingRef.current;
      try {
        const curPt = turf.along(line, clampedCurrent, { units: 'kilometers' });
        const aheadPt = turf.along(
          line,
          Math.min(totalLengthKm - 0.0001, clampedCurrent + lookaheadStep),
          { units: 'kilometers' }
        );
        lookaheadBearing = turf.bearing(curPt, aheadPt);
      } catch {
        // Keep current bearing
      }

      const preTurnDiff = ((lookaheadBearing - currentBearingRef.current + 540) % 360) - 180;
      const cornerFactor = Math.max(0.6, 1 - Math.min(0.4, Math.abs(preTurnDiff) / 140));

      const speedKmPerSecond =
        baseSpeedKmPerSec * cornerFactor * speedMultiplierRef.current;

      const nextDistance = distanceProgressRef.current + speedKmPerSecond * deltaSeconds;
      distanceProgressRef.current = nextDistance;

      if (nextDistance >= targetStopDist) {
        distanceProgressRef.current = targetStopDist;
        currentStopIndexRef.current = nextStopIdx;

        // Position car on the road line where it arrives
        const roadPoint = turf.along(line, Math.min(totalLengthKm, targetStopDist), { units: 'kilometers' });
        const roadCoord = roadPoint.geometry.coordinates as [number, number];
        carRoadStopCoordRef.current = roadCoord;

        if (carMarkerRef.current) {
          carMarkerRef.current.setLngLat(roadCoord);
          carMarkerRef.current.setRotation(currentBearingRef.current);
        }

        // Keep car parked and visible on the road
        if (threeCarRef.current) {
          threeCarRef.current.setScale(1);
          threeCarRef.current.update(currentBearingRef.current, 0, false);
        }

        if (nextStopIdx >= data.stops.length) {
          pendingFinishRef.current = true;
        } else {
          pendingArrivalRef.current = { stopIdx: nextStopIdx };
        }
        return; // Stop RAF until user advances
      }

      const clampedDist = Math.min(totalLengthKm - 0.001, nextDistance);

      // Current car position along road polyline
      let currentCoord: [number, number];
      try {
        const pt = turf.along(line, clampedDist, { units: 'kilometers' });
        currentCoord = pt.geometry.coordinates as [number, number];
      } catch {
        animFrameIdRef.current = requestAnimationFrame(animateDriving);
        return;
      }

      // Tangent bearing at updated position with speed-adaptive lookahead
      const lookaheadDist = Math.min(totalLengthKm - 0.0001, clampedDist + lookaheadStep);
      let targetBearing = currentBearingRef.current;
      try {
        const ahead = turf.along(line, lookaheadDist, { units: 'kilometers' });
        targetBearing = turf.bearing(turf.point(currentCoord), ahead);
      } catch {
        // Keep current bearing
      }

      // Smooth adaptive car bearing rotation + gentler camera bearing follow
      const bearingDiff = ((targetBearing - currentBearingRef.current + 540) % 360) - 180;
      const turnRate = Math.min(0.24, 0.12 + Math.abs(bearingDiff) * 0.0012);
      currentBearingRef.current = normalizeAngle(currentBearingRef.current + bearingDiff * turnRate);

      const camBearingDiff = ((currentBearingRef.current - camBearingRef.current + 540) % 360) - 180;
      camBearingRef.current = normalizeAngle(camBearingRef.current + camBearingDiff * 0.12);

      // Adaptive chase zoom so long highway stretches pull out smoothly and stay in sync with road
      const targetZoom =
        speedKmPerSecond > 4.5 ? 14.3 : speedKmPerSecond > 2.2 ? 15.0 : 15.8;
      camZoomRef.current += (targetZoom - camZoomRef.current) * 0.05;

      // Update 3D car position, rotation, corner banking & wheel spin
      carCoordRef.current = currentCoord;
      if (carMarkerRef.current) {
        carMarkerRef.current.setLngLat(currentCoord);
        carMarkerRef.current.setRotation(currentBearingRef.current);
      }
      if (threeCarRef.current) {
        threeCarRef.current.update(currentBearingRef.current, deltaSeconds, true);
      }

      // Update traveled progress route line (#4941EC)
      if (clampedDist > 0.005) {
        try {
          const progressLine = turf.lineSliceAlong(line, 0, clampedDist, {
            units: 'kilometers',
          });
          if (progressLine?.geometry?.coordinates?.length >= 2) {
            const progressSource = map.getSource('route-progress') as maplibregl.GeoJSONSource;
            if (progressSource) {
              progressSource.setData(progressLine);
            }
          }
        } catch {
          // Gracefully skip frame
        }
      }

      // Frame-synchronized chase camera without tween overhead
      map.jumpTo({
        center: currentCoord,
        bearing: camBearingRef.current,
        pitch: 60,
        zoom: camZoomRef.current,
      });

      animFrameIdRef.current = requestAnimationFrame(animateDriving);
    };

    animFrameIdRef.current = requestAnimationFrame(animateDriving);
  }, [data.stops]);

  useEffect(() => {
    if (stage === 'DRIVING_SEGMENT') {
      startDrivingLoop();
    } else {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    }

    return () => {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
    };
  }, [stage, startDrivingLoop]);

  /**
   * 4. Advance from DESTINATION_ARRIVED: pan camera back to car on the road, then resume driving
   */
  const handleAdvanceFromStop = useCallback(() => {
    setActiveStop(null);
    setPinScreenPos(null);

    // If all stops are completed, celebrate!
    if (currentStopIndexRef.current >= data.stops.length - 1) {
      setStage('FINISH_CELEBRATION');
      return;
    }

    // Direct camera back to the car parked on the road, then resume driving
    setStage('RETURN_TO_CAR');

    const map = mapRef.current;
    const carCoord =
      carRoadStopCoordRef.current ||
      data.stops[currentStopIndexRef.current]?.coordinates ||
      [106.7972, -6.5950];

    if (map) {
      map.flyTo({
        center: carCoord,
        zoom: camZoomRef.current || 15.8,
        pitch: 60,
        bearing: camBearingRef.current,
        offset: [0, 0],
        duration: 850,
        essential: true,
      });

      const onBackToCar = () => {
        map.off('moveend', onBackToCar);
        setStage('DRIVING_SEGMENT');
      };
      map.once('moveend', onBackToCar);
    } else {
      setStage('DRIVING_SEGMENT');
    }
  }, [data.stops]);

  /**
   * 5. Replay handler: Cleanly hide car before resetting camera to top-down
   */
  const handleReplay = useCallback(() => {
    distanceProgressRef.current = 0;
    currentStopIndexRef.current = 0;
    visitedStopIndicesRef.current = [];
    carCoordRef.current = null;
    pendingArrivalRef.current = null;
    pendingFinishRef.current = false;
    currentBearingRef.current = 0;
    camBearingRef.current = 0;
    camZoomRef.current = 15.8;
    setCurrentStopIndex(0);
    setActiveStop(null);
    setPinScreenPos(null);
    isPlayingRef.current = true;
    setIsPlaying(true);

    const map = mapRef.current;

    // Reset stop marker icons
    stopMarkersRef.current.forEach((marker, idx) => {
      const el = marker.getElement();
      el.style.backgroundColor = idx === 0 ? '#10B981' : '#4941EC';
      el.innerHTML = idx === 0 ? '🚩' : `${idx}`;
    });

    // Remove car marker from map before flying back to top-down view
    if (carMarkerRef.current) {
      carMarkerRef.current.remove();
    }
    if (threeCarRef.current) {
      threeCarRef.current.setScale(0);
    }

    if (map) {
      // Clear progress line
      const progressSource = map.getSource('route-progress') as maplibregl.GeoJSONSource;
      if (progressSource) {
        progressSource.setData({ type: 'FeatureCollection', features: [] });
      }

      // Fly camera back to top-down West Java view
      map.flyTo({
        center: [107.6098, -6.9175],
        zoom: 7.2,
        pitch: 0,
        bearing: 0,
        duration: 1800,
        essential: true,
      });

      const onResetEnd = () => {
        map.off('moveend', onResetEnd);
        setStage('INTRO_JABAR');
      };
      map.once('moveend', onResetEnd);
    } else {
      setStage('INTRO_JABAR');
    }
  }, []);

  /**
   * Toggle Play/Pause
   */
  const handleTogglePlay = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    isPlayingRef.current = next;
  };

  /**
   * Cycle Speed Multiplier: 1x -> 2x -> 4x -> 1x
   */
  const handleToggleSpeed = () => {
    let nextSpeed = 1;
    if (speedMultiplier === 1) nextSpeed = 2;
    else if (speedMultiplier === 2) nextSpeed = 4;
    else nextSpeed = 1;

    setSpeedMultiplier(nextSpeed);
    speedMultiplierRef.current = nextSpeed;
  };

  /**
   * Video Recording Controls (Offscreen 2D Canvas Compositor + MediaRecorder)
   */
  const handleCancelRecording = useCallback(() => {
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    setRecordingStatus('idle');
    setRecordingProgress(0);
  }, []);

  const handleStartRecording = useCallback(
    async (shouldReplayFromStart = true) => {
      if (recordingStatus !== 'idle') return;
      const map = mapRef.current;
      if (!map || !isMapLoaded) {
        setRecordingNotice({
          type: 'error',
          text: 'Peta 3D masih dimuat. Tunggu sebentar lalu coba lagi.',
        });
        return;
      }

      if (!isTimelapseRecordingSupported()) {
        setRecordingNotice({
          type: 'error',
          text: 'Browser Anda tidak mendukung perekaman video otomatis. Gunakan Chrome, Edge, atau Safari terbaru.',
        });
        return;
      }

      setRecordingNotice(null);
      setRecordingStatus('preparing');
      setRecordingProgress(0);

      try {
        const recorder = new TimelapseVideoRecorder({
          map,
          getCarCanvas: () => threeCarRef.current?.getCanvas() ?? null,
          getFrameState: () => {
            const totalLen = Math.max(0.1, totalRouteLengthKmRef.current);
            const ratio = Math.max(0, Math.min(1, distanceProgressRef.current / totalLen));
            return {
              title: data.title || '3D Timelapse Perjalanan',
              phase: stageRef.current,
              stops: data.stops,
              visitedStopIndices: visitedStopIndicesRef.current,
              activeStopIndex: currentStopIndexRef.current,
              activeArrivalStop: activeStopRef.current,
              carCoord: carCoordRef.current,
              carBearing: currentBearingRef.current,
              progressRatio: stageRef.current === 'FINISH_CELEBRATION' ? 1 : ratio,
            };
          },
          width: 720,
          height: 1280,
          fps: 30,
        });

        recorderRef.current = recorder;
        await recorder.start();
        setRecordingStatus('recording');

        // Ensure playback runs unpaused from the beginning if triggered mid-trip or after finish
        isPlayingRef.current = true;
        setIsPlaying(true);
        if (shouldReplayFromStart && stageRef.current !== 'INTRO_JABAR') {
          handleReplay();
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal memulai perekaman video timelapse.';
        setRecordingNotice({ type: 'error', text: msg });
        setRecordingStatus('idle');
        recorderRef.current = null;
      }
    },
    [recordingStatus, isMapLoaded, data.title, data.stops, handleReplay]
  );

  // Auto-trigger recording when opened with ?autodownload=1
  useEffect(() => {
    if (!autoStartDownload || !isMapLoaded || autoDownloadTriggeredRef.current) return;
    autoDownloadTriggeredRef.current = true;
    const timer = setTimeout(() => {
      void handleStartRecording(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [autoStartDownload, isMapLoaded, handleStartRecording]);

  // Update recording progress percentage while recording
  useEffect(() => {
    if (recordingStatus !== 'recording') return;
    const interval = setInterval(() => {
      const totalLen = Math.max(0.1, totalRouteLengthKmRef.current);
      const pct =
        stageRef.current === 'FINISH_CELEBRATION'
          ? 100
          : Math.min(99, Math.round((distanceProgressRef.current / totalLen) * 100));
      setRecordingProgress(pct);
    }, 250);
    return () => clearInterval(interval);
  }, [recordingStatus]);

  // Automatically finalize & download video once the trip reaches FINISH_CELEBRATION
  useEffect(() => {
    if (stage !== 'FINISH_CELEBRATION' || recordingStatus !== 'recording') return;
    const recorder = recorderRef.current;
    if (!recorder) return;

    const timer = setTimeout(async () => {
      setRecordingStatus('saving');
      setRecordingProgress(100);
      try {
        const result = await recorder.stopAndDownload(data.title || 'timelapse-jabar');
        setRecordingNotice({
          type: 'success',
          text: `Video berhasil diunduh (${result.filename}).`,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan file video timelapse.';
        setRecordingNotice({ type: 'error', text: msg });
      } finally {
        recorderRef.current = null;
        setRecordingStatus('idle');
      }
    }, 1400);

    return () => clearTimeout(timer);
  }, [stage, recordingStatus, data.title]);

  // Clean up any active recorder on unmount
  useEffect(() => {
    return () => {
      if (recorderRef.current) {
        recorderRef.current.cancel();
        recorderRef.current = null;
      }
    };
  }, []);

  // Auto-dismiss recording notification after 5 seconds
  useEffect(() => {
    if (!recordingNotice) return;
    const timer = setTimeout(() => setRecordingNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [recordingNotice]);

  return (
    <div className={`relative w-full h-full min-h-screen bg-[#0B0F19] overflow-hidden ${className}`}>
      {/* 3D MapLibre Canvas Container */}
      <div ref={mapContainerRef} className="absolute inset-0 w-full h-full" />

      {/* Top Floating Glassmorphism HUD Bar */}
      <div className="absolute top-0 left-0 right-0 z-30 p-4 bg-gradient-to-b from-[#0B0F19]/90 via-[#0B0F19]/40 to-transparent flex items-center justify-between select-none">
        {/* Back Button (Min 48x48px Touch Target) */}
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
        </button>

        {/* Center Trip Title & Stage Info */}
        <div className="flex flex-col items-center max-w-[200px] sm:max-w-xs text-center">
          <span className="text-[10px] font-semibold text-[#60CE9F] bg-[#0F172A]/70 backdrop-blur-xs px-2.5 py-0.5 rounded-full border border-[#60CE9F]/30">
            {stage === 'INTRO_JABAR'
              ? 'Peta Jawa Barat'
              : stage === 'ZOOM_CITY'
              ? 'Pusat Kota'
              : stage === 'FINISH_CELEBRATION'
              ? 'Selesai'
              : stage === 'RETURN_TO_CAR'
              ? 'Kembali ke Rute...'
              : `Destinasi ${currentStopIndex > 0 ? currentStopIndex : 1}/${Math.max(1, data.stops.length - 1)}`}
          </span>
          <h1 className="text-white font-bold text-xs sm:text-sm truncate drop-shadow-md mt-0.5">
            {data.title || 'Flyover Perjalanan'}
          </h1>
        </div>

        {/* Right Controls: Download Video + Speed Multiplier Pill (Min 48x48px Touch Targets) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (recordingStatus === 'recording') {
                handleCancelRecording();
              } else if (recordingStatus === 'idle') {
                void handleStartRecording(true);
              }
            }}
            disabled={recordingStatus === 'preparing' || recordingStatus === 'saving'}
            aria-label={recordingStatus === 'recording' ? 'Batalkan Rekaman Video' : 'Unduh Video Timelapse'}
            title={recordingStatus === 'recording' ? 'Batalkan perekaman' : 'Rekam & Unduh Video Timelapse'}
            className={`w-12 h-12 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg transition-all cursor-pointer active:scale-95 ${
              recordingStatus === 'recording'
                ? 'bg-rose-500/90 hover:bg-rose-600 border-rose-300/60 text-white'
                : 'bg-[#4941EC]/90 hover:bg-[#3D35D9] border-white/25 text-white'
            } disabled:opacity-60 disabled:cursor-wait`}
          >
            {recordingStatus === 'preparing' || recordingStatus === 'saving' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : recordingStatus === 'recording' ? (
              <Square className="w-4 h-4 fill-white" />
            ) : (
              <Download className="w-4 h-4 stroke-[2.2]" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleSpeed}
            aria-label="Kecepatan Animasi"
            className="min-w-[48px] h-12 px-3 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 backdrop-blur-md border border-white/20 text-white flex items-center justify-center gap-1 font-mono text-xs font-bold shadow-lg transition-all cursor-pointer"
          >
            <FastForward className="w-3.5 h-3.5 text-[#60CE9F]" />
            <span>{speedMultiplier}x</span>
          </button>
        </div>
      </div>

      {/* Recording Progress Overlay Banner */}
      <AnimatePresence>
        {(recordingStatus === 'preparing' ||
          recordingStatus === 'recording' ||
          recordingStatus === 'saving') && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="absolute top-[74px] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-32px)] max-w-[360px] select-none"
          >
            <div className="bg-[#0F172A]/90 backdrop-blur-md border border-white/20 rounded-2xl px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-white truncate">
                    {recordingStatus === 'preparing'
                      ? 'Menyiapkan foto & perekam...'
                      : recordingStatus === 'saving'
                      ? 'Menyimpan file video...'
                      : `Merekam Video Timelapse (${recordingProgress}%)`}
                  </p>
                  <p className="text-[10px] text-white/65 truncate">
                    Video akan terunduh otomatis saat perjalanan selesai
                  </p>
                </div>
              </div>
              {recordingStatus === 'recording' && (
                <button
                  type="button"
                  onClick={handleCancelRecording}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10px] font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  Batal
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Download Completion / Error Notice Toast */}
      <AnimatePresence>
        {recordingNotice && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-32px)] max-w-[360px] select-none"
          >
            <div
              className={`rounded-2xl px-3.5 py-2.5 shadow-xl backdrop-blur-md border flex items-center gap-2.5 text-xs font-medium ${
                recordingNotice.type === 'success'
                  ? 'bg-emerald-950/90 border-emerald-400/40 text-emerald-100'
                  : 'bg-rose-950/90 border-rose-400/40 text-rose-100'
              }`}
            >
              {recordingNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#60CE9F] shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span className="leading-snug">{recordingNotice.text}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Center Badge for ZOOM_CITY */}
      <AnimatePresence>
        {stage === 'ZOOM_CITY' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8 }}
            className="absolute top-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none"
          >
            <div className="bg-[#4941EC]/90 backdrop-blur-md text-white text-xs font-bold px-4 py-2 rounded-full border border-white/30 shadow-xl flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#60CE9F] animate-spin" />
              <span>Menuju Pusat Kota Destinasi</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Card Anchored Over Map Destination Pin */}
      {activeStop && (
        <TimelapseFloatingCard
          key={`stop-card-${activeStop.id}-${currentStopIndex}`}
          stop={activeStop}
          stopIndex={currentStopIndex}
          totalStops={data.stops.length}
          screenPos={pinScreenPos}
          containerBounds={containerBounds}
          onAdvance={handleAdvanceFromStop}
          autoAdvanceSeconds={recordingStatus === 'recording' ? 2 : 5}
        />
      )}

      {/* Bottom Right Floating Play/Pause Controls */}
      {stage === 'DRIVING_SEGMENT' && (
        <div className="absolute bottom-6 right-4 z-30 flex flex-col items-center gap-2 select-none">
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? 'Jeda Animasi' : 'Lanjutkan Animasi'}
            className="w-12 h-12 rounded-full bg-[#4941EC] hover:bg-[#3D35D9] active:scale-95 text-white flex items-center justify-center shadow-xl shadow-[#4941EC]/40 border border-white/30 transition-all cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-white" />
            ) : (
              <Play className="w-5 h-5 fill-white ml-0.5" />
            )}
          </button>
        </div>
      )}

      {/* Celebration Modal on Final Arrival */}
      {stage === 'FINISH_CELEBRATION' && (
        <TimelapseCelebration
          tripTitle={data.title}
          totalStops={data.stops.length}
          totalDistanceKm={totalDistanceKm}
          onReplay={handleReplay}
          onClose={onBack || (() => setStage('INTRO_JABAR'))}
        />
      )}
    </div>
  );
}
