import { BOTS, brightnessForAge } from '../data.js';
import { regionWeights } from './regions.js';
import { WORKERS } from './live.js';
import { galaxyItemPoint, galaxyArmPoint } from './layout.js';
import { createMoonParameters, createRingParameters } from './orbits.js';

const POOL_SIZE = 60000;
const MIN_REGION_WEIGHT = 0.42;
const STEP_MIN = 0.1;
const STEP_MAX = 0.3;
const MIN_SPACING = 0.075;
const TRAIL_LENGTH = 7;
const MINUTE_MS = 60000;

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function buildPools(field, random) {
  const sampleShell = field.createVoxelSampler((sdf, ridge) => Math.exp(-(((sdf + 0.016) / 0.03) ** 2)) * (0.3 + 0.7 * ridge));
  const pools = BOTS.map(() => []);
  for (let index = 0; index < POOL_SIZE; index++) {
    const point = sampleShell(random);
    const weights = regionWeights(point[0], point[1], point[2]);
    weights.forEach((weight, bot) => {
      if (weight >= MIN_REGION_WEIGHT) pools[bot].push(point);
    });
  }
  return pools;
}

function walkChain(pool, count, random) {
  const path = [];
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

function curvePoints(field, from, to, random, arcScale) {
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

export function buildWorld(field, items, random, now) {
  const pools = buildPools(field, random);
  const chains = BOTS.map(() => []);
  items.forEach((item, index) => {
    item.kind = 'item';
    item.brightness = item.status === 'in-progress' ? 1 : brightnessForAge(item.ageDays);
    item.previous = -1;
    chains[item.bot].push(index);
  });

  chains.forEach((indices, bot) => {
    indices.sort((a, b) => items[b].ageDays - items[a].ageDays);
    const path = walkChain(pools[bot], indices.length, random);
    indices.forEach((itemIndex, order) => {
      items[itemIndex].position = path[order];
      if (order > 0) items[itemIndex].previous = indices[order - 1];
    });
  });

  const nodes = items.slice();
  const links = [];

  chains.forEach((indices, bot) => {
    const activeCount = indices.filter((index) => items[index].status === 'in-progress').length;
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
        brightness: Math.max(items[from].brightness, items[to].brightness) * 0.85,
        trailBase: trailIndex >= 0 ? trailIndex / trail : -1,
        trailSpan: trailIndex >= 0 ? 1 / trail : 0,
        control: curvePoints(field, items[from].position, items[to].position, random, 0.3)
      });
    }
  });

  WORKERS.forEach((worker) => {
    const chain = chains[worker.bot];
    const target = chain[chain.length - 1];
    const anchor = items[target].position;
    let position = null;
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
    const node = {
      kind: 'worker',
      bot: worker.bot,
      title: worker.title,
      status: 'running',
      ageDays: (worker.minutesAgo * MINUTE_MS) / 86400000,
      createdAt: new Date(now - worker.minutesAgo * MINUTE_MS),
      position,
      brightness: 1,
      target
    };
    const index = nodes.push(node) - 1;
    links.push({
      from: index,
      to: target,
      bot: worker.bot,
      kind: 'worker',
      brightness: 1,
      trailBase: 0,
      trailSpan: 1,
      control: curvePoints(field, position, anchor, random, 0.45)
    });
  });

  const linked = new Set(links.map((link) => `${Math.min(link.from, link.to)}:${Math.max(link.from, link.to)}`));
  const addWeb = (from, to, bot, brightness) => {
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
      control: curvePoints(field, nodes[from].position, nodes[to].position, random, 0.4)
    });
  };

  chains.forEach((indices, bot) => {
    for (let order = 0; order < indices.length - 2; order++) {
      if (random() > 0.2) continue;
      const skip = 2 + Math.floor(random() * 2);
      const to = indices[Math.min(order + skip, indices.length - 1)];
      if (distance(items[indices[order]].position, items[to].position) < 0.55) addWeb(indices[order], to, bot, 0.32);
    }
  });

  for (let attempt = 0; attempt < 140; attempt++) {
    const from = Math.floor(random() * items.length);
    let nearest = -1;
    let nearestGap = 0.34;
    for (let other = 0; other < items.length; other++) {
      if (items[other].bot === items[from].bot) continue;
      const gap = distance(items[from].position, items[other].position);
      if (gap < nearestGap) {
        nearestGap = gap;
        nearest = other;
      }
    }
    if (nearest >= 0 && random() < 0.5) addWeb(from, nearest, items[from].bot, 0.3);
  }

  assignGalaxy(nodes, links, chains, items, random);
  assignSystem(nodes, chains, random);

  return { nodes, links, chains };
}

function assignGalaxy(nodes, links, chains, items, random) {
  chains.forEach((indices, bot) => {
    indices.forEach((itemIndex, order) => {
      const placed = galaxyItemPoint(bot, order, indices.length, random);
      items[itemIndex].galaxy = placed.point;
      items[itemIndex].galaxyRadius = placed.radius;
    });
  });
  nodes.forEach((node) => {
    if (node.kind !== 'worker') return;
    const target = nodes[node.target];
    node.galaxyRadius = target.galaxyRadius + 0.3;
    const arm = galaxyArmPoint(node.bot, node.galaxyRadius);
    node.galaxy = [arm[0], 0.05, arm[2]];
  });
  links.forEach((link) => {
    const from = nodes[link.from];
    const to = nodes[link.to];
    const mid = [(from.galaxy[0] + to.galaxy[0]) / 2, (from.galaxy[1] + to.galaxy[1]) / 2, (from.galaxy[2] + to.galaxy[2]) / 2];
    link.cross = from.bot !== to.bot;
    if (link.cross) {
      link.controlGalaxy = mid;
      return;
    }
    const onArm = galaxyArmPoint(from.bot, (from.galaxyRadius + to.galaxyRadius) / 2);
    link.controlGalaxy = [2 * onArm[0] - (from.galaxy[0] + to.galaxy[0]) / 2, 0.03, 2 * onArm[2] - (from.galaxy[2] + to.galaxy[2]) / 2];
  });
}

function assignSystem(nodes, chains, random) {
  const moonCounts = chains.map(() => 0);
  chains.forEach((indices, bot) => {
    const ring = indices.filter((index) => nodes[index].status !== 'in-progress');
    ring.forEach((itemIndex, order) => {
      nodes[itemIndex].system = createRingParameters(bot, order, ring.length, [random() - 0.5, random() - 0.5]);
      nodes[itemIndex].moon = false;
    });
    indices
      .filter((index) => nodes[index].status === 'in-progress')
      .forEach((itemIndex) => {
        nodes[itemIndex].system = createMoonParameters(bot, moonCounts[bot]++);
        nodes[itemIndex].moon = true;
      });
  });
  nodes.forEach((node) => {
    if (node.kind !== 'worker') return;
    node.system = createMoonParameters(node.bot, moonCounts[node.bot]++);
    node.moon = true;
  });
}
