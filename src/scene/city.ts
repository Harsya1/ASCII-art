import * as THREE from 'three';
import type { BurstLightState, SceneModule } from '../types/config';

export interface NightCityModule extends SceneModule {
  syncBurstLights(bursts: readonly BurstLightState[]): void;
}

/**
 * Procedural night cityscape with InstancedMesh / merged buildings
 * and procedural emissive window shaders (Milestone 2).
 */
export function createNightCity(): NightCityModule {
  const group = new THREE.Group();
  group.name = 'NightCity';

  return {
    group,
    syncBurstLights(_bursts) {
      // Milestone 3: forward active firework burst positions/colors to building shader
    },
    update(_dt: number, _elapsed: number) {
      // Milestone 2: animate living windows, beacons, and traffic lights
    },
    dispose() {
      group.clear();
    },
  };
}
