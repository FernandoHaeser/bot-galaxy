import * as THREE from 'three';
import { createRandom } from './random';

function createLattice(cells: number, random: { (): number; (): number; (): number; (): number; (): number; (): number; }) {
  const gradients = new Float32Array(cells * cells * cells * 3);
  for (let index = 0; index < cells * cells * cells; index++) {
    const z = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(1 - z * z);
    gradients[index * 3] = radius * Math.cos(angle);
    gradients[index * 3 + 1] = z;
    gradients[index * 3 + 2] = radius * Math.sin(angle);
  }
  return { cells, gradients };
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function periodicNoise(lattice: { cells: any; gradients: any; }, x: number, y: number, z: number) {
  const cells = lattice.cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);
  const wrap = (value: number) => ((value % cells) + cells) % cells;
  let result = 0;
  for (let dz = 0; dz < 2; dz++) {
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const slot = ((wrap(z0 + dz) * cells + wrap(y0 + dy)) * cells + wrap(x0 + dx)) * 3;
        const g = lattice.gradients;
        const dot = g[slot] * (fx - dx) + g[slot + 1] * (fy - dy) + g[slot + 2] * (fz - dz);
        const weight = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
        result += dot * weight;
      }
    }
  }
  return result * 1.6;
}

export function createNoiseVolume(size = 64, seed = 5) {
  const random = createRandom(seed);
  const potentials = [0, 1, 2].map(() => [createLattice(3, random), createLattice(6, random)]);
  const detail = [createLattice(4, random), createLattice(8, random), createLattice(16, random)];
  const data = new Uint16Array(size * size * size * 4);
  const half = THREE.DataUtils.toHalfFloat;
  let cursor = 0;
  for (let k = 0; k < size; k++) {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const fx = i / size;
        const fy = j / size;
        const fz = k / size;
        for (let channel = 0; channel < 3; channel++) {
          const [low, high] = potentials[channel];
          const value =
            0.7 * periodicNoise(low, fx * low.cells, fy * low.cells, fz * low.cells) +
            0.3 * periodicNoise(high, fx * high.cells, fy * high.cells, fz * high.cells);
          data[cursor++] = half(value);
        }
        const fbm =
          0.55 * periodicNoise(detail[0], fx * 4, fy * 4, fz * 4) +
          0.3 * periodicNoise(detail[1], fx * 8, fy * 8, fz * 8) +
          0.15 * periodicNoise(detail[2], fx * 16, fy * 16, fz * 16);
        data[cursor++] = half(Math.min(Math.max(0.5 + 0.5 * fbm, 0), 1));
      }
    }
  }
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
