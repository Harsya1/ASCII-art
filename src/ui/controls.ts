import type { AsciiConfig } from '../types/config';

export interface ControlsCallbacks {
  onAsciiConfigChange(partial: Partial<AsciiConfig>): void;
  onLaunchFirework(): void;
  onTogglePause(): void;
}

/**
 * Minimal interactive HUD / control panel (Milestone 5).
 */
export function createControlsUI(
  _container: HTMLElement,
  _initialConfig: AsciiConfig,
  _callbacks: ControlsCallbacks,
): { dispose(): void } {
  return {
    dispose() {
      // Milestone 5: tear down HUD listeners and DOM nodes
    },
  };
}
