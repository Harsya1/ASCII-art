import * as THREE from 'three';

export interface UnifiedAtlasResult {
  texture: THREE.CanvasTexture;
  rampLen: number;
  cellW: number;
  cellH: number;
}

/**
 * Builds a unified 32x12 glyph atlas (384 slots) matching the andrui layout:
 * - Slots   0..95 : luminance ramp (70-char detailed or 10-char classic)
 * - Slots  96..100: directional edge glyphs ('|', '-', '/', '\\', '_')
 * - Slots 101..356: all 256 2x4 Unicode Braille dot combinations
 * - Slots 357..372: all 16 2x2 quadrant block masks (2 colors per cell)
 * - Slots 373..375: 3 crisp pixel-stipple shade tiles (light, medium, dark)
 */
export function buildUnifiedGlyphAtlas(
  cellW: number,
  cellH: number,
  ramp: string,
): UnifiedAtlasResult {
  const cw = Math.max(3, Math.round(cellW));
  const ch = Math.max(4, Math.round(cellH));

  const canvas = document.createElement('canvas');
  canvas.width = 32 * cw;
  canvas.height = 12 * ch;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for unified glyph atlas.');
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontPx = Math.min(ch * 0.92, cw / 0.58);
  ctx.font = `${fontPx}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace`;

  const putText = (slot: number, glyph: string) => {
    const ox = (slot % 32) * cw;
    const oy = Math.floor(slot / 32) * ch;
    ctx.fillText(glyph, ox + cw * 0.5, oy + ch * 0.54);
  };

  const rampChars = Array.from(ramp).slice(0, 96);
  rampChars.forEach((glyph, i) => putText(i, glyph));

  const edgeGlyphs = ['|', '-', '/', '\\', '_'];
  edgeGlyphs.forEach((glyph, i) => putText(96 + i, glyph));

  // 256 Braille 2x4 dot matrices (slots 101..356)
  const dotRadius = Math.max(1, Math.round(Math.min(cw * 0.3, ch * 0.17)));
  const brailleDots: readonly [number, number, number][] = [
    [0, 0, 1],
    [0, 1, 2],
    [0, 2, 4],
    [1, 0, 8],
    [1, 1, 16],
    [1, 2, 32],
    [0, 3, 64],
    [1, 3, 128],
  ];
  for (let mask = 0; mask < 256; mask++) {
    const slot = 101 + mask;
    const ox = (slot % 32) * cw;
    const oy = Math.floor(slot / 32) * ch;
    for (const [cx, cy, bit] of brailleDots) {
      if ((mask & bit) === 0) continue;
      const px = ox + Math.round(cw * (cx ? 0.72 : 0.28) - dotRadius * 0.5);
      const py = oy + Math.round(ch * (0.125 + 0.25 * cy) - dotRadius * 0.5);
      ctx.fillRect(px, py, dotRadius, dotRadius);
    }
  }

  // 16 2x2 Quadrant Blocks (slots 357..372)
  const hw = Math.round(cw * 0.5);
  const hh = Math.round(ch * 0.5);
  for (let q = 0; q < 16; q++) {
    const slot = 357 + q;
    const ox = (slot % 32) * cw;
    const oy = Math.floor(slot / 32) * ch;
    if (q & 1) ctx.fillRect(ox, oy, hw, hh);
    if (q & 2) ctx.fillRect(ox + hw, oy, cw - hw, hh);
    if (q & 4) ctx.fillRect(ox, oy + hh, hw, ch - hh);
    if (q & 8) ctx.fillRect(ox + hw, oy + hh, cw - hw, ch - hh);
  }

  // 3 Crisp Pixel-Stipple Shade Glyphs (slots 373..375: light 25%, medium 50%, dark 75%)
  const u = Math.max(1, Math.round(cw / 6));
  for (let k = 0; k < 3; k++) {
    const slot = 373 + k;
    const ox = (slot % 32) * cw;
    const oy = Math.floor(slot / 32) * ch;
    for (let py = 0; py < ch; py += u) {
      for (let px = 0; px < cw; px += u) {
        const a = Math.floor(px / u) & 1;
        const b = Math.floor(py / u) & 1;
        const on =
          k === 0
            ? a === 0 && b === 0
            : k === 1
              ? (a ^ b) === 0
              : !(a === 1 && b === 1);
        if (on) ctx.fillRect(ox + px, oy + py, u, u);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false; // Match top-down row indexing in texelFetch(uAtlas, ...)
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  return {
    texture,
    rampLen: rampChars.length,
    cellW: cw,
    cellH: ch,
  };
}
