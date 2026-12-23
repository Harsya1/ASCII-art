import * as THREE from 'three';
import type { BurstLightState, SceneModule } from '../types/config';

export const MAX_BURSTS = 6;

export interface NightSkyModule extends SceneModule {
  syncBurstLights(bursts: readonly BurstLightState[]): void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
out vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/**
 * Atmospheric night sky rendered in linear HDR with depthAlpha = 0.0:
 * Warm dusk-amber horizon fading into deep midnight indigo + glowing moon +
 * 2-layer twinkling stars + dynamic volumetric firework burst sky halos.
 */
const SKY_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uBurstPos[${MAX_BURSTS}];
uniform vec3 uBurstColor[${MAX_BURSTS}];
uniform float uBurstIntensity[${MAX_BURSTS}];

in vec3 vWorldPos;
out vec4 fragColor;

float h31(vec3 q) {
  q = fract(q * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

vec3 stars(vec3 rd, float dens) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 q = rd * (115.0 + float(i) * 85.0);
    vec3 id = floor(q);
    vec3 f = fract(q) - 0.5;
    float h = h31(id + float(i) * 13.0);
    if (h > 1.0 - dens) {
      float s = smoothstep(0.32, 0.0, length(f));
      vec3 tint = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.86, 1.0), h31(id + 4.0));
      float twinkle = 0.55 + 0.45 * sin(uTime * 2.0 + h * 60.0);
      c += s * tint * twinkle;
    }
  }
  return c;
}

void main() {
  vec3 rd = normalize(vWorldPos - cameraPosition);

  // Warm dusk-terracotta urban horizon -> deep velvet midnight indigo (rich ASCII texture)
  vec3 col = mix(
    vec3(0.34, 0.15, 0.14),
    vec3(0.028, 0.03, 0.082),
    pow(smoothstep(-0.05, 0.52, rd.y), 0.6)
  );

  // Luminous moon + soft atmospheric halo
  vec3 moonDir = normalize(vec3(0.5, 0.34, -0.8));
  float m = length(rd - moonDir);
  col += vec3(1.0, 0.95, 0.85) * smoothstep(0.05, 0.043, m) + vec3(0.11, 0.1, 0.15) * exp(-m * 5.0);

  // Twinkling upper-sky stars
  col += stars(rd, 0.032) * smoothstep(0.18, 0.48, rd.y);

  // Subtle localized atmospheric glow right behind active overhead firework cores
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    float bInt = uBurstIntensity[i];
    if (bInt > 0.001) {
      vec3 burstDir = normalize(uBurstPos[i] - cameraPosition);
      float align = max(dot(rd, burstDir), 0.0);
      float halo = pow(align, 36.0) * 0.07 + pow(align, 110.0) * 0.14;
      col += uBurstColor[i] * bInt * halo;
    }
  }

  // Alpha = 0.0 signals infinite sky depth to the ASCII Sobel pass
  fragColor = vec4(col, 0.0);
}
`;

export function createNightSky(): NightSkyModule {
  const group = new THREE.Group();
  group.name = 'NightSky';

  const burstPositions = Array.from({ length: MAX_BURSTS }, () => new THREE.Vector3(0, 6, 0));
  const burstColors = Array.from({ length: MAX_BURSTS }, () => new THREE.Color(0x000000));
  const burstIntensities = new Float32Array(MAX_BURSTS);

  const domeGeo = new THREE.SphereGeometry(44, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uBurstPos: { value: burstPositions },
      uBurstColor: { value: burstColors },
      uBurstIntensity: { value: burstIntensities },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });

  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'AtmosphericSkyDome';
  domeMesh.frustumCulled = false;
  group.add(domeMesh);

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
    },
    dispose() {
      domeGeo.dispose();
      domeMat.dispose();
      group.clear();
    },
  };
}
