import glb from '../../assets/brain.glb';

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function loadBrainMesh() {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  let offset = 12;
  let json = null;
  let binOffset = 0;
  while (offset < glb.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(glb.subarray(offset + 8, offset + 8 + length)));
    if (type === BIN_CHUNK) binOffset = glb.byteOffset + offset + 8;
    offset += 8 + length;
  }
  const primitive = json.meshes[0].primitives[0];
  const positionAccessor = json.accessors[primitive.attributes.POSITION];
  const indexAccessor = json.accessors[primitive.indices];
  const positionView = json.bufferViews[positionAccessor.bufferView];
  const indexView = json.bufferViews[indexAccessor.bufferView];
  const positions = new Float32Array(glb.buffer.slice(binOffset + (positionView.byteOffset || 0), binOffset + (positionView.byteOffset || 0) + positionAccessor.count * 12));
  const curvatureAccessor = json.accessors[primitive.attributes._CURVATURE];
  const curvatureView = json.bufferViews[curvatureAccessor.bufferView];
  const curvatureStart = binOffset + (curvatureView.byteOffset || 0);
  const curvature = Float32Array.from(new Uint8Array(glb.buffer, curvatureStart, curvatureAccessor.count), (value) => value / 127.5 - 1);
  const IndexType = indexAccessor.componentType === 5125 ? Uint32Array : Uint16Array;
  const indexStart = binOffset + (indexView.byteOffset || 0);
  const indexBytes = glb.buffer.slice(indexStart, indexStart + indexAccessor.count * IndexType.BYTES_PER_ELEMENT) as ArrayBuffer;
  const indices = new IndexType(indexBytes);
  return { positions, indices, curvature };
}
