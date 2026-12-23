import * as THREE from 'three';
import type { BurstLightState, SceneModule } from '../types/config';

const MAX_BURSTS = 4;

export interface NightCityModule extends SceneModule {
  syncBurstLights(bursts: readonly BurstLightState[]): void;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const BUILDING_VERTEX_SHADER = /* glsl */ `
attribute float aSeed;
attribute vec3 aSize;
attribute float aFacadeStyle; // 0=office bands, 1=ribbon glass, 2=vertical fins, 3=apartments, 4=distant silhouette
attribute float aCrownStyle;  // 0=none, 1=roofline trim, 2=roofline + vertical landmark spine
attribute vec3 aCrownColor;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vSize;
varying float vSeed;
varying float vFacadeStyle;
varying float vCrownStyle;
varying vec3 vCrownColor;

void main() {
  vLocalPos = position;
  vSize = aSize;
  vSeed = aSeed;
  vFacadeStyle = aFacadeStyle;
  vCrownStyle = aCrownStyle;
  vCrownColor = aCrownColor;

  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const BUILDING_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uFogColor;
uniform vec3 uWarmWindow;
uniform vec3 uCreamWindow;
uniform vec3 uCyanWindow;
uniform vec3 uSoftRose;
uniform vec3 uBurstPos[${MAX_BURSTS}];
uniform vec3 uBurstColor[${MAX_BURSTS}];
uniform float uBurstIntensity[${MAX_BURSTS}];

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vSize;
varying float vSeed;
varying float vFacadeStyle;
varying float vCrownStyle;
varying vec3 vCrownColor;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec3 n = normalize(vWorldNormal);
  bool isRoof = n.y > 0.5;
  bool isDistant = vFacadeStyle > 3.5;

  // Architectural silhouette body with crisp edge contrast for Sobel outline detection
  float heightGrad = clamp(vLocalPos.y, 0.0, 1.0);
  vec3 facade = mix(uBaseColor * 0.62, uBaseColor * 1.25, heightGrad);

  // Subtle moonlight side modeling from upper-left moon direction
  vec3 moonDir = normalize(vec3(-0.52, 0.58, 0.62));
  float ndl = max(dot(n, moonDir), 0.0);
  facade += uRimColor * (0.09 + ndl * (isDistant ? 0.08 : 0.22));

  vec3 emissive = vec3(0.0);

  if (!isRoof) {
    float horizSpan = abs(n.x) > 0.5 ? vSize.z : vSize.x;
    float uMeters = (abs(n.x) > 0.5 ? (vLocalPos.z + 0.5) : (vLocalPos.x + 0.5)) * horizSpan;
    float vMeters = vLocalPos.y * vSize.y;

    float marginX = step(0.35, uMeters) * step(uMeters, horizSpan - 0.35);
    float marginY = step(0.95, vMeters) * step(vMeters, vSize.y - 0.75);

    if (isDistant) {
      // Far horizon silhouette: very sparse dim amber pinpricks so foreground districts lead
      vec2 dCell = vec2(floor(uMeters / 1.4), floor(vMeters / 2.0));
      vec2 dUv = fract(vec2(uMeters / 1.4, vMeters / 2.0));
      float dPane = step(0.28, dUv.x) * step(dUv.x, 0.72) * step(0.3, dUv.y) * step(dUv.y, 0.7);
      float dh = hash21(dCell + vec2(vSeed * 17.3, 3.1));
      emissive += uWarmWindow * dPane * marginX * marginY * step(0.84, dh) * 0.28;
    } else if (vFacadeStyle < 0.5) {
      // Style 0: Structured corporate office bands (coherent lit floors, not random scatter)
      float colPitch = 1.05;
      float rowPitch = 1.45;
      vec2 cell = vec2(floor(uMeters / colPitch), floor(vMeters / rowPitch));
      vec2 cellUv = fract(vec2(uMeters / colPitch, vMeters / rowPitch));
      float pane = step(0.16, cellUv.x) * step(cellUv.x, 0.84) *
                   step(0.26, cellUv.y) * step(cellUv.y, 0.76);

      float floorLit = step(0.46, hash21(vec2(cell.y, vSeed * 29.1)));
      float suiteGroup = floor(cell.x * 0.35);
      float suiteOn = step(0.32, hash21(vec2(suiteGroup, cell.y * 1.7 + vSeed * 13.0)));
      float colTone = hash21(vec2(cell.y * 0.7, vSeed * 43.3));
      vec3 winCol = colTone > 0.72 ? uCyanWindow : (colTone > 0.42 ? uCreamWindow : uWarmWindow);

      // Subtle architectural band variation
      float dimNoise = 0.72 + 0.38 * hash21(cell + vec2(vSeed * 11.1, 7.7));
      emissive += winCol * pane * marginX * marginY * floorLit * suiteOn * dimNoise * 0.92;
    } else if (vFacadeStyle < 1.5) {
      // Style 1: Modern glass skyscraper with clean horizontal ribbon strips
      float rowPitch = 1.35;
      float floorIdx = floor(vMeters / rowPitch);
      float rowUv = fract(vMeters / rowPitch);
      float mullion = step(0.12, fract(uMeters / 1.55));
      float strip = step(0.32, rowUv) * step(rowUv, 0.68) * mullion;

      float floorHash = hash21(vec2(floorIdx, vSeed * 37.0));
      float litBand = step(0.42, floorHash);
      vec3 stripCol = floorHash > 0.78 ? uCyanWindow : uCreamWindow;
      emissive += stripCol * strip * marginX * marginY * litBand * 0.86;
    } else if (vFacadeStyle < 2.5) {
      // Style 2: Art-deco / vertical fin tower with disciplined vertical piers
      float colPitch = 1.25;
      float rowPitch = 1.5;
      vec2 cell = vec2(floor(uMeters / colPitch), floor(vMeters / rowPitch));
      vec2 cellUv = fract(vec2(uMeters / colPitch, vMeters / rowPitch));
      float slimPane = step(0.28, cellUv.x) * step(cellUv.x, 0.72) *
                       step(0.22, cellUv.y) * step(cellUv.y, 0.78);
      float colHash = hash21(vec2(cell.x, vSeed * 51.2));
      float floorHash = hash21(vec2(cell.y, vSeed * 19.4));
      float isLit = step(0.36, colHash) * step(0.44, floorHash);
      vec3 winCol = colHash > 0.82 ? uCreamWindow : uWarmWindow;
      emissive += winCol * slimPane * marginX * marginY * isLit * 0.88;
    } else {
      // Style 3: Waterfront apartment blocks (grouped warm units + rare slow life toggle)
      float colPitch = 1.15;
      float rowPitch = 1.4;
      vec2 cell = vec2(floor(uMeters / colPitch), floor(vMeters / rowPitch));
      vec2 cellUv = fract(vec2(uMeters / colPitch, vMeters / rowPitch));
      float pane = step(0.2, cellUv.x) * step(cellUv.x, 0.8) *
                   step(0.24, cellUv.y) * step(cellUv.y, 0.76);

      vec2 aptUnit = vec2(floor(cell.x * 0.5), cell.y);
      float h1 = hash21(aptUnit + vec2(vSeed * 23.1, vSeed * 5.9));
      float h2 = hash21(aptUnit * 1.9 + vec2(17.3, vSeed * 41.7));

      // Only ~3% of apartments slowly switch every ~22s (calm focal micro-animation)
      float slowStep = floor(uTime * 0.045 + h1 * 12.0);
      float rareSwitch = step(0.5, fract(h2 + slowStep * 0.37));
      float isLit = step(0.48, h1) * (h2 > 0.965 ? rareSwitch : 1.0);
      vec3 aptCol = h2 < 0.09 ? uSoftRose : (h2 > 0.84 ? uCreamWindow : uWarmWindow);
      emissive += aptCol * pane * marginX * marginY * isLit * 0.9;
    }

    // Warm waterfront promenade storefront band only on front-row buildings
    if (!isDistant && vWorldPos.z > -16.0) {
      float lobby = step(0.16, vMeters) * step(vMeters, 0.78) * marginX;
      if (lobby > 0.5) {
        float shopH = hash21(vec2(floor(uMeters * 0.4), vSeed * 15.3));
        if (shopH > 0.42) {
          vec3 shopCol = shopH > 0.82 ? uCyanWindow : uWarmWindow;
          emissive += shopCol * 0.72;
        }
      }
    }

    // Restrained crown lighting only on selected signature landmarks
    if (vCrownStyle > 0.5 && vSize.y > 4.0) {
      float crownBand = smoothstep(vSize.y - 0.75, vSize.y - 0.38, vMeters) *
                        (1.0 - smoothstep(vSize.y - 0.18, vSize.y, vMeters));
      emissive += vCrownColor * crownBand * 1.25;
    }
    if (vCrownStyle > 1.5 && abs(vLocalPos.x) < 0.055 && n.z > 0.5) {
      emissive += vCrownColor * 0.85 * smoothstep(0.18, 0.94, heightGrad);
    }
  } else if (vCrownStyle > 0.5) {
    float edgeDist = max(abs(vLocalPos.x), abs(vLocalPos.z));
    if (edgeDist > 0.44) {
      emissive += vCrownColor * 0.9;
    }
  }

  // Dynamic illumination from overhead fireworks (wired for Milestone 3)
  vec3 burstBounce = vec3(0.0);
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    float bInt = uBurstIntensity[i];
    if (bInt > 0.001) {
      vec3 toBurst = uBurstPos[i] - vWorldPos;
      float dist = length(toBurst);
      vec3 lightDir = toBurst / max(dist, 0.001);
      float ndlBurst = max(dot(n, lightDir), 0.0) * 0.75 + 0.25;
      float atten = 1.0 / (1.0 + dist * dist * 0.001);
      burstBounce += uBurstColor[i] * bInt * ndlBurst * atten * 2.4;
    }
  }

  vec3 color = facade + emissive + burstBounce;

  // Clean atmospheric depth haze
  float camDist = length(cameraPosition - vWorldPos);
  float fogFactor = 1.0 - exp(-pow(camDist * 0.0068, 2.0));
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 0.68));

  gl_FragColor = vec4(color, 1.0);
}
`;

const POINT_LIGHTS_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
attribute float aSpeed;
attribute float aSpan;
attribute float aMode; // 0 = rhythmic aviation beacon, 1 = calm moving vehicle, 2 = static bridge lamp

uniform float uTime;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vec3 pos = position;
  vColor = aColor;
  vAlpha = 1.0;

