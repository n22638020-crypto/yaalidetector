export interface LatLon {
  lat: number;
  lon: number;
}

export interface EarthSurfaceNode {
  lat: number;
  lon: number;
  isLand: boolean;
  isHub: boolean;
  phase: number;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  x3d: number;
  y3d: number;
  z3d: number;
  frontFactor: number; // 0 (far back) -> 1 (dead front)
}

const DEG2RAD = Math.PI / 180;

// Simplified continent polygons in [lon, lat] degrees for lightweight deterministic dot-matrix Earth
const CONTINENT_POLYGONS: Array<Array<[number, number]>> = [
  // North & Central America
  [
    [-168, 66],
    [-140, 70],
    [-95, 72],
    [-75, 62],
    [-55, 52],
    [-68, 44],
    [-81, 26],
    [-88, 21],
    [-84, 10],
    [-94, 15],
    [-106, 20],
    [-117, 32],
    [-125, 48],
    [-148, 60],
  ],
  // Greenland
  [
    [-56, 76],
    [-22, 81],
    [-18, 70],
    [-44, 60],
    [-54, 68],
  ],
  // South America
  [
    [-78, 10],
    [-62, 10],
    [-36, -6],
    [-40, -22],
    [-54, -34],
    [-68, -54],
    [-74, -46],
    [-71, -18],
    [-81, -4],
  ],
  // Europe
  [
    [-10, 36],
    [-9, 44],
    [-4, 48],
    [4, 54],
    [10, 62],
    [24, 70],
    [44, 68],
    [56, 56],
    [42, 44],
    [28, 41],
    [14, 38],
    [4, 43],
  ],
  // Africa
  [
    [-17, 15],
    [-6, 35],
    [12, 36],
    [32, 31],
    [44, 12],
    [51, 11],
    [41, -4],
    [36, -24],
    [20, -35],
    [14, -22],
    [9, 4],
    [-8, 5],
  ],
  // Asia
  [
    [40, 42],
    [58, 56],
    [74, 72],
    [118, 74],
    [168, 66],
    [160, 56],
    [140, 52],
    [130, 36],
    [122, 30],
    [108, 12],
    [100, 3],
    [96, 16],
    [80, 8],
    [68, 23],
    [56, 25],
    [44, 14],
    [34, 31],
  ],
  // Australia
  [
    [114, -22],
    [130, -12],
    [144, -12],
    [153, -27],
    [147, -38],
    [134, -34],
    [116, -34],
  ],
];

function pointInPolygon(lon: number, lat: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isLandCoordinate(latDeg: number, lonDeg: number): boolean {
  for (let i = 0; i < CONTINENT_POLYGONS.length; i++) {
    if (pointInPolygon(lonDeg, latDeg, CONTINENT_POLYGONS[i])) {
      return true;
    }
  }
  return false;
}

// Key global hubs for glowing network arcs across the rotating globe
export const GLOBAL_VERIFICATION_HUBS: LatLon[] = [
  { lat: 40.7, lon: -74.0 }, // New York
  { lat: 51.5, lon: -0.1 }, // London
  { lat: 35.7, lon: 139.7 }, // Tokyo
  { lat: -23.5, lon: -46.6 }, // Sao Paulo
  { lat: 1.3, lon: 103.8 }, // Singapore
  { lat: 25.2, lon: 55.3 }, // Dubai
  { lat: -33.9, lon: 151.2 }, // Sydney
  { lat: 6.5, lon: 3.4 }, // Lagos
];

export const NETWORK_ARCS: Array<[number, number]> = [
  [0, 1], // NY -> London
  [1, 5], // London -> Dubai
  [5, 4], // Dubai -> Singapore
  [4, 2], // Singapore -> Tokyo
  [0, 3], // NY -> Sao Paulo
  [3, 7], // Sao Paulo -> Lagos
  [7, 1], // Lagos -> London
  [4, 6], // Singapore -> Sydney
];

/**
 * Generates evenly distributed Fibonacci-sphere nodes tagged by continent vs ocean.
 */
export function generateEarthNodes(sampleCount = 860): EarthSurfaceNode[] {
  const nodes: EarthSurfaceNode[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < sampleCount; i++) {
    const y = 1 - (i / (sampleCount - 1)) * 2; // 1 to -1
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;

    const lat = Math.asin(Math.max(-1, Math.min(1, y))) / DEG2RAD;
    const lon = Math.atan2(z, x) / DEG2RAD;
    const isLand = isLandCoordinate(lat, lon);

    // Keep all land dots and a sparse ocean lattice (~18%) so oceans remain airy & translucent
    if (isLand || i % 5 === 0) {
      nodes.push({
        lat,
        lon,
        isLand,
        isHub: isLand && i % 11 === 0,
        phase: (i * 0.618) % (Math.PI * 2),
      });
    }
  }

  return nodes;
}

/**
 * Projects a spherical (lat, lon) point onto 2D canvas space with axial tilt & longitude rotation.
 */
export function projectSpherePoint(
  latDeg: number,
  lonDeg: number,
  rotLonRad: number,
  tiltXRad: number,
  radius: number,
  cx: number,
  cy: number,
  altitudeScale = 1
): ProjectedPoint {
  const lat = latDeg * DEG2RAD;
  const lon = lonDeg * DEG2RAD + rotLonRad;

  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const cosLon = Math.cos(lon);
  const sinLon = Math.sin(lon);

  const r = radius * altitudeScale;
  const x0 = r * cosLat * sinLon;
  const y0 = -r * sinLat;
  const z0 = r * cosLat * cosLon;

  // Apply axial tilt around X axis so northern hemisphere tilts gently forward
  const cosTilt = Math.cos(tiltXRad);
  const sinTilt = Math.sin(tiltXRad);
  const y1 = y0 * cosTilt - z0 * sinTilt;
  const z1 = y0 * sinTilt + z0 * cosTilt;

  const frontFactor = Math.max(0, Math.min(1, (z1 / r + 1) * 0.5));

  return {
    sx: cx + x0,
    sy: cy + y1,
    x3d: x0,
    y3d: y1,
    z3d: z1,
    frontFactor,
  };
}
