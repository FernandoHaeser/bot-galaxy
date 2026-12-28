import * as THREE from 'three';
import { loadBrainMesh } from './brainMesh';

export const FIELD_MIN = [-1.5, -1.5, -1.9];
export const FIELD_MAX = [1.5, 1.1, 1.9];
export const VOXEL = 0.02;
const BAND_VOXELS = 2.6;
const COARSE_BLUR_RADIUS = 3;
const BLUR_PASSES = 3;
const CARVE_DEPTH = 0.07;
const RIDGE_SOFTNESS = 0.18;
const FAR = 1e12;

function smoothStep(edge0: number, edge1: number, value: number) {
  const t = Math.min(Math.max((value - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

const scratch = { cx: 0, cy: 0, cz: 0, sign: 1 };

function closestOnTriangle(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  let qx;
  let qy;
  let qz;
  if (d1 <= 0 && d2 <= 0) {
    qx = ax;
    qy = ay;
    qz = az;
  } else {
    const bpx = px - bx;
    const bpy = py - by;
    const bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    const cpx = px - cx;
    const cpy = py - cy;
    const cpz = pz - cz;
    const d5 = abx * cpx + aby * cpy + abz * cpz;
    const d6 = acx * cpx + acy * cpy + acz * cpz;
    const vc = d1 * d4 - d3 * d2;
    const vb = d5 * d2 - d1 * d6;
    const va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) {
      qx = bx;
      qy = by;
      qz = bz;
    } else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3);
      qx = ax + abx * v;
      qy = ay + aby * v;
      qz = az + abz * v;
    } else if (d6 >= 0 && d5 <= d6) {
      qx = cx;
      qy = cy;
      qz = cz;
    } else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const w = d2 / (d2 - d6);
      qx = ax + acx * w;
      qy = ay + acy * w;
      qz = az + acz * w;
    } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      qx = bx + (cx - bx) * w;
      qy = by + (cy - by) * w;
      qz = bz + (cz - bz) * w;
    } else {
      const denominator = 1 / (va + vb + vc);
      const v = vb * denominator;
      const w = vc * denominator;
      qx = ax + abx * v + acx * w;
      qy = ay + aby * v + acy * w;
      qz = az + abz * v + acz * w;
    }
  }
  scratch.cx = qx;
  scratch.cy = qy;
  scratch.cz = qz;
  const dx = px - qx;
  const dy = py - qy;
  const dz = pz - qz;
  return dx * dx + dy * dy + dz * dz;
}

function boxBlur(source: Float32Array, width: number, height: number, depth: number, radius: number, passes: number) {
  let from: Float32Array = source;
  let to: Float32Array = new Float32Array(source.length);
  const window = radius * 2 + 1;
  const run = (axisLength: number, stride: number, outerA: number, strideA: number, outerB: number, strideB: number) => {
    for (let a = 0; a < outerA; a++) {
      for (let b = 0; b < outerB; b++) {
        const base = a * strideA + b * strideB;
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += from[base + Math.min(Math.max(k, 0), axisLength - 1) * stride];
        for (let i = 0; i < axisLength; i++) {
          to[base + i * stride] = sum / window;
          sum += from[base + Math.min(i + radius + 1, axisLength - 1) * stride] - from[base + Math.max(i - radius, 0) * stride];
        }
      }
    }
  };
  for (let pass = 0; pass < passes; pass++) {
    run(width, 1, height, width, depth, width * height);
    [from, to] = [to, from];
    run(height, width, width, 1, depth, width * height);
    [from, to] = [to, from];
    run(depth, width * height, width, 1, height, width);
    [from, to] = [to, from];
  }
  return from === source ? source.slice() : from;
}

function distanceTransform1d(values: { [x: string]: any; }, count: number, stride: number, base: number, scratchBuffers: { v: any; z: any; f: any; }) {
  const { v, z, f } = scratchBuffers;
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 0; q < count; q++) f[q] = values[base + q * stride];
  for (let q = 1; q < count; q++) {
    let p = v[k];
    let s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
    while (s <= z[k]) {
      k--;
      p = v[k];
      s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < count; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    values[base + q * stride] = (q - p) * (q - p) + f[p];
  }
}

