import * as THREE from 'three';
import type { SceneModule } from '../types/config';

export interface NightWaterModule extends SceneModule {
  renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
  ): void;
  resize(width: number, height: number, dpr: number): void;
}

const WATER_VERTEX_SHADER = /* glsl */ `
uniform mat4 uMirrorViewProj;

varying vec3 vWorldPos;
varying vec4 vReflClipPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vReflClipPos = uMirrorViewProj * worldPos;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tReflection;
uniform float uTime;
uniform vec3 uDeepColor;
uniform vec3 uHorizonFog;

varying vec3 vWorldPos;
varying vec4 vReflClipPos;

void main() {
  // Exact projective reflection UV from mirrored camera (valid for any pitch/yaw/aspect)
  vec2 ndc = vReflClipPos.xy / max(vReflClipPos.w, 0.0001);
  vec2 reflUv = ndc * 0.5 + 0.5;

  // Calm, fine-grained wave ripples so reflected landmarks & bridge arches stay legible
  float distFactor = clamp((54.0 - vWorldPos.z) / 58.0, 0.15, 1.0);
  float w1 = sin(vWorldPos.z * 1.45 + uTime * 0.72 + vWorldPos.x * 0.14);
  float w2 = sin(vWorldPos.z * 3.1 - uTime * 1.05 - vWorldPos.x * 0.24);
  float w3 = cos(vWorldPos.x * 0.5 + vWorldPos.z * 0.8 + uTime * 0.55);

  vec2 rippleOffset = vec2(
    (w1 * 0.55 + w2 * 0.3 + w3 * 0.15) * 0.0044 * distFactor,
    (w2 * 0.6 + w1 * 0.4) * 0.0022 * distFactor
  );

  vec2 uv1 = clamp(reflUv + rippleOffset, vec2(0.002), vec2(0.998));
  vec2 uv2 = clamp(reflUv - rippleOffset * 0.5 + vec2(0.0, 0.003), vec2(0.002), vec2(0.998));

  vec3 r1 = texture2D(tReflection, uv1).rgb;
  vec3 r2 = texture2D(tReflection, uv2).rgb;
  vec3 reflColor = mix(r1, max(r1, r2), 0.38);

  vec3 normal = normalize(vec3(w1 * 0.04 + w3 * 0.02, 1.0, w2 * 0.045));
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fresnel = clamp(0.24 + 0.76 * pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0), 0.0, 1.0);

  float reflPeak = max(max(reflColor.r, reflColor.g), reflColor.b);
  float shimmer = 0.82 + 0.18 * max(0.0, w1 * w2);
  vec3 waterColor = mix(uDeepColor, reflColor * shimmer, clamp(fresnel * 0.88 + reflPeak * 0.32, 0.0, 0.94));

  // Soft shoreline & far distance blend
  float farFade = smoothstep(46.0, 115.0, length(cameraPosition - vWorldPos));
  waterColor = mix(waterColor, uHorizonFog, farFade * 0.45);

  gl_FragColor = vec4(waterColor, 1.0);
}
`;

export function createNightWater(
  initialWidth = window.innerWidth,
  initialHeight = window.innerHeight,
  initialDpr = Math.min(window.devicePixelRatio || 1, 2),
): NightWaterModule {
  const group = new THREE.Group();
  group.name = 'NightWater';

  // 1/4-resolution HDR planar reflection target (fast & visually indistinguishable behind ASCII)
  const calcSize = (w: number, h: number, dpr: number): [number, number] => [
    Math.max(64, Math.floor((w * dpr) / 4)),
    Math.max(64, Math.floor((h * dpr) / 4)),
  ];

  const [rtW, rtH] = calcSize(initialWidth, initialHeight, initialDpr);
  const reflectionRT = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  // Pre-allocated camera & math helpers (zero per-frame GC allocations)
  const mirrorCamera = new THREE.PerspectiveCamera();
  const mirrorViewProj = new THREE.Matrix4();
  const forwardVec = new THREE.Vector3();
  const targetVec = new THREE.Vector3();

  const waterGeo = new THREE.PlaneGeometry(340, 110);
  waterGeo.rotateX(-Math.PI / 2);

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      tReflection: { value: reflectionRT.texture },
      uMirrorViewProj: { value: mirrorViewProj },
      uTime: { value: 0 },
      uDeepColor: { value: new THREE.Color('#030714') },
      uHorizonFog: { value: new THREE.Color('#131438') },
    },
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'NightBayWater';
  waterMesh.position.set(0, 0, 26);
  group.add(waterMesh);

  return {
    group,
    renderReflection(renderer, scene, mainCamera) {
      // Mirror main camera across horizontal plane y = 0
      mirrorCamera.fov = mainCamera.fov;
      mirrorCamera.aspect = mainCamera.aspect;
      mirrorCamera.near = mainCamera.near;
      mirrorCamera.far = mainCamera.far;
      mirrorCamera.updateProjectionMatrix();

      mainCamera.getWorldDirection(forwardVec);
      targetVec.copy(mainCamera.position).add(forwardVec);

      mirrorCamera.position.set(
        mainCamera.position.x,
        -mainCamera.position.y,
        mainCamera.position.z,
      );
      mirrorCamera.up.set(0, 1, 0);
      mirrorCamera.lookAt(targetVec.x, -targetVec.y, targetVec.z);
      mirrorCamera.updateMatrixWorld(true);

      mirrorViewProj.multiplyMatrices(
        mirrorCamera.projectionMatrix,
        mirrorCamera.matrixWorldInverse,
      );

      const prevTarget = renderer.getRenderTarget();
      const prevVisible = waterMesh.visible;
      waterMesh.visible = false;

      renderer.setRenderTarget(reflectionRT);
      renderer.clear();
      renderer.render(scene, mirrorCamera);

      waterMesh.visible = prevVisible;
      renderer.setRenderTarget(prevTarget);
    },
    resize(width, height, dpr) {
      if (width <= 0 || height <= 0) return;
      const [w, h] = calcSize(width, height, dpr);
      reflectionRT.setSize(w, h);
    },
    update(_dt: number, elapsed: number) {
      waterMat.uniforms.uTime.value = elapsed;
    },
    dispose() {
      reflectionRT.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      group.clear();
    },
  };
}
