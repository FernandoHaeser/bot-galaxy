import type { Vec3, Vec4 } from "./types";

const TAU = Math.PI * 2;

export const GALAXY = {
  innerRadius: 0.35,
  outerRadius: 3.7,
  winding: 4.2,
  armRadius: 1.75,
  baseSpin: 0.05,
  shearRate: 0.16,
  shearBias: 0.04,
  shearSeconds: 12,
};

export const SYSTEM = {
  ringInner: 0.5,
  ringOuter: 0.98,
  moonInner: 0.3,
  moonStep: 0.06,
  eccentricity: 0.1,
  starInner: 9.5,
  starOuter: 16,
  dustInner: 0.55,
  dustOuter: 3.9,
};

const TILTS = [0.18, -0.22, 0.28, -0.12, 0.2, -0.3];
const RING_TILTS = [0.5, -0.4, 0.6, -0.3, 0.45, -0.55];

export interface Orbit {
  semiMajor: number;
  semiMinor: number;
  tilt: number;
  node: number;
  phase: number;
  omega: number;
  scale: number;
  ringTilt: number;
}

export interface MorphState {
  total: number;
  system: number;
}

export function galaxyAngle(radius: number, spin: number): number {
  const shear = GALAXY.shearRate / (0.4 + radius) - GALAXY.shearBias;
  return GALAXY.baseSpin * spin + shear * GALAXY.shearSeconds * Math.tanh(spin / GALAXY.shearSeconds);
}

export function galaxyRotate(point: Vec3, spin: number): Vec3 {
  const angle = galaxyAngle(Math.hypot(point[0], point[2]), spin);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * point[0] + s * point[2], point[1], -s * point[0] + c * point[2]];
}

function tiltAndTurn(x: number, y: number, z: number, tilt: number, node: number): Vec3 {
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const y1 = y * ct - z * st;
  const z1 = y * st + z * ct;
  const cn = Math.cos(node);
  const sn = Math.sin(node);
  return [x * cn + z1 * sn, y1, -x * sn + z1 * cn];
}

export function localOmega(moon: boolean, radius: number): number {
  return moon ? 0.55 / (0.3 + radius) : 0.05 / (0.12 + radius);
}

export function freePosition(params: Vec4 | number[], spin: number): Vec3 {
  if (params[3] > -1.5) return [params[0], params[1], params[2]];
  const radius = Math.hypot(params[0], params[2]);
  const angle = (0.1 / (0.3 + radius * 0.8)) * spin;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * params[0] + s * params[2], params[1], -s * params[0] + c * params[2]];
}

export function blendLayout(brain: Vec3, galaxyStatic: Vec3, systemPosition: Vec3, morph: MorphState, spin: number): Vec3 {
  const galaxy = galaxyRotate(galaxyStatic, spin);
  const systemWeight = morph.system;
  const galaxyWeight = morph.total - morph.system;
  const x = brain[0] + (galaxy[0] - brain[0]) * galaxyWeight + (systemPosition[0] - brain[0]) * systemWeight;
  const y = brain[1] + (galaxy[1] - brain[1]) * galaxyWeight + (systemPosition[1] - brain[1]) * systemWeight;
  const z = brain[2] + (galaxy[2] - brain[2]) * galaxyWeight + (systemPosition[2] - brain[2]) * systemWeight;
  const swirl = Math.sin(morph.total * Math.PI) * 1.7;
  const t = Math.min(Math.max(Math.hypot(x, z) / 2.6, 0), 1);
  const angle = swirl * (0.3 + 0.7 * t * t * (3 - 2 * t));
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * x - s * z, y, s * x + c * z];
}

function list(values: number[]): string {
  return values.map((value) => value.toFixed(4)).join(",");
}

export interface OrbitModel {
  botCount: number;
  orbits: Orbit[];
  glsl: string;
  armAngle: (bot: number, radius: number) => number;
  armPoint: (bot: number, radius: number, lift?: number) => Vec3;
  planetCenter: (bot: number, spin: number) => Vec3;
  boundPosition: (bot: number, radius: number, angle0: number, height: number, omega: number, spin: number) => Vec3;
  itemSystemPosition: (params: Vec4 | number[], moon: boolean, spin: number) => Vec3;
  createRingParameters: (bot: number, order: number, total: number, jitter: number[]) => Vec4;
  createMoonParameters: (bot: number, index: number) => Vec4;
  orbitLinePoints: (bot: number, segments: number) => Vec3[];
}

