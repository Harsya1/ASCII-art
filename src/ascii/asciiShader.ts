import * as THREE from 'three';

export const ASCII_QUAD_VERTEX_SHADER = /* glsl */ `
out vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * WebGL2 GLSL 300 es 4-mode ASCII / Quadrant-Blocks / Braille post-processing shader.
 * Reads exact sub-cell texels from an HDR HalfFloat scene target (RGB = linear HDR,
 * A = normalized depth 1 - dist/FAR), applies filmic exposure + gamma, then renders
 * from the unified 32x12 glyph atlas via exact integer texelFetch.
 */
export const ASCII_QUAD_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp int;

uniform sampler2D uScene;
uniform sampler2D uAtlas;
uniform vec2 uCell;
uniform vec2 uSub;
uniform int uMode;       // 0 = ramp+edges, 1 = braille (2x4), 2 = quadrant blocks+shades (2x2)
uniform int uColorMode;  // 0 = mono, 1 = duotone, 2 = true color
uniform int uRampN;
uniform int uInvert;
uniform vec3 uInk;
uniform vec3 uInk2;
uniform vec3 uBg;
uniform float uEdge;
uniform float uDither;
uniform float uContrast;
uniform float uExposure;
uniform float uBackdrop;

out vec4 fragColor;

const float PI = 3.14159265;

vec3 expose(vec3 linearRgb) {
  vec3 c = max(linearRgb, 0.0);
  c = 1.0 - exp(-c * uExposure);
  return pow(c, vec3(0.4545));
}

float lum(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float tone(float l) {
  l = clamp((l - 0.1) / 0.9, 0.0, 1.0);
  l = clamp((l - 0.5) * uContrast + 0.5, 0.0, 1.0);
  return uInvert == 1 ? 1.0 - l : l;
}

// Loop-free integer 4x4 Bayer threshold in (0, 1)
float bayer(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int x0 = x & 1;
  int y0 = y & 1;
  int x1 = x >> 1;
  int y1 = y >> 1;
  int v = y0 * 4 + (x0 ^ y0) * 8 + y1 + (x1 ^ y1) * 2;
  return (float(v) + 0.5) / 16.0;
}

float fetchGlyph(int idx, ivec2 localPx, ivec2 cell) {
  return texelFetch(
    uAtlas,
    ivec2((idx % 32) * cell.x + localPx.x, (idx / 32) * cell.y + localPx.y),
    0
  ).a;
}

vec3 paint(vec3 c, float l) {
  if (uColorMode == 2) {
    float m = max(c.r, max(c.g, c.b));
    return mix(c, c / max(m, 0.06), 0.6);
  }
  if (uColorMode == 1) {
    return mix(uInk2, uInk, l);
  }
  return uInk;
}

void main() {
  ivec2 cell = max(ivec2(round(uCell)), ivec2(1));
  ivec2 sub = max(ivec2(round(uSub)), ivec2(1));
  ivec2 fc = ivec2(gl_FragCoord.xy);
  ivec2 cb = fc / cell;
  // Flip local Y so row 0 of canvas atlas maps to top of cell on screen
  ivec2 l = ivec2(fc.x - cb.x * cell.x, cell.y - 1 - (fc.y - cb.y * cell.y));
  ivec2 base = cb * sub;
  ivec2 sceneMax = textureSize(uScene, 0) - ivec2(1);

  vec3 s[8];
  float L[8];
  vec3 avg = vec3(0.0);
  int n = max(sub.x * sub.y, 1);

  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 2; i++) {
      int k = j * 2 + i;
      if (i < sub.x && j < sub.y) {
        ivec2 sp = clamp(base + ivec2(i, j), ivec2(0), sceneMax);
        vec3 c = expose(texelFetch(uScene, sp, 0).rgb);
        s[k] = c;
        L[k] = tone(lum(c));
        avg += c;
      } else {
        s[k] = vec3(0.0);
        L[k] = 0.0;
      }
    }
  }
  avg /= float(n);
  float La = tone(lum(avg));
  vec3 bg = mix(uBg, uColorMode == 2 ? avg : uBg, uBackdrop);

  vec3 col;

  if (uMode == 2) {
    // 2x2 Quadrant Blocks + Bayer Shade Dithering (2 independent colors per sharp cell!)
    vec3 q0 = s[2];
    vec3 q1 = s[3];
    vec3 q2 = s[0];
    vec3 q3 = s[1];
    float a0 = tone(lum(q0));
    float a1 = tone(lum(q1));
    float a2 = tone(lum(q2));
    float a3 = tone(lum(q3));
    float m = (a0 + a1 + a2 + a3) * 0.25;
    float spread = max(max(a0, a1), max(a2, a3)) - min(min(a0, a1), min(a2, a3));

    vec3 fcol;
    vec3 bcol;
    int idx;
    vec3 cavg = uColorMode == 2 ? avg : mix(uInk2, uInk, La);
    if (uColorMode == 0) cavg = uInk * La;
    if (uColorMode == 1) cavg = mix(uBg, cavg, smoothstep(0.0, 0.2, La));

    if (spread > 0.22) {
      int bits =
        (a0 > m ? 1 : 0) |
        (a1 > m ? 2 : 0) |
        (a2 > m ? 4 : 0) |
        (a3 > m ? 8 : 0);

      vec3 f = vec3(0.0);
      vec3 b = vec3(0.0);
      float fn = 0.0;
      float bn = 0.0;
      float fl = 0.0;
      float bl = 0.0;

      if (a0 > m) { f += q0; fn += 1.0; fl += a0; } else { b += q0; bn += 1.0; bl += a0; }
      if (a1 > m) { f += q1; fn += 1.0; fl += a1; } else { b += q1; bn += 1.0; bl += a1; }
      if (a2 > m) { f += q2; fn += 1.0; fl += a2; } else { b += q2; bn += 1.0; bl += a2; }
      if (a3 > m) { f += q3; fn += 1.0; fl += a3; } else { b += q3; bn += 1.0; bl += a3; }

      f /= max(fn, 1.0);
      b /= max(bn, 1.0);
      fl /= max(fn, 1.0);
      bl /= max(bn, 1.0);

      if (uColorMode != 2) {
        f = uColorMode == 0 ? uInk * fl : mix(uInk2, uInk, fl);
        b = uColorMode == 0
          ? uInk * bl
          : mix(uBg, mix(uInk2, uInk, bl), smoothstep(0.0, 0.2, bl));
      }

      fcol = f;
      bcol = b;
      idx = 357 + bits;
    } else {
      float mx = max(cavg.r, max(cavg.g, cavg.b));
      fcol = uColorMode == 2
        ? (cavg / max(mx, 0.05)) * min(1.0, mx * 1.6 + 0.25)
        : (uColorMode == 1 ? mix(uInk2, uInk, min(1.0, La * 1.3 + 0.2)) : uInk);
      bcol = uBg;
      float tv = uColorMode == 2 ? mx / max(min(1.0, mx * 1.6 + 0.25), 0.05) : La;
      float dl = (bayer(cb) - 0.5) * uDither;
      int lv = int(clamp(floor(tv * 4.0 + 0.5 + dl), 0.0, 4.0));
      idx = lv == 0 ? 357 : (lv == 4 ? 372 : 372 + lv);
    }

    float g = fetchGlyph(idx, l, cell);
    col = mix(bcol, fcol, g);
    if (idx == 357) col = bcol;
  } else if (uMode == 1) {
    // 2x4 Braille dot matrix with ordered dithering
    int bitOf[8] = int[8](64, 128, 4, 32, 2, 16, 1, 8);
    int bits = 0;
    vec3 f = vec3(0.0);
    float fn = 0.0;
    for (int k = 0; k < 8; k++) {
      ivec2 sp = base + ivec2(k & 1, k >> 1);
      float th = mix(0.5, bayer(sp), uDither) * 0.92 + 0.03;
      if (L[k] > th) {
        bits |= bitOf[k];
        f += s[k];
        fn += 1.0;
      }
    }
    f = fn > 0.0 ? f / fn : avg;
    float g = fetchGlyph(101 + bits, l, cell);
    vec3 c = paint(f, max(La, 0.35));
    col = mix(bg, c, g);
  } else {
    // 70-step Detailed / 10-step Classic Ramp + organic Depth-Luminance Sobel edges
    vec2 tx = 1.0 / vec2(textureSize(uScene, 0));
    vec2 cc = (vec2(cb * sub) + vec2(sub) * 0.5) * tx;
    vec2 d = vec2(sub) * tx;

    float e[9];
    for (int j = 0; j < 3; j++) {
      for (int i = 0; i < 3; i++) {
        vec4 t = texture(uScene, cc + vec2(float(i - 1), float(j - 1)) * d);
        e[j * 3 + i] = tone(lum(expose(t.rgb))) + t.a * 0.35;
      }
    }

    float gx = (e[2] + 2.0 * e[5] + e[8]) - (e[0] + 2.0 * e[3] + e[6]);
    float gy = (e[6] + 2.0 * e[7] + e[8]) - (e[0] + 2.0 * e[1] + e[2]);
    vec2 gp = vec2(gx / float(cell.x), gy / float(cell.y));
    float G = length(vec2(gx, gy)) * 0.25;

    float dl = (bayer(cb) - 0.5) * uDither;
    int idx = int(clamp(La * float(uRampN - 1) + 0.5 + dl, 0.0, float(uRampN - 1)));
    float lv = La;
    vec3 src = avg;

    float localMax = max(e[4], max(max(e[1], e[7]), max(e[3], e[5])));
    if (uEdge > 0.0 && G > mix(0.9, 0.12, uEdge) && localMax > 0.12) {
      float a = atan(gp.y, gp.x);
      if (a < 0.0) a += PI;
      int bin = int(floor((a / PI) * 4.0 + 0.5)) & 3;
      if (bin == 0) {
        idx = 96; // '|'
      } else if (bin == 2) {
        idx = (gy > 0.0) == (uInvert == 0) ? 100 : 97; // '_' or '-'
      } else if (bin == 1) {
        idx = 99; // '\\'
      } else {
        idx = 98; // '/'
      }

      vec4 t2 = texture(uScene, cc + normalize(vec2(gx, gy)) * d);
      vec3 t2Col = expose(t2.rgb);
      vec3 bright = lum(t2Col) > lum(avg) ? t2Col : avg;
      src = uInvert == 1 ? (lum(t2Col) < lum(avg) ? t2Col : avg) : bright;
      lv = max(La, uInvert == 1 ? 0.75 : tone(lum(bright)));
    }

    float g = fetchGlyph(idx, l, cell);
    vec3 c = paint(src, lv);
    c *= uColorMode == 1 ? 1.0 : (0.5 + 0.5 * lv);
    col = mix(bg, c, g);
  }

  fragColor = vec4(col, 1.0);
}
`;

export function createAsciiQuadMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uScene: { value: null as THREE.Texture | null },
      uAtlas: { value: null as THREE.Texture | null },
      uCell: { value: new THREE.Vector2(4, 7) },
      uSub: { value: new THREE.Vector2(1, 2) },
      uMode: { value: 0 },
      uColorMode: { value: 2 },
      uRampN: { value: 70 },
      uInvert: { value: 0 },
      uInk: { value: new THREE.Color('#f1eee6') },
      uInk2: { value: new THREE.Color('#1d2430') },
      uBg: { value: new THREE.Color('#040309') },
      uEdge: { value: 0.3 },
      uDither: { value: 0.6 },
      uContrast: { value: 1.12 },
      uExposure: { value: 1.85 },
      uBackdrop: { value: 0.14 },
    },
    vertexShader: ASCII_QUAD_VERTEX_SHADER,
    fragmentShader: ASCII_QUAD_FRAGMENT_SHADER,
  });
}
