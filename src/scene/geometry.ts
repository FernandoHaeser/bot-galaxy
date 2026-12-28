import * as THREE from 'three';
import type { SceneModel } from './model';
import type { SceneLink, SceneNode, Vec3 } from './types';

const NEUTRAL_SHARE = 0.05;
const FOLD_SHARE = 0.1;
const BIRTH_STREAK_STEPS = 10;
const SPLIT_SHARE = 0.55;

function attribute(array: THREE.TypedArray, size: number) {
  return new THREE.BufferAttribute(array, size);
}

function pickBot(weights: string|any[], random: () => any) {
  let cursor = random();
  for (let index = 0; index < weights.length; index++) {
    cursor -= weights[index];
    if (cursor <= 0) return index;
  }
  return weights.length - 1;
}

export function buildParticleGeometry(model: SceneModel, field: { dims?: number[]; size?: number[]; fieldTexture?: THREE.Data3DTexture; ridgeTexture?: THREE.Data3DTexture; dispose?: () => void; sdfAt: any; ridgeAt: any; normalAt?: (x: number,y: number,z: number) => number[]; createVoxelSampler: any; }, count: number, random: { (): number; (): number; }) {
  const { regions, layout } = model;
  const sampleBrain = field.createVoxelSampler((sdf: number, ridge: number) => {
    const shell = Math.exp(-(((sdf + 0.012) / 0.026) ** 2)) * (0.03 + 0.97 * ridge * ridge * ridge);
    const fill = sdf < 0 ? 0.006 * Math.min(1, -sdf / 0.3) : 0;
    const halo = sdf >= 0 ? 0.012 * Math.exp(-sdf / 0.03) : 0;
    return shell + fill + halo;
  });
  const sampleFolds = field.createVoxelSampler((sdf: number, ridge: number) => Math.exp(-(((sdf + 0.02) / 0.03) ** 2)) * Math.exp(-((ridge / 0.3) ** 2)));
  const sampleDust = field.createVoxelSampler((sdf: number) => (sdf < 0 ? 0.04 : 0.4 * Math.exp(-sdf / 0.12)));

  const home = new Float32Array(count * 3);
  const galaxy = new Float32Array(count * 3);
  const system = new Float32Array(count * 4);
  const seed = new Float32Array(count * 4);
  const klass = new Float32Array(count * 3);

  for (let index = 0; index < count; index++) {
    const neutral = random() < NEUTRAL_SHARE;
    const folded = !neutral && random() < FOLD_SHARE;
    const point = neutral ? sampleDust(random) : folded ? sampleFolds(random) : sampleBrain(random);
    const bot = neutral ? regions.neutralBot : pickBot(regions.weights(point[0], point[1], point[2]), random);
    const target = layout.galaxyParticle(bot, neutral, random);
    system.set(layout.systemParticle(bot, neutral, random), index * 4);
    const sdf = field.sdfAt(point[0], point[1], point[2]);
    const shell = Math.exp(-(((sdf + 0.012) / 0.04) ** 2));
    home.set(point, index * 3);
    galaxy.set(target, index * 3);
    seed[index * 4] = random();
    seed[index * 4 + 1] = random();
    seed[index * 4 + 2] = random();
    seed[index * 4 + 3] = neutral ? 0.08 + 0.14 * random() : folded ? 0.1 + 0.16 * random() : 0.14 + 0.5 * shell * (0.4 + 0.6 * random());
    klass[index * 3] = bot;
    const crest = neutral ? 0.5 : field.ridgeAt(point[0], point[1], point[2]);
    klass[index * 3 + 1] = neutral ? 0.5 * random() : Math.min(1, Math.max(0, 0.55 * (1 - crest) + 0.45 * random()));
    klass[index * 3 + 2] = folded ? 0.16 : 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(home, 3));
  geometry.setAttribute('aGalaxy', attribute(galaxy, 3));
  geometry.setAttribute('aSystem', attribute(system, 4));
  geometry.setAttribute('aSeed', attribute(seed, 4));
  geometry.setAttribute('aClass', attribute(klass, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
  return geometry;
}

export function buildStarGeometry(count: number, random: { (): number; (): number; }) {
  const position = new Float32Array(count * 3);
  const star = new Float32Array(count * 4);
  for (let index = 0; index < count; index++) {
    const z = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - z * z);
    const radius = 70 + random() * 60;
    position.set([ring * Math.cos(angle) * radius, z * radius, ring * Math.sin(angle) * radius], index * 3);
    const magnitude = Math.pow(random(), 3.2);
    star[index * 4] = 1.3 + magnitude * (random() < 0.02 ? 6 : 2.2);
    star[index * 4 + 1] = 0.2 + magnitude * 1.8;
    star[index * 4 + 2] = random();
    star[index * 4 + 3] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(position, 3));
  geometry.setAttribute('aStar', attribute(star, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200);
  return geometry;
}

function edgeDirection(node: SceneNode, index: number): Vec3 {
  const angle = index * 2.399963 + 0.7;
  const lift = Math.sin(index * 1.618) * 0.6;
  const x = node.position[0] * 0.8 + Math.cos(angle);
  const y = node.position[1] * 0.8 + lift;
  const z = node.position[2] * 0.8 + Math.sin(angle);
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function fillItemAttributes(nodes: SceneNode[]) {
  const count = nodes.length;
  const arrays = {
    position: new Float32Array(count * 3),
    galaxy: new Float32Array(count * 3),
    system: new Float32Array(count * 4),
    item: new Float32Array(count * 4),
    meta: new Float32Array(count * 3),
    previous: new Float32Array(count * 3),
    previousGalaxy: new Float32Array(count * 3),
    origin: new Float32Array(count * 4)
  };
  nodes.forEach((node, index) => {
    arrays.position.set(node.position, index * 3);
    arrays.galaxy.set(node.galaxy, index * 3);
    arrays.system.set(node.system, index * 4);
    const kind = node.kind === 'worker' ? 2 : node.status === 'in-progress' ? 1 : 0;
    node.spriteKind = kind;
    arrays.item[index * 4] = kind === 0 ? 0.04 + 0.07 * node.brightness : 0.27;
    arrays.item[index * 4 + 1] = node.brightness;
    arrays.item[index * 4 + 2] = kind;
    arrays.item[index * 4 + 3] = node.bot;
    arrays.meta[index * 3] = (index * 0.6180339887) % 1;
    arrays.meta[index * 3 + 1] = index;
    arrays.meta[index * 3 + 2] = node.birth;
    const previous = node.originFrom >= 0 ? nodes[node.originFrom] : null;
    const splits = previous && (index * 0.754877666) % 1 < SPLIT_SHARE;
    arrays.previous.set(previous ? previous.position : node.position, index * 3);
    arrays.previousGalaxy.set(previous ? previous.galaxy : node.galaxy, index * 3);
    arrays.origin.set([...edgeDirection(node, index), splits ? 1 : 0], index * 4);
  });
  return arrays;
}

export function buildItemGeometry(nodes: SceneNode[]) {
  const arrays = fillItemAttributes(nodes);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(arrays.position, 3));
  geometry.setAttribute('aGalaxy', attribute(arrays.galaxy, 3));
  geometry.setAttribute('aSystem', attribute(arrays.system, 4));
  geometry.setAttribute('aItem', attribute(arrays.item, 4));
  geometry.setAttribute('aMeta', attribute(arrays.meta, 3));
  geometry.setAttribute('aPrevious', attribute(arrays.previous, 3));
  geometry.setAttribute('aPreviousGalaxy', attribute(arrays.previousGalaxy, 3));
  geometry.setAttribute('aOrigin', attribute(arrays.origin, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
  return geometry;
}

export function buildBirthStreakGeometry(nodes: SceneNode[]) {
  const base = fillItemAttributes(nodes);
  const steps = BIRTH_STREAK_STEPS;
  const total = nodes.length * steps;
  const repeat = (source: Float32Array<ArrayBuffer>, size: number) => {
    const out = new Float32Array(total * size);
    for (let index = 0; index < nodes.length; index++) {
      for (let step = 0; step < steps; step++) {
        out.set(source.subarray(index * size, index * size + size), (index * steps + step) * size);
      }
    }
    return out;
  };
  const stepValues = new Float32Array(total);
  for (let index = 0; index < nodes.length; index++) {
    for (let step = 0; step < steps; step++) stepValues[index * steps + step] = step / (steps - 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(repeat(base.position, 3), 3));
  geometry.setAttribute('aGalaxy', attribute(repeat(base.galaxy, 3), 3));
  geometry.setAttribute('aSystem', attribute(repeat(base.system, 4), 4));
  geometry.setAttribute('aItem', attribute(repeat(base.item, 4), 4));
  geometry.setAttribute('aMeta', attribute(repeat(base.meta, 3), 3));
  geometry.setAttribute('aPrevious', attribute(repeat(base.previous, 3), 3));
  geometry.setAttribute('aPreviousGalaxy', attribute(repeat(base.previousGalaxy, 3), 3));
  geometry.setAttribute('aOrigin', attribute(repeat(base.origin, 4), 4));
  geometry.setAttribute('aStep', attribute(stepValues, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
  return geometry;
}

export function buildFilamentGeometry(model: SceneModel, nodes: SceneNode[], links: SceneLink[], segments: number) {
  const regionColors = model.regions.colors;
  const perLink = (segments + 1) * 2;
  const vertexCount = links.length * perLink;
  const names = ['position', 'aControl', 'aEnd', 'aStartG', 'aControlG', 'aEndG', 'aColorA', 'aColorB'];
  const arrays = Object.fromEntries(names.map((name) => [name, new Float32Array(vertexCount * 3)]));
  const shape = new Float32Array(vertexCount * 4);
  const info = new Float32Array(vertexCount * 4);
  const indices = new Uint32Array(links.length * segments * 6);
  const brightnessByKind = { chain: 0.55, web: 0.22, worker: 1.3 };

  links.forEach((link, linkIndex) => {
    const from = nodes[link.from];
    const to = nodes[link.to];
    const colorA = regionColors[from.bot];
    const colorB = regionColors[to.bot];
    const drawStart = Math.max(from.birth, to.birth);
    const direction = from.birth <= to.birth ? 1 : -1;
    for (let segment = 0; segment <= segments; segment++) {
      for (let side = 0; side < 2; side++) {
        const vertex = linkIndex * perLink + segment * 2 + side;
        arrays.position.set(from.position, vertex * 3);
        arrays.aControl.set(link.control, vertex * 3);
        arrays.aEnd.set(to.position, vertex * 3);
        arrays.aStartG.set(from.galaxy, vertex * 3);
        arrays.aControlG.set(link.controlGalaxy, vertex * 3);
        arrays.aEndG.set(to.galaxy, vertex * 3);
        arrays.aColorA.set(colorA, vertex * 3);
        arrays.aColorB.set(colorB, vertex * 3);
        shape[vertex * 4] = segment / segments;
        shape[vertex * 4 + 1] = side === 0 ? -1 : 1;
        shape[vertex * 4 + 2] = link.brightness * brightnessByKind[link.kind];
        shape[vertex * 4 + 3] = link.trailBase;
        info[vertex * 4] = link.trailSpan;
        info[vertex * 4 + 1] = link.bot + (link.cross ? 10 : 0);
        info[vertex * 4 + 2] = drawStart;
        info[vertex * 4 + 3] = direction;
      }
    }
    for (let segment = 0; segment < segments; segment++) {
      const base = linkIndex * perLink + segment * 2;
      const slot = (linkIndex * segments + segment) * 6;
      indices.set([base, base + 1, base + 2, base + 1, base + 3, base + 2], slot);
    }
  });

  const geometry = new THREE.BufferGeometry();
  names.forEach((name) => geometry.setAttribute(name, attribute(arrays[name], 3)));
  geometry.setAttribute('aShape', attribute(shape, 4));
  geometry.setAttribute('aInfo', attribute(info, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
  return geometry;
}

export function buildGemGeometry(model: SceneModel, field: { dims?: number[]; size?: number[]; fieldTexture?: THREE.Data3DTexture; ridgeTexture?: THREE.Data3DTexture; dispose?: () => void; sdfAt?: (x: any,y: any,z: any) => number; ridgeAt?: (x: any,y: any,z: any) => number; normalAt?: (x: number,y: number,z: number) => number[]; createVoxelSampler: any; }, random: () => number) {
  const bots = model.bots;
  const sampleShell = field.createVoxelSampler((sdf: number) => Math.exp(-(((sdf + 0.04) / 0.05) ** 2)));
  const position = new Float32Array(bots.length * 3);
  const galaxy = new Float32Array(bots.length * 3);
  const gem = new Float32Array(bots.length * 2);
  const pool: any[] = [];
  for (let index = 0; index < 30000; index++) {
    const point = sampleShell(random);
    if (point[0] > -0.05) pool.push(point);
  }
  bots.forEach((bot: any, botIndex: number) => {
    const center = model.regions.anchors[botIndex];
    let best = pool[0];
    let bestGap = Infinity;
    for (const point of pool) {
      const gap = Math.hypot(point[0] - center[0], point[1] - center[1], point[2] - center[2]);
      if (gap < bestGap) {
        bestGap = gap;
        best = point;
      }
    }
    position.set(best, botIndex * 3);
    galaxy.set(model.layout.galaxyGemPoint(botIndex), botIndex * 3);
    gem[botIndex * 2] = botIndex;
    gem[botIndex * 2 + 1] = botIndex;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(position, 3));
  geometry.setAttribute('aGalaxy', attribute(galaxy, 3));
  geometry.setAttribute('aGem', attribute(gem, 2));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
  const anchors = bots.map((bot: any, botIndex: number) => ({
    position: [position[botIndex * 3], position[botIndex * 3 + 1], position[botIndex * 3 + 2]] as Vec3,
    galaxy: model.layout.galaxyGemPoint(botIndex)
  }));
  return { geometry, anchors };
}

export function buildTrailGeometry(nodes: any[], trailLength: number) {
  const moons = nodes.map((node: any, index: any) => ({ node, index })).filter(({ node }) => node.moon);
  const count = moons.length * trailLength;
  const position = new Float32Array(count * 3);
  const system = new Float32Array(count * 4);
  const trail = new Float32Array(count * 2);
  moons.forEach(({ node }: any, moonIndex: number) => {
    for (let step = 0; step < trailLength; step++) {
      const vertex = moonIndex * trailLength + step;
      position.set(node.position, vertex * 3);
      system.set(node.system, vertex * 4);
      trail[vertex * 2] = step / trailLength;
      trail[vertex * 2 + 1] = node.bot;
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(position, 3));
  geometry.setAttribute('aSystem', attribute(system, 4));
  geometry.setAttribute('aTrail', attribute(trail, 2));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
  return geometry;
}

export function buildOrbitGeometry(model: SceneModel, segments: number) {
  const bots = model.bots;
  const positions: number[] = [];
  const colors: number[] = [];
  bots.forEach((bot, botIndex) => {
    const points = model.orbit.orbitLinePoints(botIndex, segments);
    const color = new THREE.Color(bot.color);
    for (let step = 0; step < segments; step++) {
      const from = points[step];
      const to = points[(step + 1) % segments];
      positions.push(...from, ...to);
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(new Float32Array(positions), 3));
  geometry.setAttribute('aColor', attribute(new Float32Array(colors), 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
  return geometry;
}

export function buildSunGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute(new Float32Array([0, 0, 0]), 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
  return geometry;
}
