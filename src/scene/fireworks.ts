import * as THREE from 'three';
import { FIREWORK_PALETTES, SCENE_FAR } from '../config/presets';
import type { BurstLightState, SceneModule } from '../types/config';
import { MAX_BURSTS } from './sky';

export interface FireworksModule extends SceneModule {
  readonly activeBursts: readonly BurstLightState[];
  launchAt(targetWorldPos?: THREE.Vector3): void;
  setSubViewportHeight(subHeight: number): void;
}

type BurstPattern = 'chrysanthemum' | 'peony' | 'willow' | 'saturn' | 'crossette' | 'palm';

const PATTERNS: readonly BurstPattern[] = [
  'chrysanthemum',
  'peony',
  'willow',
  'saturn',
  'crossette',
  'palm',
];

const MAX_PARTICLES = 6400;
const MAX_SHELLS = 10;

interface ShellSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  fuse: number;
  pattern: BurstPattern;
  paletteIndex: number;
  trailTimer: number;
}

interface BurstFlashSlot {
  active: boolean;
  age: number;
  duration: number;
  peakIntensity: number;
  state: BurstLightState;
}

const FIREWORKS_VERTEX_SHADER = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;

uniform float uSubHeight;
uniform float uFar;

out vec3 vColor;
out float vAlpha;
out float vDepthAlpha;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;

  vec4 wp = modelMatrix * vec4(position, 1.0);
  float dist = length(wp.xyz - cameraPosition);
  vDepthAlpha = clamp(1.0 - dist / uFar, 0.0, 1.0);

  vec4 mvPos = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPos;

  float perspScale = 15.0 / max(-mvPos.z, 2.0);
  float resScale = clamp(uSubHeight / 130.0, 1.0, 2.8);
  gl_PointSize = aAlpha > 0.005 ? clamp(aSize * perspScale * resScale, 2.0, 7.5) : 0.0;
}
`;

const FIREWORKS_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

in vec3 vColor;
in float vAlpha;
in float vDepthAlpha;

out vec4 fragColor;

void main() {
  if (vAlpha <= 0.005) discard;
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;

  // Hot glowing core with smooth radial bloom falloff
  float core = pow(1.0 - d, 1.7);
  vec3 radiance = vColor * core * vAlpha;
  fragColor = vec4(radiance, vDepthAlpha * step(0.32, core * vAlpha));
}
`;

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function createFireworksSystem(): FireworksModule {
  const group = new THREE.Group();
  group.name = 'Fireworks3D';

  const rand = createSeededRandom(20261223);

  // Pre-allocated Structure-of-Arrays particle pool (zero per-frame heap allocations)
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const alphas = new Float32Array(MAX_PARTICLES);

  const velX = new Float32Array(MAX_PARTICLES);
  const velY = new Float32Array(MAX_PARTICLES);
  const velZ = new Float32Array(MAX_PARTICLES);
  const ageArr = new Float32Array(MAX_PARTICLES);
  const lifeArr = new Float32Array(MAX_PARTICLES);
  const dragArr = new Float32Array(MAX_PARTICLES);
  const gravArr = new Float32Array(MAX_PARTICLES);
  const baseR = new Float32Array(MAX_PARTICLES);
  const baseG = new Float32Array(MAX_PARTICLES);
  const baseB = new Float32Array(MAX_PARTICLES);
  const strobeArr = new Float32Array(MAX_PARTICLES);
  const splitArr = new Uint8Array(MAX_PARTICLES); // 1 = crossette primary star that splits mid-flight
  const trailRateArr = new Float32Array(MAX_PARTICLES);
  const trailAccumArr = new Float32Array(MAX_PARTICLES);
  const aliveArr = new Uint8Array(MAX_PARTICLES);

  let cursor = 0;

  // Pre-parse palettes into linear HDR THREE.Color instances
  const parsedPalettes = FIREWORK_PALETTES.map((p) =>
    p.colors.map((hex) => new THREE.Color(hex)),
  );
  const rocketColor = new THREE.Color('#ffda85');
  const tempCol = new THREE.Color();

  const spawnParticle = (
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    color: THREE.Color,
    size: number,
    life: number,
    drag: number,
    gravity: number,
    strobe: number,
    trailRate: number,
    canSplit = 0,
  ) => {
    const idx = cursor;
    cursor = (cursor + 1) % MAX_PARTICLES;

    aliveArr[idx] = 1;
    positions[idx * 3] = px;
    positions[idx * 3 + 1] = py;
    positions[idx * 3 + 2] = pz;

    velX[idx] = vx;
    velY[idx] = vy;
    velZ[idx] = vz;

    ageArr[idx] = 0;
    lifeArr[idx] = life;
    dragArr[idx] = drag;
    gravArr[idx] = gravity;

    baseR[idx] = color.r;
    baseG[idx] = color.g;
    baseB[idx] = color.b;

    colors[idx * 3] = color.r * 2.4;
    colors[idx * 3 + 1] = color.g * 2.4;
    colors[idx * 3 + 2] = color.b * 2.4;

    sizes[idx] = size;
    alphas[idx] = 1;
    strobeArr[idx] = strobe;
    trailRateArr[idx] = trailRate;
    trailAccumArr[idx] = 0;
    splitArr[idx] = canSplit;
  };

  // Pre-allocated shell & burst-light pools
  const shells: ShellSlot[] = Array.from({ length: MAX_SHELLS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    fuse: 0.9,
    pattern: 'chrysanthemum',
    paletteIndex: 0,
    trailTimer: 0,
  }));

  const burstFlashes: BurstFlashSlot[] = Array.from({ length: MAX_BURSTS }, () => ({
    active: false,
    age: 0,
    duration: 1.6,
    peakIntensity: 1.6,
    state: {
      position: new THREE.Vector3(0, 6, 0),
      color: new THREE.Color(0x000000),
      intensity: 0,
    },
  }));
  const activeBursts: BurstLightState[] = burstFlashes.map((slot) => slot.state);

  const registerBurstLight = (pos: THREE.Vector3, color: THREE.Color, peak: number) => {
    let target = burstFlashes[0];
    let oldestScore = -1;
    for (let i = 0; i < burstFlashes.length; i++) {
      const slot = burstFlashes[i];
      if (!slot.active) {
        target = slot;
        break;
      }
      const score = slot.age / slot.duration;
      if (score > oldestScore) {
        oldestScore = score;
        target = slot;
      }
    }
    target.active = true;
    target.age = 0;
    target.duration = 0.85;
    target.peakIntensity = peak;
    target.state.position.copy(pos);
    target.state.color.copy(color);
    target.state.intensity = peak;
  };

  const detonate = (
    origin: THREE.Vector3,
    pattern: BurstPattern,
    paletteIndex: number,
  ) => {
    const pal = parsedPalettes[paletteIndex % parsedPalettes.length];
    const primary = pal[Math.min(1, pal.length - 1)];
    const accent = pal[pal.length - 1];
    const coreWhite = pal[0];

    registerBurstLight(origin, primary, 0.85);

    // Compact hot luminous flash core
    for (let i = 0; i < 8; i++) {
      const a = rand() * Math.PI * 2;
      const z = rand() * 2 - 1;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const spd = 0.25 + rand() * 0.45;
      spawnParticle(
        origin.x,
        origin.y,
        origin.z,
        Math.cos(a) * r * spd,
        z * spd,
        Math.sin(a) * r * spd,
        coreWhite,
        2.8,
        0.24 + rand() * 0.1,
        2.8,
        0.3,
        0,
        0,
      );
    }

    if (pattern === 'chrysanthemum') {
      const n = 150;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const y = 1 - (i / (n - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i + (rand() - 0.5) * 0.18;
        const speed = 3.1 + rand() * 0.9;
        const c = i % 3 === 0 ? accent : primary;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.cos(theta) * rad * speed,
          y * speed,
          Math.sin(theta) * rad * speed,
          c,
          3.0,
          1.75 + rand() * 0.55,
          1.25,
          1.45,
          0.35,
          26,
        );
      }
    } else if (pattern === 'peony') {
      // Inner vivid core + outer contrasting shell
      const innerN = 65;
      const outerN = 120;
      for (let i = 0; i < innerN; i++) {
        const u = rand() * Math.PI * 2;
        const v = Math.acos(2 * rand() - 1);
        const spd = 1.65 + rand() * 0.45;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.sin(v) * Math.cos(u) * spd,
          Math.cos(v) * spd,
          Math.sin(v) * Math.sin(u) * spd,
          coreWhite,
          2.8,
          1.25 + rand() * 0.35,
          1.4,
          1.1,
          0.7,
          10,
        );
      }
      for (let i = 0; i < outerN; i++) {
        const u = rand() * Math.PI * 2;
        const v = Math.acos(2 * rand() - 1);
        const spd = 3.25 + rand() * 0.65;
        const c = i % 2 === 0 ? primary : accent;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.sin(v) * Math.cos(u) * spd,
          Math.cos(v) * spd,
          Math.sin(v) * Math.sin(u) * spd,
          c,
          3.2,
          1.6 + rand() * 0.45,
          1.35,
          1.25,
          0.8,
          14,
        );
      }
    } else if (pattern === 'willow') {
      // Long weeping champagne-gold trails drifting toward skyscrapers
      const n = 120;
      const willowGold = tempCol.set('#ffd580');
      for (let i = 0; i < n; i++) {
        const u = rand() * Math.PI * 2;
        const v = Math.acos(2 * rand() - 1);
        const spd = 2.4 + rand() * 0.85;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.sin(v) * Math.cos(u) * spd,
          Math.cos(v) * spd + 0.5,
          Math.sin(v) * Math.sin(u) * spd,
          i % 4 === 0 ? primary : willowGold,
          2.8,
          2.45 + rand() * 0.65,
          1.65,
          1.85,
          0.5,
          30,
        );
      }
    } else if (pattern === 'saturn') {
      // Tilted 3D equatorial ring + glowing central core
      const tiltX = (rand() - 0.5) * 1.1;
      const tiltZ = (rand() - 0.5) * 1.1;
      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      const cosZ = Math.cos(tiltZ);
      const sinZ = Math.sin(tiltZ);

      const ringN = 88;
      for (let i = 0; i < ringN; i++) {
        const a = (i / ringN) * Math.PI * 2;
        const spd = 3.45 + (rand() - 0.5) * 0.2;
        const rx = Math.cos(a) * spd;
        const rz = Math.sin(a) * spd;
        // Rotate ring around X then Z
        const y1 = -rz * sinX;
        const z1 = rz * cosX;
        const x2 = rx * cosZ - y1 * sinZ;
        const y2 = rx * sinZ + y1 * cosZ;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          x2,
          y2,
          z1,
          accent,
          3.1,
          1.7 + rand() * 0.35,
          1.15,
          1.15,
          0.4,
          22,
        );
      }
      for (let i = 0; i < 48; i++) {
        const u = rand() * Math.PI * 2;
        const v = Math.acos(2 * rand() - 1);
        const spd = 1.45 + rand() * 0.35;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.sin(v) * Math.cos(u) * spd,
          Math.cos(v) * spd,
          Math.sin(v) * Math.sin(u) * spd,
          primary,
          2.7,
          1.35 + rand() * 0.3,
          1.4,
          1.0,
          0.6,
          10,
        );
      }
    } else if (pattern === 'crossette') {
      // 18 bold primary stars that split into colorful mini-bursts mid-air
      const n = 18;
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const y = 1 - (i / (n - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i;
        const spd = 3.0 + rand() * 0.45;
        spawnParticle(
          origin.x,
          origin.y,
          origin.z,
          Math.cos(theta) * rad * spd,
          y * spd,
          Math.sin(theta) * rad * spd,
          i % 2 === 0 ? primary : accent,
          3.8,
          0.68 + rand() * 0.14,
          0.95,
          1.1,
          0,
          24,
          1,
        );
      }
    } else {
      // Palm: 14 sweeping thick curved fronds
      const fronds = 14;
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.15;
        const elev = 0.25 + rand() * 0.7;
        const spd = 3.3 + rand() * 0.6;
        const vx = Math.cos(a) * Math.cos(elev) * spd;
        const vy = Math.sin(elev) * spd + 0.55;
        const vz = Math.sin(a) * Math.cos(elev) * spd;
        const c = i % 2 === 0 ? primary : accent;
        for (let k = 0; k < 5; k++) {
          const frac = 0.72 + k * 0.08;
          spawnParticle(
            origin.x,
            origin.y,
            origin.z,
            vx * frac,
            vy * frac,
            vz * frac,
            c,
            3.3,
            1.9 + rand() * 0.35,
            1.15,
            1.75,
            0.35,
            32,
          );
        }
      }
    }
  };

  let nextPatternIdx = 0;
  let nextPaletteIdx = 0;

  const launchAt = (targetWorldPos?: THREE.Vector3) => {
    let slot: ShellSlot | null = null;
    for (let i = 0; i < shells.length; i++) {
      if (!shells[i].active) {
        slot = shells[i];
        break;
      }
    }
    if (!slot) return;

    const angle = rand() * Math.PI * 2;
    const radius = 3.8 + rand() * 5.2;
    const tx = targetWorldPos ? targetWorldPos.x : Math.cos(angle) * radius;
    const ty = targetWorldPos ? Math.max(5.4, Math.min(9.0, targetWorldPos.y)) : 6.0 + rand() * 2.6;
    const tz = targetWorldPos ? targetWorldPos.z : Math.sin(angle) * radius;

    const fuse = 0.72 + rand() * 0.34;
    const launchX = tx + (rand() - 0.5) * 1.4;
    const launchZ = tz + (rand() - 0.5) * 1.4;
    const gravity = 2.4;

    slot.active = true;
    slot.age = 0;
    slot.fuse = fuse;
    slot.pos.set(launchX, 0.4, launchZ);
    slot.vel.set(
      (tx - launchX) / fuse,
      (ty - 0.4 + 0.5 * gravity * fuse * fuse) / fuse,
      (tz - launchZ) / fuse,
    );
    slot.pattern = PATTERNS[nextPatternIdx % PATTERNS.length];
    slot.paletteIndex = nextPaletteIdx % parsedPalettes.length;
    slot.trailTimer = 0;

    nextPatternIdx++;
    nextPaletteIdx++;
  };

  // Pre-build Points geometry & custom additive-RGB / max-alpha material
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('aColor', colAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setAttribute('aAlpha', alphaAttr);

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.MaxEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uSubHeight: { value: 220 },
      uFar: { value: SCENE_FAR },
    },
    vertexShader: FIREWORKS_VERTEX_SHADER,
    fragmentShader: FIREWORKS_FRAGMENT_SHADER,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'FireworkParticles';
  points.frustumCulled = false;
  group.add(points);

  let autoTimer = 1.15;
  let salvoCounter = 0;

  const advance = (dt: number, elapsed: number) => {
      // Auto choreography: calm poetic cadence with periodic 3-shell mini-salvos
      autoTimer -= dt;
      if (autoTimer <= 0) {
        salvoCounter++;
        if (salvoCounter % 5 === 0) {
          launchAt();
          launchAt();
          autoTimer = 2.6 + rand() * 0.9;
        } else {
          launchAt();
          autoTimer = 1.45 + rand() * 0.95;
        }
      }

      // 1. Update rising rocket shells
      for (let i = 0; i < shells.length; i++) {
        const sh = shells[i];
        if (!sh.active) continue;

        sh.age += dt;
        sh.vel.y -= 2.4 * dt;
        sh.pos.x += sh.vel.x * dt;
        sh.pos.y += sh.vel.y * dt;
        sh.pos.z += sh.vel.z * dt;

        // Rising golden rocket head & ember trail
        sh.trailTimer += dt;
        if (sh.trailTimer >= 0.018) {
          sh.trailTimer = 0;
          spawnParticle(
            sh.pos.x + (rand() - 0.5) * 0.05,
            sh.pos.y,
            sh.pos.z + (rand() - 0.5) * 0.05,
            (rand() - 0.5) * 0.25,
            -0.4 - rand() * 0.3,
            (rand() - 0.5) * 0.25,
            rocketColor,
            2.4,
            0.32 + rand() * 0.14,
            2.2,
            0.8,
            0,
            0,
          );
        }

        if (sh.age >= sh.fuse) {
          sh.active = false;
          detonate(sh.pos, sh.pattern, sh.paletteIndex);
        }
      }

      // 2. Update dynamic burst light flash envelopes
      for (let i = 0; i < burstFlashes.length; i++) {
        const slot = burstFlashes[i];
        if (!slot.active) continue;
        slot.age += dt;
        const progress = slot.age / slot.duration;
        if (progress >= 1) {
          slot.active = false;
          slot.state.intensity = 0;
        } else {
          // Sharp initial bloom flash fading smoothly into warm afterglow
          const env = Math.pow(1 - progress, 2.2);
          slot.state.intensity = slot.peakIntensity * env;
        }
      }

      // 3. Advance all active spark & trail particles (zero-GC)
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (aliveArr[i] === 0) continue;

        const age = ageArr[i] + dt;
        const life = lifeArr[i];
        if (age >= life) {
          if (splitArr[i] === 1) {
            // Crossette mid-air split into 8 mini twinkling sparks!
            splitArr[i] = 0;
            const px = positions[i * 3];
            const py = positions[i * 3 + 1];
            const pz = positions[i * 3 + 2];
            tempCol.setRGB(baseR[i], baseG[i], baseB[i]);
            for (let k = 0; k < 8; k++) {
              const a = (k / 8) * Math.PI * 2 + rand() * 0.3;
              const elev = (rand() - 0.5) * 1.4;
              const spd = 1.45 + rand() * 0.55;
              spawnParticle(
                px,
                py,
                pz,
                Math.cos(a) * Math.cos(elev) * spd,
                Math.sin(elev) * spd,
                Math.sin(a) * Math.cos(elev) * spd,
                tempCol,
                2.5,
                0.78 + rand() * 0.28,
                1.8,
                1.3,
                0.85,
                0,
              );
            }
          }
          aliveArr[i] = 0;
          alphas[i] = 0;
          continue;
        }

        ageArr[i] = age;
        const damp = Math.exp(-dragArr[i] * dt);
        velX[i] *= damp;
        velY[i] = velY[i] * damp - gravArr[i] * dt;
        velZ[i] *= damp;

        const px = positions[i * 3] + velX[i] * dt;
        const py = Math.max(0.05, positions[i * 3 + 1] + velY[i] * dt);
        const pz = positions[i * 3 + 2] + velZ[i] * dt;
        positions[i * 3] = px;
        positions[i * 3 + 1] = py;
        positions[i * 3 + 2] = pz;

        const t = age / life;

        // Spawn subtle ember trail dots along primary star trajectories
        const rate = trailRateArr[i];
        if (rate > 0 && t < 0.78) {
          trailAccumArr[i] += dt * rate;
          if (trailAccumArr[i] >= 1) {
            trailAccumArr[i] -= 1;
            tempCol.setRGB(baseR[i] * 0.72, baseG[i] * 0.68, baseB[i] * 0.65);
            spawnParticle(
              px,
              py,
              pz,
              velX[i] * 0.08,
              velY[i] * 0.08,
              velZ[i] * 0.08,
              tempCol,
              1.75,
              0.24 + rand() * 0.12,
              3.0,
              0.45,
              0,
              0,
            );
          }
        }

        // HDR white-hot core -> vivid saturated hue -> warm ember fade + end twinkle
        const hotMix = Math.max(0, 1 - t / 0.16);
        const fade = Math.pow(1 - t, 1.35);
        const strobe =
          strobeArr[i] > 0 && t > 0.55
            ? 0.45 + 0.55 * Math.max(0, Math.sin(elapsed * 32 + i * 1.9))
            : 1.0;

        const intensity = (1.75 + hotMix * 1.6) * fade * strobe;
        colors[i * 3] = (baseR[i] + (1 - baseR[i]) * hotMix * 0.65) * intensity;
        colors[i * 3 + 1] = (baseG[i] + (1 - baseG[i]) * hotMix * 0.65) * intensity;
        colors[i * 3 + 2] = (baseB[i] + (1 - baseB[i]) * hotMix * 0.65) * intensity;
        alphas[i] = fade * strobe;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    };

  // Seed opening display flanking the central skyline in open sky (from yaw = 0.8)
  // and pre-warm 0.6s so vivid colorful starbursts + trails are blooming on frame 1
  detonate(new THREE.Vector3(-5.8, 6.6, 3.6), 'chrysanthemum', 0);
  detonate(new THREE.Vector3(3.4, 7.1, -6.4), 'peony', 1);
  nextPatternIdx = 2;
  nextPaletteIdx = 2;
  launchAt(new THREE.Vector3(-1.8, 7.8, -5.2));

  for (let step = 0; step < 20; step++) {
    advance(0.03, step * 0.03);
  }

  return {
    group,
    activeBursts,
    launchAt,
    setSubViewportHeight(subHeight: number) {
      mat.uniforms.uSubHeight.value = Math.max(60, subHeight);
    },
    update: advance,
    dispose() {
      geo.dispose();
      mat.dispose();
      group.clear();
    },
  };
}
