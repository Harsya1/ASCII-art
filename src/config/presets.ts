import type { AsciiConfig, BloomConfig, FireworkPalette } from '../types/config';

export const DEFAULT_ASCII_CONFIG: AsciiConfig = {
  cellWidth: 4,
  cellHeight: 6,
  ramp: ' .,:;-~=+*vxo%#&W@',
  edgeChars: '-|/\\',
  edgeThreshold: 0.58,
  enableEdges: true,
  ditherStrength: 0.18,
  // Deep linear-sRGB velvet night tint (encoded to sRGB via OutputPass)
  bgTint: [0.0014, 0.0024, 0.0075],
};

export const DEFAULT_BLOOM_CONFIG: BloomConfig = {
  preStrength: 0.42,
  preRadius: 0.35,
  preThreshold: 0.82,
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
