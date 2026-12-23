import * as THREE from 'three';
import { createAsciiQuadMaterial } from '../ascii/asciiShader';
import { buildUnifiedGlyphAtlas, type UnifiedAtlasResult } from '../ascii/glyphAtlas';
import { RAMP_CLASSIC, RAMP_DETAILED } from '../config/presets';
import type { AsciiCharsetMode, AsciiColorMode, AsciiConfig } from '../types/config';

export interface AsciiPipeline {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellH: number;
  render(): void;
  resize(containerWidth: number, containerHeight: number, dpr: number): void;
  updateConfig(partial: Partial<AsciiConfig>, containerWidth: number, containerHeight: number, dpr: number): void;
  getConfig(): Readonly<AsciiConfig>;
  dispose(): void;
}

function getModeIndex(charset: AsciiCharsetMode): number {
  if (charset === 'braille') return 1;
  if (charset === 'blocks') return 2;
  return 0;
}

function getSubSampling(mode: number): [number, number] {
  if (mode === 1) return [2, 4];
  if (mode === 2) return [2, 2];
  return [1, 2];
}

function getColorModeIndex(colorMode: AsciiColorMode): number {
  if (colorMode === 'true') return 2;
  if (colorMode === 'duotone') return 1;
  return 0;
}

function getRampForCharset(charset: AsciiCharsetMode): string {
  if (charset === 'classic') return RAMP_CLASSIC;
  return RAMP_DETAILED;
}

function parseHexSRGB(hex: string, target: THREE.Color): void {
  // Match raw sRGB values expected directly by the GLSL3 ASCII shader (no linear conversion)
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const n = Number.parseInt(clean.slice(0, 6), 16) || 0;
  target.setRGB(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Exact sub-cell Three.js WebGL2 ASCII pipeline:
 * 1. Renders the 3D Three.js scene into a HalfFloat sub-cell FBO (cols*sub.x x rows*sub.y)
 *    with normalized depth packed into fragColor.a.
 * 2. Renders a full-screen GLSL3 quad fetching exact integer texels + unified 32x12 glyph atlas
 *    onto a canvas sized to exact integer multiples (cols*cellW x rows*cellH).
 */
export function createAsciiPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialConfig: AsciiConfig,
): AsciiPipeline {
  const config: AsciiConfig = { ...initialConfig };

  const subSceneRT = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMat = createAsciiQuadMaterial();
  const quadMesh = new THREE.Mesh(quadGeo, quadMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  let atlas: UnifiedAtlasResult | null = null;
  let cols = 1;
  let rows = 1;
  let cellW = 4;
  let cellH = 7;

  const syncVisualUniforms = () => {
    const mode = getModeIndex(config.charset);
    const sub = getSubSampling(mode);
    quadMat.uniforms.uScene.value = subSceneRT.texture;
    quadMat.uniforms.uCell.value.set(cellW, cellH);
    quadMat.uniforms.uSub.value.set(sub[0], sub[1]);
    quadMat.uniforms.uMode.value = mode;
    quadMat.uniforms.uColorMode.value = getColorModeIndex(config.colorMode);
    quadMat.uniforms.uInvert.value = config.invert ? 1 : 0;
    parseHexSRGB(config.ink, quadMat.uniforms.uInk.value as THREE.Color);
    parseHexSRGB(config.shadow, quadMat.uniforms.uInk2.value as THREE.Color);
    parseHexSRGB(config.background, quadMat.uniforms.uBg.value as THREE.Color);
    quadMat.uniforms.uEdge.value = config.edges;
    quadMat.uniforms.uDither.value = config.dither;
    quadMat.uniforms.uContrast.value = config.contrast;
    quadMat.uniforms.uExposure.value = config.exposure;
    quadMat.uniforms.uBackdrop.value = config.backdrop;
  };

  const rebuildLayout = (containerWidth: number, containerHeight: number, dpr: number) => {
    if (containerWidth <= 0 || containerHeight <= 0) return;

    const safeDpr = Math.min(Math.max(dpr, 1), 2);
    const mode = getModeIndex(config.charset);
    const sub = getSubSampling(mode);
    const ramp = getRampForCharset(config.charset);

    const nextCh = Math.max(4, Math.round(config.density * safeDpr));
    const nextCw = Math.max(3, Math.round(nextCh * 0.6));
    const nextCols = Math.max(1, Math.floor((containerWidth * safeDpr) / nextCw));
    const nextRows = Math.max(1, Math.floor((containerHeight * safeDpr) / nextCh));

    const pixelW = nextCols * nextCw;
    const pixelH = nextRows * nextCh;

    const needAtlas =
      !atlas ||
      atlas.cellW !== nextCw ||
      atlas.cellH !== nextCh ||
      atlas.rampLen !== Array.from(ramp).slice(0, 96).length;

    cols = nextCols;
    rows = nextRows;
    cellW = nextCw;
    cellH = nextCh;

    // Exact integer cell canvas size (zero sub-pixel stretch or drift)
    renderer.setPixelRatio(1);
    renderer.setSize(pixelW, pixelH, false);
    renderer.domElement.style.width = `${pixelW / safeDpr}px`;
    renderer.domElement.style.height = `${pixelH / safeDpr}px`;

    camera.aspect = pixelW / pixelH;
    camera.updateProjectionMatrix();

    subSceneRT.setSize(cols * sub[0], rows * sub[1]);

    if (needAtlas) {
      if (atlas) atlas.texture.dispose();
      atlas = buildUnifiedGlyphAtlas(cellW, cellH, ramp);
      quadMat.uniforms.uAtlas.value = atlas.texture;
      quadMat.uniforms.uRampN.value = atlas.rampLen;
    }

    syncVisualUniforms();
  };

  const render = () => {
    // Pass 1: Render full 3D Three.js scene into exact sub-cell HalfFloat FBO
    renderer.setRenderTarget(subSceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 2: Full-screen GLSL3 ASCII / Quadrant-Blocks / Braille quad to screen
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCamera);
  };

  return {
    get cols() {
      return cols;
    },
    get rows() {
      return rows;
    },
    get cellW() {
      return cellW;
    },
    get cellH() {
      return cellH;
    },
    render,
    resize: rebuildLayout,
    updateConfig(partial, containerWidth, containerHeight, dpr) {
      const needsLayout =
        (partial.charset !== undefined && partial.charset !== config.charset) ||
        (partial.density !== undefined && partial.density !== config.density);

      Object.assign(config, partial);
      if (needsLayout) {
        rebuildLayout(containerWidth, containerHeight, dpr);
      } else {
        syncVisualUniforms();
      }
    },
    getConfig() {
      return config;
    },
    dispose() {
      if (atlas) {
        atlas.texture.dispose();
        atlas = null;
      }
      subSceneRT.dispose();
      quadGeo.dispose();
      quadMat.dispose();
      quadScene.clear();
    },
  };
}
