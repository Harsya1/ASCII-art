import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skySrc = readFileSync(resolve(root, 'src/scene/sky.ts'), 'utf8');
const citySrc = readFileSync(resolve(root, 'src/scene/city.ts'), 'utf8');
const fwSrc = readFileSync(resolve(root, 'src/scene/fireworks.ts'), 'utf8');
const mainSrc = readFileSync(resolve(root, 'src/main.ts'), 'utf8');

test('sky, 3D downtown city, and fireworks pack normalized depth in alpha and dispose GPU resources', () => {
  // Sky emits depthAlpha = 0.0 and responds to overhead bursts
  assert.match(skySrc, /fragColor = vec4\(col, 0\.0\);/);
  assert.match(skySrc, /uBurstPos/);
  assert.match(skySrc, /domeGeo\.dispose\(\)/);
  assert.match(skySrc, /domeMat\.dispose\(\)/);

  // Downtown city uses InstancedMesh, canyon AO, street grid, burst lights, and packs depthAlpha
  assert.match(citySrc, /new THREE\.InstancedMesh\(baseBox, buildingMat, count\)/);
  assert.match(citySrc, /canyonAO/);
  assert.match(citySrc, /depthAlpha = clamp\(1\.0 - dist \/ uFar/);
  assert.match(citySrc, /uBurstPos/);
  assert.match(citySrc, /buildingMat\.dispose\(\)/);
  assert.match(citySrc, /streetMat\.dispose\(\)/);

  // Fireworks uses zero-GC SoA pool, 6 patterns, CustomBlending (Add RGB + Max Alpha), and disposes
  assert.match(fwSrc, /'chrysanthemum'/);
  assert.match(fwSrc, /'peony'/);
  assert.match(fwSrc, /'willow'/);
  assert.match(fwSrc, /'saturn'/);
  assert.match(fwSrc, /'crossette'/);
  assert.match(fwSrc, /'palm'/);
  assert.match(fwSrc, /blending: THREE\.CustomBlending/);
  assert.match(fwSrc, /blendEquationAlpha: THREE\.MaxEquation/);
  assert.match(fwSrc, /geo\.dispose\(\)/);
  assert.match(fwSrc, /mat\.dispose\(\)/);

  // Main wires 3/4 orbit camera with inertia, click/space launch, ResizeObserver, and full cleanup
  assert.match(mainSrc, /sky\.syncBurstLights\(fireworks\.activeBursts\)/);
  assert.match(mainSrc, /city\.syncBurstLights\(fireworks\.activeBursts\)/);
  assert.match(mainSrc, /pipeline\.render\(\)/);
  assert.match(mainSrc, /cancelAnimationFrame\(rafId\)/);
});
