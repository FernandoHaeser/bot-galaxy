import fs from 'node:fs';

const [, , inputPath, outputPath, cellArg = '0.9', lengthArg = '2.6'] = process.argv;
if (!inputPath || !outputPath) {
  console.error('usage: node build-brain-asset.mjs <input.glb> <output.glb> [cellSize=0.9] [targetLength=2.6]');
  process.exit(1);
}

const cellSize = Number(cellArg);
const targetLength = Number(lengthArg);
const TOP_Y = 0.95;
const SMOOTH_ITERATIONS = 12;
const CURVATURE_RANGE_MM = 1.6;
const CURVATURE_BIAS_MM = 0.25;

function readGlb(path) {
  const buffer = fs.readFileSync(path);
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString());
  const bin = buffer.subarray(20 + jsonLength + 8);
  const primitive = json.meshes[0].primitives[0];
  const view = (accessorIndex, Type, components) => {
    const accessor = json.accessors[accessorIndex];
    const bufferView = json.bufferViews[accessor.bufferView];
    const offset = bin.byteOffset + (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    return new Type(bin.buffer.slice(offset, offset + accessor.count * components * Type.BYTES_PER_ELEMENT));
  };
  const positions = view(primitive.attributes.POSITION, Float32Array, 3);
  const indexAccessor = json.accessors[primitive.indices];
  const indices = view(primitive.indices, indexAccessor.componentType === 5125 ? Uint32Array : Uint16Array, 1);
  return { positions, indices };
}

function weld(positions, indices) {
  const lookup = new Map();
  const remap = new Uint32Array(positions.length / 3);
  const welded = [];
  for (let vertex = 0; vertex < remap.length; vertex++) {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let id = lookup.get(key);
    if (id === undefined) {
      id = welded.length / 3;
      lookup.set(key, id);
      welded.push(x, y, z);
    }
    remap[vertex] = id;
  }
  return { positions: Float32Array.from(welded), indices: indices.map((index) => remap[index]) };
}

function computeCurvature(positions, indices) {
  const count = positions.length / 3;
  const neighbors = Array.from({ length: count }, () => new Set());
  const normals = new Float64Array(count * 3);
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = indices[triangle];
    const b = indices[triangle + 1];
    const c = indices[triangle + 2];
    neighbors[a].add(b).add(c);
    neighbors[b].add(a).add(c);
    neighbors[c].add(a).add(b);
    const e1 = [positions[b * 3] - positions[a * 3], positions[b * 3 + 1] - positions[a * 3 + 1], positions[b * 3 + 2] - positions[a * 3 + 2]];
    const e2 = [positions[c * 3] - positions[a * 3], positions[c * 3 + 1] - positions[a * 3 + 1], positions[c * 3 + 2] - positions[a * 3 + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const vertex of [a, b, c]) {
      normals[vertex * 3] += n[0];
      normals[vertex * 3 + 1] += n[1];
      normals[vertex * 3 + 2] += n[2];
    }
  }
  const lists = neighbors.map((set) => Int32Array.from(set));
  let current = Float64Array.from(positions);
  let next = new Float64Array(current.length);
  for (let iteration = 0; iteration < SMOOTH_ITERATIONS; iteration++) {
    for (let vertex = 0; vertex < count; vertex++) {
      const list = lists[vertex];
      if (list.length === 0) {
        next[vertex * 3] = current[vertex * 3];
        next[vertex * 3 + 1] = current[vertex * 3 + 1];
        next[vertex * 3 + 2] = current[vertex * 3 + 2];
        continue;
      }
      let x = 0;
      let y = 0;
      let z = 0;
      for (const other of list) {
        x += current[other * 3];
        y += current[other * 3 + 1];
        z += current[other * 3 + 2];
      }
      next[vertex * 3] = x / list.length;
      next[vertex * 3 + 1] = y / list.length;
      next[vertex * 3 + 2] = z / list.length;
    }
    [current, next] = [next, current];
  }
  const curvature = new Float32Array(count);
  for (let vertex = 0; vertex < count; vertex++) {
    const length = Math.hypot(normals[vertex * 3], normals[vertex * 3 + 1], normals[vertex * 3 + 2]) || 1;
    curvature[vertex] =
      ((positions[vertex * 3] - current[vertex * 3]) * normals[vertex * 3] +
        (positions[vertex * 3 + 1] - current[vertex * 3 + 1]) * normals[vertex * 3 + 1] +
        (positions[vertex * 3 + 2] - current[vertex * 3 + 2]) * normals[vertex * 3 + 2]) /
      length;
  }
  return curvature;
}

