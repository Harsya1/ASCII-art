import * as THREE from 'three';
import type { SceneModule } from '../types/config';

/**
 * Night sky gradient dome, twinkling stars, and moon (Milestone 2).
 */
export function createNightSky(): SceneModule {
  const group = new THREE.Group();
  group.name = 'NightSky';

  return {
    group,
    update(_dt: number, _elapsed: number) {
      // Milestone 2: animate star twinkle & horizon glow
    },
    dispose() {
      group.clear();
    },
  };
}
