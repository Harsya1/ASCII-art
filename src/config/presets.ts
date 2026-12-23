import type { AsciiConfig, FireworkPalette } from '../types/config';

export const RAMP_DETAILED =
  " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

export const RAMP_CLASSIC = ' .:-=+*#%@';

export const SCENE_FAR = 46;

export const DEFAULT_ASCII_CONFIG: AsciiConfig = {
  charset: 'detailed',
  colorMode: 'true',
  density: 7,
  edges: 0.3,
  dither: 0.6,
  contrast: 1.12,
  exposure: 1.85,
  backdrop: 0.14,
  invert: false,
  ink: '#f1eee6',
  shadow: '#1d2430',
  background: '#040309',
};

export const FIREWORK_PALETTES: readonly FireworkPalette[] = [
  { name: 'Royal Gold & Sakura', colors: ['#FFF6D6', '#FFD166', '#FF4D8D'] },
  { name: 'Cyber Aqua & Amethyst', colors: ['#E0FFFF', '#00F5D4', '#5A7DFF', '#D946EF'] },
  { name: 'Festival Crimson & Amber', colors: ['#FFF0C2', '#FF9F1C', '#FF2A54'] },
  { name: 'Emerald & Ice', colors: ['#FFFFFF', '#06D6A0', '#4CC9F0'] },
  { name: 'Sunset Peach & Violet', colors: ['#FFE8D6', '#FF7B54', '#C77DFF'] },
];
