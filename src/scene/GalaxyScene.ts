import * as THREE from "three";
import { createField, FIELD_MIN } from "./field";
import { buildWorld } from "./items";
import {
  buildParticleGeometry,
  buildStarGeometry,
  buildItemGeometry,
  buildBirthStreakGeometry,
  buildFilamentGeometry,
  buildGemGeometry,
  buildTrailGeometry,
  buildOrbitGeometry,
  buildSunGeometry,
} from "./geometry";
import { blendLayout, freePosition } from "./orbits";
import { createFraming } from "./framing";
import { createOverlay } from "./overlay";
import { assignBirths, botLevels, replayDate, formatReplayDate, REPLAY_END } from "./replay";
import { createIntro } from "./intro";
import { createPipeline } from "./pipeline";
import { createQualityController, PRESETS, QUALITY_MODES, QUALITY_LABELS } from "./quality";
import { createRandom } from "./random";
import { pixelIcon } from "./icons";
import { createSceneModel, type SceneModel } from "./model";
import type { InterfaceElements } from "./dom";
import { bindHostEvents, hostOf, isHostFocused } from "./host";
import type { SceneInput, SceneNode, Timeline, Vec3 } from "./types";

export type LayoutId = "brain" | "galaxy" | "system";
export type LabelMode = "minimal" | "all";
export type QualityMode = "auto" | "high" | "medium" | "low";

export interface SceneSettings {
  layout: LayoutId;
  labels: LabelMode;
  quality: QualityMode;
  showIntro: boolean;
}

export interface SceneAssets {
  field: ReturnType<typeof createField>;
  noise: THREE.Data3DTexture;
}

export interface SceneOptions {
  elements: InterfaceElements;
  assets: SceneAssets;
  settings: SceneSettings;
  onSettingsChange: (change: Partial<SceneSettings>) => void;
  still?: boolean;
  initialView?: { yaw?: number; pitch?: number };
}

export interface SceneStats {
  frames: number;
  running: boolean;
  visible: boolean;
  averageFrameMs: number;
  pixelRatio: number;
  canvas: [number, number];
  particles: number;
  nodes: number;
  links: number;
  quality: { mode: string; level: string; settled: boolean };
  memory: { geometries: number; textures: number; programs: number };
}

export interface GalaxyScene {
  setData: (input: SceneInput) => void;
  setVisible: (visible: boolean) => void;
  applySettings: (settings: SceneSettings) => void;
  resize: () => void;
  startGrow: () => void;
  finishReplay: () => void;
  setLayout: (layout: LayoutId) => void;
  stats: () => SceneStats;
  debug: SceneDebug;
  rehost: () => void;
  dispose: () => void;
}

export interface SceneDebug {
  fitState: () => unknown;
  spotState: () => unknown;
  replayState: () => unknown;
  flightState: () => { active: boolean; elapsed: number; duration: number };
  startReplay: (options: { held?: boolean; progress?: number; still?: boolean }) => void;
  skipIntro: () => void;
  hoverActive: () => number;
  setView: (yaw: number, pitch: number) => void;
  nodes: () => Array<{ bot: string; kind: string; title: string; status: string }>;
}

const FIELD_OF_VIEW = 36;
const BASE_DISTANCE = 4.3;
const PARTICLE_COUNT = PRESETS.high.particles;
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
const FULL_PARTICLE_COUNT = 380000;
const IDLE_AFTER_MS = 4000;
const IDLE_FRAME_MS = 1000 / 30;
const PITCH_BRAIN = 0.14;
const PITCH_GALAXY = 0.52;
const PITCH_SYSTEM = 0.46;
const TRAIL_LENGTH = 9;
const ORBIT_SEGMENTS = 160;
const FIT_FILL = 0.86;
const FIT_SMOOTHING = 5;
const PANEL_GAP = 16;
const FIT_SAMPLE_STRIDE = 420;
const BOUNDS_GROW = 0.015;
const BOUNDS_GROW_PIXELS = 6;
const TAG_REGION_RADIUS = 90;
const FRAME_WINDOW = 120;

interface FrameSample {
  brain: Vec3;
  galaxy: Vec3;
  system: Vec3;
  systemOnly: boolean;
}

interface Flight {
  elapsed: number;
  duration: number;
  from: { yaw: number; pitch: number; zoom: number; target: THREE.Vector3 };
  to: { yaw: number; pitch: number; zoom: number; target: THREE.Vector3 };
  after?: () => void;
}

interface Projection {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

type Uniforms = Record<string, THREE.IUniform>;

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function additiveMaterial(
  vertexShader: string,
  fragmentShader: string,
  uniforms: Uniforms,
  extra: THREE.ShaderMaterialParameters = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...extra,
  });
}

function botSignature(input: SceneInput): string {
  return input.bots.map((bot) => `${bot.name}|${bot.color}`).join("\n");
}

function pitchFor(layout: LayoutId): number {
  return layout === "galaxy" ? PITCH_GALAXY : layout === "system" ? PITCH_SYSTEM : PITCH_BRAIN;
}