function cluster(positions, indices, size, curvature) {
  const sums = new Map();
  const cellOfVertex = new Array(positions.length / 3);
  for (let vertex = 0; vertex < cellOfVertex.length; vertex++) {
    const cx = Math.floor(positions[vertex * 3] / size);
    const cy = Math.floor(positions[vertex * 3 + 1] / size);
    const cz = Math.floor(positions[vertex * 3 + 2] / size);
    const key = `${cx},${cy},${cz}`;
    let cell = sums.get(key);
    if (!cell) {
      cell = { sum: [0, 0, 0], curvature: 0, count: 0, id: sums.size };
      sums.set(key, cell);
    }
    cell.sum[0] += positions[vertex * 3];
    cell.sum[1] += positions[vertex * 3 + 1];
    cell.sum[2] += positions[vertex * 3 + 2];
    cell.curvature += curvature[vertex];
    cell.count++;
    cellOfVertex[vertex] = cell.id;
  }
  const clustered = new Float32Array(sums.size * 3);
  const clusteredCurvature = new Float32Array(sums.size);
  for (const cell of sums.values()) {
    clusteredCurvature[cell.id] = cell.curvature / cell.count;
    clustered[cell.id * 3] = cell.sum[0] / cell.count;
    clustered[cell.id * 3 + 1] = cell.sum[1] / cell.count;
    clustered[cell.id * 3 + 2] = cell.sum[2] / cell.count;
  }
  const seen = new Set();
  const triangles = [];
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = cellOfVertex[indices[triangle]];
    const b = cellOfVertex[indices[triangle + 1]];
    const c = cellOfVertex[indices[triangle + 2]];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push(a, b, c);
  }
  return { positions: clustered, curvature: clusteredCurvature, indices: Uint32Array.from(triangles) };
}

function dropUnused(positions, indices, curvature) {
  const remap = new Int32Array(positions.length / 3).fill(-1);
  const kept = [];
  const keptCurvature = [];
  const next = new Uint32Array(indices.length);
  indices.forEach((vertex, slot) => {
    if (remap[vertex] < 0) {
      remap[vertex] = kept.length / 3;
      keptCurvature.push(curvature[vertex]);
      kept.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
    }
    next[slot] = remap[vertex];
  });
  return { positions: Float32Array.from(kept), curvature: Float32Array.from(keptCurvature), indices: next };
}

function normalize(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let vertex = 0; vertex < positions.length; vertex += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], positions[vertex + axis]);
      max[axis] = Math.max(max[axis], positions[vertex + axis]);
    }
  }
  const scale = targetLength / (max[0] - min[0]);
  const centerX = (min[0] + max[0]) / 2;
  const centerZ = (min[2] + max[2]) / 2;
  const out = new Float32Array(positions.length);
  for (let vertex = 0; vertex < positions.length; vertex += 3) {
    out[vertex] = (positions[vertex + 2] - centerZ) * scale;
    out[vertex + 1] = (positions[vertex + 1] - max[1]) * scale + TOP_Y;
    out[vertex + 2] = -(positions[vertex] - centerX) * scale;
  }
  return out;
}

function signedVolume(positions, indices) {
  let volume = 0;
  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = indices[triangle] * 3;
    const b = indices[triangle + 1] * 3;
    const c = indices[triangle + 2] * 3;
    volume +=
      positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) -
      positions[a + 1] * (positions[b] * positions[c + 2] - positions[b + 2] * positions[c]) +
      positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c]);
  }
  return volume / 6;
}

