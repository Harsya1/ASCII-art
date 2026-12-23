import type * as THREE from 'three';

export interface AsciiConfig {
  cellWidth: number;
  cellHeight: number;
  ramp: string;
  edgeChars: string;
  edgeThreshold: number;
  enableEdges: boolean;
  ditherStrength: number;
  bgTint: [number, number, number];
}

export interface BloomConfig {
  preStrength: number;
  preRadius: number;
  preThreshold: number;
}

export interface BurstLightState {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
}

export interface FireworkPalette {
  name: string;
  colors: string[];
}

export interface SceneModule {
  readonly group: THREE.Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}
