import type * as THREE from 'three';

export type AsciiCharsetMode = 'detailed' | 'blocks' | 'braille' | 'classic';
export type AsciiColorMode = 'true' | 'duotone' | 'mono';

export interface AsciiConfig {
  charset: AsciiCharsetMode;
  colorMode: AsciiColorMode;
  /** Cell height in CSS pixels (smaller = higher detail). Default: 7 */
  density: number;
  /** 0..1 contour edge sensitivity for | - / \ _ */
  edges: number;
  /** 0..1 ordered Bayer 4x4 dithering strength */
  dither: number;
  /** Tonal contrast around mid-grey */
  contrast: number;
  /** Exposure factor before gamma encoding */
  exposure: number;
  /** 0..1 scene color bleed into cell background in true-color mode */
  backdrop: number;
  /** Invert tonal polarity (dark ink on light ground) */
  invert: boolean;
  ink: string;
  shadow: string;
  background: string;
}

export interface BurstLightState {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
}

export interface FireworkPalette {
  name: string;
  colors: readonly string[];
}

export interface SceneModule {
  readonly group: THREE.Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}
