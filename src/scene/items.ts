import { Data3DTexture } from 'three';
import type { Field } from './field';
import type { SceneModel } from './model';
import { GALAXY } from './orbits';
import type { SceneInput, SceneNode, SceneLink, Vec3, SceneWorker } from './types';

type Random = () => number;

const POOL_SIZE = 60000;
const MIN_REGION_WEIGHT = 0.42;
const STEP_MIN = 0.1;
const STEP_MAX = 0.3;
const MIN_SPACING = 0.075;
const TRAIL_LENGTH = 7;
const DAY_MS = 86400000;

export function brightnessForAge(ageDays: number): number {
  return 0.13 + 0.87 * Math.exp(-ageDays / 15);
}

const distance = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function buildPools(model: SceneModel, field: Field, random: Random): Vec3[][] {
  const sampleShell = field.createVoxelSampler((sdf: number, ridge: number) => Math.exp(-(((sdf + 0.016) / 0.03) ** 2)) * (0.3 + 0.7 * ridge));
  const pools: Vec3[][] = model.bots.map(() => []);
  for (let index = 0; index < POOL_SIZE; index++) {
    const point = sampleShell(random);
    const weights = model.regions.weights(point[0], point[1], point[2]);
    weights.forEach((weight, bot) => {
      if (weight >= MIN_REGION_WEIGHT) pools[bot].push(point);
    });
  }
  return pools;
}

function walkChain(pool: Vec3[], count: number, random: Random): Vec3[] {
  const path: Vec3[] = [];
  if (count === 0 || pool.length === 0) return path;
  let current = pool[Math.floor(random() * pool.length)];
  path.push(current);
  let heading = [random() - 0.5, random() - 0.5, random() - 0.5];
  for (let step = 1; step < count; step++) {
    let best = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate = pool[Math.floor(random() * pool.length)];
      const gap = distance(candidate, current);
      if (gap < STEP_MIN || gap > STEP_MAX) continue;
      if (path.some((point) => distance(point, candidate) < MIN_SPACING)) continue;
      const dx = (candidate[0] - current[0]) / gap;
      const dy = (candidate[1] - current[1]) / gap;
      const dz = (candidate[2] - current[2]) / gap;
      const headingLength = Math.hypot(heading[0], heading[1], heading[2]) || 1;
      const alignment = (dx * heading[0] + dy * heading[1] + dz * heading[2]) / headingLength;
      const score = alignment * 0.7 + random() * 0.6;
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (!best) {
      let fallbackGap = Infinity;
      for (let attempt = 0; attempt < 200; attempt++) {
        const candidate = pool[Math.floor(random() * pool.length)];
        if (path.some((point) => distance(point, candidate) < MIN_SPACING)) continue;
        const gap = distance(candidate, current);
        if (gap < fallbackGap) {
          fallbackGap = gap;
          best = candidate;
        }
      }
      if (!best) best = pool[Math.floor(random() * pool.length)];
    }
    heading = [best[0] - current[0], best[1] - current[1], best[2] - current[2]];
    path.push(best);
    current = best;
  }
  return path;
}

function curvePoints(field: Field, from: Vec3, to: Vec3, random: Random, arcScale: number): Vec3 {
  const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  const length = distance(from, to);
  const normal = field.normalAt(mid[0], mid[1], mid[2]);
  const side = [from[1] - to[1], to[0] - from[0], 0.0];
  const sideLength = Math.hypot(side[0], side[1]) || 1;
  const lateral = (random() - 0.5) * 0.5 * length;
  const lift = arcScale * length;
  return [
    mid[0] + normal[0] * lift + (side[0] / sideLength) * lateral,
    mid[1] + normal[1] * lift + (side[1] / sideLength) * lateral,
    mid[2] + normal[2] * lift
  ];
}

function emptyNode(partial: Partial<SceneNode> & Pick<SceneNode, 'kind' | 'bot' | 'title' | 'status' | 'stateLabel' | 'detail' | 'ageDays' | 'createdAt'>): SceneNode {
  return {
    position: [0, 0, 0],
    galaxy: [0, 0, 0],
    galaxyRadius: 0,
    system: [0, 0, 0, 0],
    moon: false,
    brightness: 1,
    previous: -1,
    target: -1,
    birth: 0,
    originFrom: -1,
    spriteKind: 0,
    ...partial
  };
}