  if (aMode < 0.5) {
    // Slow, deliberate red aviation beacon blink on landmark peaks only
    float pulse = pow(0.5 + 0.5 * sin(uTime * aSpeed + aPhase), 5.0);
    vColor *= (0.35 + 1.65 * pulse);
  } else if (aMode < 1.5) {
    // Sparse, calm bidirectional traffic across the suspension bridge
    float halfSpan = aSpan * 0.5;
    float wrapped = mod(pos.x + halfSpan + uTime * aSpeed, aSpan) - halfSpan;
    pos.x = wrapped;
    vAlpha = smoothstep(halfSpan, halfSpan - 6.0, abs(wrapped));
    vColor *= 1.45;
  } else {
    // Steady warm bridge deck streetlamps (no flicker)
    vColor *= 1.25;
  }

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = clamp(aSize * uPixelRatio * (48.0 / max(-mvPos.z, 1.0)), 1.8, 7.5);
}
`;

const POINT_LIGHTS_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float glow = pow(1.0 - d, 1.9);
  gl_FragColor = vec4(vColor * glow, vAlpha);
}
`;

interface BoxSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  seed: number;
  facadeStyle: number;
  crownStyle: number;
  crownColor: THREE.Color;
}

interface PyramidSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

interface SpireSpec {
  x: number;
  baseY: number;
  height: number;
  z: number;
}

