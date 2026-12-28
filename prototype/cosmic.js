import * as THREE from 'three';
import { BOTS, createItems } from './data.js';
import { createRandom } from './random.js';
import { createField, FIELD_MIN } from './cosmic/field.js';
import { createNoiseVolume } from './cosmic/noiseVolume.js';
import { buildWorld } from './cosmic/items.js';
import {
  buildParticleGeometry,
  buildStarGeometry,
  buildItemGeometry,
  buildBirthStreakGeometry,
  buildFilamentGeometry,
  buildGemGeometry,
  buildTrailGeometry,
  buildOrbitGeometry,
  buildSunGeometry
} from './cosmic/geometry.js';
import { blendLayout, planetCenter, itemSystemPosition, boundPosition, freePosition, orbitLinePoints } from './cosmic/orbits.js';
import { createFraming } from './cosmic/framing.js';
import { IN_PROGRESS_BY_BOT } from './cosmic/live.js';
import { createOverlay } from './cosmic/overlay.js';
import { assignBirths, botLevels, replayDate, formatReplayDate, REPLAY_END } from './cosmic/replay.js';
import { createIntro } from './cosmic/intro.js';
import { createPerf } from './cosmic/perf.js';
import { createPipeline } from './cosmic/pipeline.js';
import { createQualityController, PRESETS, QUALITY_MODES, QUALITY_LABELS } from './cosmic/quality.js';
import { pixelIcon } from './cosmic/icons.js';
import * as shaders from './cosmic/shaders.js';

const FIELD_OF_VIEW = 36;
const BASE_DISTANCE = 4.3;
const PARTICLE_COUNT = PRESETS.alta.particles;
const STAR_COUNT = 4200;
const FILAMENT_SEGMENTS = 22;
const AUTO_SPIN = 0.055;
const MORPH_SECONDS = 2.8;
const REPLAY_SECONDS = 13;
const REDUCED_REPLAY_SECONDS = 4.5;
const REDUCED_REPLAY_STEPS = 12;
const REPLAY_ZOOM_START = 0.8;
const REPLAY_ZOOM_SPAN = 0.92;
const FLY_SPAN = 0.045;
const INTRO_STORAGE_KEY = 'botgalaxy.intro';
const QUALITY_STORAGE_KEY = 'botgalaxy.quality';
const LABELS_STORAGE_KEY = 'botgalaxy.labels';
const FULL_PARTICLE_COUNT = 380000;
const IDLE_AFTER_MS = 4000;
const IDLE_FRAME_MS = 1000 / 30;
const BLURRED_FRAME_MS = 1000 / 15;
const PITCH_BRAIN = 0.14;
const PITCH_GALAXY = 0.52;
const PITCH_SYSTEM = 0.46;
const TRAIL_LENGTH = 9;
const ORBIT_SEGMENTS = 160;
const LAYOUTS = ['brain', 'galaxy', 'system'];
const FIT_FILL = Number(new URLSearchParams(location.search).get('fill') ?? 0.86);
const FIT_SMOOTHING = 5;
const PANEL_GAP = 16;
const FIT_SAMPLE_STRIDE = 420;

const query = new URLSearchParams(location.search);
const isStill = query.has('still');
if (isStill) document.documentElement.classList.add('is-still');
const timeOffset = Number(query.get('t') ?? 0);

const container = document.getElementById('stage');
const growButton = document.getElementById('grow');
const growLabel = document.getElementById('grow-label');
const replayHud = document.getElementById('replay');
const replayDateLabel = document.getElementById('replay-date');
const replayFill = document.getElementById('replay-fill');
const replayTrack = document.getElementById('replay-track');
const replayPause = document.getElementById('replay-pause');
const replaySkip = document.getElementById('replay-skip');
const introCanvas = document.getElementById('intro');
const introHint = document.getElementById('intro-hint');
const introToggle = document.getElementById('intro-enabled');
const qualityButton = document.getElementById('quality');
const labelsButton = document.getElementById('labels');
const labelsLabel = document.getElementById('labels-label');
const qualityLabel = document.getElementById('quality-label');
const rootElement = document.documentElement;
const layoutButtons = [...document.querySelectorAll('#layouts button')];
const agora = document.getElementById('agora');
const card = document.getElementById('card');
const obstacleElements = [agora, card, document.getElementById('layouts'), document.getElementById('toolbar')];
const ring = document.getElementById('ring');
const selectionRing = document.getElementById('selection-ring');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 1);
container.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 400);
const random = createRandom(7);
const now = Date.now();

const field = createField();
const noiseTexture = createNoiseVolume();
const items = createItems(now, IN_PROGRESS_BY_BOT);
const world = buildWorld(field, items, random, now);
const nodes = world.nodes;
const timeline = assignBirths(nodes, now);
const firstNode = nodes.reduce((best, node, index) => (node.birth < nodes[best].birth ? index : best), 0);

const shared = {
  uTime: { value: 0 },
  uMorph: { value: 0 },
  uSystem: { value: 0 },
  uSpin: { value: 0 },
  uGrow: { value: 1.2 },
  uCalm: { value: 0 },
  uBotBirth: { value: [...timeline.botBirth] },
  uBotLevel: { value: BOTS.map(() => 1) },
  uFocus: { value: -1 },
  uPointScale: { value: 1000 },
  uPixelRatio: { value: 1 },
  uField: { value: field.fieldTexture },
  uRidge: { value: field.ridgeTexture },
  uNoise: { value: noiseTexture },
  uFieldMin: { value: new THREE.Vector3(...FIELD_MIN) },
  uFieldSize: { value: new THREE.Vector3(...field.size) },
  uViewport: { value: new THREE.Vector2(1, 1) },
  uHovered: { value: -1 },
  uSelected: { value: -1 },
  uFlowSteps: { value: 3 },
  uParticleSize: { value: 1 },
  uParticleGain: { value: 1 }
};

function additiveMaterial(vertexShader, fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...extra
  });
}