function squaredDistanceTransform(values: Float64Array<ArrayBuffer>, width: number, height: number, depth: number) {
  const longest = Math.max(width, height, depth);
  const buffers = { v: new Int32Array(longest), z: new Float64Array(longest + 1), f: new Float64Array(longest) };
  for (let k = 0; k < depth; k++) for (let j = 0; j < height; j++) distanceTransform1d(values, width, 1, (k * height + j) * width, buffers);
  for (let k = 0; k < depth; k++) for (let i = 0; i < width; i++) distanceTransform1d(values, height, width, k * width * height + i, buffers);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) distanceTransform1d(values, depth, width * height, j * width + i, buffers);
}

function voxelizeMesh(mesh: { positions: any; indices: any; }, width: number, height: number, depth: number) {
  const total = width * height * depth;
  const band = BAND_VOXELS * VOXEL;
  const bandSquared = band * band;
  const best = new Float32Array(total).fill(Infinity);
  const sign = new Int8Array(total).fill(1);
  const owner = new Int32Array(total).fill(-1);
  const { positions, indices } = mesh;
  const triangleCount = indices.length / 3;
  const toGrid = (value: number, axis: number) => (value - FIELD_MIN[axis]) / VOXEL - 0.5;
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const ia = indices[triangle * 3] * 3;
    const ib = indices[triangle * 3 + 1] * 3;
    const ic = indices[triangle * 3 + 2] * 3;
    const ax = positions[ia];
    const ay = positions[ia + 1];
    const az = positions[ia + 2];
    const bx = positions[ib];
    const by = positions[ib + 1];
    const bz = positions[ib + 2];
    const cx = positions[ic];
    const cy = positions[ic + 1];
    const cz = positions[ic + 2];
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const normalLength = Math.hypot(nx, ny, nz);
    if (normalLength < 1e-12) continue;
    nx /= normalLength;
    ny /= normalLength;
    nz /= normalLength;
    const lo = [Math.min(ax, bx, cx) - band, Math.min(ay, by, cy) - band, Math.min(az, bz, cz) - band];
    const hi = [Math.max(ax, bx, cx) + band, Math.max(ay, by, cy) + band, Math.max(az, bz, cz) + band];
    const i0 = Math.max(0, Math.ceil(toGrid(lo[0], 0)));
    const j0 = Math.max(0, Math.ceil(toGrid(lo[1], 1)));
    const k0 = Math.max(0, Math.ceil(toGrid(lo[2], 2)));
    const i1 = Math.min(width - 1, Math.floor(toGrid(hi[0], 0)));
    const j1 = Math.min(height - 1, Math.floor(toGrid(hi[1], 1)));
    const k1 = Math.min(depth - 1, Math.floor(toGrid(hi[2], 2)));
    for (let k = k0; k <= k1; k++) {
      const pz = FIELD_MIN[2] + (k + 0.5) * VOXEL;
      for (let j = j0; j <= j1; j++) {
        const py = FIELD_MIN[1] + (j + 0.5) * VOXEL;
        const row = (k * height + j) * width;
        for (let i = i0; i <= i1; i++) {
          const px = FIELD_MIN[0] + (i + 0.5) * VOXEL;
          const planar = (px - ax) * nx + (py - ay) * ny + (pz - az) * nz;
          if (planar * planar > bandSquared) continue;
          const squared = closestOnTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz);
          const cell = row + i;
          if (squared < best[cell]) {
            best[cell] = squared;
            owner[cell] = triangle;
            const side = (px - scratch.cx) * nx + (py - scratch.cy) * ny + (pz - scratch.cz) * nz;
            sign[cell] = side < 0 ? -1 : 1;
          }
        }
      }
    }
  }
  return { best, sign, owner, bandSquared };
}