function flipWinding(indices) {
  const flipped = indices.slice();
  for (let triangle = 0; triangle < flipped.length; triangle += 3) {
    const swap = flipped[triangle + 1];
    flipped[triangle + 1] = flipped[triangle + 2];
    flipped[triangle + 2] = swap;
  }
  return flipped;
}

function writeGlb(path, positions, indices, curvature) {
  const useShort = positions.length / 3 <= 65535;
  const indexBytes = useShort ? Buffer.from(Uint16Array.from(indices).buffer) : Buffer.from(Uint32Array.from(indices).buffer);
  const positionBytes = Buffer.from(positions.buffer);
  const pad = (buffer) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4)]);
  const positionPadded = pad(positionBytes);
  const indexPadded = pad(indexBytes);
  const curvaturePadded = pad(Buffer.from(curvature));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let vertex = 0; vertex < positions.length; vertex += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], positions[vertex + axis]);
      max[axis] = Math.max(max[axis], positions[vertex + axis]);
    }
  }
  const json = {
    asset: { version: '2.0', generator: 'bot-galaxy build-brain-asset', copyright: 'Derived from NIH 3D 3DPX-002739 (Nevit Dilmen, CC BY 4.0). See LICENSE-brain.md.' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'brain' }],
    meshes: [{ name: 'brain', primitives: [{ attributes: { POSITION: 0, _CURVATURE: 2 }, indices: 1, mode: 4 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: useShort ? 5123 : 5125, count: indices.length, type: 'SCALAR' },
      { bufferView: 2, componentType: 5121, normalized: true, count: curvature.length, type: 'SCALAR' }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionPadded.length, byteLength: indexBytes.length, target: 34963 },
      { buffer: 0, byteOffset: positionPadded.length + indexPadded.length, byteLength: curvature.length, target: 34962 }
    ],
    buffers: [{ byteLength: positionPadded.length + indexPadded.length + curvaturePadded.length }]
  };
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const jsonPadded = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
  const binPadded = Buffer.concat([positionPadded, indexPadded, curvaturePadded]);
  const total = 12 + 8 + jsonPadded.length + 8 + binPadded.length;
  const header = Buffer.alloc(12);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonPadded.length, 0);
  jsonHeader.write('JSON', 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binPadded.length, 0);
  binHeader.write('BIN\0', 4);
  fs.mkdirSync(new URL('.', `file://${path}`).pathname, { recursive: true });
  fs.writeFileSync(path, Buffer.concat([header, jsonHeader, jsonPadded, binHeader, binPadded]));
  return total;
}

const source = readGlb(inputPath);
const welded = weld(source.positions, source.indices);
const weldedCurvature = computeCurvature(welded.positions, welded.indices);
const reduced = cluster(welded.positions, welded.indices, cellSize, weldedCurvature);
const compact = dropUnused(reduced.positions, reduced.indices, reduced.curvature);
const normalized = normalize(compact.positions);
const outward = signedVolume(normalized, compact.indices) > 0;
const final = { positions: normalized, indices: outward ? compact.indices : flipWinding(compact.indices) };
const curvatureBytes = Uint8Array.from(compact.curvature, (value) => Math.round(Math.min(Math.max((value - CURVATURE_BIAS_MM) / CURVATURE_RANGE_MM, -1), 1) * 127.5 + 127.5));
const sorted = Float32Array.from(compact.curvature).sort();
const percentile = (q) => sorted[Math.floor(q * (sorted.length - 1))].toFixed(2);
console.log('curvature mm p1/p10/p50/p90/p99', [0.01, 0.1, 0.5, 0.9, 0.99].map(percentile).join(' / '));
const bytes = writeGlb(outputPath, final.positions, final.indices, curvatureBytes);
console.log(JSON.stringify({ outward, sourceTriangles: source.indices.length / 3, weldedVertices: welded.positions.length / 3, vertices: final.positions.length / 3, triangles: final.indices.length / 3, bytes }));
