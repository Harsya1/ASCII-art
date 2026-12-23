import * as THREE from 'three';
import { SCENE_FAR } from '../config/presets';
import type { BurstLightState, SceneModule } from '../types/config';
import { MAX_BURSTS } from './sky';

export interface NightCityModule extends SceneModule {
  syncBurstLights(bursts: readonly BurstLightState[]): void;
}

// Deterministic hash matching GLSL h21 for procedural city block layout
function h21(x: number, y: number): number {
  let qx = (x * 0.1031) % 1;
  let qy = (y * 0.1031) % 1;
  let qz = (x * 0.1031) % 1;
  if (qx < 0) qx += 1;
  if (qy < 0) qy += 1;
  if (qz < 0) qz += 1;
  const d = qx * (qy + 33.33) + qy * (qz + 33.33) + qz * (qx + 33.33);
  qx += d;
  qy += d;
  qz += d;
  const prod = (qx + qy) * qz;
  return prod - Math.floor(prod);
}

function buildingHeight(ix: number, iz: number): number {
  const h = h21(ix, iz);
  const c = Math.exp(-(ix * ix + iz * iz) * 0.03);
  const tallBonus = h21(ix + 3, iz + 3) > 0.6 ? 1 : 0;
  return 0.32 + Math.pow(h, 3) * 3.55 * (0.4 + c) + c * 2.55 * tallBonus;
}

const BUILDING_VERTEX_SHADER = /* glsl */ `
attribute vec2 aCellId;
attribute float aTotalHeight;
attribute float aIsSpire;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vCellId;
out float vTotalHeight;
out float vIsSpire;

void main() {
  vCellId = aCellId;
  vTotalHeight = aTotalHeight;
  vIsSpire = aIsSpire;

  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BUILDING_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uFar;
uniform vec3 uBurstPos[${MAX_BURSTS}];
uniform vec3 uBurstColor[${MAX_BURSTS}];
uniform float uBurstIntensity[${MAX_BURSTS}];

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vCellId;
in float vTotalHeight;
in float vIsSpire;

out vec4 fragColor;

float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec3 skyHorizon(vec3 rd) {
  return mix(
    vec3(0.34, 0.15, 0.14),
    vec3(0.028, 0.03, 0.082),
    pow(smoothstep(-0.05, 0.52, rd.y), 0.6)
  );
}

void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 toCam = vWorldPos - cameraPosition;
  float dist = length(toCam);
  vec3 rd = toCam / max(dist, 0.0001);

  // Key moonlight, ambient fill, specular glass, Fresnel rim, and street-canyon AO
  vec3 lightDir = normalize(vec3(-0.4, 0.5, -0.6));
  float diff = max(dot(n, lightDir), 0.0);

  // Downtown canyon AO darkens lower street-level walls inside the dense center
  float downtownDensity = exp(-dot(vCellId, vCellId) * 0.028);
  float canyonAO = mix(1.0 - 0.65 * downtownDensity, 1.0, smoothstep(0.0, 2.2, vWorldPos.y));
  float shadowApprox = smoothstep(-0.1, 0.45, dot(n, lightDir)) * mix(0.45, 1.0, canyonAO);

  float fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
  vec3 halfVec = normalize(lightDir - rd);
  float spec = pow(max(dot(n, halfVec), 0.0), 40.0) * 0.6;

  // Procedural window grid (disabled on roofs & spires)
  vec3 emit = vec3(0.0);
  float win = 0.0;
  if (n.y < 0.5 && vIsSpire < 0.5) {
    vec2 f = abs(n.x) > 0.5 ? vec2(vWorldPos.z, vWorldPos.y) : vec2(vWorldPos.x, vWorldPos.y);
    vec2 wc = vec2(f.x * 12.0, f.y * 9.0);
    vec2 wi = floor(wc);
    vec2 wf = fract(wc);
    win = step(0.18, wf.x) * step(wf.x, 0.82) * step(0.2, wf.y) * step(wf.y, 0.8);

    float on = step(0.55, h21(wi + vCellId * 31.0 + floor(n.xz * 3.0)));
    float flick = step(0.995, h21(wi + floor(uTime * 0.5)));
    vec3 wcol = mix(
      vec3(1.0, 0.72, 0.38),
      vec3(0.7, 0.85, 1.0),
      step(0.75, h21(wi * 3.0 + vCellId))
    );
    emit += wcol * win * max(on - flick, 0.0) * 1.3;
  }

  // Blinking red rooftop aviation beacons on tallest towers
  float beacon =
    step(0.84, h21(vCellId + 9.0)) *
    smoothstep(0.07, 0.0, abs(vWorldPos.y - vTotalHeight + 0.02)) *
    (0.5 + 0.5 * sin(uTime * 3.0 + vCellId.x));
  emit += vec3(1.0, 0.2, 0.3) * beacon * 2.1;

  vec3 baseAlbedo = vec3(0.06, 0.065, 0.085) * (1.0 - win * 0.5);
  vec3 KEY = vec3(0.25, 0.28, 0.4);
  vec3 AMB = vec3(0.05, 0.05, 0.09);
  vec3 RIM = vec3(0.06, 0.06, 0.12);

  vec3 col =
    baseAlbedo * (KEY * diff * shadowApprox + AMB * canyonAO * (0.65 + 0.35 * n.y)) +
    spec * shadowApprox * KEY +
    RIM * fresnel * canyonAO * (0.4 + 0.6 * baseAlbedo) +
    emit;

  // Subtle colorful accent bounce from overhead fireworks onto facing rooftops & upper towers
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    float bInt = uBurstIntensity[i];
    if (bInt > 0.001) {
      vec3 toBurst = uBurstPos[i] - vWorldPos;
      float bDist = length(toBurst);
      vec3 bDir = toBurst / max(bDist, 0.001);
      float ndl = max(dot(n, bDir), 0.0) * 0.85 + 0.15;
      float atten = 1.0 / (1.0 + bDist * bDist * 0.11);
      col += uBurstColor[i] * bInt * ndl * atten * (0.14 + 0.22 * step(0.5, n.y));
    }
  }

  // Distance fog matching horizon sky
  vec3 bg = skyHorizon(rd);
  col = mix(col, bg, 1.0 - exp(-0.0012 * dist * dist));

  // Pack normalized depth into alpha for organic depth-luminance Sobel
  float depthAlpha = clamp(1.0 - dist / uFar, 0.0, 1.0);
  fragColor = vec4(col, depthAlpha);
}
`;

