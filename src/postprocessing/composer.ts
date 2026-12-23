import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createAsciiShaderDefinition } from '../ascii/asciiShader';
import { createPixelGlyphAtlas, type GlyphAtlasResult } from '../ascii/glyphAtlas';
import type { AsciiConfig, BloomConfig } from '../types/config';

export interface AsciiPipeline {
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;
  readonly asciiPass: ShaderPass;
  readonly outputPass: OutputPass;
  readonly atlas: GlyphAtlasResult;
  resize(width: number, height: number, dpr: number): void;
  updateAsciiConfig(config: Partial<AsciiConfig>, dpr: number): void;
  dispose(): void;
}

export function createAsciiPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  asciiConfig: AsciiConfig,
  bloomConfig: BloomConfig,
): AsciiPipeline {
  const config: AsciiConfig = {
    ...asciiConfig,
    bgTint: [...asciiConfig.bgTint],
  };

  // EffectComposer natively creates a HalfFloatType render target matched to renderer size * dpr
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const drawingSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(drawingSize);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, drawingSize.x), Math.max(1, drawingSize.y)),
    bloomConfig.preStrength,
    bloomConfig.preRadius,
    bloomConfig.preThreshold,
  );
  composer.addPass(bloomPass);

  let atlas = createPixelGlyphAtlas({
    ramp: config.ramp,
    edgeChars: config.edgeChars,
  });

  const asciiPass = new ShaderPass(createAsciiShaderDefinition());
  const applyAtlasUniforms = (currentAtlas: GlyphAtlasResult) => {
    asciiPass.uniforms.tAtlas.value = currentAtlas.texture;
    asciiPass.uniforms.uRampLen.value = currentAtlas.rampLen;
    asciiPass.uniforms.uAtlasCols.value = currentAtlas.cols;
  };
  applyAtlasUniforms(atlas);

  const applyScalarUniforms = (dpr: number) => {
    asciiPass.uniforms.uCellSize.value.set(
      Math.max(2, Math.round(config.cellWidth * dpr)),
      Math.max(2, Math.round(config.cellHeight * dpr)),
    );
    asciiPass.uniforms.uEdgeThreshold.value = config.edgeThreshold;
    asciiPass.uniforms.uEnableEdges.value = config.enableEdges ? 1 : 0;
    asciiPass.uniforms.uDitherStrength.value = config.ditherStrength;
    asciiPass.uniforms.uBgTint.value.set(...config.bgTint);
  };
  applyScalarUniforms(renderer.getPixelRatio());
  asciiPass.uniforms.uResolution.value.copy(drawingSize);
  composer.addPass(asciiPass);

  // Applies renderer.toneMapping (ACESFilmic) + Linear -> sRGB transfer
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  let currentDpr = renderer.getPixelRatio();
  let currentWidth = window.innerWidth;
  let currentHeight = window.innerHeight;

  const resize = (width: number, height: number, dpr: number) => {
    if (width <= 0 || height <= 0) return;

    const dprChanged = dpr !== currentDpr;
    const sizeChanged = width !== currentWidth || height !== currentHeight;

    if (dprChanged) {
      currentDpr = dpr;
      composer.setPixelRatio(dpr);
    }
    if (sizeChanged) {
      currentWidth = width;
      currentHeight = height;
      composer.setSize(width, height);
    }

    renderer.getDrawingBufferSize(drawingSize);
    asciiPass.uniforms.uResolution.value.copy(drawingSize);
    asciiPass.uniforms.uCellSize.value.set(
      Math.max(2, Math.round(config.cellWidth * dpr)),
      Math.max(2, Math.round(config.cellHeight * dpr)),
    );
  };

  return {
    composer,
    bloomPass,
    asciiPass,
    outputPass,
    get atlas() {
      return atlas;
    },
    resize,
    updateAsciiConfig(next, dpr) {
      const rampChanged = next.ramp !== undefined && next.ramp !== config.ramp;
      const edgeCharsChanged =
        next.edgeChars !== undefined && next.edgeChars !== config.edgeChars;

      Object.assign(config, next);
      if (next.bgTint) {
        config.bgTint = [...next.bgTint];
      }

      if (rampChanged || edgeCharsChanged) {
        const nextAtlas = createPixelGlyphAtlas({
          ramp: config.ramp,
          edgeChars: config.edgeChars,
        });
        atlas.texture.dispose();
        atlas = nextAtlas;
        applyAtlasUniforms(atlas);
      }

      applyScalarUniforms(dpr);
    },
    dispose() {
      atlas.texture.dispose();
      renderPass.dispose();
      bloomPass.dispose();
      asciiPass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
