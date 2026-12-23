import * as THREE from 'three';
import './style.css';
import { DEFAULT_ASCII_CONFIG, DEFAULT_BLOOM_CONFIG } from './config/presets';
import { createAsciiPipeline } from './postprocessing/composer';
import { createNightCity } from './scene/city';
import { createFireworksSystem } from './scene/fireworks';
import { createNightSky } from './scene/sky';
import { createNightWater } from './scene/water';
import { createControlsUI } from './ui/controls';

function bootstrap(): void {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Missing #app mount element.');
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
  });
  const getDpr = () => Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(getDpr());
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#02040d');

  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    1000,
  );
  camera.position.set(0, 14, 48);
  camera.lookAt(0, 12, 0);

  // Scene modules (implemented across Milestones 2-4)
  const sky = createNightSky();
  const city = createNightCity();
  const water = createNightWater();
  const fireworks = createFireworksSystem();

  scene.add(sky.group, city.group, water.group, fireworks.group);

  const asciiConfig = { ...DEFAULT_ASCII_CONFIG };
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
    const dpr = getDpr();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    pipeline.resize(width, height, dpr);
  };
  window.addEventListener('resize', handleResize);

  const clock = new THREE.Clock();
  let elapsed = 0;

  const animate = () => {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!paused) {
      elapsed += dt;
      sky.update(dt, elapsed);
      fireworks.update(dt, elapsed);
      city.syncBurstLights(fireworks.activeBursts);
      city.update(dt, elapsed);
      water.update(dt, elapsed);
    }
    pipeline.composer.render(dt);
  };

  animate();

  window.addEventListener('beforeunload', () => {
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
