/**
 * GeoJSON Polygon for Province of West Java (Provinsi Jawa Barat)
 * Used in INTRO_JABAR state to frame the region from top-down camera.
 */
export const WEST_JAVA_BOUNDARY_GEOJSON: GeoJSON.Feature<GeoJSON.Polygon> = {
  type: 'Feature',
  properties: {
    name: 'Provinsi Jawa Barat',
    id: 'ID-JB',
    center: [107.6098, -6.9175],
  },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        // North-west coast (Bekasi / Karawang / Subang / Indramayu / Cirebon)
        [106.97, -6.00],
        [107.06, -5.93],
        [107.25, -5.99],
        [107.42, -6.02],
        [107.62, -6.18],
        [107.82, -6.22],
        [108.08, -6.26],
        [108.33, -6.22],
        [108.45, -6.34],
        [108.55, -6.54],
        [108.60, -6.71],
        [108.76, -6.78],
        [108.84, -6.82],
        // East border with Central Java (Cirebon / Kuningan / Ciamis / Banjar / Pangandaran)
        [108.81, -6.96],
        [108.76, -7.12],
        [108.69, -7.26],
        [108.76, -7.42],
        [108.79, -7.56],
        [108.77, -7.68],
        // South coast (Pangandaran / Tasikmalaya / Garut / Cianjur / Sukabumi)
        [108.62, -7.72],
        [108.46, -7.80],
        [108.28, -7.78],
        [108.05, -7.77],
        [107.80, -7.69],
        [107.55, -7.58],
        [107.30, -7.48],
        [107.02, -7.44],
        [106.78, -7.39],
        [106.56, -7.34],
        [106.42, -7.38],
        [106.37, -7.23],
        [106.45, -7.06],
        [106.54, -6.98],
        [106.42, -6.92],
        // West border with Banten & DKI Jakarta (Sukabumi / Bogor / Depok / Bekasi)
        [106.40, -6.76],
        [106.45, -6.58],
        [106.47, -6.42],
        [106.58, -6.34],
        [106.72, -6.36],
        [106.82, -6.35],
        [106.92, -6.33],
        [106.96, -6.22],
        [106.97, -6.10],
        [106.97, -6.00],
      ],
    ],
  },
};

export const WEST_JAVA_BBOX: [number, number, number, number] = [
  106.35, // Min Longitude (West)
  -7.85,  // Min Latitude (South)
  108.88, // Max Longitude (East)
  -5.90,  // Max Latitude (North)
];
