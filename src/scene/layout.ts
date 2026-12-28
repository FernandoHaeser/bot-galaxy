import { GALAXY, SYSTEM, type OrbitModel } from "./orbits";
import type { Vec3, Vec4 } from "./types";

const TAU = Math.PI * 2;
const BULGE_SHARE = 0.22;
const DIFFUSE_SHARE = 0.2;
const BULGE_RADIUS = 0.42;
const ITEM_INNER = 0.8;
const ITEM_OUTER = 3.45;
const LANE_FROM = -1.4;
const LANE_TO = -0.45;

type Random = () => number;

export function gaussian(random: Random): number {
  const u = Math.max(random(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * random());
}

function armSigma(radius: number): number {
  return 0.55 + 0.16 / radius;
}

function thickness(radius: number): number {
  return 0.03 + 0.05 * Math.exp(-radius / 1.2);
}

function bulgePoint(random: Random): Vec3 {
  const radius = Math.abs(gaussian(random)) * BULGE_RADIUS;
  const lon = random() * TAU;
  const lat = Math.acos(2 * random() - 1);
  return [radius * Math.sin(lat) * Math.cos(lon), radius * Math.cos(lat) * 0.55, radius * Math.sin(lat) * Math.sin(lon)];
}

function discDust(random: Random): Vec3 {
  const radius = Math.min(GALAXY.outerRadius * 1.05, GALAXY.innerRadius * 0.7 - 1.25 * Math.log(1 - random() * 0.97));
  const angle = random() * TAU;
  return [Math.cos(angle) * radius, gaussian(random) * thickness(radius) * 1.2, Math.sin(angle) * radius];
}

export interface LayoutModel {
  galaxyParticle: (bot: number, neutral: boolean, random: Random) => Vec3;
  galaxyItemPoint: (bot: number, order: number, total: number, random: Random) => { point: Vec3; radius: number };
  galaxyGemPoint: (bot: number) => Vec3;
  galaxyArmPoint: (bot: number, radius: number) => Vec3;
  systemParticle: (bot: number, neutral: boolean, random: Random) => Vec4;
}

export function createLayoutModel(model: OrbitModel): LayoutModel {
  const galaxyParticle = (bot: number, neutral: boolean, random: Random): Vec3 => {
    if (neutral) return random() < 0.85 ? discDust(random) : bulgePoint(random);
    const roll = random();
    if (roll < BULGE_SHARE) return bulgePoint(random);
    if (roll < BULGE_SHARE + DIFFUSE_SHARE) return discDust(random);
    const radius = GALAXY.innerRadius + (GALAXY.outerRadius - GALAXY.innerRadius) * Math.pow(random(), 1.5);
    let offset = gaussian(random);
    for (let attempt = 0; attempt < 4 && offset > LANE_FROM && offset < LANE_TO; attempt++) offset = gaussian(random);
    const angle = model.armAngle(bot, radius) + offset * armSigma(radius);
    return [Math.cos(angle) * radius, gaussian(random) * thickness(radius), Math.sin(angle) * radius];
  };

  const galaxyItemPoint = (bot: number, order: number, total: number, random: Random): { point: Vec3; radius: number } => {
    const t = total > 1 ? order / (total - 1) : 1;
    const radius = ITEM_INNER + (ITEM_OUTER - ITEM_INNER) * t;
    const angle = model.armAngle(bot, radius) + gaussian(random) * 0.012;
    return { point: [Math.cos(angle) * radius, gaussian(random) * 0.008, Math.sin(angle) * radius], radius };
  };

  const galaxyGemPoint = (bot: number): Vec3 => model.armPoint(bot, GALAXY.armRadius, 0.04);

  const galaxyArmPoint = (bot: number, radius: number): Vec3 => model.armPoint(bot, radius, 0);

  const systemParticle = (bot: number, neutral: boolean, random: Random): Vec4 => {
    const roll = random();
    if (!neutral && roll < 0.12) {
      const orbit = model.orbits[bot];
      const radius = (0.05 + Math.abs(gaussian(random)) * 0.09) * (0.8 + 0.25 * orbit.scale);
      return [radius, random() * TAU, gaussian(random) * 0.03, bot];
    }
    if (roll < 0.58) {
      const z = random() * 2 - 1;
      const angle = random() * TAU;
      const ring = Math.sqrt(1 - z * z);
      const radius = SYSTEM.starInner + random() * (SYSTEM.starOuter - SYSTEM.starInner);
      return [ring * Math.cos(angle) * radius, z * radius * 0.7, ring * Math.sin(angle) * radius, -1];
    }
    const radius = SYSTEM.dustInner + (SYSTEM.dustOuter - SYSTEM.dustInner) * Math.pow(random(), 1.25);
    const angle = random() * TAU;
    return [Math.cos(angle) * radius, gaussian(random) * (0.03 + 0.012 * radius), Math.sin(angle) * radius, -2];
  };

  return { galaxyParticle, galaxyItemPoint, galaxyGemPoint, galaxyArmPoint, systemParticle };
}