const nebulaTarget = new THREE.WebGLRenderTarget(2, 2, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: false
});
const nebulaScene = new THREE.Scene();
const nebulaMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uField: shared.uField,
    uRidge: shared.uRidge,
    uNoise: shared.uNoise,
    uFieldMin: shared.uFieldMin,
    uFieldSize: shared.uFieldSize,
    uTime: shared.uTime,
    uFocus: shared.uFocus,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel,
    uGain: { value: Number(query.get('gain') ?? 0.006) },
    uStepSize: { value: Number(query.get('nebstep') ?? 0.052) },
    uMaxSteps: { value: Number(query.get('nebmax') ?? 128) },
    uInverseProjection: { value: camera.projectionMatrixInverse },
    uCameraWorld: { value: camera.matrixWorld }
  },
  vertexShader: shaders.QUAD_VERTEX,
  fragmentShader: shaders.NEBULA_FRAGMENT,
  depthTest: false,
  depthWrite: false
});
const nebulaQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), nebulaMaterial);
nebulaQuad.frustumCulled = false;
nebulaScene.add(nebulaQuad);
const nebulaCamera = new THREE.Camera();

const scene = new THREE.Scene();

const backgroundQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: { uNebula: { value: nebulaTarget.texture } },
    vertexShader: shaders.BACKGROUND_VERTEX,
    fragmentShader: shaders.BACKGROUND_FRAGMENT,
    depthTest: false,
    depthWrite: false
  })
);
backgroundQuad.frustumCulled = false;
backgroundQuad.renderOrder = -10;
scene.add(backgroundQuad);

const stars = new THREE.Points(
  buildStarGeometry(STAR_COUNT, random),
  additiveMaterial(shaders.STAR_VERTEX, shaders.STAR_FRAGMENT, { uTime: shared.uTime, uPixelRatio: shared.uPixelRatio })
);
stars.frustumCulled = false;
stars.renderOrder = -5;
scene.add(stars);

const particleGeometry = buildParticleGeometry(field, PARTICLE_COUNT, random);
const particles = new THREE.Points(
  particleGeometry,
  additiveMaterial(shaders.PARTICLE_VERTEX, shaders.PARTICLE_FRAGMENT, {
    uFlowSteps: shared.uFlowSteps,
    uParticleSize: shared.uParticleSize,
    uParticleGain: shared.uParticleGain,
    uField: shared.uField,
    uRidge: shared.uRidge,
    uNoise: shared.uNoise,
    uFieldMin: shared.uFieldMin,
    uFieldSize: shared.uFieldSize,
    uTime: shared.uTime,
    uPointScale: shared.uPointScale,
    uFocus: shared.uFocus,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel,
    uTravel: { value: 0.32 }
  })
);
particles.frustumCulled = false;
scene.add(particles);

const filamentMaterial = additiveMaterial(
  shaders.FILAMENT_VERTEX,
  shaders.FILAMENT_FRAGMENT,
  {
    uTime: shared.uTime,
    uFocus: shared.uFocus,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uViewport: shared.uViewport,
    uWidth: { value: 6 }
  },
  { side: THREE.DoubleSide }
);
const filaments = new THREE.Mesh(buildFilamentGeometry(nodes, world.links, FILAMENT_SEGMENTS), filamentMaterial);
filaments.frustumCulled = false;
filaments.renderOrder = 1;
scene.add(filaments);

const itemPoints = new THREE.Points(
  buildItemGeometry(nodes),
  additiveMaterial(shaders.ITEM_VERTEX, shaders.ITEM_FRAGMENT, {
    uTime: shared.uTime,
    uPointScale: shared.uPointScale,
    uFocus: shared.uFocus,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel,
    uHovered: shared.uHovered,
    uSelected: shared.uSelected
  })
);
itemPoints.frustumCulled = false;
itemPoints.renderOrder = 2;
scene.add(itemPoints);

const streaks = new THREE.Points(
  buildBirthStreakGeometry(nodes),
  additiveMaterial(shaders.STREAK_VERTEX, shaders.STREAK_FRAGMENT, {
    uPointScale: shared.uPointScale,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel
  })
);
streaks.frustumCulled = false;
streaks.renderOrder = 3;
scene.add(streaks);

const gemBuild = buildGemGeometry(field, random);
const gems = new THREE.Points(
  gemBuild.geometry,
  additiveMaterial(shaders.GEM_VERTEX, shaders.GEM_FRAGMENT, {
    uTime: shared.uTime,
    uPointScale: shared.uPointScale,
    uFocus: shared.uFocus,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel
  })
);
gems.frustumCulled = false;
gems.renderOrder = 3;
scene.add(gems);

const trails = new THREE.Points(
  buildTrailGeometry(nodes, TRAIL_LENGTH),
  additiveMaterial(shaders.TRAIL_VERTEX, shaders.TRAIL_FRAGMENT, {
    uPointScale: shared.uPointScale,
    uMorph: shared.uMorph,
    uSystem: shared.uSystem,
    uSpin: shared.uSpin,
    uGrow: shared.uGrow,
    uCalm: shared.uCalm,
    uBotBirth: shared.uBotBirth,
    uBotLevel: shared.uBotLevel
  })
);
trails.frustumCulled = false;
trails.renderOrder = 2;
scene.add(trails);

const orbitLines = new THREE.LineSegments(
  buildOrbitGeometry(ORBIT_SEGMENTS),
  additiveMaterial(shaders.ORBIT_VERTEX, shaders.ORBIT_FRAGMENT, { uSystem: shared.uSystem })
);
orbitLines.frustumCulled = false;
orbitLines.renderOrder = 0;
scene.add(orbitLines);

const sun = new THREE.Points(
  buildSunGeometry(),
  additiveMaterial(shaders.SUN_VERTEX, shaders.SUN_FRAGMENT, {
    uPointScale: shared.uPointScale,
    uSystem: shared.uSystem,
    uTime: shared.uTime,
    uNoise: shared.uNoise
  })
);
sun.frustumCulled = false;
sun.renderOrder = 3;
scene.add(sun);

const layers = query.get('layers') ?? 'npfisg';
backgroundQuad.visible = layers.includes('n');
particles.visible = layers.includes('p');
filaments.visible = layers.includes('f');
itemPoints.visible = layers.includes('i');
stars.visible = layers.includes('s');
gems.visible = layers.includes('g');