function transferCurvature(mesh: { positions: any; indices: any; curvature: any; }, best: number[]|Float32Array<ArrayBuffer>, owner: any[]|Int32Array<ArrayBuffer>, bandSquared: number, width: number, height: number, depth: number) {
  const { positions, indices, curvature } = mesh;
  const volume = new Float32Array(width * height * depth);
  for (let k = 0; k < depth; k++) {
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const cell = (k * height + j) * width + i;
        const triangle = owner[cell];
        if (triangle < 0 || best[cell] > bandSquared) continue;
        const a = indices[triangle * 3];
        const b = indices[triangle * 3 + 1];
        const c = indices[triangle * 3 + 2];
        const px = FIELD_MIN[0] + (i + 0.5) * VOXEL;
        const py = FIELD_MIN[1] + (j + 0.5) * VOXEL;
        const pz = FIELD_MIN[2] + (k + 0.5) * VOXEL;
        closestOnTriangle(px, py, pz, positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2], positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2], positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2]);
        const qx = scratch.cx;
        const qy = scratch.cy;
        const qz = scratch.cz;
        const v0x = positions[b * 3] - positions[a * 3];
        const v0y = positions[b * 3 + 1] - positions[a * 3 + 1];
        const v0z = positions[b * 3 + 2] - positions[a * 3 + 2];
        const v1x = positions[c * 3] - positions[a * 3];
        const v1y = positions[c * 3 + 1] - positions[a * 3 + 1];
        const v1z = positions[c * 3 + 2] - positions[a * 3 + 2];
        const v2x = qx - positions[a * 3];
        const v2y = qy - positions[a * 3 + 1];
        const v2z = qz - positions[a * 3 + 2];
        const d00 = v0x * v0x + v0y * v0y + v0z * v0z;
        const d01 = v0x * v1x + v0y * v1y + v0z * v1z;
        const d11 = v1x * v1x + v1y * v1y + v1z * v1z;
        const d20 = v2x * v0x + v2y * v0y + v2z * v0z;
        const d21 = v2x * v1x + v2y * v1y + v2z * v1z;
        const denominator = d00 * d11 - d01 * d01 || 1;
        const v = (d11 * d20 - d01 * d21) / denominator;
        const w = (d00 * d21 - d01 * d20) / denominator;
        volume[cell] = curvature[a] * (1 - v - w) + curvature[b] * v + curvature[c] * w;
      }
    }
  }
  return volume;
}

function floodOutside(inBand: Uint8Array<ArrayBuffer>, width: number, height: number, depth: number) {
  const total = width * height * depth;
  const outside = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const push = (cell: number) => {
    if (inBand[cell] || outside[cell]) return;
    outside[cell] = 1;
    stack[top++] = cell;
  };
  for (let k = 0; k < depth; k++) {
    for (let j = 0; j < height; j++) {
      push((k * height + j) * width);
      push((k * height + j) * width + width - 1);
    }
  }
  for (let k = 0; k < depth; k++) for (let i = 0; i < width; i++) {
    push(k * width * height + i);
    push(k * width * height + (height - 1) * width + i);
  }
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    push(j * width + i);
    push((depth - 1) * width * height + j * width + i);
  }
  const layer = width * height;
  while (top > 0) {
    const cell = stack[--top];
    const i = cell % width;
    const j = Math.floor(cell / width) % height;
    const k = Math.floor(cell / layer);
    if (i > 0) push(cell - 1);
    if (i < width - 1) push(cell + 1);
    if (j > 0) push(cell - width);
    if (j < height - 1) push(cell + width);
    if (k > 0) push(cell - layer);
    if (k < depth - 1) push(cell + layer);
  }
  return outside;
}

