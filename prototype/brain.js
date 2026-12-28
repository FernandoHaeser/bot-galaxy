import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createRandom } from './random.js';
import { createNoise } from './noise.js';
import {
  sampleCerebrumPoint,
  sampleCerebellumPoint,
  sampleStemPoint
} from './shape.js';
import { BOTS, createItems, brightnessForAge } from './data.js';
import {
  POINT_VERTEX,
  NEURON_FRAGMENT,
  ITEM_FRAGMENT,
  LINE_VERTEX,
  LINE_FRAGMENT
} from './shaders.js';

const NEURON_COUNTS = { cerebrum: 2500, cerebellum: 400, stem: 100 };
const CORTEX_COUNTS = { cerebrum: 26000, cerebellum: 3600, stem: 900 };
const MAX_LINKS = 460;
const LINK_SEGMENTS = 10;
const FIELD_OF_VIEW = 38;
const BASE_DISTANCE = 3.1;
const AUTO_SPIN = 0.07;

const query = new URLSearchParams(location.search);
const isStill = query.has('still');

const container = document.getElementById('stage');
const legend = document.getElementById('legend');
const tooltip = document.getElementById('tooltip');
const ring = document.getElementById('ring');
const card = document.getElementById('card');
const cardTitle = document.getElementById('card-title');
const cardBot = document.getElementById('card-bot');
const cardFacts = document.getElementById('card-facts');
const cardLink = document.getElementById('card-link');
const cardClose = document.getElementById('card-close');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setClearColor(0x04050b, 1);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 60);
const brain = new THREE.Group();
brain.position.y = 0.12;
scene.add(brain);

const random = createRandom(7);
const noise = createNoise(11);
const now = Date.now();
const items = createItems(now);

const colors = BOTS.map((bot) => new THREE.Color(bot.color));
const neutralColor = new THREE.Color('#6f86c9');
const stemColor = new THREE.Color('#9a8fb0');

const NEURON_STYLE = {
  cerebrum: { level: 0.32, size: 0.02 },
  cerebellum: { level: 0.5, size: 0.015 },
  stem: { level: 0.2, size: 0.015 }
};
const CORTEX_STYLE = {
  cerebrum: { level: 0.5, size: 0.0075 },
  cerebellum: { level: 0.42, size: 0.0065 },
  stem: { level: 0.26, size: 0.006 }
};

function buildCloud(counts, style) {
  const total = counts.cerebrum + counts.cerebellum + counts.stem;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const bright = new Float32Array(total);
  const bot = new Float32Array(total);
  const pulse = new Float32Array(total);
  const phase = new Float32Array(total);

  const write = (index, sample, kind) => {
    position.set(sample.position, index * 3);
    normal.set(sample.normal, index * 3);
    const base = sample.bot >= 0 ? new THREE.Color().copy(neutralColor).lerp(colors[sample.bot], 0.82) : stemColor;
    color.set([base.r, base.g, base.b], index * 3);
    const crestLevel = 0.35 + 0.65 * sample.crest;
    const depthFade = 1 - Math.min(0.5, sample.depth * 3.2);
    bright[index] = style[kind].level * crestLevel * depthFade;
    size[index] = style[kind].size * (0.8 + random() * 0.6);
    bot[index] = sample.bot;
    phase[index] = random() * 6.28;
  };

  let cursor = 0;
  for (let index = 0; index < counts.cerebrum; index++) {
    write(cursor++, sampleCerebrumPoint(random, noise), 'cerebrum');
  }
  for (let index = 0; index < counts.cerebellum; index++) {
    write(cursor++, sampleCerebellumPoint(random, noise), 'cerebellum');
  }
  for (let index = 0; index < counts.stem; index++) {
    write(cursor++, sampleStemPoint(random), 'stem');
  }
  return { total, position, normal, color, size, bright, bot, pulse, phase };
}

const pointUniforms = {
  uTime: { value: 0 },
  uScale: { value: 1000 },
  uFocus: { value: -1 },
  uSelected: { value: -1 }
};
const lineUniforms = { uTime: pointUniforms.uTime, uFocus: pointUniforms.uFocus };