const perf = query.has('perf') ? createPerf(renderer, { gpu: query.get('perf') !== 'cpu' }) : null;
const pipeline = createPipeline({
  renderer,
  scene,
  camera,
  time: shared.uTime,
  strength: Number(query.get('bloom') ?? 0.3),
  threshold: Number(query.get('bt') ?? 0.7),
  perf
});

const counts = BOTS.map(() => 0);
items.forEach((item) => counts[item.bot]++);

const view = {
  yaw: Number(query.get('yaw') ?? -0.55),
  pitch: Number(query.get('pitch') ?? (query.get('layout') === 'galaxy' ? PITCH_GALAXY : query.get('layout') === 'system' ? PITCH_SYSTEM : PITCH_BRAIN)),
  zoom: Number(query.get('zoom') ?? 1),
  zoomGoal: Number(query.get('zoom') ?? 1),
  target: new THREE.Vector3(),
  spin: 0
};
const initialLayout = LAYOUTS.includes(query.get('layout')) ? query.get('layout') : 'brain';
const state = { hovered: -1, selected: -1, layout: initialLayout, focus: -1 };
const morph = {
  galaxyProgress: initialLayout === 'galaxy' ? 1 : 0,
  systemProgress: initialLayout === 'system' ? 1 : 0,
  total: 0,
  system: 0
};
const motion = { rate: 1, spin: Number(query.get('spin') ?? 0) };
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const replay = { active: false, paused: false, progress: 0, still: false };
const introSetting = {
  get enabled() {
    try {
      return localStorage.getItem(INTRO_STORAGE_KEY) !== 'off';
    } catch (error) {
      return true;
    }
  },
  set enabled(value) {
    try {
      localStorage.setItem(INTRO_STORAGE_KEY, value ? 'on' : 'off');
    } catch (error) {
      return;
    }
  }
};
const levelBuffer = BOTS.map(() => 1);
const lookTargetBuffer = new THREE.Vector3();
let intro = null;
let flight = null;
let pixelRatio = 1;
let preset = PRESETS.alta;
let cssWidth = 1;
let cssHeight = 1;
let forcedHover = -1;
const pointer = { x: -1, y: -1, inside: false, dragging: false, moved: 0, lastX: 0, lastY: 0 };

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const fit = {
  distance: BASE_DISTANCE,
  center: new THREE.Vector3(),
  shiftX: 0,
  shiftY: 0,
  goalDistance: BASE_DISTANCE,
  goalCenter: new THREE.Vector3(),
  goalShiftX: 0,
  goalShiftY: 0,
  free: { x0: 0, y0: 0, width: 1, height: 1, cx: 0.5, cy: 0.5 },
  bounds: { x0: 0, y0: 0, x1: 1, y1: 1 },
  snap: true,
  frame: 0
};
const fitCenterBuffer = [0, 0, 0];

function layoutDistance() {
  return fit.distance;
}

function buildFrameSamples() {
  const home = particleGeometry.attributes.position.array;
  const galaxy = particleGeometry.attributes.aGalaxy.array;
  const system = particleGeometry.attributes.aSystem.array;
  const seed = particleGeometry.attributes.aSeed.array;
  const samples = [];
  const stride = Math.max(1, Math.floor(PARTICLE_COUNT / FIT_SAMPLE_STRIDE));
  for (let index = 0; index < PARTICLE_COUNT; index += stride) {
    const code = system[index * 4 + 3];
    const free = code < -0.5;
    if (free && code > -1.5) continue;
    const params = [system[index * 4], system[index * 4 + 1], system[index * 4 + 2], code];
    const placed = free
      ? freePosition(params, 0)
      : boundPosition(Math.max(Math.round(code), 0), params[0], params[1], params[2], 0.12 + 0.2 * seed[index * 4], 0);
    samples.push({
      brain: [home[index * 3], home[index * 3 + 1], home[index * 3 + 2]],
      galaxy: [galaxy[index * 3], galaxy[index * 3 + 1], galaxy[index * 3 + 2]],
      system: placed,
      systemOnly: false
    });
  }
  BOTS.forEach((bot, botIndex) => {
    orbitLinePoints(botIndex, 28).forEach((point) => samples.push({ brain: point, galaxy: point, system: point, systemOnly: true }));
  });
  return samples;
}

const frameSamples = buildFrameSamples();
const framing = createFraming({ capacity: frameSamples.length + nodes.length, fieldOfView: FIELD_OF_VIEW });
const fitPositions = new Float32Array((frameSamples.length + nodes.length) * 3);
const fitScratch = new THREE.Vector3();
const boundsX = new Float32Array(frameSamples.length + nodes.length);
const boundsY = new Float32Array(frameSamples.length + nodes.length);
const BOUNDS_TRIM = 0;
const BOUNDS_GROW = 0.015;
const BOUNDS_GROW_PIXELS = 6;

function freeArea() {
  const panelShown = !(replay.active || (intro && intro.active)) && agora.offsetWidth > 0;
  let x0 = 0;
  let y0 = 0;
  if (panelShown) {
    if (agora.offsetWidth > cssWidth * 0.7) y0 = agora.offsetTop + agora.offsetHeight + PANEL_GAP;
    else x0 = agora.offsetLeft + agora.offsetWidth + PANEL_GAP;
  }
  const width = Math.max(120, cssWidth - x0);
  const height = Math.max(120, cssHeight - y0);
  return { x0, y0, width, height, cx: x0 + width / 2, cy: y0 + height / 2 };
}

const centerDebug = query.has('center')
  ? (() => {
      const element = document.createElement('div');
      element.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60';
      element.innerHTML =
        '<i style="position:absolute;width:1px;background:#0f0"></i><i style="position:absolute;height:1px;background:#0f0"></i><b style="position:absolute;border:1px dashed #0f0"></b><u style="position:absolute;width:9px;height:9px;margin:-5px 0 0 -5px;border:1px solid #f33;border-radius:50%"></u><b style="position:absolute;border:1px dashed #f0f"></b>';
      document.body.appendChild(element);
      return element;
    })()
  : null;

