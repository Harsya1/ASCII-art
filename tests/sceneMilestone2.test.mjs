import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atlasSrc = readFileSync(resolve(root, 'src/ascii/glyphAtlas.ts'), 'utf8');
const shaderSrc = readFileSync(resolve(root, 'src/ascii/asciiShader.ts'), 'utf8');
const skySrc = readFileSync(resolve(root, 'src/scene/sky.ts'), 'utf8');
const citySrc = readFileSync(resolve(root, 'src/scene/city.ts'), 'utf8');
const waterSrc = readFileSync(resolve(root, 'src/scene/water.ts'), 'utf8');
const mainSrc = readFileSync(resolve(root, 'src/main.ts'), 'utf8');

test('planar mirror reflection ray through water surface matches overhead building top', () => {
  const cam = { x: 0, y: 11, z: 46 };
  const mirrorCam = { x: cam.x, y: -cam.y, z: cam.z };
  const buildingTop = { x: 20, y: 20, z: -20 };
  const virtualTop = { x: buildingTop.x, y: -buildingTop.y, z: buildingTop.z };

  // Intersection of ray cam -> virtualTop with horizontal water plane y = 0
  const t = cam.y / (cam.y - virtualTop.y);
  const waterHit = {
    x: cam.x + t * (virtualTop.x - cam.x),
    y: 0,
    z: cam.z + t * (virtualTop.z - cam.z),
  };

  // Vector from mirrorCam -> waterHit must be collinear with mirrorCam -> buildingTop
  const dHit = {
    x: waterHit.x - mirrorCam.x,
    y: waterHit.y - mirrorCam.y,
    z: waterHit.z - mirrorCam.z,
  };
  const dTop = {
    x: buildingTop.x - mirrorCam.x,
    y: buildingTop.y - mirrorCam.y,
    z: buildingTop.z - mirrorCam.z,
  };

  const ratioX = dHit.x / dTop.x;
  const ratioY = dHit.y / dTop.y;
  const ratioZ = dHit.z / dTop.z;

  assert.ok(Math.abs(ratioX - ratioY) < 1e-12);
  assert.ok(Math.abs(ratioY - ratioZ) < 1e-12);
  assert.ok(ratioY > 0 && ratioY < 1);
});

test('Milestone 2 modules honor InstancedMesh, y>=0 grounding, 1/4-res reflection, and disposal contracts', () => {
  // Pixel-detailed atlas & dark-silhouette-only Sobel gating
  assert.match(atlasSrc, /PIXEL_FONT_5X7/);
  assert.match(shaderSrc, /rawB > 0\.035 && rawB < 0\.36/);

  // Sky disposes dome, stars, and moon
  assert.match(skySrc, /domeGeo\.dispose\(\)/);
  assert.match(skySrc, /starGeo\.dispose\(\)/);
  assert.match(skySrc, /moonGeo\.dispose\(\)/);
  assert.match(skySrc, /uBurstPos/);

  // City grounds buildings on y = 0, includes curated landmarks, and disposes tracked GPU resources
  assert.match(citySrc, /baseBox\.translate\(0,\s*0\.5,\s*0\)/);
  assert.match(citySrc, /new THREE\.InstancedMesh\(baseBox,\s*buildingMat/);
  assert.match(citySrc, /ObservationTower/);
  assert.match(citySrc, /BridgeCatenaryCables/);
  assert.match(citySrc, /HarborFerrisWheel/);
  assert.match(citySrc, /uBurstPos/);
  assert.match(citySrc, /for \(const g of disposableGeos\) g\.dispose\(\)/);
  assert.match(citySrc, /for \(const m of disposableMats\) m\.dispose\(\)/);

  // Water uses HalfFloat 1/4-res RT, hides itself during mirror pass, and disposes RT
  assert.match(waterSrc, /type:\s*THREE\.HalfFloatType/);
  assert.match(waterSrc, /waterMesh\.visible\s*=\s*false/);
  assert.match(waterSrc, /reflectionRT\.dispose\(\)/);

  // Main renders reflection before composer and resizes water on window resize
  const reflPos = mainSrc.indexOf('water.renderReflection(renderer, scene, camera)');
  const compPos = mainSrc.indexOf('pipeline.composer.render(dt)');
  assert.ok(reflPos > 0 && compPos > reflPos, 'water reflection must render before EffectComposer');
  assert.match(mainSrc, /water\.resize\(width,\s*height,\s*dpr\)/);
  assert.match(mainSrc, /sky\.syncBurstLights\(fireworks\.activeBursts\)/);
});
