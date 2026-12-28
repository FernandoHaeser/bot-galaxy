import * as THREE from "three";
import type { SceneBot, Vec3 } from "./types";

export const MAX_BOTS = 10;

const LOBE_TEMPLATES: Array<{ center: Vec3; penalty: number }> = [
  { center: [0.7, 0.05, 0.95], penalty: 0 },
  { center: [0.42, 0.42, 0.78], penalty: 0 },
  { center: [0.5, 0.72, -0.3], penalty: 0 },
  { center: [0.78, 0.45, -0.5], penalty: 0 },
  { center: [0.92, -0.22, 0.2], penalty: 0 },
  { center: [0.85, -0.22, -0.45], penalty: 0 },
  { center: [0.45, 0.1, -1.2], penalty: 0 },
  { center: [0.42, -0.58, -1.0], penalty: 0 },
  { center: [0.0, -0.82, -0.42], penalty: 0 },
  { center: [0.97, 0.0, 0.25], penalty: 0.22 },
];

const REGION_WARP = 0.1;
const REGION_SHARPNESS = 6.5;

export const NEUTRAL_COLOR = "#aab4cf";

export interface RegionModel {
  botCount: number;
  neutralBot: number;
  centers: Vec3[];
  owners: number[];
  anchors: Vec3[];
  colors: Array<[number, number, number]>;
  weights: (px: number, py: number, pz: number) => number[];
  glsl: string;
}

const vec3 = (values: number[]): string => `vec3(${values.map((value) => value.toFixed(4)).join(",")})`;

export function createRegionModel(bots: SceneBot[]): RegionModel {
  const botCount = bots.length;
  const lobeCount = LOBE_TEMPLATES.length;
  const owners = LOBE_TEMPLATES.map((_, index) => Math.min(botCount - 1, Math.floor((index * botCount) / lobeCount)));
  const centers = LOBE_TEMPLATES.map((lobe) => lobe.center);
  const penalties = LOBE_TEMPLATES.map((lobe) => lobe.penalty);
  const anchors: Vec3[] = bots.map((_, bot) => centers[owners.indexOf(bot)] ?? centers[0]);
  const colors = [...bots.map((bot) => bot.color), NEUTRAL_COLOR].map((hex): [number, number, number] => {
    const color = new THREE.Color(hex);
    return [color.r, color.g, color.b];
  });

  const weights = (px: number, py: number, pz: number): number[] => {
    const x = Math.abs(px);
    const wx = x + REGION_WARP * Math.sin(py * 2.3 + 1.7);
    const wy = py + REGION_WARP * Math.sin(pz * 2.1 + 0.4);
    const wz = pz + REGION_WARP * Math.sin(x * 2.6 + 2.2);
    const result = new Array<number>(botCount).fill(0);
    const distances = centers.map((center, index) => {
      const dx = wx - center[0];
      const dy = wy - center[1];
      const dz = wz - center[2];
      return dx * dx + dy * dy + dz * dz + penalties[index];
    });
    const nearest = Math.min(...distances);
    distances.forEach((distance, index) => {
      const w = Math.exp(-(distance - nearest) * REGION_SHARPNESS);
      result[owners[index]] += w * w;
    });
    const total = result.reduce((sum, w) => sum + w, 0);
    return result.map((w) => w / total);
  };

  const glsl = `
const float BOT_COUNT = ${botCount}.0;
const float REGION_OWNER[${lobeCount}] = float[${lobeCount}](${owners.map((owner) => owner.toFixed(1)).join(",")});
const float REGION_PENALTY[${lobeCount}] = float[${lobeCount}](${penalties.map((value) => value.toFixed(3)).join(",")});
const vec3 REGION_CENTER[${lobeCount}] = vec3[${lobeCount}](${centers.map(vec3).join(",")});
uniform float uBotBirth[${botCount}];
uniform float uBotLevel[${botCount}];
float regionLevelOut = 1.0;
const vec3 REGION_COLOR[${colors.length}] = vec3[${colors.length}](${colors.map(vec3).join(",")});

vec4 regionColor(vec3 p, float focus) {
  float x = abs(p.x);
  vec3 q = vec3(
    x + ${REGION_WARP.toFixed(3)} * sin(p.y * 2.3 + 1.7),
    p.y + ${REGION_WARP.toFixed(3)} * sin(p.z * 2.1 + 0.4),
    p.z + ${REGION_WARP.toFixed(3)} * sin(x * 2.6 + 2.2)
  );
  float nearest = 1e9;
  for (int i = 0; i < ${lobeCount}; i++) {
    vec3 d = q - REGION_CENTER[i];
    nearest = min(nearest, dot(d, d) + REGION_PENALTY[i]);
  }
  float total = 0.0;
  float focusWeight = 0.0;
  float levelWeight = 0.0;
  vec3 color = vec3(0.0);
  for (int i = 0; i < ${lobeCount}; i++) {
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

  return { botCount, neutralBot: botCount, centers, owners, anchors, colors, weights, glsl };
}
