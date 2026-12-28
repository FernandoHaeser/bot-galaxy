import * as THREE from 'three';
import { BOTS } from '../data.js';

export const LOBES = [
  { bot: 0, name: 'frontal', center: [0.42, 0.42, 0.78] },
  { bot: 0, name: 'frontal', center: [0.7, 0.05, 0.95] },
  { bot: 1, name: 'parietal', center: [0.5, 0.72, -0.3] },
  { bot: 1, name: 'parietal', center: [0.78, 0.45, -0.5] },
  { bot: 2, name: 'occipital', center: [0.45, 0.1, -1.2] },
  { bot: 3, name: 'temporal', center: [0.92, -0.22, 0.2] },
  { bot: 3, name: 'temporal', center: [0.85, -0.22, -0.45] },
  { bot: 4, name: 'cerebellum', center: [0.42, -0.58, -1.0] },
  { bot: 5, name: 'brainstem', center: [0.0, -0.82, -0.42] },
  { bot: 5, name: 'insula', center: [0.97, 0.0, 0.25], penalty: 0.22 }
];
export const REGION_CENTERS = LOBES.map((lobe) => lobe.center);
export const REGION_OWNERS = LOBES.map((lobe) => lobe.bot);
export const REGION_PENALTIES = LOBES.map((lobe) => lobe.penalty ?? 0);
export const BOT_ANCHORS = [
  [0.7, 0.05, 0.95],
  [0.55, 0.75, -0.3],
  [0.45, 0.1, -1.2],
  [0.92, -0.22, -0.1],
  [0.42, -0.58, -1.0],
  [0.12, -0.85, -0.42]
];
const REGION_WARP = 0.1;
const REGION_SHARPNESS = 6.5;

export const NEUTRAL_COLOR = '#aab4cf';
export const NEUTRAL_BOT = BOTS.length;

export const REGION_COLORS = [...BOTS.map((bot) => bot.color), NEUTRAL_COLOR].map((hex) => {
  const color = new THREE.Color(hex);
  return [color.r, color.g, color.b];
});

export function regionWeights(px, py, pz) {
  const x = Math.abs(px);
  const wx = x + REGION_WARP * Math.sin(py * 2.3 + 1.7);
  const wy = py + REGION_WARP * Math.sin(pz * 2.1 + 0.4);
  const wz = pz + REGION_WARP * Math.sin(x * 2.6 + 2.2);
  const weights = new Array(BOTS.length).fill(0);
  const distances = REGION_CENTERS.map((center) => {
    const dx = wx - center[0];
    const dy = wy - center[1];
    const dz = wz - center[2];
    return dx * dx + dy * dy + dz * dz;
  }).map((distance, index) => distance + REGION_PENALTIES[index]);
  const nearest = Math.min(...distances);
  distances.forEach((distance, index) => {
    const w = Math.exp(-(distance - nearest) * REGION_SHARPNESS);
    weights[REGION_OWNERS[index]] += w * w;
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map((w) => w / total);
}

const vec3 = (values) => `vec3(${values.map((value) => value.toFixed(4)).join(',')})`;

export const REGION_GLSL = `
const float REGION_OWNER[${REGION_CENTERS.length}] = float[${REGION_CENTERS.length}](${REGION_OWNERS.map((owner) => owner.toFixed(1)).join(',')});
const float REGION_PENALTY[${REGION_CENTERS.length}] = float[${REGION_CENTERS.length}](${REGION_PENALTIES.map((value) => value.toFixed(3)).join(',')});
const vec3 REGION_CENTER[${REGION_CENTERS.length}] = vec3[${REGION_CENTERS.length}](${REGION_CENTERS.map(vec3).join(',')});
uniform float uBotBirth[${BOTS.length}];
uniform float uBotLevel[${BOTS.length}];
float regionLevelOut = 1.0;
const vec3 REGION_COLOR[${REGION_COLORS.length}] = vec3[${REGION_COLORS.length}](${REGION_COLORS.map(vec3).join(',')});

vec4 regionColor(vec3 p, float focus) {
  float x = abs(p.x);
  vec3 q = vec3(
    x + ${REGION_WARP.toFixed(3)} * sin(p.y * 2.3 + 1.7),
    p.y + ${REGION_WARP.toFixed(3)} * sin(p.z * 2.1 + 0.4),
    p.z + ${REGION_WARP.toFixed(3)} * sin(x * 2.6 + 2.2)
  );
  float nearest = 1e9;
  for (int i = 0; i < ${REGION_CENTERS.length}; i++) {
    vec3 d = q - REGION_CENTER[i];
    nearest = min(nearest, dot(d, d) + REGION_PENALTY[i]);
  }
  float total = 0.0;
  float focusWeight = 0.0;
  float levelWeight = 0.0;
  vec3 color = vec3(0.0);
  for (int i = 0; i < ${REGION_CENTERS.length}; i++) {
    vec3 d = q - REGION_CENTER[i];
    float w = exp(-(dot(d, d) + REGION_PENALTY[i] - nearest) * ${REGION_SHARPNESS.toFixed(3)});
    w = w * w;
    total += w;
    color += REGION_COLOR[int(REGION_OWNER[i])] * w;
    levelWeight += uBotLevel[int(REGION_OWNER[i])] * w;
    if (REGION_OWNER[i] == focus) focusWeight += w;
  }
  regionLevelOut = levelWeight / total;
  return vec4(color / total, focusWeight / total);
}

float focusGain(float focus, float weight) {
  return focus < 0.0 ? 1.0 : mix(0.14, 2.2, weight);
}
`;