const STREET_VERTEX_SHADER = /* glsl */ `
out vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const STREET_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uFar;
uniform vec3 uBurstPos[${MAX_BURSTS}];
uniform vec3 uBurstColor[${MAX_BURSTS}];
uniform float uBurstIntensity[${MAX_BURSTS}];

in vec3 vWorldPos;
out vec4 fragColor;

float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec3 skyHorizon(vec3 rd) {
  return mix(
    vec3(0.34, 0.15, 0.14),
    vec3(0.028, 0.03, 0.082),
    pow(smoothstep(-0.05, 0.52, rd.y), 0.6)
  );
}

void main() {
  vec3 toCam = vWorldPos - cameraPosition;
  float dist = length(toCam);
  vec3 rd = toCam / max(dist, 0.0001);

  vec2 g = abs(fract(vWorldPos.xz / 1.2 + 0.5) - 0.5);
  float road = smoothstep(0.36, 0.4, max(g.x, g.y));
  float inCity = smoothstep(12.2, 10.6, length(vWorldPos.xz));

  // Crawling headlights & taillights along X and Z avenues
  float carX = step(0.972, h21(floor(vWorldPos.xz * 3.0 + vec2(uTime * 1.6, 0.0))));
  float carZ = step(0.976, h21(floor(vWorldPos.xz * 3.0 + vec2(0.0, -uTime * 1.4))));

  vec3 emit =
    vec3(0.9, 0.5, 0.2) * road * inCity * 0.13 +
    vec3(1.0, 0.32, 0.22) * carX * road * inCity * 0.55 +
    vec3(1.0, 0.85, 0.55) * carZ * road * inCity * 0.45;

  vec3 col = vec3(0.015, 0.016, 0.025) + emit;

  // Subtle firework reflection bounce on avenues
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    float bInt = uBurstIntensity[i];
    if (bInt > 0.001) {
      vec3 toBurst = uBurstPos[i] - vWorldPos;
      float bDist = length(toBurst);
      float atten = 1.0 / (1.0 + bDist * bDist * 0.1);
      col += uBurstColor[i] * bInt * atten * 0.09;
    }
  }

  vec3 bg = skyHorizon(rd);
  col = mix(col, bg, 1.0 - exp(-0.0012 * dist * dist));

  float depthAlpha = clamp(1.0 - dist / uFar, 0.0, 1.0);
  fragColor = vec4(col, depthAlpha);
}
`;

interface BoxInstance {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  idX: number;
  idZ: number;
  totalH: number;
  isSpire: number;
}

