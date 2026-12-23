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
 * Generates a crisp, pixel-detailed 2-row glyph atlas:
 * - Row 0: luminance ramp (dark -> bright)
 * - Row 1: directional Sobel edge glyphs ('-', '|', '/', '\\')
 */
export function createPixelGlyphAtlas({
  ramp,
  edgeChars,
  cellW = 8,
  cellH = 10,
  font = 'bold 9px monospace',
  hardThreshold = 110,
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

  ctx.fillStyle = '#ffffff';
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < ramp.length; i++) {
    ctx.fillText(ramp[i], i * cellW + cellW * 0.5, cellH * 0.5 + 0.5);
  }
  for (let i = 0; i < edgeChars.length; i++) {
    ctx.fillText(edgeChars[i], i * cellW + cellW * 0.5, cellH + cellH * 0.5 + 0.5);
  }

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const value = data[i] >= hardThreshold ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  return { texture, cols, rows, rampLen: ramp.length, cellW, cellH };
}
