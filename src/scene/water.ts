import * as THREE from 'three';
import type { SceneModule } from '../types/config';

/**
 * Foreground night river/bay surface with 1/4-res planar reflection
 * and animated ripple distortion (Milestone 2).
 */
export function createNightWater(): SceneModule {
  const group = new THREE.Group();
  group.name = 'NightWater';

  return {
    group,
    update(_dt: number, _elapsed: number) {
      // Milestone 2: update ripple shader time & reflection pass
    },
    dispose() {
      group.clear();
    },
  };
}
