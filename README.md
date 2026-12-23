# ASCII Night City & 3D Fireworks

Real-time 3D aerial downtown night cityscape with colorful 3D fireworks rendered through an exact sub-cell WebGL2 (`GLSL 300 es`) **ASCII / 2×2 Quadrant-Block / Braille** post-processing pipeline built with **Three.js**, **TypeScript**, and **Vite**.

![Detailed True-Color ASCII Mode](./docs/screenshots/detailed.png)

## Render Modes

All four glyph modes share a single unified `32×12` GPU glyph atlas (`384` slots) and can be switched live via the HUD or URL query parameters:

| Detailed (70-Char ASCII · True Color) | Blocks (2×2 Quadrant Pixel · 2 Colors/Cell) |
| :---: | :---: |
| ![Detailed Mode](./docs/screenshots/detailed.png) | ![Blocks Mode](./docs/screenshots/blocks.png) |
| **Braille (2×4 Dot Matrix · True Color)** | **Duotone (70-Char ASCII · Editorial)** |
| ![Braille Mode](./docs/screenshots/braille.png) | ![Duotone Mode](./docs/screenshots/duotone.png) |

## Features

- **Exact Sub-Cell `texelFetch` Pipeline:** Renders the 3D scene directly into a `HalfFloatType` sub-cell FBO (`cols * sub.x × rows * sub.y`) with normalized depth (`1 - dist / FAR`) packed into `fragColor.a`, then snaps the display canvas to exact integer cell multiples (`cols * cw × rows * ch`) for zero UV drift and crisp pixel edges.
- **4 Live Glyph Modes & 3 Color Modes:**
  - `Detailed`: 70-step luminance ramp + 5 aspect-corrected organic depth-luminance Sobel edge glyphs (`| - / \ _`).
  - `Blocks`: 2×2 quadrant blocks (`16` masks) splitting high-contrast cells into **two independent colors per cell**, falling back to ordered Bayer 4×4 pixel stipples (`░ ▒ ▓ █`) on smooth gradients.
  - `Braille`: 2×4 dot matrix (`256` patterns) with ordered dithering.
  - `Classic`: 10-step retro ramp.
  - Color modes: `True`, `Duotone`, and `Mono`.
- **3D Aerial Downtown Cityscape:** 19×19 circular downtown cluster (`InstancedMesh` shafts, stepped setback crowns, and spires) with canyon ambient occlusion, glass specular, Fresnel rim lighting, warm/cool illuminated windows, blinking red rooftop beacons, glowing avenues with 2-axis crawling cars, and a warm dusk-to-indigo sky with moon and twinkling stars.
- **Zero-GC 3D Colorful Fireworks:** Pre-allocated `6,400`-particle Structure-of-Arrays pool using `CustomBlending` (`Add` RGB + `Max` Alpha) across **6 pyrotechnic patterns** (*Chrysanthemum*, *Peony*, *Willow*, *Saturn Ring*, *Crossette* mid-air split, and *Palm*) with ember trails and 6 dynamic burst lights illuminating rooftops and sky.
- **Interactive 3D Orbit & Controls:** Drag or use arrow keys to orbit with smooth exponential inertia, click anywhere in the sky (or press `Space`) to launch a 3D firework, and respects `prefers-reduced-motion` and viewport visibility (`IntersectionObserver`).

## Quick Start

```bash
npm install
npm run dev -- --host
```

Open `http://localhost:5173` in a WebGL2-capable browser.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on port `5173` |
| `npm test` | Run zero-dependency shader math & scene contract tests (`node --test`) |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run build` | Typecheck and build production bundle to `dist/` |
| `npm run preview` | Preview the production build locally |

## Controls & URL Presets

| Input | Action |
| :--- | :--- |
| **Drag / Arrow Keys** | Orbit 3D city camera with smooth inertia |
| **Click Sky / `Space`** | Launch a 3D colorful firework |
| **`H`** | Toggle HUD visibility |

You can also override startup settings via URL parameters:

```text
/?charset=blocks&colorMode=true&density=7&hud=0
```

Supported parameters:
- `charset`: `detailed` | `blocks` | `braille` | `classic`
- `colorMode`: `true` | `duotone` | `mono`
- `density`: `4`–`16` (cell height in CSS pixels; default `7`)
- `hud`: `0` to start with the HUD hidden

## Architecture

```text
src/
├── main.ts                      # WebGLRenderer, 3/4 orbit inertia, click-to-launch, observers
├── style.css                    # Crisp pixel canvas & translucent HUD styling
├── types/config.ts              # Shared TypeScript contracts
├── config/presets.ts            # Ramps, default ASCII params, curated firework palettes
├── ascii/
│   ├── glyphAtlas.ts            # Unified 32×12 CanvasTexture atlas (384 slots, flipY = false)
│   └── asciiShader.ts           # GLSL 300 es 4-mode texelFetch shader (exposure, Bayer, Sobel)
├── postprocessing/
│   └── composer.ts              # Exact sub-cell HalfFloat FBO & integer-cell canvas layout
├── scene/
│   ├── sky.ts                   # Warm dusk-to-indigo sky dome, moon, stars, burst halos
│   ├── city.ts                  # 19×19 downtown InstancedMesh skyline, canyon AO, street traffic
│   └── fireworks.ts             # Zero-GC 3D fireworks particle pool, 6 patterns, burst lights
└── ui/
    └── controls.ts              # Minimal floating HUD controls
```

## Credits

The sub-cell `texelFetch` pipeline, unified `32×12` 4-mode glyph atlas (`detailed`, `blocks`, `braille`, `classic`), and organic depth-luminance Sobel edge blending are inspired by Andrew Zhao's [andrui — ASCII Art: Night City](https://ui.zhaoandrew.me/ui/ascii-art-night-city).
