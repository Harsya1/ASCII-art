import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createAsciiShaderDefinition } from '../ascii/asciiShader';
import { createPixelGlyphAtlas, type GlyphAtlasResult } from '../ascii/glyphAtlas';
import type { AsciiConfig, BloomConfig } from '../types/config';

export interface AsciiPipeline {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  asciiPass: ShaderPass;
  atlas: GlyphAtlasResult;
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
  const drawingSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(drawingSize);

  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, drawingSize.x),
    Math.max(1, drawingSize.y),
    {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    },
  );

  const composer = new EffectComposer(renderer, renderTarget);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(drawingSize.x, drawingSize.y),
    bloomConfig.preStrength,
    bloomConfig.preRadius,
    bloomConfig.preThreshold,
  );
  composer.addPass(bloomPass);

  const atlas = createPixelGlyphAtlas({
    ramp: asciiConfig.ramp,
    edgeChars: asciiConfig.edgeChars,
  });

  const asciiPass = new ShaderPass(createAsciiShaderDefinition());
  asciiPass.uniforms.tAtlas.value = atlas.texture;
  asciiPass.uniforms.uRampLen.value = atlas.rampLen;
  asciiPass.uniforms.uAtlasCols.value = atlas.cols;
  asciiPass.uniforms.uEdgeThreshold.value = asciiConfig.edgeThreshold;
  asciiPass.uniforms.uEnableEdges.value = asciiConfig.enableEdges ? 1 : 0;
  asciiPass.uniforms.uDitherStrength.value = asciiConfig.ditherStrength;
  asciiPass.uniforms.uBgTint.value.set(...asciiConfig.bgTint);
  composer.addPass(asciiPass);

  const syncResolution = (width: number, height: number, dpr: number) => {
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    const buf = new THREE.Vector2();
    renderer.getDrawingBufferSize(buf);
    asciiPass.uniforms.uResolution.value.copy(buf);
    asciiPass.uniforms.uCellSize.value.set(
      Math.max(2, Math.round(asciiConfig.cellWidth * dpr)),
      Math.max(2, Math.round(asciiConfig.cellHeight * dpr)),
    );
  };

  syncResolution(window.innerWidth, window.innerHeight, renderer.getPixelRatio());

  return {
    composer,
    bloomPass,
    asciiPass,
    atlas,
    resize: syncResolution,
    updateAsciiConfig(next, dpr) {
      Object.assign(asciiConfig, next);
      asciiPass.uniforms.uCellSize.value.set(
        Math.max(2, Math.round(asciiConfig.cellWidth * dpr)),
        Math.max(2, Math.round(asciiConfig.cellHeight * dpr)),
      );
      asciiPass.uniforms.uEdgeThreshold.value = asciiConfig.edgeThreshold;
      asciiPass.uniforms.uEnableEdges.value = asciiConfig.enableEdges ? 1 : 0;
      asciiPass.uniforms.uDitherStrength.value = asciiConfig.ditherStrength;
      asciiPass.uniforms.uBgTint.value.set(...asciiConfig.bgTint);
    },
    dispose() {
      atlas.texture.dispose();
      renderTarget.dispose();
      composer.dispose();
    },
  };
}
