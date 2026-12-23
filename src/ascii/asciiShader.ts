import * as THREE from 'three';

export const ASCII_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const ASCII_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tAtlas;
uniform vec2 uResolution;
uniform vec2 uCellSize;
uniform float uRampLen;
uniform float uAtlasCols;
uniform float uEdgeThreshold;
uniform float uEnableEdges;
uniform float uDitherStrength;
uniform vec3 uBgTint;

varying vec2 vUv;

// Loop-free arithmetic 4x4 Bayer matrix normalized to [-0.5, +0.5)
float bayer4x4(vec2 cellCoord) {
  vec2 p = mod(floor(cellCoord), 4.0);
  vec2 low = mod(p, 2.0);
  vec2 high = floor(p * 0.5);
  float v = low.y * 4.0 + abs(low.x - low.y) * 8.0 + high.y + abs(high.x - high.y) * 2.0;
  return (v / 16.0) - 0.5;
}

float hybridBrightness(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float maxC = max(max(c.r, c.g), c.b);
  return mix(luma, maxC, 0.65);
}

void main() {
  vec2 pixelPos = vUv * uResolution;
  vec2 cellIdx = floor(pixelPos / uCellSize);
  vec2 localUv = fract(pixelPos / uCellSize);

  vec2 cellStep = uCellSize / max(uResolution, vec2(1.0));
  vec2 cellCenterUv = clamp((cellIdx + 0.5) * cellStep, vec2(0.0), vec2(1.0));

  vec2 q = cellStep * 0.25;
  vec3 c0 = texture2D(tDiffuse, cellCenterUv + vec2(-q.x, -q.y)).rgb;
  vec3 c1 = texture2D(tDiffuse, cellCenterUv + vec2( q.x, -q.y)).rgb;
  vec3 c2 = texture2D(tDiffuse, cellCenterUv + vec2(-q.x,  q.y)).rgb;
  vec3 c3 = texture2D(tDiffuse, cellCenterUv + vec2( q.x,  q.y)).rgb;
  vec3 avgCol = (c0 + c1 + c2 + c3) * 0.25;
  vec3 peakCol = max(max(c0, c1), max(c2, c3));
  vec3 cellColor = mix(avgCol, peakCol, 0.45);

  float rawB = hybridBrightness(cellColor);
  float dither = bayer4x4(cellIdx) * (uDitherStrength / max(uRampLen, 1.0));
  // Keep deep midnight sky free of dither speckles while preserving faint stars & reflections
  float bright = rawB < 0.032
    ? 0.0
    : clamp(pow(clamp(rawB, 0.0, 1.5), 0.78) * 1.05 + dither, 0.0, 0.999);

  float atlasRow = 0.0;
  float glyphIdx = floor(bright * uRampLen);

  // Restrict Sobel directional glyphs to structural dark silhouettes so bright windows,
  // moon crescents, and water reflections stay crisp instead of turning into slash noise
  if (uEnableEdges > 0.5 && rawB > 0.035 && rawB < 0.36) {
    float tl = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x,  cellStep.y)).rgb);
    float tc = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( 0.0,         cellStep.y)).rgb);
    float tr = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x,  cellStep.y)).rgb);
    float ml = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x,  0.0       )).rgb);
    float mr = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x,  0.0       )).rgb);
    float bl = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x, -cellStep.y)).rgb);
    float bc = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( 0.0,        -cellStep.y)).rgb);
    float br = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x, -cellStep.y)).rgb);

    float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
    float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
    float edgeMag = length(vec2(gx, gy));

    if (edgeMag > uEdgeThreshold) {
      float deg = mod(degrees(atan(gy, gx)) + 180.0, 180.0);
      atlasRow = 1.0;
      if (deg < 22.5 || deg >= 157.5)      glyphIdx = 1.0; // '|'
      else if (deg < 67.5)                 glyphIdx = 2.0; // '/'
      else if (deg < 112.5)                glyphIdx = 0.0; // '-'
      else                                 glyphIdx = 3.0; // '\\'
    }
  }

  float uMin = glyphIdx / uAtlasCols;
  float vRowTop = 1.0 - (atlasRow / 2.0);
  vec2 atlasUv = vec2(
    uMin + localUv.x / uAtlasCols,
    vRowTop - (1.0 - localUv.y) * 0.5
  );

  float mask = texture2D(tAtlas, atlasUv).r;
  float peak = max(max(cellColor.r, cellColor.g), cellColor.b);
  vec3 normColor = cellColor / max(peak, 0.0001);
  vec3 vividColor = mix(cellColor, normColor * pow(min(peak, 1.0), 0.8), 0.35);
  vec3 hdrBoosted = vividColor * max(1.0, min(peak, 1.8));
  vec3 finalFg = mix(hdrBoosted, vec3(2.2, 2.15, 2.0), smoothstep(1.0, 2.5, peak));
  vec3 finalBg = uBgTint + min(cellColor, vec3(1.0)) * 0.05;

  gl_FragColor = vec4(mix(finalBg, finalFg, mask), 1.0);
}
`;

export function createAsciiShaderDefinition() {
  return {
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      tAtlas: { value: null as THREE.Texture | null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCellSize: { value: new THREE.Vector2(4, 6) },
      uRampLen: { value: 18 },
      uAtlasCols: { value: 18 },
      uEdgeThreshold: { value: 0.58 },
      uEnableEdges: { value: 1 },
      uDitherStrength: { value: 0.18 },
      uBgTint: { value: new THREE.Vector3(0.0014, 0.0024, 0.0075) },
    },
    vertexShader: ASCII_VERTEX_SHADER,
    fragmentShader: ASCII_FRAGMENT_SHADER,
  };
}