function updateCenterDebug() {
  if (!centerDebug) return;
  const [vertical, horizontal, box, dot, boundsBox] = centerDebug.children;
  const free = fit.free;
  vertical.style.cssText += `;left:${free.cx}px;top:0;bottom:0`;
  horizontal.style.cssText += `;top:${free.cy}px;left:0;right:0`;
  box.style.cssText += `;left:${free.x0}px;top:${free.y0}px;width:${free.width}px;height:${free.height}px`;
  const projected = screenOf(fit.center);
  dot.style.cssText += `;left:${projected.x}px;top:${projected.y}px`;
  const bounds = fit.bounds;
  boundsBox.style.cssText += `;left:${bounds.x0}px;top:${bounds.y0}px;width:${bounds.x1 - bounds.x0}px;height:${bounds.y1 - bounds.y0}px`;
}

function updateBounds(count) {
  let visible = 0;
  for (let index = 0; index < count; index++) {
    fitScratch.set(fitPositions[index * 3], fitPositions[index * 3 + 1], fitPositions[index * 3 + 2]).project(camera);
    boundsX[visible] = (fitScratch.x * 0.5 + 0.5) * cssWidth;
    boundsY[visible] = (-fitScratch.y * 0.5 + 0.5) * cssHeight;
    visible++;
  }
  const xs = boundsX.subarray(0, visible).sort();
  const ys = boundsY.subarray(0, visible).sort();
  const low = Math.floor(visible * BOUNDS_TRIM);
  const high = Math.max(low, Math.ceil(visible * (1 - BOUNDS_TRIM)) - 1);
  const growX = (xs[high] - xs[low]) * BOUNDS_GROW + BOUNDS_GROW_PIXELS;
  const growY = (ys[high] - ys[low]) * BOUNDS_GROW + BOUNDS_GROW_PIXELS;
  fit.bounds = { x0: xs[low] - growX, x1: xs[high] + growX, y0: ys[low] - growY, y1: ys[high] + growY };
}

function updateFit(delta) {
  fit.frame++;
  if (fit.snap || fit.frame % 3 === 0) {
    const free = freeArea();
    fit.free = free;
    let used = 0;
    frameSamples.forEach((sample) => {
      if (sample.systemOnly && morph.system < 0.5) return;
      const placed = blendLayout(sample.brain, sample.galaxy, sample.system, morph, motion.spin);
      fitPositions[used++] = placed[0];
      fitPositions[used++] = placed[1];
      fitPositions[used++] = placed[2];
    });
    nodes.forEach((node, index) => {
      nodeWorld(index, fitScratch);
      fitPositions[used++] = fitScratch.x;
      fitPositions[used++] = fitScratch.y;
      fitPositions[used++] = fitScratch.z;
    });
    updateBounds(used / 3);
    const radius = framing.sphere(fitPositions, used / 3, fitCenterBuffer);
    fit.goalCenter.set(fitCenterBuffer[0], fitCenterBuffer[1], fitCenterBuffer[2]);
    fit.goalDistance = framing.distanceFor(radius, cssHeight, free.width, free.height, FIT_FILL);
    fit.goalShiftX = free.cx - cssWidth / 2;
    fit.goalShiftY = free.cy - cssHeight / 2;
  }
  const k = fit.snap || isStill ? 1 : 1 - Math.exp(-delta * FIT_SMOOTHING);
  const shiftChanged = Math.abs(fit.goalShiftX - fit.shiftX) > 0.01 || Math.abs(fit.goalShiftY - fit.shiftY) > 0.01;
  fit.distance += (fit.goalDistance - fit.distance) * k;
  fit.center.lerp(fit.goalCenter, k);
  fit.shiftX += (fit.goalShiftX - fit.shiftX) * k;
  fit.shiftY += (fit.goalShiftY - fit.shiftY) * k;
  if (fit.snap || shiftChanged) {
    camera.setViewOffset(cssWidth, cssHeight, -fit.shiftX, -fit.shiftY, cssWidth, cssHeight);
    camera.updateProjectionMatrix();
    const dockShift = `${fit.goalShiftX}px`;
    document.getElementById('layouts').style.setProperty('--shift', dockShift);
    replayHud.style.setProperty('--shift', dockShift);
  }
  fit.snap = false;
}

function nodeWorld(index, out = new THREE.Vector3()) {
  const node = nodes[index];
  const systemPosition = itemSystemPosition(node.system, node.moon, motion.spin);
  const p = blendLayout(node.position, node.galaxy, systemPosition, morph, motion.spin);
  return out.set(p[0], p[1], p[2]);
}

function anchorWorld(bot, out = new THREE.Vector3()) {
  const anchor = gemBuild.anchors[bot];
  const p = blendLayout(anchor.position, anchor.galaxy, planetCenter(bot, motion.spin), morph, motion.spin);
  return out.set(p[0], p[1], p[2]);
}

function screenOf(vector) {
  const projected = vector.clone().project(camera);
  return {
    x: (projected.x * 0.5 + 0.5) * cssWidth,
    y: (-projected.y * 0.5 + 0.5) * cssHeight,
    depth: projected.z,
    visible: projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2
  };
}

function resize() {
  cssWidth = container.clientWidth;
  cssHeight = container.clientHeight;
  const budgetRatio = Math.sqrt(preset.pixelBudget / (cssWidth * cssHeight));
  pixelRatio = query.has('pr') ? Number(query.get('pr')) : Math.min(window.devicePixelRatio || 1, preset.ratioCap, budgetRatio);
  applyPixelRatio(pixelRatio);
}

function applyPreset(next) {
  const started = performance.now();
  preset = next;
  const count = Math.min(PARTICLE_COUNT, Number(query.get('pc') ?? next.particles));
  particleGeometry.setDrawRange(0, count);
  const density = FULL_PARTICLE_COUNT / count;
  shared.uFlowSteps.value = next.flowSteps;
  shared.uParticleSize.value = Math.pow(density, 0.22);
  shared.uParticleGain.value = Math.pow(density, 0.62);
  nebulaMaterial.uniforms.uStepSize.value = Number(query.get('nebstep') ?? next.nebulaStep);
  nebulaMaterial.uniforms.uMaxSteps.value = Number(query.get('nebmax') ?? next.nebulaMaxSteps);
  pipeline.setBloomLevels(next.bloomLevels);
  if (cssWidth > 1) resize();
  if (perf) (window.__qlog = window.__qlog || []).push([Math.round(started), Math.round(performance.now() - started), next.particles]);
}

