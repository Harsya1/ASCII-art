import * as THREE from 'three';

/**
 * Ping-pong grid-resolution temporal memory target (Milestone 4).
 * Smooths per-cell luminance/color with fast attack and slow decay
 * to prevent sub-pixel flickering and create organic firework afterglow.
 */
export class TemporalMemoryGrid {
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private activeIndex = 0;

  constructor(cols = 1, rows = 1) {
    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.targets = [
      new THREE.WebGLRenderTarget(cols, rows, opts),
      new THREE.WebGLRenderTarget(cols, rows, opts),
    ];
  }

  public setGridSize(cols: number, rows: number): void {
    const safeCols = Math.max(1, Math.floor(cols));
    const safeRows = Math.max(1, Math.floor(rows));
    this.targets[0].setSize(safeCols, safeRows);
    this.targets[1].setSize(safeCols, safeRows);
  }

  public get currentTexture(): THREE.Texture {
    return this.targets[this.activeIndex].texture;
  }

  public swap(): void {
    this.activeIndex = 1 - this.activeIndex;
  }

  public dispose(): void {
    this.targets[0].dispose();
    this.targets[1].dispose();
  }
}