function buildSignedDistance(mesh: { positions: Float32Array<ArrayBuffer|SharedArrayBuffer>; indices: Uint32Array<ArrayBuffer>|Uint16Array<ArrayBuffer>; curvature: Float32Array<ArrayBuffer>; }, width: number, height: number, depth: number) {
  const total = width * height * depth;
  const { best, sign, owner, bandSquared } = voxelizeMesh(mesh, width, height, depth);
  const surfaceCurvature = transferCurvature(mesh, best, owner, bandSquared, width, height, depth);
  const inBand = new Uint8Array(total);
  const distance = new Float32Array(total);
  const edt = new Float64Array(total);
  for (let cell = 0; cell < total; cell++) {
    if (best[cell] <= bandSquared) {
      inBand[cell] = 1;
      distance[cell] = Math.sqrt(best[cell]) * sign[cell];
      edt[cell] = 0;
    } else {
      edt[cell] = FAR;
    }
  }
  const outside = floodOutside(inBand, width, height, depth);
  squaredDistanceTransform(edt, width, height, depth);
  const band = BAND_VOXELS * VOXEL;
  for (let cell = 0; cell < total; cell++) {
    if (inBand[cell]) continue;
    const far = band + Math.sqrt(edt[cell]) * VOXEL;
    distance[cell] = outside[cell] ? far : -far;
  }
  return { distance, surfaceCurvature, inBand };
}

export type Field = ReturnType<typeof createField>;