function applyPixelRatio(ratio) {
  pixelRatio = ratio;
  renderer.setPixelRatio(ratio);
  renderer.setSize(cssWidth, cssHeight);
  const bufferWidth = Math.floor(cssWidth * ratio);
  const bufferHeight = Math.floor(cssHeight * ratio);
  pipeline.setSize(bufferWidth, bufferHeight);
  const nebulaScale = Number(query.get('nebscale') ?? preset.nebulaScale);
  nebulaTarget.setSize(Math.ceil(bufferWidth * nebulaScale), Math.ceil(bufferHeight * nebulaScale));
  shared.uViewport.value.set(bufferWidth, bufferHeight);
  shared.uPixelRatio.value = ratio;
  shared.uPointScale.value = bufferHeight / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
  filamentMaterial.uniforms.uWidth.value = 4.5 * ratio;
  camera.aspect = cssWidth / cssHeight;
  fit.snap = true;
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', resize);
const storedQuality = (() => {
  try {
    return localStorage.getItem(QUALITY_STORAGE_KEY);
  } catch (error) {
    return null;
  }
})();
const requestedQuality = query.get('quality') ?? storedQuality ?? 'auto';
const quality = createQualityController({
  initialLevel: requestedQuality === 'baixa' || requestedQuality === 'media' ? requestedQuality : 'alta',
  apply: applyPreset,
  onChange: (mode, level) => {
    qualityLabel.textContent = mode === 'auto' ? `auto · ${QUALITY_LABELS[level]}` : QUALITY_LABELS[mode];
  }
});
quality.setMode(isStill && requestedQuality === 'auto' ? 'alta' : QUALITY_MODES.includes(requestedQuality) ? requestedQuality : 'auto');
qualityButton.addEventListener('click', () => {
  const next = quality.cycle();
  try {
    localStorage.setItem(QUALITY_STORAGE_KEY, next);
  } catch (error) {
    return;
  }
});
resize();

const overlay = createOverlay({
  nodes,
  counts,
  handlers: {
    onFocus: (bot) => {
      state.focus = bot;
      shared.uFocus.value = bot;
    },
    onFlyToNode: (index) => flyToNode(index),
    onFlyToBot: (bot, nodeIndex) => (nodeIndex >= 0 ? flyToNode(nodeIndex) : flyToAnchor(bot)),
    onCloseCard: () => closeCard()
  }
});

function readStoredLabelMode() {
  try {
    return localStorage.getItem(LABELS_STORAGE_KEY);
  } catch (error) {
    return null;
  }
}

function applyLabelMode(mode) {
  const next = mode === 'todos' ? 'todos' : 'minimo';
  overlay.setLabelMode(next);
  labelsLabel.textContent = next === 'todos' ? 'todos' : 'mínimo';
  labelsButton.setAttribute('aria-pressed', String(next === 'todos'));
  return next;
}

let labelMode = applyLabelMode(query.get('labels') ?? readStoredLabelMode() ?? 'minimo');
labelsButton.addEventListener('click', () => {
  labelMode = applyLabelMode(labelMode === 'todos' ? 'minimo' : 'todos');
  try {
    localStorage.setItem(LABELS_STORAGE_KEY, labelMode);
  } catch (error) {
    return;
  }
});

function startFlight(goal, after) {
  const from = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoomGoal, target: view.target.clone() };
  let yawDelta = goal.yaw - from.yaw;
  yawDelta = ((((yawDelta + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  flight = {
    start: performance.now(),
    duration: goal.duration ?? 1500,
    from,
    to: { yaw: from.yaw + yawDelta, pitch: goal.pitch, zoom: goal.zoom, target: goal.target },
    after
  };
}

function aimAt(position, zoomDistance) {
  const length = position.length() || 1;
  const yaw = Math.atan2(position.x, position.z);
  const pitch = Math.min(0.7, Math.max(-0.3, Math.asin(position.y / length) + 0.12));
  return {
    yaw,
    pitch,
    zoom: zoomDistance / layoutDistance(),
    target: position.clone().multiplyScalar(0.8)
  };
}

function flyToNode(index) {
  const position = nodeWorld(index);
  closeCardSilently();
  startFlight(aimAt(position, 2.1), () => selectNode(index));
}

function flyToAnchor(bot) {
  startFlight(aimAt(anchorWorld(bot), 2.6));
}

function pitchFor(layout) {
  return layout === 'galaxy' ? PITCH_GALAXY : layout === 'system' ? PITCH_SYSTEM : PITCH_BRAIN;
}

function overviewGoal() {
  return { yaw: view.yaw, pitch: pitchFor(state.layout), zoom: 1, target: new THREE.Vector3() };
}

function selectNode(index) {
  state.selected = index;
  shared.uSelected.value = index;
  overlay.openCard(index);
}

function closeCardSilently() {
  state.selected = -1;
  shared.uSelected.value = -1;
  selectionRing.hidden = true;
  overlay.closeCard();
}

function closeCard() {
  const hadSelection = state.selected >= 0;
  closeCardSilently();
  if (hadSelection) startFlight(overviewGoal());
}

function syncLayoutIndex() {
  const index = layoutButtons.findIndex((button) => button.dataset.layout === state.layout);
  document.getElementById('layouts').style.setProperty('--index', String(index));
}

function setLayout(next) {
  if (state.layout === next) return;
  state.layout = next;
  layoutButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.layout === next)));
  syncLayoutIndex();
  closeCardSilently();
  startFlight({ ...overviewGoal(), duration: 2200 });
}

layoutButtons.forEach((button) => button.addEventListener('click', () => setLayout(button.dataset.layout)));
layoutButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.layout === state.layout)));
syncLayoutIndex();

function replayDuration() {
  return reducedMotionQuery.matches ? REDUCED_REPLAY_SECONDS : REPLAY_SECONDS;
}

function shownReplayProgress() {
  if (!reducedMotionQuery.matches) return replay.progress;
  return Math.min(1, Math.floor(replay.progress * REDUCED_REPLAY_STEPS) / REDUCED_REPLAY_STEPS);
}

