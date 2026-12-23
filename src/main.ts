import * as THREE from 'three';
import './style.css';
import { DEFAULT_ASCII_CONFIG, DEFAULT_BLOOM_CONFIG } from './config/presets';
import { createAsciiPipeline } from './postprocessing/composer';
import { createNightCity } from './scene/city';
import { createFireworksSystem } from './scene/fireworks';
import { createNightSky } from './scene/sky';
import { createNightWater } from './scene/water';
import { createControlsUI } from './ui/controls';

function renderWebGLFallback(container: HTMLElement): void {
  const box = document.createElement('div');
  box.style.cssText =
    'display:grid;place-items:center;height:100%;padding:24px;text-align:center;line-height:1.6;';
  box.textContent =
    'WebGL tidak tersedia di browser ini. Aktifkan akselerasi hardware untuk menampilkan ASCII Night City & Fireworks.';
  container.replaceChildren(box);
}

function bootstrap(): void {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Missing #app mount element.');
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
  } catch {
    renderWebGLFallback(app);
    return;
  }

  const getDpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const initWidth = Math.max(window.innerWidth, 1);
  const initHeight = Math.max(window.innerHeight, 1);
  const initDpr = getDpr();

  renderer.setPixelRatio(initDpr);
  renderer.setSize(initWidth, initHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#02040d');

  const camera = new THREE.PerspectiveCamera(
    54,
    initWidth / initHeight,
    0.1,
    600,
  );
  // Locked cinematic framing keeps pixel-detailed ASCII architecture 100% flicker-free
  camera.position.set(0, 10.5, 56);
  camera.lookAt(0, 16, -16);

  const sky = createNightSky();
  const city = createNightCity();
  const water = createNightWater(initWidth, initHeight, initDpr);
  const fireworks = createFireworksSystem();

  scene.add(sky.group, city.group, water.group, fireworks.group);

  const asciiConfig = {
    ...DEFAULT_ASCII_CONFIG,
    bgTint: [...DEFAULT_ASCII_CONFIG.bgTint] as [number, number, number],
  };
  const pipeline = createAsciiPipeline(
    renderer,
    scene,
    camera,
    asciiConfig,
    DEFAULT_BLOOM_CONFIG,
  );

  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const controls = createControlsUI(app, asciiConfig, {
    onAsciiConfigChange(partial) {
      pipeline.updateAsciiConfig(partial, getDpr());
    },
    onLaunchFirework() {
      fireworks.launchAt();
    },
    onTogglePause() {
      paused = !paused;
    },
  });

  const handleResize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = getDpr();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    water.resize(width, height, dpr);
    pipeline.resize(width, height, dpr);
  };
  window.addEventListener('resize', handleResize);

  const clock = new THREE.Clock();
  let elapsed = 0;
  let rafId = 0;
  let disposed = false;

  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!paused) {
      elapsed += dt;

      fireworks.update(dt, elapsed);
      sky.syncBurstLights(fireworks.activeBursts);
      city.syncBurstLights(fireworks.activeBursts);
      sky.update(dt, elapsed);
      city.update(dt, elapsed);
      water.update(dt, elapsed);
    }

    water.renderReflection(renderer, scene, camera);
    pipeline.composer.render(dt);
  };

  animate();

  window.addEventListener('beforeunload', () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', handleResize);
    controls.dispose();
    sky.dispose();
    city.dispose();
    water.dispose();
    fireworks.dispose();
    pipeline.dispose();
    renderer.dispose();
  });
}

bootstrap();
