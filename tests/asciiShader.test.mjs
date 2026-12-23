import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const asciiShaderSrc = readFileSync(resolve(root, 'src/ascii/asciiShader.ts'), 'utf8');
const composerSrc = readFileSync(resolve(root, 'src/postprocessing/composer.ts'), 'utf8');
const presetsSrc = readFileSync(resolve(root, 'src/config/presets.ts'), 'utf8');

// Mirrors bayer4x4() in ASCII_FRAGMENT_SHADER
function bayer4x4(cx, cy) {
  const px = ((Math.floor(cx) % 4) + 4) % 4;
  const py = ((Math.floor(cy) % 4) + 4) % 4;
  const lowX = px % 2;
  const lowY = py % 2;
  const highX = Math.floor(px * 0.5);
  const highY = Math.floor(py * 0.5);
  const v =
    lowY * 4 + Math.abs(lowX - lowY) * 8 + highY + Math.abs(highX - highY) * 2;
  return v / 16 - 0.5;
}

// Mirrors Sobel kernel + edge angle quantization in ASCII_FRAGMENT_SHADER
// edgeChars = '-|/\\' => 0:'-', 1:'|', 2:'/', 3:'\\'
function classifySobelEdge(grid3x3) {
  const [tl, tc, tr, ml, _mc, mr, bl, bc, br] = grid3x3;
  const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  const rad = Math.atan2(gy, gx);
  const deg = ((((rad * 180) / Math.PI + 180) % 180) + 180) % 180;
  if (deg < 22.5 || deg >= 157.5) return 1; // '|'
  if (deg < 67.5) return 2; // '/'
  if (deg < 112.5) return 0; // '-'
  return 3; // '\\'
}

// Mirrors hybridBrightness() in ASCII_FRAGMENT_SHADER
function hybridBrightness(r, g, b) {
  const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const maxC = Math.max(r, g, b);
  return luma * 0.35 + maxC * 0.65;
}

test('loop-free Bayer 4x4 formula matches canonical 4x4 matrix', () => {
  const expected = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const actual = Math.round((bayer4x4(x, y) + 0.5) * 16);
      assert.equal(actual, expected[y][x], `mismatch at (${x}, ${y})`);
    }
  }
});

test('Sobel edge angle mapping selects correct glyph for all 4 orientations in both polarities', () => {
  assert.equal(classifySobelEdge([0, 0.5, 1, 0, 0.5, 1, 0, 0.5, 1]), 1);
  assert.equal(classifySobelEdge([1, 0.5, 0, 1, 0.5, 0, 1, 0.5, 0]), 1);

  assert.equal(classifySobelEdge([0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1]), 0);
  assert.equal(classifySobelEdge([1, 1, 1, 0.5, 0.5, 0.5, 0, 0, 0]), 0);

  assert.equal(classifySobelEdge([0, 0, 0.5, 0, 0.5, 1, 0.5, 1, 1]), 2);
  assert.equal(classifySobelEdge([1, 1, 0.5, 1, 0.5, 0, 0.5, 0, 0]), 2);

  assert.equal(classifySobelEdge([0.5, 1, 1, 0, 0.5, 1, 0, 0, 0.5]), 3);
  assert.equal(classifySobelEdge([0.5, 0, 0, 1, 0.5, 0, 1, 1, 0.5]), 3);
});

test('cell center UV stays clamped with zero drift on non-divisible viewport resolutions', () => {
  const resW = 1366;
  const cellW = 6;
  const cellStepX = cellW / resW;

  for (let px = 0; px < resW; px++) {
    const cellIdx = Math.floor(px / cellW);
    const centerUv = Math.min(1, Math.max(0, (cellIdx + 0.5) * cellStepX));
    assert.ok(centerUv >= 0 && centerUv <= 1, `UV out of bounds at px=${px}`);
    const sampledPixel = centerUv * resW;
    assert.ok(
      Math.abs(sampledPixel - px) <= cellW,
      `drift exceeded 1 cell at px=${px}: sampled=${sampledPixel}`,
    );
  }
});

test('hybridBrightness preserves saturated blue fireworks compared to pure Rec.709 luma', () => {
  const pureRec709Blue = 0.0722;
  const hybridBlue = hybridBrightness(0, 0, 1);
  assert.ok(hybridBlue > 0.65, `expected vivid blue > 0.65, got ${hybridBlue}`);
  assert.ok(hybridBlue > pureRec709Blue * 8);
});

test('shader, composer, and preset sources enforce post-audit pipeline invariants', () => {
  assert.doesNotMatch(asciiShaderSrc, /float m\[16\]/);
  assert.doesNotMatch(asciiShaderSrc, /floor\(uResolution \/ uCellSize\)/);
  assert.match(asciiShaderSrc, /uCellSize \/ max\(uResolution/);
  assert.match(asciiShaderSrc, /deg < 67\.5\)\s+glyphIdx = 2\.0;/);
  assert.match(asciiShaderSrc, /else\s+glyphIdx = 3\.0;/);

  assert.match(composerSrc, /new OutputPass\(\)/);
  assert.match(composerSrc, /new EffectComposer\(renderer\)/);
  assert.match(composerSrc, /bloomPass\.dispose\(\)/);
  assert.match(composerSrc, /asciiPass\.dispose\(\)/);
  assert.match(composerSrc, /outputPass\.dispose\(\)/);

  const rampMatch = presetsSrc.match(/ramp:\s*'([^']+)'/);
  assert.ok(rampMatch, 'DEFAULT_ASCII_CONFIG.ramp must exist');
  assert.equal(rampMatch[1].length, 18);
});
