import type { AsciiConfig, BloomConfig, FireworkPalette } from '../types/config';

export const DEFAULT_ASCII_CONFIG: AsciiConfig = {
  cellWidth: 6,
  cellHeight: 8,
  ramp: ' .,:;-~=+*vxo%#&W@',
  edgeChars: '-|/\\',
  edgeThreshold: 0.22,
  enableEdges: true,
  ditherStrength: 0.45,
  // Linear-sRGB midnight indigo (encoded to sRGB via OutputPass)
  bgTint: [0.002, 0.0035, 0.011],
};

export const DEFAULT_BLOOM_CONFIG: BloomConfig = {
  preStrength: 0.55,
  preRadius: 0.45,
  preThreshold: 0.72,
};

export const CELL_PRESETS = {
  micro: { cellWidth: 4, cellHeight: 6 },
  balanced: { cellWidth: 6, cellHeight: 8 },
  retro: { cellWidth: 8, cellHeight: 10 },
} as const;

export const FIREWORK_PALETTES: FireworkPalette[] = [
  { name: 'Royal Gold & Sakura', colors: ['#FFF7D6', '#FFD166', '#FF4D8D'] },
  { name: 'Cyber Aqua & Violet', colors: ['#E0FFFF', '#00F5D4', '#4361EE', '#B5179E'] },
  { name: 'Festival Crimson & Amber', colors: ['#FFF0C2', '#FF9F1C', '#FF2A54'] },
  { name: 'Emerald & Ice', colors: ['#FFFFFF', '#06D6A0', '#4CC9F0'] },
];