export function createField() {
  const size = [FIELD_MAX[0] - FIELD_MIN[0], FIELD_MAX[1] - FIELD_MIN[1], FIELD_MAX[2] - FIELD_MIN[2]];
  const dims = size.map((extent) => Math.round(extent / VOXEL));
  const [width, height, depth] = dims;
  const total = width * height * depth;
  const solved = buildSignedDistance(loadBrainMesh(), width, height, depth);
  const sdf = solved.distance;
  const curvature = boxBlur(solved.surfaceCurvature, width, height, depth, 1, 2);
  const ridge = new Float32Array(total).fill(0.5);
  const carveReach = BAND_VOXELS * VOXEL;
  for (let cell = 0; cell < total; cell++) {
    if (!solved.inBand[cell]) continue;
    const fade = 1 - smoothStep(carveReach * 0.55, carveReach, Math.abs(sdf[cell]));
    sdf[cell] -= curvature[cell] * CARVE_DEPTH * fade;
    ridge[cell] = 0.5 + (smoothStep(-RIDGE_SOFTNESS, RIDGE_SOFTNESS, curvature[cell]) - 0.5) * (0.3 + 0.7 * fade);
  }
  const coarse = boxBlur(sdf, width, height, depth, COARSE_BLUR_RADIUS, BLUR_PASSES);

  const index = (i: number, j: number, k: number) =>
    Math.min(Math.max(i, 0), width - 1) + Math.min(Math.max(j, 0), height - 1) * width + Math.min(Math.max(k, 0), depth - 1) * width * height;

  const half = THREE.DataUtils.toHalfFloat;
  const fieldData = new Uint16Array(total * 4);
  const ridgeData = new Uint16Array(total);
  let cursor = 0;
  for (let k = 0; k < depth; k++) {
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        let gx = sdf[index(i + 1, j, k)] - sdf[index(i - 1, j, k)];
        let gy = sdf[index(i, j + 1, k)] - sdf[index(i, j - 1, k)];
        let gz = sdf[index(i, j, k + 1)] - sdf[index(i, j, k - 1)];
        const length = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
        gx /= length;
        gy /= length;
        gz /= length;
        fieldData[cursor * 4] = half(sdf[cursor]);
        fieldData[cursor * 4 + 1] = half(gx);
        fieldData[cursor * 4 + 2] = half(gy);
        fieldData[cursor * 4 + 3] = half(gz);
        ridgeData[cursor] = half(ridge[cursor]);
        cursor++;
      }
    }
  }

  const fieldTexture = new THREE.Data3DTexture(fieldData, width, height, depth);
  fieldTexture.format = THREE.RGBAFormat;
  fieldTexture.type = THREE.HalfFloatType;
  fieldTexture.minFilter = THREE.LinearFilter;
  fieldTexture.magFilter = THREE.LinearFilter;
  fieldTexture.wrapS = fieldTexture.wrapT = fieldTexture.wrapR = THREE.ClampToEdgeWrapping;
  fieldTexture.unpackAlignment = 1;
  fieldTexture.needsUpdate = true;

  const ridgeTexture = new THREE.Data3DTexture(ridgeData, width, height, depth);
  ridgeTexture.format = THREE.RedFormat;
  ridgeTexture.type = THREE.HalfFloatType;
  ridgeTexture.minFilter = THREE.LinearFilter;
  ridgeTexture.magFilter = THREE.LinearFilter;
  ridgeTexture.wrapS = ridgeTexture.wrapT = ridgeTexture.wrapR = THREE.ClampToEdgeWrapping;
  ridgeTexture.unpackAlignment = 1;
  ridgeTexture.needsUpdate = true;

  const sample = (grid: Float32Array, x: number, y: number, z: number) => {
    const gx = (x - FIELD_MIN[0]) / VOXEL - 0.5;
    const gy = (y - FIELD_MIN[1]) / VOXEL - 0.5;
    const gz = (z - FIELD_MIN[2]) / VOXEL - 0.5;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const k = Math.floor(gz);
    const fx = gx - i;
    const fy = gy - j;
    const fz = gz - k;
    const at = (a: number, b: number, c: number) => grid[index(a, b, c)];
    const x00 = at(i, j, k) * (1 - fx) + at(i + 1, j, k) * fx;
    const x10 = at(i, j + 1, k) * (1 - fx) + at(i + 1, j + 1, k) * fx;
    const x01 = at(i, j, k + 1) * (1 - fx) + at(i + 1, j, k + 1) * fx;
    const x11 = at(i, j + 1, k + 1) * (1 - fx) + at(i + 1, j + 1, k + 1) * fx;
    const y0 = x00 * (1 - fy) + x10 * fy;
    const y1 = x01 * (1 - fy) + x11 * fy;
    return y0 * (1 - fz) + y1 * fz;
  };

  const sdfAt = (x: any, y: any, z: any) => sample(sdf, x, y, z);
  const ridgeAt = (x: any, y: any, z: any) => sample(ridge, x, y, z);
  const normalAt = (x: number, y: number, z: number) => {
    const e = 0.03;
    const nx = sample(coarse, x + e, y, z) - sample(coarse, x - e, y, z);
    const ny = sample(coarse, x, y + e, z) - sample(coarse, x, y - e, z);
    const nz = sample(coarse, x, y, z + e) - sample(coarse, x, y, z - e);
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    return [nx / length, ny / length, nz / length];
  };

  const createVoxelSampler = (density: (arg0: number,arg1: number) => number) => {
    const cumulative = new Float64Array(total);
    let sum = 0;
    cursor = 0;
    for (let k = 0; k < depth; k++) {
      for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
          sum += density(sdf[cursor], ridge[cursor]);
          cumulative[cursor] = sum;
          cursor++;
        }
      }
    }
    return (random: () => number): [number, number, number] => {
      const target = random() * sum;
      let low = 0;
      let high = total - 1;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (cumulative[mid] < target) low = mid + 1;
        else high = mid;
      }
      const i = low % width;
      const j = Math.floor(low / width) % height;
      const k = Math.floor(low / (width * height));
      return [
        FIELD_MIN[0] + (i + random()) * VOXEL,
        FIELD_MIN[1] + (j + random()) * VOXEL,
        FIELD_MIN[2] + (k + random()) * VOXEL
      ];
    };
  };

  return {
    dims,
    size,
    fieldTexture,
    ridgeTexture,
    dispose() {
      fieldTexture.dispose();
      ridgeTexture.dispose();
    },
    sdfAt,
    ridgeAt,
    normalAt,
    createVoxelSampler
  };
}