export function createNightCity(): NightCityModule {
  const group = new THREE.Group();
  group.name = 'NightCity';

  const rand = createSeededRandom(20260719);

  const burstPositions = Array.from({ length: MAX_BURSTS }, () => new THREE.Vector3(0, 35, -20));
  const burstColors = Array.from({ length: MAX_BURSTS }, () => new THREE.Color(0x000000));
  const burstIntensities = new Float32Array(MAX_BURSTS);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const blackColor = new THREE.Color(0x000000);
  const cyanAccent = new THREE.Color('#4fe3ff');
  const goldAccent = new THREE.Color('#ffd166');
  const roseAccent = new THREE.Color('#ff6b9d');

  const boxes: BoxSpec[] = [];
  const pyramids: PyramidSpec[] = [];
  const spires: SpireSpec[] = [];
  const beacons: Array<{ x: number; y: number; z: number; phase: number }> = [];

  const addTieredTower = (
    x: number,
    z: number,
    baseW: number,
    baseD: number,
    totalH: number,
    facadeStyle: number,
    crownStyle: number,
    crownColor: THREE.Color,
    roofType: 'flat' | 'pyramid' | 'spire' | 'setback-spire',
  ) => {
    const seed = rand() * 100 + boxes.length * 0.53;
    const h1 = totalH * 0.48;
    const h2 = totalH * 0.34;
    const h3 = totalH * 0.18;

    // Podium / lower mass
    boxes.push({
      x,
      y: 0,
      z,
      w: baseW,
      h: h1,
      d: baseD,
      seed,
      facadeStyle,
      crownStyle: 0,
      crownColor: blackColor,
    });
    // Mid shaft (stepped narrower)
    boxes.push({
      x,
      y: h1,
      z,
      w: baseW * 0.78,
      h: h2,
      d: baseD * 0.78,
      seed: seed + 1.3,
      facadeStyle,
      crownStyle: crownStyle > 1.5 ? 2 : 0,
      crownColor,
    });
    // Upper crown tier
    const topW = baseW * 0.54;
    const topD = baseD * 0.54;
    boxes.push({
      x,
      y: h1 + h2,
      z,
      w: topW,
      h: h3,
      d: topD,
      seed: seed + 2.7,
      facadeStyle,
      crownStyle: crownStyle > 0.5 ? 1 : 0,
      crownColor,
    });

    if (roofType === 'pyramid') {
      pyramids.push({ x, y: totalH, z, w: topW * 0.96, h: 2.8 + rand() * 1.8, d: topD * 0.96 });
    }
    if (roofType === 'spire' || roofType === 'setback-spire') {
      const capH = roofType === 'setback-spire' ? 2.2 : 0;
      if (capH > 0) {
        pyramids.push({ x, y: totalH, z, w: topW * 0.9, h: capH, d: topD * 0.9 });
      }
      const spireH = 4.2 + rand() * 3.8;
      spires.push({ x, baseY: totalH + capH, height: spireH, z });
      if (beacons.length < 4 && totalH > 23) {
        beacons.push({ x, y: totalH + capH + spireH + 0.15, z, phase: beacons.length * 1.4 });
      }
    }
  };

  // === 1. HERO DISTRICTS (Curated Architectural Silhouette with Negative Space) ===

  // Left Financial District (stepped Art-Deco & glass skyscrapers, x = -54..-17)
  addTieredTower(-46, -18, 6.2, 5.4, 21.5, 2, 0, blackColor, 'flat');
  addTieredTower(-37, -14, 7.2, 6.0, 29.5, 0, 1, goldAccent, 'setback-spire');
  addTieredTower(-28, -20, 6.4, 5.6, 25.0, 1, 1, cyanAccent, 'pyramid');
  addTieredTower(-20, -13, 5.4, 4.8, 18.5, 2, 0, blackColor, 'flat');
  addTieredTower(-53, -24, 5.6, 5.0, 16.5, 3, 0, blackColor, 'flat');

  // Right Modern Waterfront District (stepped curtain-wall towers, x = +26..+54)
  addTieredTower(30, -14, 6.6, 5.8, 28.0, 1, 2, cyanAccent, 'spire');
  addTieredTower(39, -18, 7.0, 5.8, 24.5, 0, 1, roseAccent, 'pyramid');
  addTieredTower(48, -15, 5.8, 5.2, 19.5, 3, 0, blackColor, 'flat');
  addTieredTower(22, -24, 5.4, 4.8, 17.5, 1, 0, blackColor, 'flat');

  // Supporting mid-rise urban fabric (leaving center bay open for bridge + observation tower + wheel)
  const midSpecs: Array<[number, number, number, number, number]> = [
    [-42, -9, 4.8, 9.5, 3],
    [-32, -8, 4.4, 11.2, 0],
    [-24, -9, 4.2, 8.6, 3],
    [-15, -24, 5.2, 13.5, 1],
    [-2, -28, 5.8, 12.2, 0],
    [8, -26, 5.4, 14.0, 1],
    [14, -18, 4.6, 10.5, 3],
    [27, -8, 4.6, 10.2, 3],
    [35, -9, 4.8, 12.0, 0],
    [44, -9, 4.5, 9.2, 3],
    [54, -22, 5.6, 15.0, 2],
    [-58, -16, 5.4, 13.0, 3],
  ];
  for (const [mx, mz, mw, mh, style] of midSpecs) {
    boxes.push({
      x: mx,
      y: 0,
      z: mz,
      w: mw,
      h: mh,
      d: mw * 0.9,
      seed: rand() * 100 + boxes.length,
      facadeStyle: style,
      crownStyle: 0,
      crownColor: blackColor,
    });
  }

  // Distant atmospheric city backdrop (low-contrast depth silhouettes, z = -42..-64)
  for (let i = 0; i < 48; i++) {
    const t = i / 47;
    const x = (t - 0.5) * 160 + (rand() - 0.5) * 4.5;
    const z = -44 - rand() * 20;
    const centerValley = 1.0 - 0.45 * Math.exp(-Math.pow(x / 22, 2));
    const w = 3.8 + rand() * 4.5;
    const h = (8.5 + rand() * 16.5) * centerValley;
    boxes.push({
      x,
      y: 0,
      z,
      w,
      h,
      d: 4.0 + rand() * 3.5,
      seed: rand() * 100 + i * 0.71,
      facadeStyle: 4,
      crownStyle: 0,
      crownColor: blackColor,
    });
  }

  // Build single InstancedMesh for all building tiers
  const baseBox = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  baseBox.translate(0, 0.5, 0);

  const count = boxes.length;
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count * 3);
  const facadeStyles = new Float32Array(count);
  const crownStyles = new Float32Array(count);
  const crownColors = new Float32Array(count * 3);

  const buildingMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBaseColor: { value: new THREE.Color('#0c1530') },
        uRimColor: { value: new THREE.Color('#284682') },
        uFogColor: { value: new THREE.Color('#0e112e') },
        uWarmWindow: { value: new THREE.Color('#ffb84d') },
        uCreamWindow: { value: new THREE.Color('#ffe8a8') },
        uCyanWindow: { value: new THREE.Color('#4fe3ff') },
        uSoftRose: { value: new THREE.Color('#ff6b9d') },
        uBurstPos: { value: burstPositions },
        uBurstColor: { value: burstColors },
        uBurstIntensity: { value: burstIntensities },
      },
      vertexShader: BUILDING_VERTEX_SHADER,
      fragmentShader: BUILDING_FRAGMENT_SHADER,
    }),
  );

  const buildings = new THREE.InstancedMesh(baseBox, buildingMat, count);
  buildings.name = 'ProceduralSkyline';
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const b = boxes[i];
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    buildings.setMatrixAt(i, dummy.matrix);

    seeds[i] = b.seed;
    sizes[i * 3] = b.w;
    sizes[i * 3 + 1] = b.h;
    sizes[i * 3 + 2] = b.d;
    facadeStyles[i] = b.facadeStyle;
    crownStyles[i] = b.crownStyle;
    crownColors[i * 3] = b.crownColor.r;
    crownColors[i * 3 + 1] = b.crownColor.g;
    crownColors[i * 3 + 2] = b.crownColor.b;
  }

  baseBox.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  baseBox.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 3));
  baseBox.setAttribute('aFacadeStyle', new THREE.InstancedBufferAttribute(facadeStyles, 1));
  baseBox.setAttribute('aCrownStyle', new THREE.InstancedBufferAttribute(crownStyles, 1));
  baseBox.setAttribute('aCrownColor', new THREE.InstancedBufferAttribute(crownColors, 3));
  buildings.instanceMatrix.needsUpdate = true;
  group.add(buildings);

  // Pyramidal Architectural Roof Caps (1 InstancedMesh)
  if (pyramids.length > 0) {
    const pyrGeo = trackGeo(new THREE.ConeGeometry(0.7071, 1, 4));
    pyrGeo.rotateY(Math.PI / 4);
    pyrGeo.translate(0, 0.5, 0);
    const pyrMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1b2f5c' }));
    const pyrMesh = new THREE.InstancedMesh(pyrGeo, pyrMat, pyramids.length);
    pyrMesh.name = 'ArchitecturalRoofCaps';
    for (let i = 0; i < pyramids.length; i++) {
      const p = pyramids[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.updateMatrix();
      pyrMesh.setMatrixAt(i, dummy.matrix);
    }
    pyrMesh.instanceMatrix.needsUpdate = true;
    group.add(pyrMesh);
  }

  // Rooftop Spires (1 InstancedMesh)
  if (spires.length > 0) {
    const spireGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.16, 1, 5));
    spireGeo.translate(0, 0.5, 0);
    const spireMat = trackMat(new THREE.MeshBasicMaterial({ color: '#4264a4' }));
    const spireMesh = new THREE.InstancedMesh(spireGeo, spireMat, spires.length);
    spireMesh.name = 'RooftopSpires';
    for (let i = 0; i < spires.length; i++) {
      const s = spires[i];
      dummy.position.set(s.x, s.baseY, s.z);
      dummy.scale.set(1, s.height, 1);
      dummy.updateMatrix();
      spireMesh.setMatrixAt(i, dummy.matrix);
    }
    spireMesh.instanceMatrix.needsUpdate = true;
    group.add(spireMesh);
  }

  // === 2. ICONIC OBSERVATION / BROADCAST TOWER (Center-Left Landmark) ===
  const obsGroup = new THREE.Group();
  obsGroup.name = 'ObservationTower';
  obsGroup.position.set(-8, 0, -14);

  const towerBodyMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1e3363' }));
  const towerGlowCyan = trackMat(new THREE.MeshBasicMaterial({ color: '#58ebff' }));
  const towerGlowGold = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd978' }));

  const lowerTaper = trackGeo(new THREE.CylinderGeometry(0.95, 2.5, 16.5, 8));
  lowerTaper.translate(0, 8.25, 0);
  obsGroup.add(new THREE.Mesh(lowerTaper, towerBodyMat));

  const upperTaper = trackGeo(new THREE.CylinderGeometry(0.45, 0.9, 13.5, 8));
  upperTaper.translate(0, 16.5 + 6.75, 0);
  obsGroup.add(new THREE.Mesh(upperTaper, towerBodyMat));

  const obsAntenna = trackGeo(new THREE.CylinderGeometry(0.06, 0.18, 7.5, 6));
  obsAntenna.translate(0, 30.0 + 3.75, 0);
  obsGroup.add(new THREE.Mesh(obsAntenna, towerBodyMat));

  // Two glowing observation decks (instantly readable in pixel ASCII!)
  const deckLower = trackGeo(new THREE.CylinderGeometry(2.15, 1.85, 1.45, 12));
  deckLower.translate(0, 16.8, 0);
  obsGroup.add(new THREE.Mesh(deckLower, towerGlowGold));

  const deckUpper = trackGeo(new THREE.CylinderGeometry(1.5, 1.25, 1.2, 12));
  deckUpper.translate(0, 26.2, 0);
  obsGroup.add(new THREE.Mesh(deckUpper, towerGlowCyan));

  // Glowing vertical accent ribs on tower shaft
  const ribGeo = trackGeo(new THREE.BoxGeometry(0.18, 24.5, 0.18));
  ribGeo.translate(0, 12.25, 1.0);
  obsGroup.add(new THREE.Mesh(ribGeo, towerGlowCyan));

  beacons.push({ x: -8, y: 37.8, z: -14, phase: 0.4 });
  group.add(obsGroup);

  // === 3. ICONIC TWIN-PYLON SUSPENSION BRIDGE WITH CATENARY CABLES ===
  const bridgeGroup = new THREE.Group();
  bridgeGroup.name = 'SuspensionBridge';

  const bridgeSpan = 128;
  const bridgeZ = 4.5;
  const bridgeY = 2.0;
  const pylonX = 24;
  const pylonH = 14.5;

  const steelMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1b2e5a' }));
  const cableMat = trackMat(new THREE.MeshBasicMaterial({ color: '#67d8ff' }));

  const deckGeo = trackGeo(new THREE.BoxGeometry(bridgeSpan, 0.45, 2.1));
  const deckMesh = new THREE.Mesh(deckGeo, steelMat);
  deckMesh.position.set(0, bridgeY, bridgeZ);
  bridgeGroup.add(deckMesh);

  // H-Frame Twin Pylons (2 piers + 2 crossbeams each)
  const legGeo = trackGeo(new THREE.BoxGeometry(0.55, pylonH, 0.55));
  legGeo.translate(0, pylonH * 0.5, 0);
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.5, 3.0));

  for (const px of [-pylonX, pylonX]) {
    for (const dz of [-1.15, 1.15]) {
      const leg = new THREE.Mesh(legGeo, steelMat);
      leg.position.set(px, 0, bridgeZ + dz);
      bridgeGroup.add(leg);
    }
    for (const by of [8.2, 13.0]) {
      const beam = new THREE.Mesh(beamGeo, steelMat);
      beam.position.set(px, by, bridgeZ);
      bridgeGroup.add(beam);
    }
    beacons.push({ x: px, y: pylonH + 0.25, z: bridgeZ, phase: px > 0 ? 2.2 : 0.8 });
  }

  // Parabolic Catenary Main Cables + Vertical Suspender Lines (1 draw call via LineSegments)
  const cableVerts: number[] = [];
  const pushSeg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    cableVerts.push(x1, y1, z1, x2, y2, z2);
  };

  const cableSagY = (x: number): number => {
    const absX = Math.abs(x);
    if (absX <= pylonX) {
      const norm = absX / pylonX;
      return bridgeY + 1.3 + (pylonH - bridgeY - 2.0) * norm * norm;
    }
    const outerSpan = bridgeSpan * 0.5 - pylonX;
    const u = Math.min((absX - pylonX) / outerSpan, 1);
    return bridgeY + 0.5 + (pylonH - bridgeY - 1.2) * (1 - u) * (1 - u);
  };

  const cableSteps = 64;
  for (const dz of [-0.95, 0.95]) {
    for (let i = 0; i < cableSteps; i++) {
      const x1 = -bridgeSpan * 0.5 + (i / cableSteps) * bridgeSpan;
      const x2 = -bridgeSpan * 0.5 + ((i + 1) / cableSteps) * bridgeSpan;
      pushSeg(x1, cableSagY(x1), bridgeZ + dz, x2, cableSagY(x2), bridgeZ + dz);
    }
  }
  // Vertical suspender cables every 4 units
  for (let x = -56; x <= 56; x += 4) {
    if (Math.abs(Math.abs(x) - pylonX) < 1.2) continue;
    const cy = cableSagY(x);
    if (cy > bridgeY + 0.8) {
      pushSeg(x, bridgeY + 0.25, bridgeZ + 0.95, x, cy, bridgeZ + 0.95);
    }
  }

  const cableGeo = trackGeo(new THREE.BufferGeometry());
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cableVerts, 3));
  const cableLines = new THREE.LineSegments(cableGeo, cableMat);
  cableLines.name = 'BridgeCatenaryCables';
  bridgeGroup.add(cableLines);
  group.add(bridgeGroup);

  // === 4. WATERFRONT FERRIS WHEEL (Primary Calm Focal Animation Point) ===
  const wheelRoot = new THREE.Group();
  wheelRoot.name = 'HarborFerrisWheel';
  wheelRoot.position.set(17.5, 0, -4.5);

  const wheelRadius = 6.8;
  const hubY = 9.0;

  // Fixed A-frame support legs grounded at y = 0
  const supportGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 9.6, 6));
  const supportMat = trackMat(new THREE.MeshBasicMaterial({ color: '#2b4782' }));
  for (const angle of [-0.28, 0.28]) {
    const leg = new THREE.Mesh(supportGeo, supportMat);
    leg.position.set(Math.sin(angle) * 2.4, 4.6, -0.5);
    leg.rotation.z = -angle;
    wheelRoot.add(leg);
  }

  const wheelRotor = new THREE.Group();
  wheelRotor.position.set(0, hubY, 0);

  const outerRimGeo = trackGeo(new THREE.TorusGeometry(wheelRadius, 0.18, 6, 40));
  const outerRimMat = trackMat(new THREE.MeshBasicMaterial({ color: '#6beeff' }));
  wheelRotor.add(new THREE.Mesh(outerRimGeo, outerRimMat));

  const innerRimGeo = trackGeo(new THREE.TorusGeometry(wheelRadius * 0.62, 0.11, 5, 32));
  const innerRimMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd37d' }));
  wheelRotor.add(new THREE.Mesh(innerRimGeo, innerRimMat));

  // Delicate spokes (1 draw call via LineSegments)
  const spokeCount = 12;
  const spokeVerts: number[] = [];
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    spokeVerts.push(0, 0, 0, Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
  }
  const spokeGeo = trackGeo(new THREE.BufferGeometry());
  spokeGeo.setAttribute('position', new THREE.Float32BufferAttribute(spokeVerts, 3));
  const spokeMat = trackMat(new THREE.LineBasicMaterial({ color: '#4576b8' }));
  wheelRotor.add(new THREE.LineSegments(spokeGeo, spokeMat));

  // 12 softly glowing pastel passenger gondolas around the rim (1 InstancedMesh)
  const gondolaGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.62, 0.58));
  const gondolaMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const gondolas = new THREE.InstancedMesh(gondolaGeo, gondolaMat, spokeCount);
  const gondolaPalette = [
    new THREE.Color('#ffd678'),
    new THREE.Color('#ff7eb3'),
    new THREE.Color('#66f0ff'),
  ];
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    gondolas.setMatrixAt(i, dummy.matrix);
    gondolas.setColorAt(i, gondolaPalette[i % gondolaPalette.length]);
  }
  gondolas.instanceMatrix.needsUpdate = true;
  if (gondolas.instanceColor) gondolas.instanceColor.needsUpdate = true;
  wheelRotor.add(gondolas);

  wheelRoot.add(wheelRotor);
  group.add(wheelRoot);

  // === 5. SINGLE SLOW HARBOR FERRY (Subtle Focal Motion Across Bay Water) ===
  const ferryGroup = new THREE.Group();
  ferryGroup.name = 'HarborFerry';
  ferryGroup.position.set(-22, 0.25, 11.5);

  const hullGeo = trackGeo(new THREE.BoxGeometry(3.4, 0.48, 1.0));
  const hullMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1a2d54' }));
  ferryGroup.add(new THREE.Mesh(hullGeo, hullMat));

  const cabinGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.55, 0.72));
  const cabinMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
  const cabin = new THREE.Mesh(cabinGeo, cabinMat);
  cabin.position.set(-0.15, 0.48, 0);
  ferryGroup.add(cabin);
  group.add(ferryGroup);

  // === 6. FOCUSED POINT LIGHTS (6 Beacons + 22 Steady Bridge Lamps + 7 Calm Cars) ===
  const lampCount = 22;
  const trafficCount = 7;
  const totalPoints = beacons.length + lampCount + trafficCount;

  const pPos = new Float32Array(totalPoints * 3);
  const pCol = new Float32Array(totalPoints * 3);
  const pSize = new Float32Array(totalPoints);
  const pPhase = new Float32Array(totalPoints);
  const pSpeed = new Float32Array(totalPoints);
  const pSpan = new Float32Array(totalPoints);
  const pMode = new Float32Array(totalPoints);

  const redBeacon = new THREE.Color('#ff2a4b');
  const lampWarm = new THREE.Color('#ffcf78');
  const headlight = new THREE.Color('#fff4d6');
  const taillight = new THREE.Color('#ff3558');

  let ptr = 0;

  for (const b of beacons) {
    pPos[ptr * 3] = b.x;
    pPos[ptr * 3 + 1] = b.y;
    pPos[ptr * 3 + 2] = b.z;
    pCol[ptr * 3] = redBeacon.r;
    pCol[ptr * 3 + 1] = redBeacon.g;
    pCol[ptr * 3 + 2] = redBeacon.b;
    pSize[ptr] = 2.4;
    pPhase[ptr] = b.phase;
    pSpeed[ptr] = 1.45;
    pSpan[ptr] = 1;
    pMode[ptr] = 0;
    ptr++;
  }

  for (let i = 0; i < lampCount; i++) {
    const t = i / (lampCount - 1);
    const x = (t - 0.5) * (bridgeSpan - 10);
    pPos[ptr * 3] = x;
    pPos[ptr * 3 + 1] = bridgeY + 0.65;
    pPos[ptr * 3 + 2] = bridgeZ + 0.85;
    pCol[ptr * 3] = lampWarm.r;
    pCol[ptr * 3 + 1] = lampWarm.g;
    pCol[ptr * 3 + 2] = lampWarm.b;
    pSize[ptr] = 1.75;
    pPhase[ptr] = 0;
    pSpeed[ptr] = 0;
    pSpan[ptr] = bridgeSpan;
    pMode[ptr] = 2;
    ptr++;
  }

  // 7 unhurried, evenly-spaced cars across the bridge
  for (let i = 0; i < trafficCount; i++) {
    const eastbound = i % 2 === 0;
    const x = ((i + 0.5) / trafficCount - 0.5) * (bridgeSpan - 14);
    pPos[ptr * 3] = x;
    pPos[ptr * 3 + 1] = bridgeY + 0.42;
    pPos[ptr * 3 + 2] = bridgeZ + (eastbound ? 0.36 : -0.36);
    const c = eastbound ? headlight : taillight;
    pCol[ptr * 3] = c.r;
    pCol[ptr * 3 + 1] = c.g;
    pCol[ptr * 3 + 2] = c.b;
    pSize[ptr] = eastbound ? 2.0 : 1.85;
    pPhase[ptr] = i * 1.1;
    pSpeed[ptr] = (eastbound ? 1 : -1) * (2.6 + (i % 3) * 0.55);
    pSpan[ptr] = bridgeSpan;
    pMode[ptr] = 1;
    ptr++;
  }

  const lightGeo = trackGeo(new THREE.BufferGeometry());
  lightGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  lightGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 3));
  lightGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  lightGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
  lightGeo.setAttribute('aSpeed', new THREE.BufferAttribute(pSpeed, 1));
  lightGeo.setAttribute('aSpan', new THREE.BufferAttribute(pSpan, 1));
  lightGeo.setAttribute('aMode', new THREE.BufferAttribute(pMode, 1));

  const lightMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: POINT_LIGHTS_VERTEX_SHADER,
      fragmentShader: POINT_LIGHTS_FRAGMENT_SHADER,
    }),
  );

  const cityLights = new THREE.Points(lightGeo, lightMat);
  cityLights.name = 'CityBeaconsAndTraffic';
  group.add(cityLights);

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
      lightMat.uniforms.uTime.value = elapsed;
      // Focal point 1: calm Ferris wheel rotation
      wheelRotor.rotation.z = -elapsed * 0.11;
      // Focal point 2: single slow harbor ferry gliding gently across the bay
      const ferrySpan = 96;
      ferryGroup.position.x = ((elapsed * 1.15 + 26) % ferrySpan) - ferrySpan * 0.5;
    },
    dispose() {
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      disposableGeos.length = 0;
      disposableMats.length = 0;
      group.clear();
    },
  };
}