function resolveWorkerTarget(nodes: SceneNode[], chain: number[], worker: SceneWorker): number {
  const inProgress = chain.filter((index) => nodes[index].status === 'in-progress');
  const sameTitle = inProgress.find((index) => nodes[index].title === worker.title);
  if (sameTitle !== undefined) return sameTitle;
  if (inProgress.length) return inProgress[inProgress.length - 1];
  return chain.length ? chain[chain.length - 1] : -1;
}

export function buildWorld(model: SceneModel, field: Field, input: SceneInput, random: Random) {
  const { now } = input;
  const pools = buildPools(model, field, random);
  pools.forEach((pool, bot) => {
    if (pool.length === 0) pool.push(model.regions.anchors[bot]);
  });
  const nodes: SceneNode[] = input.items.map((item) => {
    const ageDays = Math.max(0, (now - item.createdAt) / DAY_MS);
    return emptyNode({
      kind: 'item',
      bot: item.bot,
      title: item.title,
      status: item.status,
      stateLabel: item.stateLabel,
      detail: item.detail,
      url: item.url,
      ageDays,
      createdAt: new Date(item.createdAt),
      brightness: item.status === 'in-progress' ? 1 : brightnessForAge(ageDays)
    });
  });
  const itemCount = nodes.length;
  const chains: number[][] = model.bots.map(() => []);
  nodes.forEach((node, index) => chains[node.bot].push(index));

  chains.forEach((indices, bot) => {
    indices.sort((a, b) => nodes[b].ageDays - nodes[a].ageDays);
    const path = walkChain(pools[bot], indices.length, random);
    indices.forEach((nodeIndex, order) => {
      nodes[nodeIndex].position = path[order];
      if (order > 0) nodes[nodeIndex].previous = indices[order - 1];
    });
  });

  const links: SceneLink[] = [];

  chains.forEach((indices, bot) => {
    const activeCount = indices.filter((index) => nodes[index].status === 'in-progress').length;
    const trail = activeCount > 0 ? Math.min(TRAIL_LENGTH, indices.length - 1) : 0;
    for (let order = 1; order < indices.length; order++) {
      const from = indices[order - 1];
      const to = indices[order];
      const trailIndex = order - (indices.length - trail);
      links.push({
        from,
        to,
        bot,
        kind: 'chain',
        brightness: Math.max(nodes[from].brightness, nodes[to].brightness) * 0.85,
        trailBase: trailIndex >= 0 ? trailIndex / trail : -1,
        trailSpan: trailIndex >= 0 ? 1 / trail : 0,
        control: curvePoints(field, nodes[from].position, nodes[to].position, random, 0.3),
        controlGalaxy: [0, 0, 0],
        cross: false
      });
    }
  });

  input.workers.forEach((worker) => {
    const chain = chains[worker.bot];
    const target = resolveWorkerTarget(nodes, chain, worker);
    const anchor = target >= 0 ? nodes[target].position : model.regions.anchors[worker.bot];
    let position: Vec3 | null = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 400; attempt++) {
      const candidate = pools[worker.bot][Math.floor(random() * pools[worker.bot].length)];
      const gap = distance(candidate, anchor);
      if (gap < 0.2 || gap > 0.36) continue;
      const crowding = nodes.reduce((sum, node) => sum + (distance(node.position, candidate) < 0.12 ? 1 : 0), 0);
      const score = random() - crowding;
      if (score > bestScore) {
        bestScore = score;
        position = candidate;
      }
    }
    if (!position) position = [anchor[0] + 0.22, anchor[1] + 0.12, anchor[2]];
    const node = emptyNode({
      kind: 'worker',
      bot: worker.bot,
      title: worker.title,
      status: 'running',
      stateLabel: 'working',
      detail: worker.detail,
      url: worker.url,
      ageDays: Math.max(0, (now - worker.startedAt) / DAY_MS),
      createdAt: new Date(worker.startedAt),
      position,
      brightness: 1,
      target
    });
    const index = nodes.push(node) - 1;
    if (target < 0) return;
    links.push({
      from: index,
      to: target,
      bot: worker.bot,
      kind: 'worker',
      brightness: 1,
      trailBase: 0,
      trailSpan: 1,
      control: curvePoints(field, position, anchor, random, 0.45),
      controlGalaxy: [0, 0, 0],
      cross: false
    });
  });

  const linked = new Set(links.map((link) => `${Math.min(link.from, link.to)}:${Math.max(link.from, link.to)}`));
  const addWeb = (from: number, to: number, bot: number, brightness: number) => {
    const key = `${Math.min(from, to)}:${Math.max(from, to)}`;
    if (linked.has(key)) return;
    linked.add(key);
    links.push({
      from,
      to,
      bot,
      kind: 'web',
      brightness,
      trailBase: -1,
      trailSpan: 0,
      control: curvePoints(field, nodes[from].position, nodes[to].position, random, 0.4),
      controlGalaxy: [0, 0, 0],
      cross: false
    });
  };

  chains.forEach((indices, bot) => {
    for (let order = 0; order < indices.length - 2; order++) {
      if (random() > 0.2) continue;
      const skip = 2 + Math.floor(random() * 2);
      const to = indices[Math.min(order + skip, indices.length - 1)];
      if (distance(nodes[indices[order]].position, nodes[to].position) < 0.55) addWeb(indices[order], to, bot, 0.32);
    }
  });

  if (itemCount > 1) {
    const attempts = Math.min(140, itemCount * 2);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const from = Math.floor(random() * itemCount);
      let nearest = -1;
      let nearestGap = 0.34;
      for (let other = 0; other < itemCount; other++) {
        if (nodes[other].bot === nodes[from].bot) continue;
        const gap = distance(nodes[from].position, nodes[other].position);
        if (gap < nearestGap) {
          nearestGap = gap;
          nearest = other;
        }
      }
      if (nearest >= 0 && random() < 0.5) addWeb(from, nearest, nodes[from].bot, 0.3);
    }
  }

  assignGalaxy(model, nodes, links, chains, random);
  assignSystem(model, nodes, chains, random);

  return { nodes, links, chains };
}

