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

float bayer4x4(vec2 cellCoord) {
  int x = int(mod(cellCoord.x, 4.0));
  int y = int(mod(cellCoord.y, 4.0));
  int idx = y * 4 + x;
  float m[16];
  m[0]=0.0;  m[1]=8.0;  m[2]=2.0;  m[3]=10.0;
  m[4]=12.0; m[5]=4.0;  m[6]=14.0; m[7]=6.0;
  m[8]=3.0;  m[9]=11.0; m[10]=1.0; m[11]=9.0;
  m[12]=15.0;m[13]=7.0; m[14]=13.0;m[15]=5.0;
  for (int i = 0; i < 16; i++) {
    if (i == idx) return (m[i] / 16.0) - 0.5;
  }
  return 0.0;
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

  vec2 gridCount = max(floor(uResolution / uCellSize), vec2(1.0));
  vec2 cellStep = 1.0 / gridCount;
  vec2 cellCenterUv = (cellIdx + 0.5) * cellStep;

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
  float bright = clamp(pow(clamp(rawB, 0.0, 1.5), 0.72) * 1.1 + dither, 0.0, 0.999);

  float atlasRow = 0.0;
  float glyphIdx = floor(bright * uRampLen);

  if (uEnableEdges > 0.5 && rawB < 1.15) {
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
      if (deg < 22.5 || deg >= 157.5)      glyphIdx = 1.0;
      else if (deg < 67.5)                 glyphIdx = 3.0;
      else if (deg < 112.5)                glyphIdx = 0.0;
      else                                 glyphIdx = 2.0;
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
  vec3 finalFg = mix(vividColor, vec3(1.0, 0.98, 0.92), smoothstep(1.0, 2.3, peak));
  vec3 finalBg = uBgTint + min(cellColor, vec3(1.0)) * 0.09;

  gl_FragColor = vec4(mix(finalBg, finalFg, mask), 1.0);
}
`;

export function createAsciiShaderDefinition() {
  return {
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      tAtlas: { value: null as THREE.Texture | null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCellSize: { value: new THREE.Vector2(6, 8) },
      uRampLen: { value: 18 },
      uAtlasCols: { value: 18 },
      uEdgeThreshold: { value: 0.22 },
      uEnableEdges: { value: 1 },
      uDitherStrength: { value: 0.45 },
      uBgTint: { value: new THREE.Vector3(0.012, 0.018, 0.048) },
    },
    vertexShader: ASCII_VERTEX_SHADER,
    fragmentShader: ASCII_FRAGMENT_SHADER,
  };
}
