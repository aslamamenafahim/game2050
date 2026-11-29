import { CameraPresetId, LightingMode, StreetSpawnId } from '../types/city';

export interface CameraPresetConfig {
  id: CameraPresetId;
  label: string;
  shortcut: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface StreetSpawnConfig {
  id: StreetSpawnId;
  label: string;
  shortcut: string;
  x: number;
  z: number;
  yawDeg: number; // 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
}

export interface LightingPresetConfig {
  id: LightingMode;
  label: string;
  skyColor: string;
  fogDensity: number;
  keyColor: string;
  keyIntensity: number;
  keyElevationDeg: number;
  fillColor: string;
  fillIntensity: number;
  rimColor: string;
  rimIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  groundColor: string;
  exposure: number;
  envIntensity: number;
}

// 1 raw unit ≈ 22 meters -> 1-story house eaves ~3.1m, curbs ~0.22m, city ~372m x 369m
export const CITY_SCALE = 22.0;
export const HUMAN_EYE_HEIGHT = 1.68;

export const STREET_SPAWNS: StreetSpawnConfig[] = [
  {
    id: 'central',
    label: 'Central Ave',
    shortcut: '1',
    x: -9,
    z: -33,
    yawDeg: 90,
  },
  {
    id: 'midtown',
    label: 'Midtown',
    shortcut: '2',
    x: -9,
    z: 31,
    yawDeg: 195,
  },
  {
    id: 'west',
    label: 'West Lane',
    shortcut: '3',
    x: -117,
    z: -33,
    yawDeg: 85,
  },
  {
    id: 'east',
    label: 'East Blvd',
    shortcut: '4',
    x: 55,
    z: 31,
    yawDeg: 270,
  },
  {
    id: 'north',
    label: 'North Row',
    shortcut: '5',
    x: -9,
    z: -145,
    yawDeg: 180,
  },
];

export const CAMERA_PRESETS: CameraPresetConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortcut: '1',
    position: [190, 120, 190],
    target: [0, 3.0, 0],
  },
  {
    id: 'street',
    label: 'Low Flyover',
    shortcut: '2',
    position: [48, 15, 76],
    target: [-24, 4.0, 14],
  },
  {
    id: 'topdown',
    label: 'Site Plan',
    shortcut: '3',
    position: [0.05, 310, 0.05],
    target: [0, 0, 0],
  },
  {
    id: 'downtown',
    label: 'Midtown',
    shortcut: '4',
    position: [14, 46, 180],
    target: [-32, 5.0, 96],
  },
  {
    id: 'suburbs',
    label: 'Suburbs',
    shortcut: '5',
    position: [-160, 52, -120],
    target: [-56, 3.0, -40],
  },
];

export const LIGHTING_PRESETS: Record<LightingMode, LightingPresetConfig> = {
  daylight: {
    id: 'daylight',
    label: 'Daylight',
    skyColor: '#d9e5f0',
    fogDensity: 0.0014,
    keyColor: '#fff5e4',
    keyIntensity: 2.35,
    keyElevationDeg: 48,
    fillColor: '#b7d1f2',
    fillIntensity: 0.55,
    rimColor: '#dceaff',
    rimIntensity: 0.4,
    hemiSky: '#bfe0ff',
    hemiGround: '#6f7b58',
    hemiIntensity: 0.9,
    groundColor: '#768757',
    exposure: 1.05,
    envIntensity: 0.42,
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    skyColor: '#e7c1a1',
    fogDensity: 0.0017,
    keyColor: '#ffad60',
    keyIntensity: 2.65,
    keyElevationDeg: 18,
    fillColor: '#8ba4d6',
    fillIntensity: 0.5,
    rimColor: '#ffd49e',
    rimIntensity: 0.65,
    hemiSky: '#ffd3a8',
    hemiGround: '#5b564a',
    hemiIntensity: 0.78,
    groundColor: '#6d754b',
    exposure: 1.08,
    envIntensity: 0.4,
  },
  twilight: {
    id: 'twilight',
    label: 'Twilight',
    skyColor: '#131b2b',
    fogDensity: 0.0021,
    keyColor: '#a4c4ff',
    keyIntensity: 1.2,
    keyElevationDeg: 34,
    fillColor: '#526ca0',
    fillIntensity: 0.48,
    rimColor: '#ffbf78',
    rimIntensity: 0.55,
    hemiSky: '#4e699e',
    hemiGround: '#1d2430',
    hemiIntensity: 0.68,
    groundColor: '#2b342e',
    exposure: 1.15,
    envIntensity: 0.3,
  },
};
