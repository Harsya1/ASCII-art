---
name: ascii-fireworks-city
description: Use when working on ascii-fireworks-city (Three.js).
---

# ascii-fireworks-city

Client-side Vite + TypeScript + Three.js (`WebGLRenderer`, WebGL2) project rendering animated, full-color, pixel-detailed ASCII art of fireworks over a night cityscape. All ASCII conversion runs on the GPU via `EffectComposer` post-processing rather than DOM `AsciiEffect`; `src/scene/*`, `src/ui/controls.ts`, and `src/ascii/memoryGrid.ts` currently hold typed module contracts ready for incremental implementation.

## Project Goals & Feature Architecture

- **Core goal:** Render a 60 FPS animated night cityscape with fireworks through a crisp, true-color pixel ASCII post-processing pipeline (`RESEARCH_THREEJS_ASCII_FIREWORKS_CITY.md` is the design reference; keep code as source of truth).
- **GPU ASCII pipeline (`src/postprocessing/composer.ts`, `src/ascii/`):** `RenderPass` into `EffectComposer`'s built-in `THREE.HalfFloatType` target → pre-ASCII `UnrealBloomPass` → custom `ShaderPass` (`ASCII_FRAGMENT_SHADER`) sampling a 2-row binarized `CanvasTexture` glyph atlas (`NearestFilter`, no mipmaps) → `OutputPass` (`ACESFilmicToneMapping` + Linear→sRGB).
- **Scene composition (`src/scene/`, `src/main.ts`):** Four decoupled `SceneModule` units (`sky`, `city`, `water`, `fireworks`) mounted on `scene`, updated per frame in fixed order (`sky` → `fireworks` → `city.syncBurstLights(fireworks.activeBursts)` → `city` → `water`) with `dt` clamped to `0.05s`.
- **Interactive HUD (`src/ui/controls.ts`):** Overlay controls bound through `ControlsCallbacks` (`onAsciiConfigChange`, `onLaunchFirework`, `onTogglePause`); respects `prefers-reduced-motion` on startup.

## Code Map

- `src/main.ts` — App bootstrap: `WebGLRenderer`, DPR cap (`<= 2`), camera, module wiring, resize sync, `beforeunload` disposal.
- `src/types/config.ts` — Shared contracts (`AsciiConfig`, `BloomConfig`, `BurstLightState`, `SceneModule`).
- `src/config/presets.ts` — Single source of truth for `DEFAULT_ASCII_CONFIG`, `DEFAULT_BLOOM_CONFIG`, `CELL_PRESETS`, and `FIREWORK_PALETTES`.
- `src/ascii/glyphAtlas.ts` — 2-row crisp pixel bitmap atlas builder (row 0 = luminance ramp, row 1 = Sobel edge glyphs `- | / \`).
- `src/ascii/asciiShader.ts` — GLSL shader implementing 2×2 average/peak cell sampling, hybrid brightness (`mix(luma709, maxRGB, 0.65)`), 4×4 Bayer dithering, Sobel edge override, and HDR white-hot core shift.
- `src/ascii/memoryGrid.ts` — Ping-pong `HalfFloatType` grid-resolution render target helper (not yet mounted in `composer.ts`).
- `src/postprocessing/composer.ts` — `EffectComposer` pass ordering, drawing-buffer resolution sync, and uniform updates.
- `src/scene/{sky,city,water,fireworks}.ts` — Scene subsystem modules (currently typed scaffolds implementing `SceneModule`).
- `src/ui/controls.ts` — HUD controls entry point (currently scaffolded).

## Invariants

- **GPU-only ASCII, `HalfFloatType` HDR target & `OutputPass`:** Keep `antialias: false` on `WebGLRenderer`, let `new EffectComposer(renderer)` allocate its native `HalfFloatType` RT, keep pre-ASCII `UnrealBloomPass` *before* `asciiPass`, and keep `OutputPass` last so `ACESFilmicToneMapping`, `toneMappingExposure`, and Linear→sRGB transfer actually run. Keep `bgTint` in linear-sRGB space.
- **Crisp pixel alignment:** Always set `uResolution` from `renderer.getDrawingBufferSize(...)` (physical pixels, not CSS pixels), snap `uCellSize` to `Math.max(2, Math.round(cell * dpr))`, keep `NearestFilter` + `generateMipmaps = false` on the glyph atlas, and preserve `image-rendering: pixelated` in `src/style.css`.
- **Color-preserving luminance:** Never replace `hybridBrightness` in `src/ascii/asciiShader.ts` with pure Rec.709 luma, or saturated blue/red fireworks collapse into dark dots.
- **2-row atlas UV contract:** `ASCII_FRAGMENT_SHADER` assumes a 2-row atlas (`atlasRow` `0.0` = ramp, `1.0` = 4-char edge set `- | / \`). Changing row count or edge char ordering requires updating both `src/ascii/glyphAtlas.ts` and `src/ascii/asciiShader.ts`.
- **Zero-GC animation loop & full disposal:** Pre-allocate buffers/pools inside scene modules (no per-frame `THREE.Geometry`/typed-array allocations in `update`) and dispose every GPU resource in each module's `dispose()`.
- **Strict TypeScript:** `tsconfig.json` enforces `strict`, `noUnusedLocals`, and `noUnusedParameters`; keep `tsc --noEmit` green.

## Commands & Verification

- Install: `npm install`
- Dev server: `npm run dev` (Vite on port `5173`)
- Test: `npm test` (`node --test tests/*.test.mjs` — shader math & contract invariants)
- Typecheck: `npm run typecheck` (`tsc --noEmit`)
- Production build (typecheck + bundle): `npm run build` (`tsc --noEmit && vite build`)
- Preview bundle: `npm run preview`

## Pitfalls

- **`EffectComposer.dispose()` does not dispose passes:** Explicitly call `.dispose()` on `renderPass`, `bloomPass`, `asciiPass`, and `outputPass` before `composer.dispose()` to avoid leaking `UnrealBloomPass`'s internal mip render targets.
- **Exact cell UV step (`uCellSize / uResolution`):** Never derive `cellStep` from `1.0 / floor(uResolution / uCellSize)` — non-divisible viewports (e.g. `1366×768`) drift up to 1 cell and sample past `UV = 1.0`.
- **Sobel `gy` sign vs diagonal glyphs:** `gy` is bottom-minus-top, so `deg ∈ [22.5, 67.5)` maps to `/` (`glyphIdx = 2.0`) and `[112.5, 157.5)` maps to `\` (`glyphIdx = 3.0`); covered by `npm test`.
- **Passing CSS pixels to `uResolution` blurs glyphs on HiDPI screens:** Always read `renderer.getDrawingBufferSize(...)` after resize, and guard against `0×0` viewports.
- **Three.js addon import paths:** Use `three/addons/postprocessing/...` (with `.js` suffix), matching `three@^0.175.0` package exports.

## Related Skills

When an installed companion skill conflicts with current code on disk, this verified `SKILL.md` takes precedence.

- `context7-mcp` *(optional, if installed in active harness)* — look up current Three.js or Vite APIs when extending post-processing passes or shaders.
- `impeccable` *(optional, if installed in active harness)* — polish layout, typography, and UX when building the HUD overlay in `src/ui/controls.ts`.

## References

- [RESEARCH_THREEJS_ASCII_FIREWORKS_CITY.md](../../../RESEARCH_THREEJS_ASCII_FIREWORKS_CITY.md) — Deep research spec for multi-pass pipeline, character ramps, 6 firework burst types, night city shader architecture, and curated palettes.
