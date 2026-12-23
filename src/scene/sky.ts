import * as THREE from 'three';
import type { BurstLightState, SceneModule } from '../types/config';

const MAX_BURSTS = 4;

export interface NightSkyModule extends SceneModule {
  syncBurstLights(bursts: readonly BurstLightState[]): void;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uGlowColor;
uniform vec3 uBurstPos[${MAX_BURSTS}];
uniform vec3 uBurstColor[${MAX_BURSTS}];
uniform float uBurstIntensity[${MAX_BURSTS}];

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * valueNoise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, 0.0, 1.0);

  // Clean velvet night gradient so stars, landmarks, and fireworks read with high contrast
  vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));
  sky = mix(sky, uZenithColor, smoothstep(0.2, 0.72, h));

  // Subtle low horizon urban glow behind skyline
  float centerBand = exp(-abs(dir.x) * 2.4) * exp(-h * 9.5);
  sky += uGlowColor * centerBand * 0.4;

  // Barely drifting high wispy clouds that catch overhead firework bursts
  if (h > 0.04) {
    vec2 cloudUv = dir.xz / (h + 0.22) * 1.05 + vec2(uTime * 0.002, uTime * 0.0008);
    float n = fbm(cloudUv);
    float cloudMask = smoothstep(0.58, 0.86, n) * smoothstep(0.05, 0.22, h) * (1.0 - smoothstep(0.58, 0.9, h));
    vec3 cloudColor = mix(uHorizonColor * 1.2, uGlowColor * 0.9, 0.4);

    vec3 burstSkyGlow = vec3(0.0);
    for (int i = 0; i < ${MAX_BURSTS}; i++) {
      float intensity = uBurstIntensity[i];
      if (intensity > 0.001) {
        vec3 burstDir = normalize(uBurstPos[i] - vec3(0.0, 10.5, 56.0));
        float align = max(dot(dir, burstDir), 0.0);
        float halo = pow(align, 12.0) * 0.45 + pow(align, 42.0) * 0.7;
        burstSkyGlow += uBurstColor[i] * intensity * halo;
      }
    }

    sky += cloudColor * cloudMask * 0.16;
    sky += burstSkyGlow * (0.35 + cloudMask * 1.4);
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

const STAR_VERTEX_SHADER = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aSpeed;
attribute float aTwinkleAmp; // 0.0 = steady star, >0 = gentle selective twinkle
attribute vec3 aColor;

uniform float uTime;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vBrightness;

void main() {
  vColor = aColor;
  float twinkle = 1.0 - aTwinkleAmp * 0.55 * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
  vBrightness = twinkle;

  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = clamp(aSize * uPixelRatio, 1.5, 4.5);
}
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vBrightness;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float falloff = pow(1.0 - d, 2.4);
  gl_FragColor = vec4(vColor * vBrightness * falloff * 1.25, 1.0);
}
`;

const MOON_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MOON_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uMoonColor;
uniform vec3 uHaloColor;

varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);

  // Crisp, slim crescent facing right toward the bay
  float outerDisc = 1.0 - smoothstep(0.36, 0.4, r);
  float cutout = 1.0 - smoothstep(0.32, 0.36, length(p - vec2(0.17, 0.08)));
  float crescent = clamp(outerDisc - cutout, 0.0, 1.0);

  // Soft delicate halo without overwhelming surrounding cells
  float halo = exp(-r * 4.2) * 0.24;

  vec3 color = uHaloColor * halo + uMoonColor * crescent * 1.45;
  float alpha = clamp(crescent + halo, 0.0, 1.0);
  if (alpha < 0.015) discard;

  gl_FragColor = vec4(color, alpha);
}
`;

export function createNightSky(): NightSkyModule {
  const group = new THREE.Group();
  group.name = 'NightSky';

  const rand = createSeededRandom(20261223);

  const burstPositions = Array.from({ length: MAX_BURSTS }, () => new THREE.Vector3(0, 40, -30));
  const burstColors = Array.from({ length: MAX_BURSTS }, () => new THREE.Color(0x000000));
  const burstIntensities = new Float32Array(MAX_BURSTS);

  // 1. Night Sky Gradient Dome
  const domeGeo = new THREE.SphereGeometry(260, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color('#010209') },
      uMidColor: { value: new THREE.Color('#050b1f') },
      uHorizonColor: { value: new THREE.Color('#101333') },
      uGlowColor: { value: new THREE.Color('#2c2459') },
      uBurstPos: { value: burstPositions },
      uBurstColor: { value: burstColors },
      uBurstIntensity: { value: burstIntensities },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'SkyDome';
  group.add(domeMesh);

  // 2. Crisp Starfield (mostly steady; only ~18% selected bright stars twinkle gently)
  const starCount = 190;
  const starPositions = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const starSpeeds = new Float32Array(starCount);
  const starTwinkleAmps = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);

  const starPalette = [
    new THREE.Color('#e8f1ff'),
    new THREE.Color('#b8d8ff'),
    new THREE.Color('#fff1d0'),
    new THREE.Color('#ffd6a5'),
  ];

  for (let i = 0; i < starCount; i++) {
    const azimuth = (rand() - 0.5) * Math.PI * 1.25;
    const elevation = 0.16 + Math.pow(rand(), 0.78) * (Math.PI * 0.34);
    const radius = 215 + rand() * 20;

    const cosElev = Math.cos(elevation);
    starPositions[i * 3] = Math.sin(azimuth) * cosElev * radius;
    starPositions[i * 3 + 1] = Math.sin(elevation) * radius;
    starPositions[i * 3 + 2] = -Math.cos(azimuth) * cosElev * radius;

    const isTwinkler = i < 32;
    starSizes[i] = isTwinkler ? 2.4 + rand() * 1.5 : 1.5 + rand() * 1.3;
    starPhases[i] = rand() * Math.PI * 2;
    starSpeeds[i] = 0.9 + rand() * 1.1;
    starTwinkleAmps[i] = isTwinkler ? 0.85 : 0.0;

    const c = starPalette[Math.floor(rand() * starPalette.length)];
    starColors[i * 3] = c.r;
    starColors[i * 3 + 1] = c.g;
    starColors[i * 3 + 2] = c.b;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeeds, 1));
  starGeo.setAttribute('aTwinkleAmp', new THREE.BufferAttribute(starTwinkleAmps, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: STAR_VERTEX_SHADER,
    fragmentShader: STAR_FRAGMENT_SHADER,
  });
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.name = 'Starfield';
  group.add(starPoints);

  // 3. Unobstructed Crescent Moon in Open Upper-Left Sky
  const moonGeo = new THREE.PlaneGeometry(16, 16);
  const moonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uMoonColor: { value: new THREE.Color('#fff5d6') },
      uHaloColor: { value: new THREE.Color('#6b95f0') },
    },
    vertexShader: MOON_VERTEX_SHADER,
    fragmentShader: MOON_FRAGMENT_SHADER,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.name = 'CrescentMoon';
  moonMesh.position.set(-64, 78, -110);
  moonMesh.lookAt(0, 10.5, 56);
  group.add(moonMesh);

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
      domeMat.uniforms.uTime.value = elapsed;
      starMat.uniforms.uTime.value = elapsed;
    },
    dispose() {
      domeGeo.dispose();
      domeMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      moonGeo.dispose();
      moonMat.dispose();
      group.clear();
    },
  };
}