export function createNightCity(): NightCityModule {
  const group = new THREE.Group();
  group.name = 'DowntownNightCity';

  const burstPositions = Array.from({ length: MAX_BURSTS }, () => new THREE.Vector3(0, 6, 0));
  const burstColors = Array.from({ length: MAX_BURSTS }, () => new THREE.Color(0x000000));
  const burstIntensities = new Float32Array(MAX_BURSTS);

  const instances: BoxInstance[] = [];
  const pitch = 1.2;

  // 19x19 circular downtown cluster (length(id) < 9.5) matching andrui spatial richness
  for (let ix = -9; ix <= 9; ix++) {
    for (let iz = -9; iz <= 9; iz++) {
      if (Math.hypot(ix, iz) >= 9.5) continue;

      const cx = ix * pitch;
      const cz = iz * pitch;
      const h = buildingHeight(ix, iz);
      const halfW = 0.3 + 0.14 * h21(ix + 7, iz + 7);
      const fullW = halfW * 2;
      const hasCrown = h21(ix + 1, iz + 1) > 0.5;
      const hasSpire = h21(ix + 5, iz + 5) > 0.8;
      const spireH = hasSpire ? 0.52 + 0.35 * h21(ix + 11, iz + 11) : 0;
      const totalH = h + (hasCrown ? 0.26 : 0) + spireH;

      // Primary tower volume
      instances.push({
        x: cx,
        y: 0,
        z: cz,
        w: fullW,
        h,
        d: fullW,
        idX: ix,
        idZ: iz,
        totalH,
        isSpire: 0,
      });

      // Stepped rooftop penthouse/crown on 50% of towers
      if (hasCrown) {
        instances.push({
          x: cx,
          y: h,
          z: cz,
          w: fullW * 0.6,
          h: 0.26,
          d: fullW * 0.6,
          idX: ix,
          idZ: iz,
          totalH,
          isSpire: 0,
        });
      }

      // Slender needle spire on 20% of towers
      if (hasSpire) {
        instances.push({
          x: cx,
          y: h + (hasCrown ? 0.26 : 0),
          z: cz,
          w: 0.045,
          h: spireH,
          d: 0.045,
          idX: ix,
          idZ: iz,
          totalH,
          isSpire: 1,
        });
      }
    }
  }

  const baseBox = new THREE.BoxGeometry(1, 1, 1);
  baseBox.translate(0, 0.5, 0);

  const count = instances.length;
  const cellIds = new Float32Array(count * 2);
  const totalHeights = new Float32Array(count);
  const isSpires = new Float32Array(count);

  const buildingMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uFar: { value: SCENE_FAR },
      uBurstPos: { value: burstPositions },
      uBurstColor: { value: burstColors },
      uBurstIntensity: { value: burstIntensities },
    },
    vertexShader: BUILDING_VERTEX_SHADER,
    fragmentShader: BUILDING_FRAGMENT_SHADER,
  });

  const cityMesh = new THREE.InstancedMesh(baseBox, buildingMat, count);
  cityMesh.name = 'DowntownTowers';

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const b = instances[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    cityMesh.setMatrixAt(i, dummy.matrix);

    cellIds[i * 2] = b.idX;
    cellIds[i * 2 + 1] = b.idZ;
    totalHeights[i] = b.totalH;
    isSpires[i] = b.isSpire;
  }

  baseBox.setAttribute('aCellId', new THREE.InstancedBufferAttribute(cellIds, 2));
  baseBox.setAttribute('aTotalHeight', new THREE.InstancedBufferAttribute(totalHeights, 1));
  baseBox.setAttribute('aIsSpire', new THREE.InstancedBufferAttribute(isSpires, 1));
  cityMesh.instanceMatrix.needsUpdate = true;
  group.add(cityMesh);

  // Ground street grid & outer bay plane at y = 0
  const streetGeo = new THREE.PlaneGeometry(52, 52);
  streetGeo.rotateX(-Math.PI / 2);
  const streetMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uFar: { value: SCENE_FAR },
      uBurstPos: { value: burstPositions },
      uBurstColor: { value: burstColors },
      uBurstIntensity: { value: burstIntensities },
    },
    vertexShader: STREET_VERTEX_SHADER,
    fragmentShader: STREET_FRAGMENT_SHADER,
  });

  const streetMesh = new THREE.Mesh(streetGeo, streetMat);
  streetMesh.name = 'DowntownStreetGrid';
  group.add(streetMesh);

  return {
    group,
    syncBurstLights(bursts) {
      for (let i = 0; i < MAX_BURSTS; i++) {
        const b = bursts[i];
        if (b && b.intensity > 0.001) {
          burstPositions[i].copy(b.position);
          burstColors[i].copy(b.color);
          burstIntensities[i] = b.intensity;
        } else {
          burstIntensities[i] = 0;
        }
      }
    },
    update(_dt: number, elapsed: number) {
      buildingMat.uniforms.uTime.value = elapsed;
      streetMat.uniforms.uTime.value = elapsed;
    },
    dispose() {
      baseBox.dispose();
      buildingMat.dispose();
      streetGeo.dispose();
      streetMat.dispose();
      group.clear();
    },
  };
}
