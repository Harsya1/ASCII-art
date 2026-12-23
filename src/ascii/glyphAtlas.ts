import * as THREE from 'three';

export interface GlyphAtlasResult {
  texture: THREE.CanvasTexture;
  cols: number;
  rows: number;
  rampLen: number;
  cellW: number;
  cellH: number;
}

export interface GlyphAtlasOptions {
  ramp: string;
  edgeChars: string;
  cellW?: number;
  cellH?: number;
  font?: string;
  hardThreshold?: number;
}

/**
 * Hand-crafted crisp 5x7 pixel bitmap glyphs (1 = lit pixel, 0 = empty).
 * Ensures identical ultra-sharp pixel-art rendering across every OS/browser
 * without anti-alias blur or fat bold-monospace strokes.
 */
const PIXEL_FONT_5X7: Record<string, readonly string[]> = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00100', '00000'],
  '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
  ',': ['00000', '00000', '00000', '00000', '00000', '00100', '01000'],
  ':': ['00000', '00000', '00100', '00000', '00100', '00000', '00000'],
  ';': ['00000', '00000', '00100', '00000', '00100', '01000', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '~': ['00000', '00000', '01001', '10110', '00000', '00000', '00000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '*': ['00000', '10101', '01110', '11111', '01110', '10101', '00000'],
  v: ['00000', '00000', '10001', '10001', '01010', '00100', '00000'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  o: ['00000', '00000', '01110', '10001', '10001', '01110', '00000'],
  '%': ['11001', '11010', '00100', '01000', '10011', '00011', '00000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '&': ['01100', '10010', '01100', '10101', '10010', '01101', '00000'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  '@': ['01110', '10001', '10111', '10101', '10111', '10000', '01110'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '\\': ['10000', '01000', '01000', '00100', '00010', '00010', '00001'],
};

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  ch: string,
  originX: number,
  originY: number,
  cellW: number,
  cellH: number,
  font: string,
  hardThreshold: number,
): void {
  const bitmap = PIXEL_FONT_5X7[ch];
  if (bitmap) {
    // Center 5x7 glyph inside cellW x cellH with clean 1px pixel grid
    const ox = originX + Math.floor((cellW - 5) / 2);
    const oy = originY + Math.floor((cellH - 7) / 2);
    ctx.fillStyle = '#ffffff';
    for (let row = 0; row < 7; row++) {
      const line = bitmap[row];
      for (let col = 0; col < 5; col++) {
        if (line[col] === '1') {
          ctx.fillRect(ox + col, oy + row, 1, 1);
        }
      }
    }
    return;
  }

  // Fallback for custom user characters outside the built-in 5x7 table
  ctx.fillStyle = '#ffffff';
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, originX + cellW * 0.5, originY + cellH * 0.5 + 0.5);

  const img = ctx.getImageData(originX, originY, cellW, cellH);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const value = data[i] >= hardThreshold ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, originX, originY);
}

/**
 * Generates a crisp, pixel-detailed 2-row glyph atlas:
 * - Row 0: luminance ramp (dark -> bright)
 * - Row 1: directional Sobel edge glyphs ('-', '|', '/', '\\')
 */
export function createPixelGlyphAtlas({
  ramp,
  edgeChars,
  cellW = 6,
  cellH = 8,
  font = '7px monospace',
  hardThreshold = 120,
}: GlyphAtlasOptions): GlyphAtlasResult {
  const cols = Math.max(ramp.length, edgeChars.length);
  const rows = 2;

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for glyph atlas.');
  }

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < ramp.length; i++) {
    drawGlyph(ctx, ramp[i], i * cellW, 0, cellW, cellH, font, hardThreshold);
  }
  for (let i = 0; i < edgeChars.length; i++) {
    drawGlyph(ctx, edgeChars[i], i * cellW, cellH, cellW, cellH, font, hardThreshold);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  return { texture, cols, rows, rampLen: ramp.length, cellW, cellH };
}