export function createOrbitModel(botCount: number, counts: number[]): OrbitModel {
  const peak = Math.max(1, ...counts);
  const orbits: Orbit[] = Array.from({ length: botCount }, (_, index) => {
    const semiMajor = 1.15 + 0.5 * index;
    const node = index * 1.05 + 0.4;
    return {
      semiMajor,
      semiMinor: semiMajor * 0.84,
      tilt: TILTS[index % TILTS.length],
      node,
      phase: node + 0.3 + (index * TAU) / botCount,
      omega: 0.16 / Math.pow(semiMajor, 1.5),
      scale: 0.55 + 1.3 * Math.pow((counts[index] ?? 0) / peak, 1.2),
      ringTilt: RING_TILTS[index % RING_TILTS.length],
    };
  });

  const armAngle = (bot: number, radius: number): number =>
    (bot * TAU) / botCount + GALAXY.winding * Math.log(radius / GALAXY.innerRadius);

  const armPoint = (bot: number, radius: number, lift = 0): Vec3 => {
    const angle = armAngle(bot, radius);
    return [Math.cos(angle) * radius, lift, Math.sin(angle) * radius];
  };

  const planetCenter = (bot: number, spin: number): Vec3 => {
    const orbit = orbits[bot];
    const theta = orbit.phase + orbit.omega * spin;
    const x = orbit.semiMajor * (Math.cos(theta) - SYSTEM.eccentricity);
    const z = orbit.semiMinor * Math.sin(theta);
    return tiltAndTurn(x, 0, z, orbit.tilt, orbit.node);
  };

  const boundPosition = (bot: number, radius: number, angle0: number, height: number, omega: number, spin: number): Vec3 => {
    const orbit = orbits[bot];
    const angle = angle0 + omega * spin;
    const local = tiltAndTurn(Math.cos(angle) * radius, height, Math.sin(angle) * radius, orbit.ringTilt, 0);
    const center = planetCenter(bot, spin);
    return [center[0] + local[0], center[1] + local[1], center[2] + local[2]];
  };

  const itemSystemPosition = (params: Vec4 | number[], moon: boolean, spin: number): Vec3 =>
    boundPosition(params[3], params[0], params[1], params[2], localOmega(moon, params[0]), spin);

  const createRingParameters = (bot: number, order: number, total: number, jitter: number[]): Vec4 => {
    const t = total > 1 ? order / (total - 1) : 0;
    const radius = SYSTEM.ringOuter - t * (SYSTEM.ringOuter - SYSTEM.ringInner);
    const planetScale = 0.8 + 0.25 * orbits[bot].scale;
    return [radius * planetScale + jitter[0] * 0.012, order * 2.399963, jitter[1] * 0.012, bot];
  };

  const createMoonParameters = (bot: number, index: number): Vec4 => {
    const planetScale = 0.8 + 0.25 * orbits[bot].scale;
    return [(SYSTEM.moonInner + SYSTEM.moonStep * index) * planetScale, index * Math.PI + bot, 0, bot];
  };

  const orbitLinePoints = (bot: number, segments: number): Vec3[] => {
    const points: Vec3[] = [];
    const orbit = orbits[bot];
    for (let step = 0; step < segments; step++) {
      const theta = (step / segments) * TAU;
      points.push(
        tiltAndTurn(orbit.semiMajor * (Math.cos(theta) - SYSTEM.eccentricity), 0, orbit.semiMinor * Math.sin(theta), orbit.tilt, orbit.node),
      );
    }
    return points;
  };

  const glsl = `
const float ORBIT_A[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.semiMajor))});
const float ORBIT_B[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.semiMinor))});
const float ORBIT_TILT[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.tilt))});
const float ORBIT_NODE[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.node))});
const float ORBIT_PHASE[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.phase))});
const float ORBIT_OMEGA[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.omega))});
const float PLANET_SCALE[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.scale))});
const float RING_TILT[${botCount}] = float[${botCount}](${list(orbits.map((o) => o.ringTilt))});
const float ECCENTRICITY = ${SYSTEM.eccentricity.toFixed(4)};
const float GALAXY_BASE_SPIN = ${GALAXY.baseSpin.toFixed(4)};
const float GALAXY_SHEAR_RATE = ${GALAXY.shearRate.toFixed(4)};
const float GALAXY_SHEAR_BIAS = ${GALAXY.shearBias.toFixed(4)};
const float GALAXY_SHEAR_SECONDS = ${GALAXY.shearSeconds.toFixed(4)};
`;

  return {
    botCount,
    orbits,
    glsl,
    armAngle,
    armPoint,
    planetCenter,
    boundPosition,
    itemSystemPosition,
    createRingParameters,
    createMoonParameters,
    orbitLinePoints,
  };
}

export const ORBIT_FUNCTIONS_GLSL = `
vec3 tiltAndTurn(vec3 p, float tilt, float node) {
  float ct = cos(tilt);
  float st = sin(tilt);
  float y1 = p.y * ct - p.z * st;
  float z1 = p.y * st + p.z * ct;
  float cn = cos(node);
  float sn = sin(node);
  return vec3(p.x * cn + z1 * sn, y1, -p.x * sn + z1 * cn);
}

vec3 planetCenter(int bot, float spin) {
  float theta = ORBIT_PHASE[bot] + ORBIT_OMEGA[bot] * spin;
  vec3 local = vec3(ORBIT_A[bot] * (cos(theta) - ECCENTRICITY), 0.0, ORBIT_B[bot] * sin(theta));
  return tiltAndTurn(local, ORBIT_TILT[bot], ORBIT_NODE[bot]);
}

vec3 boundPosition(int bot, float radius, float angle0, float height, float omega, float spin) {
  float angle = angle0 + omega * spin;
  vec3 local = tiltAndTurn(vec3(cos(angle) * radius, height, sin(angle) * radius), RING_TILT[bot], 0.0);
  return planetCenter(bot, spin) + local;
}

float localOmega(bool moon, float radius) {
  return moon ? 0.55 / (0.3 + radius) : 0.05 / (0.12 + radius);
}

vec3 galaxyRotate(vec3 p, float spin) {
  float radius = length(p.xz);
  float shear = GALAXY_SHEAR_RATE / (0.4 + radius) - GALAXY_SHEAR_BIAS;
  float angle = GALAXY_BASE_SPIN * spin + shear * GALAXY_SHEAR_SECONDS * tanh(spin / GALAXY_SHEAR_SECONDS);
  float c = cos(angle);
  float s = sin(angle);
  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}

vec3 freePosition(vec4 params, float spin) {
  if (params.w > -1.5) return params.xyz;
  float radius = length(params.xz);
  float angle = 0.1 / (0.3 + radius * 0.8) * spin;
  float c = cos(angle);
  float s = sin(angle);
  return vec3(c * params.x + s * params.z, params.y, -s * params.x + c * params.z);
}
`;
