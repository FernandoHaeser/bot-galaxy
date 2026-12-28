import glb from '../../assets/brain.glb';

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const UNSIGNED_INT = 5125;
const FLOAT_VERTEX_BYTES = 12;

interface GltfAccessor {
  bufferView: number;
  count: number;
  componentType: number;
}

interface GltfBufferView {
  byteOffset: number;
}

interface GltfPrimitive {
  attributes: { POSITION: number; _CURVATURE: number };
  indices: number;
}

interface GltfDocument {
  meshes: Array<{ primitives: GltfPrimitive[] }>;
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
}

export interface BrainMesh {
  positions: Float32Array<ArrayBuffer>;
  indices: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  curvature: Float32Array<ArrayBuffer>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function parseAccessor(value: unknown): GltfAccessor {
  if (!isRecord(value) || !isIndex(value.bufferView) || !isIndex(value.count) || !isIndex(value.componentType)) {
    throw new Error('brain.glb has an invalid accessor');
  }
  return { bufferView: value.bufferView, count: value.count, componentType: value.componentType };
}

function parseBufferView(value: unknown): GltfBufferView {
  if (!isRecord(value)) throw new Error('brain.glb has an invalid buffer view');
  const offset = value.byteOffset ?? 0;
  if (!isIndex(offset)) throw new Error('brain.glb has an invalid buffer view offset');
  return { byteOffset: offset };
}

function parsePrimitive(value: unknown): GltfPrimitive {
  if (!isRecord(value) || !isRecord(value.attributes) || !isIndex(value.indices)) throw new Error('brain.glb has an invalid primitive');
  const { POSITION, _CURVATURE } = value.attributes;
  if (!isIndex(POSITION) || !isIndex(_CURVATURE)) throw new Error('brain.glb is missing a vertex attribute');
  return { attributes: { POSITION, _CURVATURE }, indices: value.indices };
}

function parseDocument(value: unknown): GltfDocument {
  if (!isRecord(value) || !Array.isArray(value.meshes) || !Array.isArray(value.accessors) || !Array.isArray(value.bufferViews)) {
    throw new Error('brain.glb has an invalid JSON chunk');
  }
  const mesh: unknown = value.meshes[0];
  if (!isRecord(mesh) || !Array.isArray(mesh.primitives)) throw new Error('brain.glb has no mesh');
  return {
    meshes: [{ primitives: [parsePrimitive(mesh.primitives[0])] }],
    accessors: value.accessors.map(parseAccessor),
    bufferViews: value.bufferViews.map(parseBufferView),
  };
}

function copyBytes(start: number, length: number): ArrayBuffer {
  return new Uint8Array(glb.buffer, start, length).slice().buffer;
}

function lookup<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error('brain.glb references a missing entry');
  return item;
}

export function loadBrainMesh(): BrainMesh {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  let offset = 12;
  let json: unknown = null;
  let binOffset = 0;
  while (offset < glb.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(glb.subarray(offset + 8, offset + 8 + length))) as unknown;
    if (type === BIN_CHUNK) binOffset = glb.byteOffset + offset + 8;
    offset += 8 + length;
  }
  const document = parseDocument(json);
  const primitive = lookup(document.meshes, 0).primitives[0];
  const positionAccessor = lookup(document.accessors, primitive.attributes.POSITION);
  const indexAccessor = lookup(document.accessors, primitive.indices);
  const positionView = lookup(document.bufferViews, positionAccessor.bufferView);
  const indexView = lookup(document.bufferViews, indexAccessor.bufferView);
  const positionStart = binOffset + positionView.byteOffset;
  const positions = new Float32Array(copyBytes(positionStart, positionAccessor.count * FLOAT_VERTEX_BYTES));
  const curvatureAccessor = lookup(document.accessors, primitive.attributes._CURVATURE);
  const curvatureView = lookup(document.bufferViews, curvatureAccessor.bufferView);
  const curvatureStart = binOffset + curvatureView.byteOffset;
  const curvature = Float32Array.from(new Uint8Array(glb.buffer, curvatureStart, curvatureAccessor.count), (value) => value / 127.5 - 1);
  const IndexType = indexAccessor.componentType === UNSIGNED_INT ? Uint32Array : Uint16Array;
  const indexStart = binOffset + indexView.byteOffset;
  const indexBytes = copyBytes(indexStart, indexAccessor.count * IndexType.BYTES_PER_ELEMENT);
  const indices = new IndexType(indexBytes);
  return { positions, indices, curvature };
}
