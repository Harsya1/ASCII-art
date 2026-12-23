import * as THREE from 'three';
import type { BurstLightState, SceneModule } from '../types/config';

export interface FireworksModule extends SceneModule {
  readonly activeBursts: readonly BurstLightState[];
  launchAt(targetWorldPos?: THREE.Vector3): void;
}

/**
 * Zero-GC 3D fireworks particle & trail pool with 6 burst patterns
 * and dynamic city-illuminating burst lights (Milestone 3).
 */
export function createFireworksSystem(): FireworksModule {
  const group = new THREE.Group();
  group.name = 'FireworksSystem';
  const activeBursts: BurstLightState[] = [];

  return {
    group,
    activeBursts,
    launchAt(_targetWorldPos?: THREE.Vector3) {
      // Milestone 3: spawn rocket shell toward targetWorldPos
    },
    update(_dt: number, _elapsed: number) {
      // Milestone 3: advance shell & burst particle physics
    },
    dispose() {
      group.clear();
    },
  };
}
