import type { AsciiCharsetMode, AsciiColorMode, AsciiConfig } from '../types/config';

export interface ControlsCallbacks {
  onConfigChange(partial: Partial<AsciiConfig>): void;
  onLaunchFirework(): void;
  onToggleOrbit(): boolean;
}

const CHARSETS: readonly { id: AsciiCharsetMode; label: string }[] = [
  { id: 'detailed', label: 'Detailed' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'braille', label: 'Braille' },
  { id: 'classic', label: 'Classic' },
];

const COLOR_MODES: readonly { id: AsciiColorMode; label: string }[] = [
  { id: 'true', label: 'True' },
  { id: 'duotone', label: 'Duo' },
  { id: 'mono', label: 'Mono' },
];

/**
 * Minimal translucent HUD for switching the 4 glyph modes, color mode,
 * density, orbit toggle, and launching fireworks. Press 'H' to toggle visibility.
 */
export function createControlsUI(
  container: HTMLElement,
  initialConfig: Readonly<AsciiConfig>,
  callbacks: ControlsCallbacks,
  initialHidden = false,
): { dispose(): void } {
  const hud = document.createElement('div');
  hud.className = initialHidden ? 'hud hud-hidden' : 'hud';

  const hint = document.createElement('div');
  hint.className = initialHidden ? 'hud-hint hud-hidden' : 'hud-hint';
  hint.textContent = 'Drag / Arrows: orbit · Click / Space: firework · H: hide UI';

  const charsetGroup = document.createElement('div');
  charsetGroup.className = 'hud-group';
  const charsetButtons = new Map<AsciiCharsetMode, HTMLButtonElement>();

  for (const item of CHARSETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = item.id === initialConfig.charset ? 'hud-btn active' : 'hud-btn';
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      charsetButtons.forEach((b, k) => b.classList.toggle('active', k === item.id));
      callbacks.onConfigChange({ charset: item.id });
    });
    charsetButtons.set(item.id, btn);
    charsetGroup.appendChild(btn);
  }

  const div1 = document.createElement('span');
  div1.className = 'hud-divider';

  const colorGroup = document.createElement('div');
  colorGroup.className = 'hud-group';
  const colorButtons = new Map<AsciiColorMode, HTMLButtonElement>();

  for (const item of COLOR_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = item.id === initialConfig.colorMode ? 'hud-btn active' : 'hud-btn';
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      colorButtons.forEach((b, k) => b.classList.toggle('active', k === item.id));
      callbacks.onConfigChange({ colorMode: item.id });
    });
    colorButtons.set(item.id, btn);
    colorGroup.appendChild(btn);
  }

  const div2 = document.createElement('span');
  div2.className = 'hud-divider';

  const densityLabel = document.createElement('label');
  densityLabel.className = 'hud-label';
  const densityText = document.createElement('span');
  densityText.textContent = `${initialConfig.density}px`;
  const densityInput = document.createElement('input');
  densityInput.type = 'range';
  densityInput.className = 'hud-range';
  densityInput.min = '5';
  densityInput.max = '11';
  densityInput.step = '1';
  densityInput.value = String(initialConfig.density);
  densityInput.addEventListener('input', () => {
    const val = Number(densityInput.value);
    densityText.textContent = `${val}px`;
    callbacks.onConfigChange({ density: val });
  });
  densityLabel.append('Cell', densityInput, densityText);

  const div3 = document.createElement('span');
  div3.className = 'hud-divider';

  const actionGroup = document.createElement('div');
  actionGroup.className = 'hud-group';

  const orbitBtn = document.createElement('button');
  orbitBtn.type = 'button';
  orbitBtn.className = 'hud-btn active';
  orbitBtn.textContent = 'Orbit';
  orbitBtn.addEventListener('click', () => {
    const active = callbacks.onToggleOrbit();
    orbitBtn.classList.toggle('active', active);
  });

  const launchBtn = document.createElement('button');
  launchBtn.type = 'button';
  launchBtn.className = 'hud-btn';
  launchBtn.textContent = 'Firework';
  launchBtn.addEventListener('click', () => callbacks.onLaunchFirework());

  actionGroup.append(orbitBtn, launchBtn);

  hud.append(charsetGroup, div1, colorGroup, div2, densityLabel, div3, actionGroup);
  container.append(hint, hud);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'h' || e.key === 'H') {
      hud.classList.toggle('hud-hidden');
      hint.classList.toggle('hud-hidden');
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return {
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      hud.remove();
      hint.remove();
    },
  };
}