function assignGalaxy(model: SceneModel, nodes: SceneNode[], links: SceneLink[], chains: number[][], random: () => number) {
  const { layout } = model;
  chains.forEach((indices, bot) => {
    indices.forEach((nodeIndex, order) => {
      const placed = layout.galaxyItemPoint(bot, order, indices.length, random);
      nodes[nodeIndex].galaxy = placed.point;
      nodes[nodeIndex].galaxyRadius = placed.radius;
    });
  });
  nodes.forEach((node) => {
    if (node.kind !== 'worker') return;
    const baseRadius = node.target >= 0 ? nodes[node.target].galaxyRadius : GALAXY.armRadius;
    node.galaxyRadius = baseRadius + 0.3;
    const arm = layout.galaxyArmPoint(node.bot, node.galaxyRadius);
    node.galaxy = [arm[0], 0.05, arm[2]];
  });
  links.forEach((link) => {
    const from = nodes[link.from];
    const to = nodes[link.to];
    const mid: Vec3 = [(from.galaxy[0] + to.galaxy[0]) / 2, (from.galaxy[1] + to.galaxy[1]) / 2, (from.galaxy[2] + to.galaxy[2]) / 2];
    link.cross = from.bot !== to.bot;
    if (link.cross) {
      link.controlGalaxy = mid;
      return;
    }
    const onArm = layout.galaxyArmPoint(from.bot, (from.galaxyRadius + to.galaxyRadius) / 2);
    link.controlGalaxy = [2 * onArm[0] - (from.galaxy[0] + to.galaxy[0]) / 2, 0.03, 2 * onArm[2] - (from.galaxy[2] + to.galaxy[2]) / 2];
  });
}

function assignSystem(model: SceneModel, nodes: SceneNode[], chains: number[][], random: () => number) {
  const { orbit } = model;
  const moonCounts = chains.map(() => 0);
  chains.forEach((indices, bot) => {
    const ring = indices.filter((index) => nodes[index].status !== 'in-progress');
    ring.forEach((nodeIndex, order) => {
      nodes[nodeIndex].system = orbit.createRingParameters(bot, order, ring.length, [random() - 0.5, random() - 0.5]);
      nodes[nodeIndex].moon = false;
    });
    indices
      .filter((index) => nodes[index].status === 'in-progress')
      .forEach((nodeIndex) => {
        nodes[nodeIndex].system = orbit.createMoonParameters(bot, moonCounts[bot]++);
        nodes[nodeIndex].moon = true;
      });
  });
  nodes.forEach((node) => {
    if (node.kind !== 'worker') return;
    node.system = orbit.createMoonParameters(node.bot, moonCounts[node.bot]++);
    node.moon = true;
  });
}