function setPauseButton(paused) {
  replayPause.setAttribute('aria-label', paused ? 'Continuar' : 'Pausar');
  replayPause.replaceChildren(pixelIcon(paused ? 'play' : 'pause', { scale: 2 }));
}

function startReplay({ held = false, progress = 0, still = false } = {}) {
  replay.active = true;
  replay.paused = held;
  replay.progress = progress;
  replay.still = still;
  shared.uCalm.value = reducedMotionQuery.matches ? 1 : 0;
  rootElement.classList.add('is-replaying');
  rootElement.classList.remove('is-arriving');
  replayHud.hidden = false;
  growButton.disabled = true;
  growLabel.textContent = 'Crescendo…';
  flight = null;
  closeCardSilently();
  setPauseButton(held);
}

function finishReplay() {
  if (!replay.active) return;
  replay.active = false;
  replay.paused = false;
  shared.uGrow.value = 1.2;
  shared.uCalm.value = 0;
  shared.uBotLevel.value = BOTS.map(() => 1);
  overlay.setReplay(null);
  replayHud.hidden = true;
  rootElement.classList.remove('is-replaying');
  rootElement.classList.add('is-arriving');
  growButton.disabled = false;
  growLabel.textContent = 'Ver crescer';
}

function startGrow() {
  if (replay.active || (intro && intro.active)) return;
  startReplay();
}

function toggleReplayPause() {
  if (!replay.active) return;
  replay.paused = !replay.paused;
  setPauseButton(replay.paused);
}

function updateReplay(delta) {
  if (!replay.active) return;
  if (!replay.paused) replay.progress += delta / replayDuration();
  if (replay.progress >= 1 && !replay.still) {
    finishReplay();
    return;
  }
  const progress = Math.min(1, shownReplayProgress());
  const grow = progress * REPLAY_END;
  shared.uGrow.value = grow;
  botLevels(grow, timeline, levelBuffer);
  shared.uBotLevel.value = levelBuffer;
  replayDateLabel.textContent = formatReplayDate(replayDate(grow, timeline));
  replayFill.style.width = `${(progress * 100).toFixed(1)}%`;
  replayTrack.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
  overlay.setReplay({ botVisible: timeline.botBirth.map((birth) => grow >= birth + FLY_SPAN), calloutsVisible: false });
}

function replayCamera() {
  if (!replay.active) return { zoom: 1, target: null };
  const eased = easeInOut(Math.min(1, shownReplayProgress() / REPLAY_ZOOM_SPAN));
  const first = nodeWorld(firstNode);
  return { zoom: REPLAY_ZOOM_START + (1 - REPLAY_ZOOM_START) * eased, target: first.multiplyScalar(0.9 * (1 - eased)) };
}

replayPause.addEventListener('click', toggleReplayPause);
replaySkip.addEventListener('click', finishReplay);
growButton.addEventListener('click', startGrow);
replayTrack.setAttribute('role', 'progressbar');
replayTrack.setAttribute('aria-valuemin', '0');
replayTrack.setAttribute('aria-valuemax', '100');
setPauseButton(false);

introToggle.checked = introSetting.enabled;
introToggle.addEventListener('change', () => {
  introSetting.enabled = introToggle.checked;
});

function projectNode(index) {
  const world = nodeWorld(index);
  const screen = screenOf(world);
  const camDistance = world.distanceTo(camera.position);
  return { ...screen, camDistance };
}

