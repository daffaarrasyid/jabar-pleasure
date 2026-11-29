'use client';

import React, { useMemo } from 'react';
import { MapContainer, TileLayer, CircleMarker, Tooltip } from 'react-leaflet';
import '@/lib/leafletSetup';
import 'leaflet/dist/leaflet.css';
import type { AdminMapPoiItem } from '@/lib/api';

const CATEGORY_COLORS: Record<string, string> = {
  'wisata-alam-terbuka': '#4941EC',
  'modern-lifestyle': '#EDAD40',
  'publik-edukasi': '#60CE9F',
  'rekreasi-keluarga': '#3B82F6',
};

interface AdminPoiSpreadMapCanvasProps {
  pois: AdminMapPoiItem[];
  selectedPoi: AdminMapPoiItem | null;
  onSelectPoi: (poi: AdminMapPoiItem) => void;
}

export default function AdminPoiSpreadMapCanvas({
  pois,
  selectedPoi,
  onSelectPoi,
}: AdminPoiSpreadMapCanvasProps) {
  const center = useMemo<[number, number]>(() => [-6.9175, 107.6191], []);

  return (
    <MapContainer
      center={center}
      zoom={9}
      preferCanvas={true}
      scrollWheelZoom={true}
      className="w-full h-full z-0"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {pois.map((poi) => {
        const isSelected = selectedPoi?.id === poi.id;
        const color = CATEGORY_COLORS[poi.category_slug] || '#4941EC';

        return (
          <CircleMarker
            key={poi.id}
            center={[poi.latitude, poi.longitude]}
            radius={isSelected ? 10 : 6}
            pathOptions={{
              color: isSelected ? '#111827' : '#ffffff',
              weight: isSelected ? 2.5 : 1.5,
              fillColor: color,
              fillOpacity: isSelected ? 1 : 0.85,
            }}
            eventHandlers={{
              click: () => onSelectPoi(poi),
            }}
          >
            <Tooltip direction="top" offset={[0, -6]} opacity={0.95}>
              <div className="text-[11px] font-semibold text-gray-900">{poi.name}</div>
              <div className="text-[10px] text-gray-500">
                {poi.category_name} • {poi.regency_name}
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