export function createGalaxyScene(options: SceneOptions): GalaxyScene {
  const { elements, assets, onSettingsChange } = options;
  const isStill = Boolean(options.still);
  const root = elements.root;
  const container = elements.stage;
  const settings: SceneSettings = { ...options.settings };
  const cleanups: Array<() => void> = [];
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    name: K,
    handler: (event: HTMLElementEventMap[K]) => void,
    extra?: AddEventListenerOptions,
  ): void => {
    target.addEventListener(name, handler as EventListener, extra);
    cleanups.push(() => target.removeEventListener(name, handler as EventListener, extra));
  };

  if (isStill) root.classList.add("is-still");

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 1);
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  const glContext = renderer.getContext();

  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 400);
  const scene = new THREE.Scene();
  const reducedMotionQuery = hostOf(root).win.matchMedia("(prefers-reduced-motion: reduce)");

  const shared = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uSystem: { value: 0 },
    uSpin: { value: 0 },
    uGrow: { value: 1.2 },
    uCalm: { value: 0 },
    uBotBirth: { value: [] as number[] },
    uBotLevel: { value: [] as number[] },
    uPlanetIdle: { value: [] as number[] },
    uFocus: { value: -1 },
    uPointScale: { value: 1000 },
    uPixelRatio: { value: 1 },
    uField: { value: assets.field.fieldTexture },
    uRidge: { value: assets.field.ridgeTexture },
    uNoise: { value: assets.noise },
    uFieldMin: { value: new THREE.Vector3(...FIELD_MIN) },
    uFieldSize: { value: new THREE.Vector3(...(assets.field.size as [number, number, number])) },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uHovered: { value: -1 },
    uSelected: { value: -1 },
    uFlowSteps: { value: 3 },
    uParticleSize: { value: 1 },
    uParticleGain: { value: 1 },
  };

  const view = {
    yaw: options.initialView?.yaw ?? -0.55,
    pitch: options.initialView?.pitch ?? pitchFor(settings.layout),
    zoom: 1,
    zoomGoal: 1,
    target: new THREE.Vector3(),
    spin: 0,
  };
  const state = { hovered: -1, selected: -1, layout: settings.layout, focus: -1 };
  const morph = {
    galaxyProgress: settings.layout === "galaxy" ? 1 : 0,
    systemProgress: settings.layout === "system" ? 1 : 0,
    total: 0,
    system: 0,
  };
  const motion = { rate: 1, spin: 0 };
  const replay = { active: false, paused: false, progress: 0, still: false };
  const pointer = { x: -1, y: -1, inside: false, dragging: false, moved: 0, lastX: 0, lastY: 0 };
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
    frame: 0,
  };
  const fitCenterBuffer = [0, 0, 0];
  const lookTargetBuffer = new THREE.Vector3();
  const fitScratch = new THREE.Vector3();

  let disposed = false;
  let visible = true;
  let running = false;
  let frameHandle = 0;
  let frameHost: Window = hostOf(root).win;
  let readyToRender = false;
  let flight: Flight | null = null;
  let intro: ReturnType<typeof createIntro> | null = null;
  let introPlayed = false;
  let pixelRatio = 1;
  let preset = PRESETS.high;
  let cssWidth = 1;
  let cssHeight = 1;
  let forcedHover = -1;
  let totalFrames = 0;
  let lastTime = performance.now();
  let lastInteraction = performance.now();
  const frameWindow: number[] = [];
  const syncPixel = new Uint8Array(4);

  let model: SceneModel | null = null;
  let signature = "";
  let nodes: SceneNode[] = [];
  let timeline: Timeline | null = null;
  let firstNode = 0;
  let linkCount = 0;
  let frameSamples: FrameSample[] = [];
  let framing: ReturnType<typeof createFraming> | null = null;
  let fitPositions = new Float32Array(0);
  let boundsX = new Float32Array(0);
  let boundsY = new Float32Array(0);
  let overlay: ReturnType<typeof createOverlay> | null = null;
  let gemAnchors: Array<{ position: Vec3; galaxy: Vec3 }> = [];
  let levelBuffer: number[] = [];
  let currentInput: SceneInput | null = null;

  let nebulaTarget: THREE.WebGLRenderTarget | null = null;
  let nebulaScene: THREE.Scene | null = null;
  let nebulaMaterial: THREE.ShaderMaterial | null = null;
  let nebulaCamera: THREE.Camera | null = null;
  let particleGeometry: THREE.BufferGeometry | null = null;
  let filamentMaterial: THREE.ShaderMaterial | null = null;
  let pipeline: ReturnType<typeof createPipeline> | null = null;
  let gpuObjects: THREE.Object3D[] = [];
  let worldObjects: THREE.Object3D[] = [];

  const quality = createQualityController({
    initialLevel: settings.quality === "low" || settings.quality === "medium" ? settings.quality : "high",
    apply: (next: typeof PRESETS.high) => applyPreset(next),
    onChange: (mode: string, level: string) => {
      elements.qualityLabel.textContent = mode === "auto" ? `auto · ${QUALITY_LABELS[level]}` : QUALITY_LABELS[mode];
    },
  });

  const approach = (value: number, goal: number, delta: number): number =>
    value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), delta / MORPH_SECONDS);

  function isBusy(): boolean {
    const morphMoving =
      Math.abs(morph.galaxyProgress - (state.layout === "galaxy" ? 1 : 0)) > 0.001 ||
      Math.abs(morph.systemProgress - (state.layout === "system" ? 1 : 0)) > 0.001;
    return replay.active || Boolean(intro && intro.active) || Boolean(flight) || pointer.dragging || morphMoving;
  }

  function shouldRun(): boolean {
    if (disposed || !visible || !readyToRender) return false;
    return isHostFocused(root);
  }

  function scheduleFrame(): number {
    frameHost = hostOf(root).win;
    return frameHost.requestAnimationFrame(frame);
  }

  function wake(): void {
    if (running || !shouldRun()) return;
    running = true;
    lastTime = performance.now();
    frameHandle = scheduleFrame();
  }

  function nodeWorld(index: number, out = new THREE.Vector3()): THREE.Vector3 {
    const node = nodes[index];
    const systemPosition = (model as SceneModel).orbit.itemSystemPosition(node.system, node.moon, motion.spin);
    const p = blendLayout(node.position, node.galaxy, systemPosition, morph, motion.spin);
    return out.set(p[0], p[1], p[2]);
  }

  function anchorWorld(bot: number, out = new THREE.Vector3()): THREE.Vector3 {
    const anchor = gemAnchors[bot];
    const p = blendLayout(anchor.position, anchor.galaxy, (model as SceneModel).orbit.planetCenter(bot, motion.spin), morph, motion.spin);
    return out.set(p[0], p[1], p[2]);
  }

  function screenOf(vector: THREE.Vector3): Projection {
    const projected = vector.clone().project(camera);
    return {
      x: (projected.x * 0.5 + 0.5) * cssWidth,
      y: (-projected.y * 0.5 + 0.5) * cssHeight,
      depth: projected.z,
      visible: projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2,
    };
  }

  function projectNode(index: number): Projection & { camDistance: number } {
    const world = nodeWorld(index);
    const screen = screenOf(world);
    return { ...screen, camDistance: world.distanceTo(camera.position) };
  }

  function buildFrameSamples(current: SceneModel, geometry: THREE.BufferGeometry): FrameSample[] {
    const home = geometry.attributes.position.array as Float32Array;
    const galaxy = geometry.attributes.aGalaxy.array as Float32Array;
    const system = geometry.attributes.aSystem.array as Float32Array;
    const seed = geometry.attributes.aSeed.array as Float32Array;
    const samples: FrameSample[] = [];
    const stride = Math.max(1, Math.floor(PARTICLE_COUNT / FIT_SAMPLE_STRIDE));
    for (let index = 0; index < PARTICLE_COUNT; index += stride) {
      const code = system[index * 4 + 3];
      const free = code < -0.5;
      if (free && code > -1.5) continue;
      const params: [number, number, number, number] = [system[index * 4], system[index * 4 + 1], system[index * 4 + 2], code];
      const placed = free
        ? freePosition(params, 0)
        : current.orbit.boundPosition(
            Math.max(Math.round(code), 0),
            params[0],
            params[1],
            params[2],
            0.12 + 0.2 * seed[index * 4],
            0,
          );
      samples.push({
        brain: [home[index * 3], home[index * 3 + 1], home[index * 3 + 2]],
        galaxy: [galaxy[index * 3], galaxy[index * 3 + 1], galaxy[index * 3 + 2]],
        system: placed,
        systemOnly: false,
      });
    }
    current.bots.forEach((_, botIndex) => {
      current.orbit.orbitLinePoints(botIndex, 28).forEach((point) => samples.push({ brain: point, galaxy: point, system: point, systemOnly: true }));
    });
    return samples;
  }

  function freeArea(): { x0: number; y0: number; width: number; height: number; cx: number; cy: number } {
    const agora = elements.agora;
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

  function updateBounds(count: number): void {
    let visibleCount = 0;
    for (let index = 0; index < count; index++) {
      fitScratch.set(fitPositions[index * 3], fitPositions[index * 3 + 1], fitPositions[index * 3 + 2]).project(camera);
      boundsX[visibleCount] = (fitScratch.x * 0.5 + 0.5) * cssWidth;
      boundsY[visibleCount] = (-fitScratch.y * 0.5 + 0.5) * cssHeight;
      visibleCount++;
    }
    const xs = boundsX.subarray(0, visibleCount).sort();
    const ys = boundsY.subarray(0, visibleCount).sort();
    const high = Math.max(0, visibleCount - 1);
    const growX = (xs[high] - xs[0]) * BOUNDS_GROW + BOUNDS_GROW_PIXELS;
    const growY = (ys[high] - ys[0]) * BOUNDS_GROW + BOUNDS_GROW_PIXELS;
    fit.bounds = { x0: xs[0] - growX, x1: xs[high] + growX, y0: ys[0] - growY, y1: ys[high] + growY };
  }

  function updateFit(delta: number): void {
    if (!framing) return;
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
      nodes.forEach((_, index) => {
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
      elements.layouts.style.setProperty("--shift", dockShift);
      elements.replay.style.setProperty("--shift", dockShift);
    }
    fit.snap = false;
  }

  function applyPixelRatio(ratio: number): void {
    pixelRatio = ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(cssWidth, cssHeight);
    const bufferWidth = Math.floor(cssWidth * ratio);
    const bufferHeight = Math.floor(cssHeight * ratio);
    if (pipeline) pipeline.setSize(bufferWidth, bufferHeight);
    if (nebulaTarget) nebulaTarget.setSize(Math.ceil(bufferWidth * preset.nebulaScale), Math.ceil(bufferHeight * preset.nebulaScale));
    shared.uViewport.value.set(bufferWidth, bufferHeight);
    shared.uPixelRatio.value = ratio;
    shared.uPointScale.value = bufferHeight / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
    if (filamentMaterial) filamentMaterial.uniforms.uWidth.value = 4.5 * ratio;
    camera.aspect = cssWidth / cssHeight;
    fit.snap = true;
    camera.updateProjectionMatrix();
  }

  function resize(): void {
    if (disposed) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width < 2 || height < 2) return;
    cssWidth = width;
    cssHeight = height;
    const budgetRatio = Math.sqrt(preset.pixelBudget / (cssWidth * cssHeight));
    applyPixelRatio(Math.min(hostOf(root).win.devicePixelRatio || 1, preset.ratioCap, budgetRatio));
    if (intro) intro.markDirty();
    wake();
  }

  function applyPreset(next: typeof PRESETS.high): void {
    preset = next;
    if (particleGeometry) {
      const count = Math.min(PARTICLE_COUNT, next.particles);
      particleGeometry.setDrawRange(0, count);
      const density = FULL_PARTICLE_COUNT / count;
      shared.uParticleSize.value = Math.pow(density, 0.22);
      shared.uParticleGain.value = Math.pow(density, 0.62);
    }
    shared.uFlowSteps.value = next.flowSteps;
    if (nebulaMaterial) {
      nebulaMaterial.uniforms.uStepSize.value = next.nebulaStep;
      nebulaMaterial.uniforms.uMaxSteps.value = next.nebulaMaxSteps;
    }
    if (pipeline) pipeline.setBloomLevels(next.bloomLevels);
    if (cssWidth > 1) resize();
  }

  function disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      const renderable = child as THREE.Mesh;
      if (renderable.geometry) renderable.geometry.dispose();
      const material = renderable.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else if (material) material.dispose();
    });
  }

  function addToScene(object: THREE.Object3D, bucket: THREE.Object3D[]): void {
    scene.add(object);
    bucket.push(object);
  }

  function disposeBucket(bucket: THREE.Object3D[]): void {
    bucket.forEach((object) => {
      scene.remove(object);
      disposeObject(object);
    });
    bucket.length = 0;
  }

  function disposeGpu(): void {
    disposeBucket(worldObjects);
    disposeBucket(gpuObjects);
    if (nebulaScene) {
      nebulaScene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) (mesh.material as THREE.Material).dispose();
      });
    }
    if (nebulaTarget) nebulaTarget.dispose();
    if (pipeline) pipeline.dispose();
    nebulaTarget = null;
    nebulaScene = null;
    nebulaMaterial = null;
    nebulaCamera = null;
    particleGeometry = null;
    filamentMaterial = null;
    pipeline = null;
    frameSamples = [];
  }

  function buildGpu(current: SceneModel, input: SceneInput): void {
    const random = createRandom(7);
    const shaders = current.shaders;
    nebulaTarget = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    nebulaScene = new THREE.Scene();
    nebulaMaterial = new THREE.ShaderMaterial({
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
        uGain: { value: 0.006 },
        uStepSize: { value: 0.052 },
        uMaxSteps: { value: 128 },
        uInverseProjection: { value: camera.projectionMatrixInverse },
        uCameraWorld: { value: camera.matrixWorld },
      },
      vertexShader: shaders.QUAD_VERTEX,
      fragmentShader: shaders.NEBULA_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const nebulaQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), nebulaMaterial);
    nebulaQuad.frustumCulled = false;
    nebulaScene.add(nebulaQuad);
    nebulaCamera = new THREE.Camera();

    const background = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { uNebula: { value: nebulaTarget.texture } },
        vertexShader: shaders.BACKGROUND_VERTEX,
        fragmentShader: shaders.BACKGROUND_FRAGMENT,
        depthTest: false,
        depthWrite: false,
      }),
    );
    background.frustumCulled = false;
    background.renderOrder = -10;
    addToScene(background, gpuObjects);

    const stars = new THREE.Points(
      buildStarGeometry(STAR_COUNT, random),
      additiveMaterial(shaders.STAR_VERTEX, shaders.STAR_FRAGMENT, { uTime: shared.uTime, uPixelRatio: shared.uPixelRatio }),
    );
    stars.frustumCulled = false;
    stars.renderOrder = -5;
    addToScene(stars, gpuObjects);

    particleGeometry = buildParticleGeometry(current, assets.field, PARTICLE_COUNT, random);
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
        uTravel: { value: 0.32 },
      }),
    );
    particles.frustumCulled = false;
    addToScene(particles, gpuObjects);

    const gemBuild = buildGemGeometry(current, assets.field, random);
    gemAnchors = gemBuild.anchors;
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
        uBotLevel: shared.uBotLevel,
        uPlanetIdle: shared.uPlanetIdle,
      }),
    );
    gems.frustumCulled = false;
    gems.renderOrder = 3;
    addToScene(gems, gpuObjects);

    const orbitLines = new THREE.LineSegments(
      buildOrbitGeometry(current, ORBIT_SEGMENTS),
      additiveMaterial(shaders.ORBIT_VERTEX, shaders.ORBIT_FRAGMENT, { uSystem: shared.uSystem }),
    );
    orbitLines.frustumCulled = false;
    orbitLines.renderOrder = 0;
    addToScene(orbitLines, gpuObjects);

    const sun = new THREE.Points(
      buildSunGeometry(),
      additiveMaterial(shaders.SUN_VERTEX, shaders.SUN_FRAGMENT, {
        uPointScale: shared.uPointScale,
        uSystem: shared.uSystem,
        uTime: shared.uTime,
        uNoise: shared.uNoise,
      }),
    );
    sun.frustumCulled = false;
    sun.renderOrder = 3;
    addToScene(sun, gpuObjects);

    pipeline = createPipeline({
      renderer,
      scene,
      camera,
      time: shared.uTime,
      strength: 0.3,
      threshold: 0.7,
      shaders,
    });
    framing = createFraming({ capacity: 0, fieldOfView: FIELD_OF_VIEW });
    frameSamples = buildFrameSamples(current, particleGeometry);
    void input;
    applyPreset(preset);
  }

  function activeIndices(): { items: number[][]; workers: number[][] } {
    const botCount = (model as SceneModel).botCount;
    const items = Array.from({ length: botCount }, () => [] as number[]);
    const workers = Array.from({ length: botCount }, () => [] as number[]);
    nodes.forEach((node, index) => {
      if (node.kind === "worker") workers[node.bot].push(index);
      else if (node.status === "in-progress") items[node.bot].push(index);
    });
    return { items, workers };
  }

  function buildWorldLayer(current: SceneModel, input: SceneInput): void {
    disposeBucket(worldObjects);
    if (overlay) {
      overlay.dispose();
      overlay = null;
    }
    const random = createRandom(11);
    const world = buildWorld(current, assets.field, input, random);
    nodes = world.nodes;
    linkCount = world.links.length;
    const botCount = current.botCount;
    timeline = assignBirths(nodes, botCount, input.now);
    firstNode = nodes.reduce((best, node, index) => (node.birth < nodes[best].birth ? index : best), 0);
    shared.uBotBirth.value.length = 0;
    shared.uBotBirth.value.push(...timeline.botBirth);
    levelBuffer = Array.from({ length: botCount }, () => 1);
    shared.uBotLevel.value.length = 0;
    shared.uBotLevel.value.push(...levelBuffer);

    const active = activeIndices();
    const idle = Array.from({ length: botCount }, (_, bot) => (active.items[bot].length + active.workers[bot].length > 0 ? 0 : 1));
    shared.uPlanetIdle.value.length = 0;
    shared.uPlanetIdle.value.push(...idle);

    const filamentUniforms: Uniforms = {
      uTime: shared.uTime,
      uFocus: shared.uFocus,
      uMorph: shared.uMorph,
      uSystem: shared.uSystem,
      uSpin: shared.uSpin,
      uGrow: shared.uGrow,
      uCalm: shared.uCalm,
      uViewport: shared.uViewport,
      uWidth: { value: 4.5 * pixelRatio },
    };
    filamentMaterial = additiveMaterial(current.shaders.FILAMENT_VERTEX, current.shaders.FILAMENT_FRAGMENT, filamentUniforms, {
      side: THREE.DoubleSide,
    });
    const filaments = new THREE.Mesh(buildFilamentGeometry(current, nodes, world.links, FILAMENT_SEGMENTS), filamentMaterial);
    filaments.frustumCulled = false;
    filaments.renderOrder = 1;
    addToScene(filaments, worldObjects);

    const itemPoints = new THREE.Points(
      buildItemGeometry(nodes),
      additiveMaterial(current.shaders.ITEM_VERTEX, current.shaders.ITEM_FRAGMENT, {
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
        uSelected: shared.uSelected,
      }),
    );
    itemPoints.frustumCulled = false;
    itemPoints.renderOrder = 2;
    addToScene(itemPoints, worldObjects);

    const shapeUniforms: Uniforms = {
      uPointScale: shared.uPointScale,
      uMorph: shared.uMorph,
      uSystem: shared.uSystem,
      uSpin: shared.uSpin,
      uGrow: shared.uGrow,
      uCalm: shared.uCalm,
      uBotBirth: shared.uBotBirth,
      uBotLevel: shared.uBotLevel,
    };
    const streaks = new THREE.Points(
      buildBirthStreakGeometry(nodes),
      additiveMaterial(current.shaders.STREAK_VERTEX, current.shaders.STREAK_FRAGMENT, shapeUniforms),
    );
    streaks.frustumCulled = false;
    streaks.renderOrder = 3;
    addToScene(streaks, worldObjects);

    const trails = new THREE.Points(
      buildTrailGeometry(nodes, TRAIL_LENGTH),
      additiveMaterial(current.shaders.TRAIL_VERTEX, current.shaders.TRAIL_FRAGMENT, shapeUniforms),
    );
    trails.frustumCulled = false;
    trails.renderOrder = 2;
    addToScene(trails, worldObjects);

    const capacity = frameSamples.length + nodes.length;
    framing = createFraming({ capacity, fieldOfView: FIELD_OF_VIEW });
    fitPositions = new Float32Array(capacity * 3);
    boundsX = new Float32Array(capacity);
    boundsY = new Float32Array(capacity);
    fit.snap = true;

    const counts = Array.from({ length: botCount }, () => 0);
    nodes.forEach((node) => {
      if (node.kind === "item") counts[node.bot]++;
    });
    overlay = createOverlay({
      elements,
      bots: current.bots,
      nodes,
      counts,
      overflow: input.overflow,
      omittedBots: input.omittedBots,
      handlers: {
        onFocus: (bot: number) => {
          state.focus = bot;
          shared.uFocus.value = bot;
        },
        onFlyToNode: (index: number) => flyToNode(index),
        onFlyToBot: (bot: number, nodeIndex: number) => (nodeIndex >= 0 ? flyToNode(nodeIndex) : flyToAnchor(bot)),
        onCloseCard: () => closeCard(),
      },
    });
    overlay.setLabelMode(settings.labels);
    elements.labelsLabel.textContent = settings.labels === "all" ? "todos" : "mínimo";
    elements.labelsButton.setAttribute("aria-pressed", String(settings.labels === "all"));
    state.hovered = -1;
    state.selected = -1;
    shared.uHovered.value = -1;
    shared.uSelected.value = -1;
    elements.selectionRing.hidden = true;
    elements.ring.hidden = true;
  }

  function startFlight(goal: { yaw: number; pitch: number; zoom: number; target: THREE.Vector3; duration?: number }, after?: () => void): void {
    const from = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoomGoal, target: view.target.clone() };
    let yawDelta = goal.yaw - from.yaw;
    yawDelta = ((((yawDelta + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
    flight = {
      elapsed: 0,
      duration: goal.duration ?? 1500,
      from,
      to: { yaw: from.yaw + yawDelta, pitch: goal.pitch, zoom: goal.zoom, target: goal.target },
      after,
    };
    wake();
  }

  function aimAt(position: THREE.Vector3, zoomDistance: number): { yaw: number; pitch: number; zoom: number; target: THREE.Vector3 } {
    const length = position.length() || 1;
    return {
      yaw: Math.atan2(position.x, position.z),
      pitch: Math.min(0.7, Math.max(-0.3, Math.asin(position.y / length) + 0.12)),
      zoom: zoomDistance / fit.distance,
      target: position.clone().multiplyScalar(0.8),
    };
  }

  function flyToNode(index: number): void {
    const position = nodeWorld(index);
    closeCardSilently();
    startFlight(aimAt(position, 2.1), () => selectNode(index));
  }

  function flyToAnchor(bot: number): void {
    startFlight(aimAt(anchorWorld(bot), 2.6));
  }

  function overviewGoal(): { yaw: number; pitch: number; zoom: number; target: THREE.Vector3 } {
    return { yaw: view.yaw, pitch: pitchFor(state.layout), zoom: 1, target: new THREE.Vector3() };
  }

  function selectNode(index: number): void {
    state.selected = index;
    shared.uSelected.value = index;
    if (overlay) overlay.openCard(index);
  }

  function closeCardSilently(): void {
    state.selected = -1;
    shared.uSelected.value = -1;
    elements.selectionRing.hidden = true;
    if (overlay) overlay.closeCard();
  }

  function closeCard(): void {
    const hadSelection = state.selected >= 0;
    closeCardSilently();
    if (hadSelection) startFlight(overviewGoal());
  }

  function syncLayoutIndex(): void {
    const index = elements.layoutButtons.findIndex((button) => button.dataset.layout === state.layout);
    elements.layouts.style.setProperty("--index", String(index));
  }

  function setLayout(next: LayoutId): void {
    if (state.layout === next) return;
    state.layout = next;
    settings.layout = next;
    elements.layoutButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.layout === next)));
    syncLayoutIndex();
    closeCardSilently();
    startFlight({ ...overviewGoal(), duration: 2200 });
    onSettingsChange({ layout: next });
  }

  function replayDuration(): number {
    return reducedMotionQuery.matches ? REDUCED_REPLAY_SECONDS : REPLAY_SECONDS;
  }

  function shownReplayProgress(): number {
    if (!reducedMotionQuery.matches) return replay.progress;
    return Math.min(1, Math.floor(replay.progress * REDUCED_REPLAY_STEPS) / REDUCED_REPLAY_STEPS);
  }

  function setPauseButton(paused: boolean): void {
    elements.replayPause.setAttribute("aria-label", paused ? "Continuar" : "Pausar");
    elements.replayPause.replaceChildren(pixelIcon(paused ? "play" : "pause", { scale: 2 }));
  }

  function startReplay({ held = false, progress = 0, still = false }: { held?: boolean; progress?: number; still?: boolean } = {}): void {
    if (!timeline) return;
    replay.active = true;
    replay.paused = held;
    replay.progress = progress;
    replay.still = still;
    shared.uCalm.value = reducedMotionQuery.matches ? 1 : 0;
    root.classList.add("is-replaying");
    root.classList.remove("is-arriving");
    elements.replay.hidden = false;
    elements.growButton.disabled = true;
    elements.growLabel.textContent = "Crescendo…";
    flight = null;
    closeCardSilently();
    setPauseButton(held);
    wake();
  }

  function finishReplay(): void {
    if (!replay.active) return;
    replay.active = false;
    replay.paused = false;
    shared.uGrow.value = 1.2;
    shared.uCalm.value = 0;
    shared.uBotLevel.value.length = 0;
    shared.uBotLevel.value.push(...levelBuffer.map(() => 1));
    if (overlay) overlay.setReplay(null);
    elements.replay.hidden = true;
    root.classList.remove("is-replaying");
    root.classList.add("is-arriving");
    elements.growButton.disabled = false;
    elements.growLabel.textContent = "Ver crescer";
    fit.snap = true;
  }

  function startGrow(): void {
    if (replay.active || (intro && intro.active)) return;
    startReplay();
  }

  function toggleReplayPause(): void {
    if (!replay.active) return;
    replay.paused = !replay.paused;
    setPauseButton(replay.paused);
    wake();
  }

  function updateReplay(delta: number): void {
    if (!replay.active || !timeline) return;
    if (!replay.paused) replay.progress += delta / replayDuration();
    if (replay.progress >= 1 && !replay.still) {
      finishReplay();
      return;
    }
    const progress = Math.min(1, shownReplayProgress());
    const grow = progress * REPLAY_END;
    shared.uGrow.value = grow;
    botLevels(grow, timeline, levelBuffer);
    shared.uBotLevel.value.length = 0;
    shared.uBotLevel.value.push(...levelBuffer);
    elements.replayDate.textContent = formatReplayDate(replayDate(grow, timeline));
    elements.replayFill.style.width = `${(progress * 100).toFixed(1)}%`;
    elements.replayTrack.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
    if (overlay) overlay.setReplay({ botVisible: timeline.botBirth.map((birth) => grow >= birth + FLY_SPAN), calloutsVisible: false });
  }

  function replayCamera(): { zoom: number; target: THREE.Vector3 | null } {
    if (!replay.active) return { zoom: 1, target: null };
    const eased = easeInOut(Math.min(1, shownReplayProgress() / REPLAY_ZOOM_SPAN));
    const first = nodeWorld(firstNode);
    return { zoom: REPLAY_ZOOM_START + (1 - REPLAY_ZOOM_START) * eased, target: first.multiplyScalar(0.9 * (1 - eased)) };
  }

  function pickNode(): number {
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

  function placeRing(element: HTMLElement, x: number, y: number, size: number): void {
    const diameter = Math.max(22, size);
    element.style.width = `${diameter}px`;
    element.style.height = `${diameter}px`;
    element.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px)`;
    element.hidden = false;
  }

  function updateHover(): void {
    if (!overlay) return;
    if (forcedHover >= 0 && !pointer.dragging && !flight) state.hovered = forcedHover;
    else if (!pointer.inside || pointer.dragging || flight) state.hovered = -1;
    else state.hovered = pickNode();
    shared.uHovered.value = state.hovered;
    canvas.classList.toggle("is-over-item", state.hovered >= 0);
    if (state.hovered >= 0) {
      const projected = projectNode(state.hovered);
      const size = nodes[state.hovered].spriteKind > 0 ? 46 : 26;
      placeRing(elements.ring, projected.x, projected.y, size);
      overlay.showTooltip(state.hovered, projected.x, projected.y, cssWidth, cssHeight);
    } else {
      elements.ring.hidden = true;
      overlay.hideTooltip();
    }
    if (state.selected >= 0) {
      const projected = projectNode(state.selected);
      placeRing(elements.selectionRing, projected.x, projected.y, nodes[state.selected].spriteKind > 0 ? 62 : 34);
    }
  }

  function hoverBot(anchors: Projection[]): number {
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

  function updateLabels(): void {
    if (!overlay) return;
    const rootRect = root.getBoundingClientRect();
    const obstacleElements = [elements.agora, elements.card, elements.layouts, elements.toolbar];
    const obstacles = obstacleElements
      .filter((node) => !node.hidden)
      .map((node) => node.getBoundingClientRect())
      .map((rect) => ({ left: rect.left - rootRect.left, top: rect.top - rootRect.top, width: rect.width, height: rect.height }));
    const anchors = gemAnchors.map((_, bot) => screenOf(anchorWorld(bot)));
    const starScreens: Record<number, Projection> = {};
    overlay.orderedActive.forEach((nodeIndex: number) => {
      starScreens[nodeIndex] = screenOf(nodeWorld(nodeIndex));
    });
    overlay.primary.forEach((nodeIndex: number) => {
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
      tagBot: hoverBot(anchors),
    });
  }

  function frameInterval(nowMs: number): number {
    if (isStill || isBusy()) return 0;
    return nowMs - lastInteraction > IDLE_AFTER_MS ? IDLE_FRAME_MS : 0;
  }

  function frame(timeMs: number): void {
    if (!shouldRun() || !model || !nebulaScene || !nebulaTarget || !nebulaCamera || !pipeline) {
      running = false;
      return;
    }
    const interval = frameInterval(timeMs);
    if (interval > 0 && timeMs - lastTime < interval - 2) {
      frameHandle = scheduleFrame();
      return;
    }
    const delta = Math.max(0, Math.min((timeMs - lastTime) / 1000, 0.1));
    lastTime = timeMs;
    totalFrames++;
    frameWindow.push(delta);
    if (frameWindow.length > FRAME_WINDOW) frameWindow.shift();

    morph.galaxyProgress = approach(morph.galaxyProgress, state.layout === "galaxy" ? 1 : 0, delta);
    morph.systemProgress = approach(morph.systemProgress, state.layout === "system" ? 1 : 0, delta);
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
      flight.elapsed += delta * 1000;
      const t = Math.min(1, flight.elapsed / flight.duration);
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

    const time = timeMs / 1000;
    shared.uTime.value = time;
    const drift = isStill ? 0 : 1;
    const yaw = view.yaw + drift * 0.05 * Math.sin(time * 0.11);
    const pitch = view.pitch + drift * 0.03 * Math.sin(time * 0.07 + 1.0);
    const replayView = replayCamera();
    updateFit(delta);
    const distance = fit.distance * view.zoom * replayView.zoom * (1 + drift * 0.012 * Math.sin(time * 0.09));
    const fitWeight = 1 - Math.min(1, view.target.length() / 0.6);
    lookTargetBuffer.copy(view.target).addScaledVector(fit.center, fitWeight);
    if (replayView.target) lookTargetBuffer.add(replayView.target);
    const cosPitch = Math.cos(pitch);
    camera.position.set(
      lookTargetBuffer.x + Math.sin(yaw) * cosPitch * distance,
      lookTargetBuffer.y + Math.sin(pitch) * distance,
      lookTargetBuffer.z + Math.cos(yaw) * cosPitch * distance,
    );
    camera.lookAt(lookTargetBuffer);
    camera.updateMatrixWorld(true);

    const syncFrame = quality.wantsSync;
    const cpuStart = performance.now();
    renderer.setRenderTarget(nebulaTarget);
    renderer.render(nebulaScene, nebulaCamera);
    renderer.setRenderTarget(null);
    pipeline.render();
    if (syncFrame) {
      glContext.readPixels(0, 0, 1, 1, glContext.RGBA, glContext.UNSIGNED_BYTE, syncPixel);
      quality.record(performance.now() - cpuStart);
    }
    quality.tick();

    updateHover();
    updateLabels();
    if (intro && intro.active) intro.update(delta, screenOf(fit.center));

    frameHandle = scheduleFrame();
  }

  function begin(input: SceneInput): void {
    if (introPlayed || isStill) return;
    introPlayed = true;
    if (!settings.showIntro) return;
    const reduced = reducedMotionQuery.matches;
    startReplay({ held: true });
    root.classList.add("is-intro");
    root.tabIndex = -1;
    root.focus({ preventScroll: true });
    intro = createIntro({
      canvas: elements.introCanvas,
      reducedMotion: reduced,
      keyTarget: root,
      getSize: () => ({ width: cssWidth, height: cssHeight }),
      onIgnite: () => {
        replay.paused = false;
        setPauseButton(false);
      },
      onFinish: (skipped: boolean) => {
        elements.introHint.hidden = true;
        root.classList.remove("is-intro");
        if (skipped) finishReplay();
      },
    });
    elements.introHint.hidden = reduced;
    void intro.start({ time: null });
    void input;
  }

  function setData(input: SceneInput): void {
    if (disposed) return;
    currentInput = input;
    if (input.bots.length === 0) {
      disposeGpu();
      if (overlay) {
        overlay.dispose();
        overlay = null;
      }
      model = null;
      signature = "";
      nodes = [];
      readyToRender = false;
      elements.agoraSummary.textContent = "0 bots";
      return;
    }
    const nextSignature = botSignature(input);
    if (!model || nextSignature !== signature) {
      disposeGpu();
      const counts = input.bots.map((_, bot) => input.items.filter((item) => item.bot === bot).length);
      model = createSceneModel(input.bots, counts);
      signature = nextSignature;
      buildGpu(model, input);
    }
    buildWorldLayer(model, input);
    elements.agoraSummary.textContent = `${activeBotCount() + input.overflow.length} de ${input.bots.length + input.overflow.length + input.omittedBots} ativos`;
    readyToRender = true;
    if (cssWidth > 1) resize();
    else applyPixelRatio(pixelRatio);
    begin(input);
    void (async () => {
      if (!nebulaScene || !nebulaCamera || !pipeline) return;
      try {
        await Promise.all([renderer.compileAsync(nebulaScene, nebulaCamera), renderer.compileAsync(scene, camera), pipeline.compile()]);
      } catch {
        return;
      }
      wake();
    })();
    wake();
  }

  function activeBotCount(): number {
    const active = activeIndices();
    return active.items.filter((list, bot) => list.length + active.workers[bot].length > 0).length;
  }

  function setVisible(next: boolean): void {
    visible = next;
    if (next) wake();
  }

  function applySettings(next: SceneSettings): void {
    if (disposed) return;
    const labelsChanged = next.labels !== settings.labels;
    settings.labels = next.labels;
    settings.showIntro = next.showIntro;
    elements.introToggle.checked = next.showIntro;
    if (labelsChanged && overlay) {
      overlay.setLabelMode(next.labels);
      elements.labelsLabel.textContent = next.labels === "all" ? "todos" : "mínimo";
      elements.labelsButton.setAttribute("aria-pressed", String(next.labels === "all"));
    }
    if (next.quality !== settings.quality) {
      settings.quality = next.quality;
      quality.setMode(next.quality);
    }
    if (next.layout !== state.layout) setLayout(next.layout);
    wake();
  }

  function stats(): SceneStats {
    const total = frameWindow.reduce((sum, value) => sum + value, 0);
    return {
      frames: totalFrames,
      running,
      visible,
      averageFrameMs: frameWindow.length ? (total / frameWindow.length) * 1000 : 0,
      pixelRatio,
      canvas: [canvas.width, canvas.height],
      particles: Math.min(PARTICLE_COUNT, preset.particles),
      nodes: nodes.length,
      links: linkCount,
      quality: { mode: quality.mode, level: quality.level, settled: quality.settled },
      memory: {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        programs: renderer.info.programs ? renderer.info.programs.length : 0,
      },
    };
  }

  function rehost(): void {
    if (disposed) return;
    frameHost.cancelAnimationFrame(frameHandle);
    running = false;
    hostBinding.rebind();
    resize();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    running = false;
    frameHost.cancelAnimationFrame(frameHandle);
    cleanups.forEach((cleanup) => cleanup());
    cleanups.length = 0;
    if (intro) intro.dispose();
    intro = null;
    if (overlay) overlay.dispose();
    overlay = null;
    disposeGpu();
    shared.uNoise.value = null as unknown as THREE.Data3DTexture;
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    root.classList.remove("is-intro", "is-replaying", "is-arriving", "has-card", "labels-all", "is-dragging", "is-still");
    nodes = [];
    model = null;
    currentInput = null;
  }

  listen(elements.qualityButton, "click", () => {
    const next = quality.cycle();
    settings.quality = next;
    onSettingsChange({ quality: next });
  });
  listen(elements.labelsButton, "click", () => {
    const next: LabelMode = settings.labels === "all" ? "minimal" : "all";
    settings.labels = next;
    if (overlay) overlay.setLabelMode(next);
    elements.labelsLabel.textContent = next === "all" ? "todos" : "mínimo";
    elements.labelsButton.setAttribute("aria-pressed", String(next === "all"));
    onSettingsChange({ labels: next });
  });
  listen(elements.introToggle, "change", () => {
    settings.showIntro = elements.introToggle.checked;
    onSettingsChange({ showIntro: settings.showIntro });
  });
  elements.introToggle.checked = settings.showIntro;
  elements.layoutButtons.forEach((button) => {
    listen(button, "click", () => setLayout(button.dataset.layout as LayoutId));
    button.setAttribute("aria-pressed", String(button.dataset.layout === state.layout));
  });
  syncLayoutIndex();
  elements.replayTrack.setAttribute("role", "progressbar");
  elements.replayTrack.setAttribute("aria-valuemin", "0");
  elements.replayTrack.setAttribute("aria-valuemax", "100");
  setPauseButton(false);
  listen(elements.replayPause, "click", toggleReplayPause);
  listen(elements.replaySkip, "click", finishReplay);
  listen(elements.growButton, "click", startGrow);

  listen(canvas, "pointerdown", (event: PointerEvent) => {
    pointer.dragging = true;
    pointer.moved = 0;
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add("is-dragging");
    root.classList.add("is-dragging");
    if (overlay) overlay.dismissHint();
    wake();
  });
  listen(canvas, "pointermove", (event: PointerEvent) => {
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
  listen(canvas, "pointerup", (event: PointerEvent) => {
    pointer.dragging = false;
    canvas.classList.remove("is-dragging");
    root.classList.remove("is-dragging");
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (pointer.moved < 5) {
      if (state.hovered >= 0) selectNode(state.hovered);
      else closeCard();
    }
  });
  listen(canvas, "pointerleave", () => {
    pointer.inside = false;
  });
  listen(
    canvas,
    "wheel",
    (event: WheelEvent) => {
      event.preventDefault();
      flight = null;
      view.zoomGoal = Math.min(1.8, Math.max(0.3, view.zoomGoal * Math.exp(event.deltaY * 0.0012)));
      if (overlay) overlay.dismissHint();
      lastInteraction = performance.now();
      wake();
    },
    { passive: false },
  );
  listen(root, "keydown", (event: KeyboardEvent) => {
    lastInteraction = performance.now();
    if (event.key !== "Escape") return;
    if (replay.active) finishReplay();
    else closeCard();
  });
  (["pointermove", "pointerdown", "touchstart"] as const).forEach((name) => {
    listen(
      root,
      name,
      () => {
        lastInteraction = performance.now();
        wake();
      },
      { passive: true, capture: true },
    );
  });
  const resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(container);
  cleanups.push(() => resizeObserver.disconnect());
  const hostBinding = bindHostEvents(root, () => wake());
  cleanups.push(() => hostBinding.dispose());

  quality.setMode(isStill && settings.quality === "auto" ? "high" : QUALITY_MODES.includes(settings.quality) ? settings.quality : "auto");
  state.layout = settings.layout;

  const debug: SceneDebug = {
    fitState: () => ({
      free: fit.free,
      distance: fit.distance,
      center: fit.center.toArray(),
      screen: screenOf(fit.center),
      bounds: fit.bounds,
      sizeRatio: Math.max(fit.bounds.x1 - fit.bounds.x0, fit.bounds.y1 - fit.bounds.y0) / Math.min(fit.free.width, fit.free.height),
    }),
    spotState: () => (overlay ? overlay.spotState() : null),
    replayState: () => ({
      active: replay.active,
      paused: replay.paused,
      progress: replay.progress,
      grow: shared.uGrow.value,
      intro: intro ? intro.active : false,
      introTime: intro ? intro.time : 0,
    }),
    flightState: () => (flight ? { active: true, elapsed: flight.elapsed, duration: flight.duration } : { active: false, elapsed: 0, duration: 0 }),
    startReplay,
    skipIntro: () => {
      if (intro) intro.skip();
    },
    hoverActive: () => {
      let best = -1;
      let bestDepth = Infinity;
      const panelRight = elements.agora.getBoundingClientRect().right - root.getBoundingClientRect().left;
      nodes.forEach((node, index) => {
        if (node.kind !== "item" || node.status !== "in-progress") return;
        const projected = projectNode(index);
        if (!projected.visible || projected.x < panelRight + 40 || projected.x > cssWidth - 40) return;
        if (projected.camDistance < bestDepth) {
          bestDepth = projected.camDistance;
          best = index;
        }
      });
      if (best >= 0) {
        const projected = projectNode(best);
        pointer.x = projected.x;
        pointer.y = projected.y;
        pointer.inside = true;
        forcedHover = best;
      }
      return best;
    },
    setView: (yaw: number, pitch: number) => {
      view.yaw = yaw;
      view.pitch = pitch;
    },
    nodes: () =>
      nodes.map((node) => ({
        bot: (currentInput ? currentInput.bots[node.bot].name : String(node.bot)),
        kind: node.kind,
        title: node.title,
        status: node.status,
      })),
  };

  return { setData, setVisible, applySettings, resize, startGrow, finishReplay, setLayout, stats, debug, rehost, dispose };
}