function pickNode() {
  let best = -1;
  let bestScore = Infinity;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (replay.active && node.birth > shared.uGrow.value) continue;
    const projected = projectNode(index);
    if (!projected.visible) continue;
    const reach = node.spriteKind > 0 ? 24 : 11;
    const gap = Math.hypot(projected.x - pointer.x, projected.y - pointer.y);
    if (gap > reach) continue;
    const score = gap - (node.spriteKind > 0 ? 10 : 0) + projected.camDistance * 2;
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

function placeRing(element, x, y, size) {
  const diameter = Math.max(22, size);
  element.style.width = `${diameter}px`;
  element.style.height = `${diameter}px`;
  element.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px)`;
  element.hidden = false;
}

canvas.addEventListener('pointerdown', (event) => {
  pointer.dragging = true;
  pointer.moved = 0;
  pointer.lastX = event.clientX;
  pointer.lastY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add('is-dragging');
  document.documentElement.classList.add('is-dragging');
  overlay.dismissHint();
});

canvas.addEventListener('pointermove', (event) => {
  const bounds = canvas.getBoundingClientRect();
  pointer.x = event.clientX - bounds.left;
  pointer.y = event.clientY - bounds.top;
  pointer.inside = true;
  forcedHover = -1;
  if (pointer.dragging) {
    const dx = event.clientX - pointer.lastX;
    const dy = event.clientY - pointer.lastY;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    if (pointer.moved > 4) flight = null;
    view.yaw -= dx * 0.0055;
    view.pitch = Math.max(-1.3, Math.min(1.3, view.pitch + dy * 0.0055));
  }
});

canvas.addEventListener('pointerup', (event) => {
  pointer.dragging = false;
  canvas.classList.remove('is-dragging');
  document.documentElement.classList.remove('is-dragging');
  canvas.releasePointerCapture(event.pointerId);
  if (pointer.moved < 5) {
    if (state.hovered >= 0) selectNode(state.hovered);
    else closeCard();
  }
});

canvas.addEventListener('pointerleave', () => {
  pointer.inside = false;
});

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    flight = null;
    view.zoomGoal = Math.min(1.8, Math.max(0.3, view.zoomGoal * Math.exp(event.deltaY * 0.0012)));
    overlay.dismissHint();
  },
  { passive: false }
);

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (replay.active) finishReplay();
  else closeCard();
});

function updateHover() {
  if (forcedHover >= 0 && !pointer.dragging && !flight) state.hovered = forcedHover;
  else if (!pointer.inside || pointer.dragging || flight) state.hovered = -1;
  else state.hovered = pickNode();
  shared.uHovered.value = state.hovered;
  canvas.classList.toggle('is-over-item', state.hovered >= 0);
  if (state.hovered >= 0) {
    const projected = projectNode(state.hovered);
    const size = nodes[state.hovered].spriteKind > 0 ? 46 : 26;
    placeRing(ring, projected.x, projected.y, size);
    overlay.showTooltip(state.hovered, projected.x, projected.y, cssWidth, cssHeight);
  } else {
    ring.hidden = true;
    overlay.hideTooltip();
  }
  if (state.selected >= 0) {
    const projected = projectNode(state.selected);
    placeRing(selectionRing, projected.x, projected.y, nodes[state.selected].spriteKind > 0 ? 62 : 34);
  }
}

const TAG_REGION_RADIUS = 90;

function hoverBot(anchors) {
  if (state.focus >= 0) return state.focus;
  if (state.hovered >= 0) return nodes[state.hovered].bot;
  if (!pointer.inside || pointer.dragging || flight) return -1;
  let best = -1;
  let bestGap = TAG_REGION_RADIUS;
  anchors.forEach((anchor, bot) => {
    if (!anchor.visible) return;
    const gap = Math.hypot(anchor.x - pointer.x, anchor.y - pointer.y);
    if (gap < bestGap) {
      bestGap = gap;
      best = bot;
    }
  });
  return best;
}

function updateLabels() {
  const obstacles = obstacleElements
    .filter((node) => !node.hidden)
    .map((node) => node.getBoundingClientRect())
    .map((rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }));
  const anchors = gemBuild.anchors.map((anchor, bot) => screenOf(anchorWorld(bot)));
  const starScreens = {};
  overlay.orderedActive.forEach((nodeIndex) => {
    starScreens[nodeIndex] = screenOf(nodeWorld(nodeIndex));
  });
  overlay.primary.forEach((nodeIndex) => {
    if (nodeIndex >= 0 && !starScreens[nodeIndex]) starScreens[nodeIndex] = screenOf(nodeWorld(nodeIndex));
  });
  overlay.layoutLabels({
    width: cssWidth,
    height: cssHeight,
    center: screenOf(fit.center),
    anchors,
    stars: starScreens,
    obstacles,
    bounds: fit.bounds,
    free: fit.free,
    tagBot: hoverBot(anchors)
  });
}

const frameWindow = [];
let fpsValue = 0;
let lastTime = performance.now();
let lastInteraction = performance.now();
const syncPixel = new Uint8Array(4);
const context = renderer.getContext();
const idleThrottle = !isStill && !query.has('noidle');

['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart'].forEach((name) => {
  window.addEventListener(
    name,
    () => {
      lastInteraction = performance.now();
    },
    { passive: true, capture: true }
  );
});

function frameInterval(nowMs) {
  if (!idleThrottle) return 0;
  const morphMoving =
    Math.abs(morph.galaxyProgress - (state.layout === 'galaxy' ? 1 : 0)) > 0.001 || Math.abs(morph.systemProgress - (state.layout === 'system' ? 1 : 0)) > 0.001;
  if (replay.active || (intro && intro.active) || flight || pointer.dragging || morphMoving) return 0;
  if (!document.hasFocus()) return BLURRED_FRAME_MS;
  return nowMs - lastInteraction > IDLE_AFTER_MS ? IDLE_FRAME_MS : 0;
}

function frame(timeMs) {
  const interval = frameInterval(timeMs);
  if (interval > 0 && timeMs - lastTime < interval - 2) {
    requestAnimationFrame(frame);
    return;
  }
  const frameStart = perf ? performance.now() : 0;
  const delta = Math.max(0, Math.min((timeMs - lastTime) / 1000, 0.1));
  lastTime = timeMs;
  frameWindow.push(delta);
  if (frameWindow.length > 120) frameWindow.shift();
  fpsValue = frameWindow.length / frameWindow.reduce((sum, value) => sum + value, 0);

  const approach = (value, goal) => value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), delta / MORPH_SECONDS);
  morph.galaxyProgress = approach(morph.galaxyProgress, state.layout === 'galaxy' ? 1 : 0);
  morph.systemProgress = approach(morph.systemProgress, state.layout === 'system' ? 1 : 0);
  morph.system = easeInOut(morph.systemProgress);
  morph.total = Math.min(1, easeInOut(morph.galaxyProgress) + morph.system);
  shared.uMorph.value = morph.total;
  shared.uSystem.value = morph.system;
  const motionGoal = isStill || pointer.dragging || state.hovered >= 0 || state.selected >= 0 || (flight && flight.after) ? 0 : 1;
  motion.rate += (motionGoal - motion.rate) * (1 - Math.exp(-delta * 6));
  if (!isStill) motion.spin += delta * motion.rate;
  shared.uSpin.value = motion.spin;

  updateReplay(delta);

  if (flight) {
    const t = Math.min(1, (performance.now() - flight.start) / flight.duration);
    const e = easeInOut(t);
    view.yaw = flight.from.yaw + (flight.to.yaw - flight.from.yaw) * e;
    view.pitch = flight.from.pitch + (flight.to.pitch - flight.from.pitch) * e;
    view.zoomGoal = flight.from.zoom + (flight.to.zoom - flight.from.zoom) * e;
    view.zoom = view.zoomGoal;
    view.target.lerpVectors(flight.from.target, flight.to.target, e);
    if (t >= 1) {
      const after = flight.after;
      flight = null;
      if (after) after();
    }
  } else {
    view.zoom += (view.zoomGoal - view.zoom) * (1 - Math.exp(-delta * 8));
  }

  const hoveringItem = state.hovered >= 0;
  const targetSpin = isStill || pointer.dragging || hoveringItem || flight || state.selected >= 0 ? 0 : AUTO_SPIN;
  view.spin += (targetSpin - view.spin) * (1 - Math.exp(-delta * 4));
  view.yaw += view.spin * delta;

  const time = timeMs / 1000 + timeOffset;
  shared.uTime.value = time;
  const drift = isStill ? 0 : 1;
  const yaw = view.yaw + drift * 0.05 * Math.sin(time * 0.11);
  const pitch = view.pitch + drift * 0.03 * Math.sin(time * 0.07 + 1.0);
  const replayView = replayCamera();
  updateFit(delta);
  const distance = layoutDistance() * view.zoom * replayView.zoom * (1 + drift * 0.012 * Math.sin(time * 0.09));
  const fitWeight = 1 - Math.min(1, view.target.length() / 0.6);
  lookTargetBuffer.copy(view.target).addScaledVector(fit.center, fitWeight);
  if (replayView.target) lookTargetBuffer.add(replayView.target);
  const lookTarget = lookTargetBuffer;
  const cosPitch = Math.cos(pitch);
  camera.position.set(
    lookTarget.x + Math.sin(yaw) * cosPitch * distance,
    lookTarget.y + Math.sin(pitch) * distance,
    lookTarget.z + Math.cos(yaw) * cosPitch * distance
  );
  camera.lookAt(lookTarget);
  camera.updateMatrixWorld(true);

  const syncFrame = quality.wantsSync;
  const cpuStart = performance.now();
  if (perf) perf.begin('nebula');
  renderer.setRenderTarget(nebulaTarget);
  renderer.render(nebulaScene, nebulaCamera);
  renderer.setRenderTarget(null);
  if (perf) perf.end();
  pipeline.render();
  if (syncFrame) {
    context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, syncPixel);
    quality.record(performance.now() - cpuStart);
  }
  quality.tick();
  const cpuRender = perf ? performance.now() : 0;

  updateCenterDebug();
  updateHover();
  updateLabels();
  const cpuLabels = perf ? performance.now() : 0;
  if (intro && intro.active) {
    intro.update(delta, screenOf(fit.center));
  }
  if (perf) {
    const cpuEnd = performance.now();
    perf.recordCpu('render-submit', cpuRender - cpuStart);
    perf.recordCpu('labels-hover', cpuLabels - cpuRender);
    perf.recordCpu('intro', cpuEnd - cpuLabels);
    perf.recordCpu('frame-total', cpuEnd - frameStart);
    perf.recordFrame(delta);
    perf.collect();
  }

  requestAnimationFrame(frame);
}

function visibleInProgress() {
  let best = -1;
  let bestDepth = Infinity;
  nodes.forEach((node, index) => {
    if (node.kind !== 'item' || node.status !== 'in-progress') return;
    const projected = projectNode(index);
    const panelRight = agora.getBoundingClientRect().right;
    if (!projected.visible || projected.x < panelRight + 40 || projected.x > cssWidth - 40) return;
    const score = projected.camDistance;
    if (score < bestDepth) {
      bestDepth = score;
      best = index;
    }
  });
  return best;
}

window.cosmicPrototype = {
  fps: () => fpsValue,
  perf: () => (perf ? perf.report() : null),
  quality: () => ({ mode: quality.mode, level: quality.level, settled: quality.settled, pixelRatio, particles: preset.particles }),
  perfReset: () => perf && perf.reset(),
  fitState: () => ({
    free: fit.free,
    distance: fit.distance,
    center: fit.center.toArray(),
    screen: screenOf(fit.center),
    bounds: fit.bounds,
    sizeRatio: Math.max(fit.bounds.x1 - fit.bounds.x0, fit.bounds.y1 - fit.bounds.y0) / Math.min(fit.free.width, fit.free.height)
  }),
  spot: () => overlay.spotState(),
  setLabelMode: (mode) => applyLabelMode(mode),
  stats: () => ({
    particles: PARTICLE_COUNT,
    nodes: nodes.length,
    links: world.links.length,
    pixelRatio,
    canvas: [renderer.domElement.width, renderer.domElement.height]
  }),
  setView: (yaw, pitch) => {
    view.yaw = yaw;
    view.pitch = pitch;
  },
  setLayout,
  startGrow,
  finishReplay,
  replayState: () => ({ active: replay.active, progress: replay.progress, grow: shared.uGrow.value, intro: intro ? intro.active : false, introTime: intro ? intro.time : 0 }),
  skipIntro: () => intro && intro.skip(),
  setPixelRatio: (ratio) => applyPixelRatio(ratio),
  hoverActive: () => {
    const index = visibleInProgress();
    if (index >= 0) {
      const projected = projectNode(index);
      pointer.x = projected.x;
      pointer.y = projected.y;
      pointer.inside = true;
      forcedHover = index;
    }
    return index;
  }
};

if (query.has('hover')) {
  const hoverTimer = setInterval(() => {
    if (window.cosmicPrototype.hoverActive() >= 0 || performance.now() > 6000) clearInterval(hoverTimer);
  }, 300);
}

if (query.has('fly')) {
  setTimeout(() => {
    const index = nodes.findIndex((node) => node.kind === 'worker' && node.bot === Number(query.get('fly')));
    if (index >= 0) flyToNode(index);
  }, 600);
}

function beginIntroOrReplay() {
  const growQuery = query.get('grow');
  const introQuery = query.get('intro');
  if (growQuery !== null) {
    startReplay({ held: true, progress: Number(growQuery), still: true });
    return;
  }
  const introForced = introQuery !== null && introQuery !== 'off';
  const introAuto = introQuery === null && !isStill && introSetting.enabled && query.get('replay') !== '0';
  if (introForced || introAuto) {
    const reduced = reducedMotionQuery.matches;
    const fixed = introQuery !== null && introQuery !== '' ? Number(introQuery) : null;
    startReplay({ held: true, still: fixed !== null });
    rootElement.classList.add('is-intro');
    intro = createIntro({
      canvas: introCanvas,
      reducedMotion: reduced,
      onIgnite: (offset) => {
        if (fixed !== null) replay.progress = offset / replayDuration();
        else replay.paused = false;
        if (fixed === null) setPauseButton(false);
      },
      onFinish: (skipped) => {
        introHint.hidden = true;
        rootElement.classList.remove('is-intro');
        if (skipped) finishReplay();
      }
    });
    introHint.hidden = fixed !== null || reduced;
    intro.start({ time: fixed });
  }
}

beginIntroOrReplay();
Promise.all([renderer.compileAsync(nebulaScene, nebulaCamera), renderer.compileAsync(scene, camera), pipeline.compile()])
  .catch(() => undefined)
  .then(() => {
    lastTime = performance.now();
    requestAnimationFrame(frame);
  });
