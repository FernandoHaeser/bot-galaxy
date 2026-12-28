import { randomUnitVector } from './random.js';

const CEREBRUM_SHAPES = [
  { center: [0.43, 0.06, 0.0], radii: [0.4, 0.6, 0.4, 0.98], exponent: 2.5, weight: 0.74 },
  { center: [0.62, -0.34, 0.2], radii: [0.27, 0.24, 0.2, 0.56], exponent: 2, weight: 0.28 }
];

const CEREBELLUM = { center: [0, -0.5, -0.74], radii: [0.5, 0.2, 0.3] };
const TILT = 0.14;
const STEM = { from: [0, -0.34, -0.3], to: [0, -1.0, -0.47], radius: 0.1 };

export const BOT_ANCHORS = [
  { bot: 0, position: [0, 0.1, 0.85] },
  { bot: 1, position: [0, 0.62, 0.2] },
  { bot: 2, position: [0, 0.5, -0.5] },
  { bot: 3, position: [0.72, -0.3, 0.5] },
  { bot: 3, position: [-0.72, -0.3, 0.5] },
  { bot: 4, position: [0, -0.05, -0.95] },
  { bot: 5, position: [0.72, -0.18, -0.25] },
  { bot: 5, position: [-0.72, -0.18, -0.25] }
];

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function implicitValue(shape, sign, x, y, z) {
  const [cx, cy, cz] = shape.center;
  const [rx, ryUp, ryDown, rz] = shape.radii;
  const dy = y - cy;
  const ry = dy >= 0 ? ryUp : ryDown;
  const n = shape.exponent;
  return (
    Math.pow(Math.abs((x - sign * cx) / rx), n) +
    Math.pow(Math.abs(dy / ry), n) +
    Math.pow(Math.abs((z - cz) / rz), n)
  );
}

function surfacePoint(shape, sign, direction) {
  const [cx, cy, cz] = shape.center;
  const [rx, ryUp, ryDown, rz] = shape.radii;
  const [ux, uy, uz] = direction;
  const n = shape.exponent;
  const ry = uy >= 0 ? ryUp : ryDown;
  const k = Math.pow(
    Math.pow(Math.abs(ux), n) + Math.pow(Math.abs(uy), n) + Math.pow(Math.abs(uz), n),
    1 / n
  );
  const dx = (ux * rx) / k;
  const dy = (uy * ry) / k;
  const dz = (uz * rz) / k;
  const gx = (Math.sign(dx) * Math.pow(Math.abs(dx / rx), n - 1)) / rx;
  const gy = (Math.sign(dy) * Math.pow(Math.abs(dy / ry), n - 1)) / ry;
  const gz = (Math.sign(dz) * Math.pow(Math.abs(dz / rz), n - 1)) / rz;
  const length = Math.hypot(gx, gy, gz) || 1;
  return {
    position: [sign * cx + dx, cy + dy, cz + dz],
    normal: [gx / length, gy / length, gz / length]
  };
}

export function classifyRegion(position, noise) {
  const [x, y, z] = position;
  const wx = x + 0.16 * noise(x * 2.1 + 31, y * 2.1, z * 2.1);
  const wy = y + 0.16 * noise(x * 2.1, y * 2.1 + 17, z * 2.1);
  const wz = z + 0.16 * noise(x * 2.1, y * 2.1, z * 2.1 + 53);
  let best = 0;
  let bestDistance = Infinity;
  for (const anchor of BOT_ANCHORS) {
    const distance =
      (wx - anchor.position[0]) ** 2 * 0.7 +
      (wy - anchor.position[1]) ** 2 * 1.2 +
      (wz - anchor.position[2]) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = anchor.bot;
    }
  }
  return best;
}

export function sampleCerebrumPoint(random, noise) {
  const totalWeight = CEREBRUM_SHAPES.reduce((sum, shape) => sum + shape.weight, 0);
  for (;;) {
    let pick = random() * totalWeight;
    let shapeIndex = 0;
    while (pick > CEREBRUM_SHAPES[shapeIndex].weight) {
      pick -= CEREBRUM_SHAPES[shapeIndex].weight;
      shapeIndex++;
    }
    const sign = random() < 0.5 ? -1 : 1;
    const base = surfacePoint(CEREBRUM_SHAPES[shapeIndex], sign, randomUnitVector(random));
    const [bx, by, bz] = base.position;
    let inside = false;
    for (let other = 0; other < CEREBRUM_SHAPES.length; other++) {
      if (other !== shapeIndex && implicitValue(CEREBRUM_SHAPES[other], sign, bx, by, bz) < 0.93) {
        inside = true;
      }
    }
    if (inside) continue;

    const fold =
      noise(bx * 5.2, by * 5.2, bz * 5.2) + 0.45 * noise(bx * 10.5 + 11, by * 10.5, bz * 10.5);
    const crest = smoothstep(0.05, 0.34, Math.abs(fold));
    if (random() > 0.04 + 0.96 * Math.pow(crest, 3)) continue;

    const [nx, ny, nz] = base.normal;
    const inset = 0.05 * (1 - crest) + (random() < 0.18 ? Math.pow(random(), 2) * 0.1 : 0);
    const taper = 1 - 0.2 * smoothstep(0.3, 0.98, bz);
    const position = [
      (bx - nx * inset) * taper,
      by - ny * inset + TILT * bz,
      bz - nz * inset
    ];
    return {
      position,
      normal: base.normal,
      crest,
      depth: inset,
      bot: classifyRegion(position, noise)
    };
  }
}

function insideCerebrum(x, y, z) {
  y -= TILT * z;
  for (const shape of CEREBRUM_SHAPES) {
    for (const sign of [-1, 1]) {
      if (implicitValue(shape, sign, x, y, z) < 1.02) return true;
    }
  }
  return false;
}

export function sampleCerebellumPoint(random, noise) {
  const [cx, cy, cz] = CEREBELLUM.center;
  const [rx, ry, rz] = CEREBELLUM.radii;
  for (;;) {
    const [ux, uy, uz] = randomUnitVector(random);
    const ridge = 0.5 + 0.5 * Math.sin(uy * ry * 150 + noise(ux * 3, uz * 3, 5) * 2.5);
    if (random() > 0.1 + 0.9 * ridge) continue;
    const scale = 1 - 0.07 * (1 - ridge);
    const x = cx + ux * rx * scale;
    const y = cy + uy * ry * scale;
    const z = cz + uz * rz * scale;
    if (insideCerebrum(x, y, z)) continue;
    const nx = ux / rx;
    const ny = uy / ry;
    const nz = uz / rz;
    const length = Math.hypot(nx, ny, nz);
    return {
      position: [x, y, z],
      normal: [nx / length, ny / length, nz / length],
      crest: ridge,
      depth: 0,
      bot: -1
    };
  }
}

export function sampleStemPoint(random) {
  for (;;) {
    const t = random();
    const angle = random() * Math.PI * 2;
    const radius = STEM.radius * (1 - 0.4 * t);
    const cx = STEM.from[0] + (STEM.to[0] - STEM.from[0]) * t;
    const cy = STEM.from[1] + (STEM.to[1] - STEM.from[1]) * t;
    const cz = STEM.from[2] + (STEM.to[2] - STEM.from[2]) * t;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    const x = cx + nx * radius;
    const z = cz + nz * radius;
    if (insideCerebrum(x, cy, z)) continue;
    return { position: [x, cy, z], normal: [nx, 0, nz], crest: 0.7, depth: 0, bot: -1 };
  }
}
