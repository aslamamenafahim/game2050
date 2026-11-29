export type NavigationMode = 'walk' | 'aerial';

export type LightingMode = 'daylight' | 'golden' | 'twilight';

export type CameraPresetId = 'overview' | 'street' | 'topdown' | 'downtown' | 'suburbs';

export type StreetSpawnId = 'central' | 'midtown' | 'west' | 'east' | 'north';

export type SurfaceMode = 'textured' | 'clay' | 'wireframe';

export interface CityStats {
  vertices: number;
  triangles: number;
  widthUnits: number;
  depthUnits: number;
  heightUnits: number;
}

export interface FocusPoint {
  x: number;
  y: number;
  z: number;
}

export interface WalkTelemetry {
  x: number;
  z: number;
  headingDeg: number;
  compassLabel: string;
  isMoving: boolean;
  isSprinting: boolean;
  isPointerLocked: boolean;
}
