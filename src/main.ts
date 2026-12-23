import * as THREE from 'three';
import './style.css';
import { DEFAULT_ASCII_CONFIG, SCENE_FAR } from './config/presets';
import { createAsciiPipeline } from './postprocessing/composer';
import { createNightCity } from './scene/city';
import { createFireworksSystem } from './scene/fireworks';
import { createNightSky } from './scene/sky';
import type { AsciiCharsetMode, AsciiColorMode, AsciiConfig } from './types/config';
import { createControlsUI } from './ui/controls';

function renderWebGLFallback(container: HTMLElement): void {
  const box = document.createElement('div');
  box.style.cssText =
    'display:grid;place-items:center;height:100%;padding:24px;text-align:center;line-height:1.6;';
  box.textContent =
    'WebGL2 tidak tersedia di browser ini. Aktifkan akselerasi hardware untuk menampilkan ASCII Night City & Fireworks.';
  container.replaceChildren(box);
}

function readUrlOverrides(base: AsciiConfig): { config: AsciiConfig; hideHud: boolean } {
  const params = new URLSearchParams(window.location.search);
  const config: AsciiConfig = { ...base };

  const charset = params.get('charset');
  if (
    charset === 'detailed' ||
    charset === 'blocks' ||
    charset === 'braille' ||
    charset === 'classic'
  ) {
    config.charset = charset as AsciiCharsetMode;
  }

  const colorMode = params.get('colorMode');
  if (colorMode === 'true' || colorMode === 'duotone' || colorMode === 'mono') {
    config.colorMode = colorMode as AsciiColorMode;
  }

  const density = Number(params.get('density'));
  if (Number.isFinite(density) && density >= 4 && density <= 16) {
    config.density = density;
  }

  const hideHud = params.get('hud') === '0';
  return { config, hideHud };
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
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    renderWebGLFallback(app);
    return;
  }

  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute(
    'aria-label',
    '3D ASCII Night City with colorful fireworks; drag or use arrow keys to orbit',
  );
  app.appendChild(canvas);

  const scene = new THREE.Scene();

  // 3/4 Elevated Aerial Perspective matching andrui Night City (FOCAL ~ 1.6 => vertical FOV ~ 62 deg)
  const camTarget = new THREE.Vector3(0, 2.0, 0);
  const camDist = 13.5;
  const baseYaw = 0.8;
  const basePitch = 0.22;

  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, SCENE_FAR + 10);

  const sky = createNightSky();
  const city = createNightCity();
  const fireworks = createFireworksSystem();
  scene.add(sky.group, city.group, fireworks.group);

  const { config: initialConfig, hideHud } = readUrlOverrides(DEFAULT_ASCII_CONFIG);
  const pipeline = createAsciiPipeline(renderer, scene, camera, initialConfig);

  const getDpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const getSubY = (charset: AsciiCharsetMode) => (charset === 'braille' ? 4 : 2);

  const syncLayout = () => {
    const w = app.clientWidth || window.innerWidth;
    const h = app.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    pipeline.resize(w, h, getDpr());
    fireworks.setSubViewportHeight(pipeline.rows * getSubY(pipeline.getConfig().charset));
  };
  syncLayout();

  // Interactive 3D Orbit with Exponential Inertia (andrui feel) + Click-to-Launch Fireworks
  const orbit = {
    yawOffset: 0,
    pitchOffset: 0,
    vx: 0,
    vy: 0,
    dragging: false,
    movedDist: 0,
    lastX: 0,
    lastY: 0,
    autoOrbit: true,
  };

  // Pre-allocated raycasting helpers for click-to-launch (zero per-click GC)
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const launchPlane = new THREE.Plane();
  const launchNormal = new THREE.Vector3();
  const launchTarget = new THREE.Vector3();

  const updateCameraPose = (elapsed: number) => {
    const yaw = baseYaw + elapsed * 0.045 + orbit.yawOffset;
    const pitch = Math.max(-0.08, Math.min(1.15, basePitch + orbit.pitchOffset));
    const cosP = Math.cos(pitch);
    camera.position.set(
      camTarget.x + camDist * Math.sin(yaw) * cosP,
      camTarget.y + camDist * Math.sin(pitch),
      camTarget.z + camDist * Math.cos(yaw) * cosP,
    );
    camera.lookAt(camTarget);
  };
  updateCameraPose(0);

  const launchAtScreenPoint = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    camera.getWorldDirection(launchNormal).negate();
    launchPlane.setFromNormalAndCoplanarPoint(launchNormal, camTarget);
    if (raycaster.ray.intersectPlane(launchPlane, launchTarget)) {
      launchTarget.x = Math.max(-9.5, Math.min(9.5, launchTarget.x));
      launchTarget.y = Math.max(4.6, Math.min(8.6, launchTarget.y));
      launchTarget.z = Math.max(-9.5, Math.min(9.5, launchTarget.z));
      fireworks.launchAt(launchTarget);
    } else {
      fireworks.launchAt();
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    orbit.dragging = true;
    orbit.movedDist = 0;
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;
    orbit.vx = 0;
    orbit.vy = 0;
    canvas.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!orbit.dragging) return;
    const dxPx = e.clientX - orbit.lastX;
    const dyPx = e.clientY - orbit.lastY;
    orbit.movedDist += Math.hypot(dxPx, dyPx);
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;

    const dx = dxPx * 0.008;
    const dy = dyPx * 0.006;
    orbit.yawOffset -= dx;
    orbit.pitchOffset = Math.max(-0.28, Math.min(0.88, orbit.pitchOffset + dy));
    orbit.vx = -dx * 36;
    orbit.vy = dy * 36;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!orbit.dragging) return;
    orbit.dragging = false;
    // Short click (not a drag) launches a 3D firework at the clicked sky location
    if (orbit.movedDist < 6) {
      launchAtScreenPoint(e.clientX, e.clientY);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      e.preventDefault();
      fireworks.launchAt();
      return;
    }
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [2.4, 0],
      ArrowRight: [-2.4, 0],
      ArrowUp: [0, -1.6],
      ArrowDown: [0, 1.6],
    };
    const impulse = arrows[e.key];
    if (!impulse) return;
    e.preventDefault();
    orbit.vx += impulse[0];
    orbit.vy += impulse[1];
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  const controls = createControlsUI(
    app,
    initialConfig,
    {
      onConfigChange(partial) {
        const w = app.clientWidth || window.innerWidth;
        const h = app.clientHeight || window.innerHeight;
        pipeline.updateConfig(partial, w, h, getDpr());
        fireworks.setSubViewportHeight(pipeline.rows * getSubY(pipeline.getConfig().charset));
      },
      onLaunchFirework() {
        fireworks.launchAt();
      },
      onToggleOrbit() {
        orbit.autoOrbit = !orbit.autoOrbit;
        return orbit.autoOrbit;
      },
    },
    hideHud,
  );

  const resizeObserver = new ResizeObserver(() => syncLayout());
  resizeObserver.observe(app);

  let visible = true;
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry ? entry.isIntersecting : true;
  });
  intersectionObserver.observe(app);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onContextLost = (e: Event) => {
    e.preventDefault();
    disposed = true;
    cancelAnimationFrame(rafId);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const clock = new THREE.Clock();
  let elapsed = 0;
  let orbitElapsed = 0;
  let rafId = 0;
  let disposed = false;

  const animate = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!visible) return;

    if (!reducedMotion.matches) {
      elapsed += dt;
      if (orbit.autoOrbit && !orbit.dragging) {
        orbitElapsed += dt;
      }
      fireworks.update(dt, elapsed);
      sky.syncBurstLights(fireworks.activeBursts);
      city.syncBurstLights(fireworks.activeBursts);
      sky.update(dt, elapsed);
      city.update(dt, elapsed);
    }

    if (!orbit.dragging) {
      orbit.yawOffset += orbit.vx * dt;
      orbit.vx *= Math.exp(-3.0 * dt);
      orbit.pitchOffset = Math.max(-0.28, Math.min(0.88, orbit.pitchOffset + orbit.vy * dt));
      orbit.vy *= Math.exp(-3.0 * dt);
      orbit.pitchOffset *= Math.exp(-1.1 * dt);
    }

    updateCameraPose(orbitElapsed);
    pipeline.render();
  };

  animate();

  window.addEventListener('beforeunload', () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    window.removeEventListener('keydown', onKeyDown);
    controls.dispose();
    sky.dispose();
    city.dispose();
    fireworks.dispose();
    pipeline.dispose();
    renderer.dispose();
  });
}

bootstrap();
