import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atlasSrc = readFileSync(resolve(root, 'src/ascii/glyphAtlas.ts'), 'utf8');
const shaderSrc = readFileSync(resolve(root, 'src/ascii/asciiShader.ts'), 'utf8');
const composerSrc = readFileSync(resolve(root, 'src/postprocessing/composer.ts'), 'utf8');
const presetsSrc = readFileSync(resolve(root, 'src/config/presets.ts'), 'utf8');

// Mirrors loop-free integer Bayer 4x4 in ASCII_QUAD_FRAGMENT_SHADER
function bayer4x4Int(cx, cy) {
  const x = cx & 3;
  const y = cy & 3;
  const x0 = x & 1;
  const y0 = y & 1;
  const x1 = x >> 1;
  const y1 = y >> 1;
  return y0 * 4 + (x0 ^ y0) * 8 + y1 + (x1 ^ y1) * 2;
}

// Mirrors Sobel angle bin mapping in ASCII_QUAD_FRAGMENT_SHADER
// slots: 96='|', 97='-', 98='/', 99='\\', 100='_'
function classifyEdgeSlot(gx, gy, cellW = 4, cellH = 7, invert = 0) {
  const gpx = gx / cellW;
  const gpy = gy / cellH;
  let a = Math.atan2(gpy, gpx);
  if (a < 0) a += Math.PI;
  const bin = Math.floor((a / Math.PI) * 4 + 0.5) & 3;
  if (bin === 0) return 96; // '|'
  if (bin === 2) return (gy > 0) === (invert === 0) ? 100 : 97; // '_' or '-'
  if (bin === 1) return 99; // '\\'
  return 98; // '/'
}

test('integer Bayer 4x4 formula matches canonical 4x4 matrix', () => {
  const expected = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      assert.equal(bayer4x4Int(x, y), expected[y][x], `mismatch at (${x}, ${y})`);
    }
  }
});

test('aspect-corrected Sobel edge classifier selects | - _ / \\ slots accurately', () => {
  assert.equal(classifyEdgeSlot(1, 0), 96); // vertical edge '|'
  assert.equal(classifyEdgeSlot(-1, 0), 96);
  assert.equal(classifyEdgeSlot(0, 1), 100); // lower horizontal edge '_'
  assert.equal(classifyEdgeSlot(0, -1), 97); // upper horizontal edge '-'
  assert.equal(classifyEdgeSlot(4, 7), 99); // diagonal '\\'
  assert.equal(classifyEdgeSlot(-4, 7), 98); // diagonal '/'
});

test('unified 32x12 atlas, GLSL3 texelFetch shader, and sub-cell composer invariants hold', () => {
  assert.match(atlasSrc, /canvas\.width = 32 \* cw/);
  assert.match(atlasSrc, /canvas\.height = 12 \* ch/);
  assert.match(atlasSrc, /texture\.flipY = false/);
  assert.match(atlasSrc, /357 \+ q/); // 16 quadrant blocks
  assert.match(atlasSrc, /373 \+ k/); // 3 pixel stipple shades

  assert.match(shaderSrc, /texelFetch\(/);
  assert.match(shaderSrc, /tone\(lum\(expose\(t\.rgb\)\)\) \+ t\.a \* 0\.35/);
  assert.match(shaderSrc, /spread > 0\.22/); // 2x2 quadrant block split
  assert.match(shaderSrc, /glslVersion: THREE\.GLSL3/);

  assert.match(composerSrc, /type: THREE\.HalfFloatType/);
  assert.match(composerSrc, /subSceneRT\.setSize\(cols \* sub\[0\], rows \* sub\[1\]\)/);
  assert.match(composerSrc, /subSceneRT\.dispose\(\)/);
  assert.match(composerSrc, /quadGeo\.dispose\(\)/);
  assert.match(composerSrc, /quadMat\.dispose\(\)/);

  assert.match(presetsSrc, /RAMP_DETAILED/);
  assert.match(presetsSrc, /charset: 'detailed'/);
});