function buildPoints(data, fragmentShader) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(data.normal, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(data.color, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(data.size, 1));
  geometry.setAttribute('aBright', new THREE.BufferAttribute(data.bright, 1));
  geometry.setAttribute('aBot', new THREE.BufferAttribute(data.bot, 1));
  geometry.setAttribute('aPulse', new THREE.BufferAttribute(data.pulse, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(data.phase, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  const material = new THREE.ShaderMaterial({
    uniforms: pointUniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

const cortex = buildCloud(CORTEX_COUNTS, CORTEX_STYLE);
brain.add(buildPoints(cortex, NEURON_FRAGMENT));
const neurons = buildCloud(NEURON_COUNTS, NEURON_STYLE);
brain.add(buildPoints(neurons, NEURON_FRAGMENT));

function buildPools() {
  const pools = BOTS.map(() => []);
  let attempts = 0;
  while (pools.some((pool) => pool.length < 260) && attempts < 60000) {
    attempts++;
    const sample = sampleCerebrumPoint(random, noise);
    if (sample.crest < 0.75 || sample.depth > 0.03) continue;
    if (pools[sample.bot].length < 320) pools[sample.bot].push(sample);
  }
  return pools;
}

function distanceBetween(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function placeItems() {
  const pools = buildPools();
  const chains = BOTS.map(() => []);
  items.forEach((item, index) => chains[item.bot].push(index));
  chains.forEach((chain, botIndex) => {
    chain.sort((a, b) => items[b].ageDays - items[a].ageDays);
    const pool = pools[botIndex];
    const recent = [];
    chain.forEach((itemIndex, order) => {
      let chosen = pool[Math.floor(random() * pool.length)];
      if (order > 0) {
        const previous = items[chain[order - 1]].sample.position;
        let bestDistance = Infinity;
        for (let attempt = 0; attempt < 26; attempt++) {
          const candidate = pool[Math.floor(random() * pool.length)];
          const distance = distanceBetween(candidate.position, previous);
          const crowded = recent.some((point) => distanceBetween(point, candidate.position) < 0.055);
          if (!crowded && distance < bestDistance) {
            bestDistance = distance;
            chosen = candidate;
          }
        }
      }
      items[itemIndex].sample = chosen;
      items[itemIndex].order = order;
      recent.push(chosen.position);
      if (recent.length > 8) recent.shift();
    });
    chain.forEach((itemIndex, order) => {
      items[itemIndex].previous = order > 0 ? chain[order - 1] : -1;
    });
  });
}

placeItems();

function buildItems() {
  const total = items.length;
  const data = {
    total,
    position: new Float32Array(total * 3),
    normal: new Float32Array(total * 3),
    color: new Float32Array(total * 3),
    size: new Float32Array(total),
    bright: new Float32Array(total),
    bot: new Float32Array(total),
    pulse: new Float32Array(total),
    phase: new Float32Array(total)
  };
  items.forEach((item, index) => {
    data.position.set(item.sample.position, index * 3);
    data.normal.set(item.sample.normal, index * 3);
    const tint = colors[item.bot];
    data.color.set([tint.r, tint.g, tint.b], index * 3);
    const inProgress = item.status === 'in-progress';
    item.brightness = inProgress ? 1.15 : brightnessForAge(item.ageDays);
    item.size = inProgress ? 0.075 : 0.036 + 0.02 * item.brightness;
    data.size[index] = item.size;
    data.bright[index] = item.brightness * 1.25;
    data.bot[index] = item.bot;
    data.pulse[index] = inProgress ? 1 : 0;
    data.phase[index] = random() * 6.28;
  });
  return data;
}

const itemData = buildItems();
brain.add(buildPoints(itemData, ITEM_FRAGMENT));

function buildLinks() {
  const links = [];
  items.forEach((item, index) => {
    if (item.previous >= 0) {
      links.push({ from: item.previous, to: index, active: item.status === 'in-progress' ? 1 : 0 });
    }
  });
  items.forEach((item, index) => {
    if (item.status !== 'in-progress') return;
    const siblings = items
      .map((other, otherIndex) => ({ other, otherIndex }))
      .filter(({ other, otherIndex }) => other.bot === item.bot && otherIndex !== index && otherIndex !== item.previous)
      .map(({ otherIndex }) => ({
        otherIndex,
        distance: distanceBetween(items[otherIndex].sample.position, item.sample.position)
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 3);
    siblings.forEach(({ otherIndex }) => links.push({ from: otherIndex, to: index, active: 1 }));
  });
  return links.slice(0, MAX_LINKS);
}

function buildLines(links) {
  const vertexCount = links.length * LINK_SEGMENTS * 2;
  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  const color = new Float32Array(vertexCount * 3);
  const parameter = new Float32Array(vertexCount);
  const phase = new Float32Array(vertexCount);
  const active = new Float32Array(vertexCount);
  const bright = new Float32Array(vertexCount);
  const bot = new Float32Array(vertexCount);
  let cursor = 0;

  links.forEach((link) => {
    const a = items[link.from].sample;
    const b = items[link.to].sample;
    const tint = colors[items[link.to].bot];
    const length = distanceBetween(a.position, b.position);
    const lift = Math.min(0.09, length * 0.3);
    const mixNormal = [
      a.normal[0] + b.normal[0],
      a.normal[1] + b.normal[1],
      a.normal[2] + b.normal[2]
    ];
    const mixLength = Math.hypot(...mixNormal) || 1;
    const direction = mixNormal.map((value) => value / mixLength);
    const linkPhase = random();
    const level = Math.max(items[link.to].brightness, items[link.from].brightness) * (link.active ? 1.2 : 0.8);

    const pointAt = (t) => {
      const arc = Math.sin(Math.PI * t) * lift;
      return [
        a.position[0] + (b.position[0] - a.position[0]) * t + direction[0] * arc,
        a.position[1] + (b.position[1] - a.position[1]) * t + direction[1] * arc,
        a.position[2] + (b.position[2] - a.position[2]) * t + direction[2] * arc
      ];
    };

    for (let segment = 0; segment < LINK_SEGMENTS; segment++) {
      for (const t of [segment / LINK_SEGMENTS, (segment + 1) / LINK_SEGMENTS]) {
        position.set(pointAt(t), cursor * 3);
        normal.set(direction, cursor * 3);
        color.set([tint.r, tint.g, tint.b], cursor * 3);
        parameter[cursor] = t;
        phase[cursor] = linkPhase;
        active[cursor] = link.active;
        bright[cursor] = level;
        bot[cursor] = items[link.to].bot;
        cursor++;
      }
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('aT', new THREE.BufferAttribute(parameter, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geometry.setAttribute('aActive', new THREE.BufferAttribute(active, 1));
  geometry.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));
  geometry.setAttribute('aBot', new THREE.BufferAttribute(bot, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  const material = new THREE.ShaderMaterial({
    uniforms: lineUniforms,
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  return lines;
}

const links = buildLinks();
brain.add(buildLines(links));

function buildDust() {
  const count = 520;
  const position = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const radius = 5 + random() * 12;
    const z = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - z * z);
    position.set([radius * ring * Math.cos(angle), radius * z * 0.7, radius * ring * Math.sin(angle)], index * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  const material = new THREE.PointsMaterial({
    color: 0x5a6fb8,
    size: 1.3,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return new THREE.Points(geometry, material);
}

const dust = buildDust();
scene.add(dust);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.5, 0.22);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const view = {
  yaw: Number(query.get('yaw') ?? -1.0),
  pitch: Number(query.get('pitch') ?? 0.14),
  distance: BASE_DISTANCE,
  targetDistance: BASE_DISTANCE,
  spin: 0
};

let aspectDistanceBoost = 1;

function resize() {
  const width = container.clientWidth;
  const height = container.clientHeight;
  renderer.setSize(width, height);
  composer.setSize(width, height);
  bloom.setSize(width, height);
  camera.aspect = width / height;
  aspectDistanceBoost = Math.max(1, 1.45 / camera.aspect);
  camera.updateProjectionMatrix();
  pointUniforms.uScale.value =
    (height * renderer.getPixelRatio()) / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
}

window.addEventListener('resize', resize);
resize();

function buildLegend() {
  const counts = BOTS.map(() => 0);
  items.forEach((item) => counts[item.bot]++);
  BOTS.forEach((bot, index) => {
    const row = document.createElement('li');
    row.className = 'legend-row';
    row.tabIndex = 0;
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.setProperty('--bot-color', bot.color);
    const name = document.createElement('span');
    name.className = 'legend-name';
    name.textContent = bot.name;
    const count = document.createElement('span');
    count.className = 'legend-count';
    count.textContent = String(counts[index]);
    row.append(dot, name, count);
    const focus = () => (pointUniforms.uFocus.value = index);
    const release = () => (pointUniforms.uFocus.value = -1);
    row.addEventListener('pointerenter', focus);
    row.addEventListener('pointerleave', release);
    row.addEventListener('focus', focus);
    row.addEventListener('blur', release);
    legend.appendChild(row);
  });
}

buildLegend();

const pointer = { x: -1, y: -1, inside: false, dragging: false, moved: 0, lastX: 0, lastY: 0 };
const state = { hovered: -1, selected: -1 };
const worldPosition = new THREE.Vector3();
const worldNormal = new THREE.Vector3();
const toCamera = new THREE.Vector3();

function projectItem(index) {
  const sample = items[index].sample;
  worldPosition.set(...sample.position).applyMatrix4(brain.matrixWorld);
  worldNormal.set(...sample.normal).transformDirection(brain.matrixWorld);
  toCamera.copy(camera.position).sub(worldPosition);
  const distance = toCamera.length();
  const facing = worldNormal.dot(toCamera) / distance;
  worldPosition.project(camera);
  const width = container.clientWidth;
  const height = container.clientHeight;
  return {
    x: (worldPosition.x * 0.5 + 0.5) * width,
    y: (-worldPosition.y * 0.5 + 0.5) * height,
    facing,
    distance,
    pixelSize: (items[index].size * pointUniforms.uScale.value) / distance / renderer.getPixelRatio()
  };
}

function pickItem() {
  let best = -1;
  let bestScore = Infinity;
  for (let index = 0; index < items.length; index++) {
    const projected = projectItem(index);
    if (projected.facing < 0.02) continue;
    const reach = Math.max(11, projected.pixelSize * 0.6);
    const gap = Math.hypot(projected.x - pointer.x, projected.y - pointer.y);
    if (gap > reach) continue;
    const score = gap + projected.distance * 2;
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

function formatDate(date) {
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function statusLabel(item) {
  return item.status === 'in-progress' ? 'em andamento' : 'concluído';
}

function showTooltip(index, x, y) {
  const item = items[index];
  tooltip.replaceChildren();
  const title = document.createElement('strong');
  title.textContent = item.title;
  const meta = document.createElement('span');
  meta.className = 'meta';
  const dot = document.createElement('i');
  dot.style.setProperty('--bot-color', BOTS[item.bot].color);
  meta.append(dot, `${BOTS[item.bot].name}, ${statusLabel(item)}, ${formatDate(item.createdAt)}`);
  tooltip.append(title, meta);
  tooltip.hidden = false;
  const width = tooltip.offsetWidth;
  const height = tooltip.offsetHeight;
  const left = Math.min(Math.max(8, x + 18), container.clientWidth - width - 8);
  const top = Math.min(Math.max(8, y - height - 14), container.clientHeight - height - 8);
  tooltip.style.transform = `translate(${left}px, ${top}px)`;
}

function placeRing(element, x, y, pixelSize) {
  const diameter = Math.max(22, pixelSize * 1.9);
  element.style.width = `${diameter}px`;
  element.style.height = `${diameter}px`;
  element.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px)`;
  element.hidden = false;
}

function openCard(index) {
  const item = items[index];
  state.selected = index;
  cardTitle.textContent = item.title;
  cardBot.textContent = BOTS[item.bot].name;
  cardBot.style.setProperty('--bot-color', BOTS[item.bot].color);
  cardFacts.replaceChildren();
  const facts = [
    ['Status', statusLabel(item)],
    ['Data', formatDate(item.createdAt)],
    ['Etapas', String(item.steps)],
    ['Arquivos', String(item.files)]
  ];
  facts.forEach(([label, value]) => {
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.textContent = value;
    cardFacts.append(term, detail);
  });
  cardLink.textContent = item.previous >= 0 ? `Ligado a: ${items[item.previous].title}` : 'Primeiro item deste bot';
  card.hidden = false;
  card.style.setProperty('--bot-color', BOTS[item.bot].color);
}

function closeCard() {
  state.selected = -1;
  card.hidden = true;
  selectionRing.hidden = true;
}

const selectionRing = document.getElementById('selection-ring');

cardClose.addEventListener('click', closeCard);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeCard();
});

const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', (event) => {
  pointer.dragging = true;
  pointer.moved = 0;
  pointer.lastX = event.clientX;
  pointer.lastY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add('is-dragging');
});

canvas.addEventListener('pointermove', (event) => {
  const bounds = canvas.getBoundingClientRect();
  pointer.x = event.clientX - bounds.left;
  pointer.y = event.clientY - bounds.top;
  pointer.inside = true;
  if (pointer.dragging) {
    const dx = event.clientX - pointer.lastX;
    const dy = event.clientY - pointer.lastY;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    view.yaw += dx * 0.0055;
    view.pitch = Math.max(-1.2, Math.min(1.2, view.pitch + dy * 0.0055));
  }
});

canvas.addEventListener('pointerup', (event) => {
  pointer.dragging = false;
  canvas.classList.remove('is-dragging');
  canvas.releasePointerCapture(event.pointerId);
  if (pointer.moved < 5) {
    if (state.hovered >= 0) openCard(state.hovered);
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
    view.targetDistance = Math.min(7.5, Math.max(1.9, view.targetDistance * Math.exp(event.deltaY * 0.0012)));
  },
  { passive: false }
);

const fpsWindow = [];
let fpsValue = 0;
let lastTime = performance.now();

function updateHover() {
  if (!pointer.inside || pointer.dragging) {
    if (pointer.dragging) state.hovered = -1;
    else if (!pointer.inside) state.hovered = -1;
  } else {
    state.hovered = pickItem();
  }
  canvas.classList.toggle('is-over-item', state.hovered >= 0);
  if (state.hovered >= 0) {
    const projected = projectItem(state.hovered);
    placeRing(ring, projected.x, projected.y, projected.pixelSize);
    showTooltip(state.hovered, projected.x, projected.y);
  } else {
    ring.hidden = true;
    tooltip.hidden = true;
  }
  if (state.selected >= 0) {
    const projected = projectItem(state.selected);
    placeRing(selectionRing, projected.x, projected.y, projected.pixelSize * 1.3);
  }
}

function frame(time) {
  const delta = Math.min((time - lastTime) / 1000, 0.1);
  lastTime = time;
  fpsWindow.push(delta);
  if (fpsWindow.length > 120) fpsWindow.shift();
  fpsValue = fpsWindow.length / fpsWindow.reduce((sum, value) => sum + value, 0);

  const targetSpin = isStill || pointer.dragging || state.hovered >= 0 ? 0 : AUTO_SPIN;
  view.spin += (targetSpin - view.spin) * (1 - Math.exp(-delta * 4));
  view.yaw += view.spin * delta;
  view.distance += (view.targetDistance - view.distance) * (1 - Math.exp(-delta * 8));

  brain.rotation.set(view.pitch, view.yaw, 0, 'XYZ');
  dust.rotation.y = view.yaw * 0.15;
  camera.position.set(0, 0, view.distance * aspectDistanceBoost);
  camera.lookAt(0, 0, 0);
  brain.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);

  pointUniforms.uTime.value = time / 1000;
  updateHover();
  composer.render();
  requestAnimationFrame(frame);
}

window.brainPrototype = {
  fps: () => fpsValue,
  itemCount: () => items.length,
  neuronCount: () => neurons.total,
  linkCount: () => links.length,
  setView: (yaw, pitch) => {
    view.yaw = yaw;
    view.pitch = pitch;
  },
  hoverNewest: () => {
    let best = -1;
    let bestAge = Infinity;
    items.forEach((item, index) => {
      if (item.status !== 'in-progress') return;
      const projected = projectItem(index);
      if (projected.facing > 0.4 && item.ageDays < bestAge) {
        bestAge = item.ageDays;
        best = index;
      }
    });
    if (best >= 0) {
      const projected = projectItem(best);
      pointer.x = projected.x;
      pointer.y = projected.y;
      pointer.inside = true;
    }
    return best;
  }
};

if (query.has('hover')) {
  setTimeout(() => window.brainPrototype.hoverNewest(), 400);
}

requestAnimationFrame(frame);
