import { ORBIT_FUNCTIONS_GLSL } from './orbits';

export interface Shaders {
  QUAD_VERTEX: string;
  NEBULA_FRAGMENT: string;
  BACKGROUND_FRAGMENT: string;
  BACKGROUND_VERTEX: string;
  PARTICLE_VERTEX: string;
  PARTICLE_FRAGMENT: string;
  STAR_VERTEX: string;
  STAR_FRAGMENT: string;
  ITEM_VERTEX: string;
  STREAK_VERTEX: string;
  STREAK_FRAGMENT: string;
  ITEM_FRAGMENT: string;
  FILAMENT_VERTEX: string;
  FILAMENT_FRAGMENT: string;
  GEM_VERTEX: string;
  GEM_FRAGMENT: string;
  FINAL_VERTEX: string;
  BLOOM_VERTEX: string;
  BLOOM_DOWN_FRAGMENT: string;
  BLOOM_UP_FRAGMENT: string;
  FINAL_FRAGMENT: string;
  TRAIL_VERTEX: string;
  TRAIL_FRAGMENT: string;
  SUN_VERTEX: string;
  SUN_FRAGMENT: string;
  ORBIT_VERTEX: string;
  ORBIT_FRAGMENT: string;
}

export function createShaders(REGION_GLSL: string, orbitConstants: string, botCount: number): Shaders {
  const ORBITS_GLSL = orbitConstants + ORBIT_FUNCTIONS_GLSL;
const PRECISION = `
precision highp float;
precision highp sampler3D;
`;


const MORPH_GLSL = `
uniform float uMorph;
uniform float uSystem;
uniform float uSpin;
uniform float uGrow;
uniform float uCalm;
const float FLY = 0.045;
const float DRAW = 0.06;
${ORBITS_GLSL}
vec3 layoutPosition(vec3 brain, vec3 galaxy, vec3 system) {
  vec3 rotated = galaxyRotate(galaxy, uSpin);
  float systemWeight = uSystem;
  float galaxyWeight = uMorph - uSystem;
  vec3 p = brain + (rotated - brain) * galaxyWeight + (system - brain) * systemWeight;
  float swirl = sin(uMorph * 3.14159265) * 1.7;
  float angle = swirl * (0.3 + 0.7 * smoothstep(0.0, 2.6, length(p.xz)));
  float c = cos(angle);
  float s = sin(angle);
  return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}
float easeOutCubic(float t) {
  return 1.0 - pow(1.0 - t, 3.0);
}
`;

const QUAD_VERTEX = `
${PRECISION}
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NEBULA_FRAGMENT = `
${PRECISION}
uniform sampler3D uField;
uniform sampler3D uRidge;
uniform sampler3D uNoise;
uniform vec3 uFieldMin;
uniform vec3 uFieldSize;
uniform mat4 uInverseProjection;
uniform mat4 uCameraWorld;
uniform float uTime;
uniform float uFocus;
uniform float uGain;
uniform float uMorph;
uniform float uGrow;
uniform float uStepSize;
uniform float uMaxSteps;
varying vec2 vUv;
${REGION_GLSL}

float interleavedNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 backdrop(vec3 rd) {
  vec3 q = rd * 0.8 + vec3(0.0, uTime * 0.003, 0.0);
  float broad = texture(uNoise, q * 0.45 + 0.13).a;
  float fine = texture(uNoise, q * 1.3 + 0.41).a;
  float cloud = smoothstep(0.46, 0.8, broad * 0.65 + fine * 0.35);
  vec3 tint = mix(vec3(0.045, 0.05, 0.075), vec3(0.08, 0.06, 0.09), smoothstep(0.35, 0.75, fine));
  float lane = exp(-pow(rd.y * 1.9 + 0.35 * sin(rd.x * 2.1 + 0.6), 2.0) * 1.4);
  return vec3(0.001, 0.001, 0.003) + tint * cloud * (0.06 + 0.14 * lane);
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 view = uInverseProjection * vec4(ndc, 1.0, 1.0);
  vec3 rd = normalize((uCameraWorld * vec4(normalize(view.xyz / view.w), 0.0)).xyz);
  vec3 ro = uCameraWorld[3].xyz;
  vec3 inv = 1.0 / rd;
  vec3 t0 = (uFieldMin - ro) * inv;
  vec3 t1 = (uFieldMin + uFieldSize - ro) * inv;
  vec3 tSmall = min(t0, t1);
  vec3 tBig = max(t0, t1);
  float tNear = max(max(tSmall.x, tSmall.y), max(tSmall.z, 0.0));
  float tFar = min(min(tBig.x, tBig.y), tBig.z);
  vec3 sky = backdrop(rd);
  float gasGain = mix(1.0, 0.04, uMorph);
  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  if (tFar > tNear) {
    float stepSize = uStepSize;
    float t = tNear + interleavedNoise(gl_FragCoord.xy) * stepSize;
    for (int i = 0; i < 128; i++) {
      if (t > tFar || transmittance < 0.03 || float(i) >= uMaxSteps) break;
      vec3 p = ro + rd * t;
      vec3 uvw = (p - uFieldMin) / uFieldSize;
      float sdf = texture(uField, uvw).r;
      if (sdf > 0.32) {
        t += max(stepSize, (sdf - 0.24) * 0.8);
        continue;
      }
      float ridge = texture(uRidge, uvw).r;
      float shell = exp(-pow((sdf + 0.02) / 0.05, 2.0));
      float inner = smoothstep(0.0, -0.4, sdf) * 0.3;
      float halo = sdf > 0.0 ? exp(-sdf / 0.04) * 0.18 : 0.0;
      float crest = mix(0.12, 1.0, ridge * ridge);
      vec3 warp = texture(uNoise, p * 0.22 + vec3(0.0, 0.0, uTime * 0.005)).rgb * 0.6;
      vec3 np = p * 0.55 + warp + vec3(uTime * 0.007, -uTime * 0.005, uTime * 0.009);
      float n1 = texture(uNoise, np).a;
      float n2 = texture(uNoise, np * 2.7 + 0.31).a;
      float gas = smoothstep(0.34, 0.72, n1 * 0.62 + n2 * 0.38);
            float density = shell * crest * (0.55 + 0.9 * gas) + (inner + halo) * (0.16 + 1.7 * gas);
      vec4 region = regionColor(p, uFocus);
      float light = 0.85 + 1.8 * shell * ridge;
      vec3 emission = region.rgb * density * light * focusGain(uFocus, region.a) * regionLevelOut;
      emission += vec3(1.0, 0.8, 0.62) * pow(density, 2.3) * 0.6;
      accum += transmittance * emission * stepSize * uGain * gasGain;
      transmittance *= exp(-density * stepSize * 1.5);
      t += stepSize;
    }
  }
  gl_FragColor = vec4(accum + sky * transmittance, 1.0);
}
`;

const BACKGROUND_FRAGMENT = `
${PRECISION}
uniform sampler2D uNebula;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture(uNebula, vUv).rgb, 1.0);
}
`;

const BACKGROUND_VERTEX = `
${PRECISION}
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

const PARTICLE_VERTEX = `
${PRECISION}
uniform sampler3D uField;
uniform sampler3D uRidge;
uniform sampler3D uNoise;
uniform vec3 uFieldMin;
uniform vec3 uFieldSize;
uniform float uTime;
uniform float uPointScale;
uniform float uFocus;
uniform float uTravel;
attribute vec3 aGalaxy;
attribute vec4 aSystem;
attribute vec4 aSeed;
attribute vec3 aClass;
varying vec3 vColor;
${REGION_GLSL}
${MORPH_GLSL}

uniform float uFlowSteps;
uniform float uParticleSize;
uniform float uParticleGain;
const float BRAIN_BOOST = 2.6;
const float SHELL_OUTER = 0.004;
const float SHELL_INNER = -0.032;

vec3 curlFlow(vec3 p, float t) {
  vec3 q = p * 0.5 + t * vec3(0.012, -0.008, 0.01);
  const float e = 0.02;
  vec3 dx = texture(uNoise, q + vec3(e, 0.0, 0.0)).rgb - texture(uNoise, q - vec3(e, 0.0, 0.0)).rgb;
  vec3 dy = texture(uNoise, q + vec3(0.0, e, 0.0)).rgb - texture(uNoise, q - vec3(0.0, e, 0.0)).rgb;
  vec3 dz = texture(uNoise, q + vec3(0.0, 0.0, e)).rgb - texture(uNoise, q - vec3(0.0, 0.0, e)).rgb;
  vec3 curl = vec3(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x);
  return curl / (0.12 + length(curl)) * 1.25;
}

void main() {
  float life = 8.0 + aSeed.y * 6.0;
  float age = fract(uTime / life + aSeed.x);
  bool freeSystem = aSystem.w < -0.5;
  bool starSystem = aSystem.w > -1.5 && freeSystem;
  vec3 systemTarget = freeSystem ? freePosition(aSystem, uSpin) : boundPosition(max(int(aSystem.w + 0.5), 0), aSystem.x, aSystem.y, aSystem.z, 0.12 + 0.2 * aSeed.x, uSpin);
  vec3 p = layoutPosition(position, aGalaxy, systemTarget);
  float travelScale = (1.0 - 0.6 * uMorph) * (starSystem ? 1.0 - 0.85 * uSystem : 1.0);
  float h = age * uTravel * aClass.z * (0.55 + 0.45 * aSeed.y) / uFlowSteps * travelScale;
  float confine = 1.0 - uMorph;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= uFlowSteps) break;
    vec3 v = curlFlow(p, uTime);
    if (confine > 0.001) {
      vec4 f = texture(uField, (p - uFieldMin) / uFieldSize);
      float skin = 1.0 - smoothstep(0.0, 0.14, abs(f.r));
      v -= f.gba * dot(v, f.gba) * skin * 0.92 * confine;
      float outside = max(f.r - SHELL_OUTER, 0.0);
      float inside = max(SHELL_INNER - f.r, 0.0);
      v += f.gba * (inside - outside) * 16.0 * confine;
    }
    p += v * h;
  }
  vec3 shellP = p;
  float botBorn = aClass.x > BOT_COUNT - 0.5 ? 0.0 : uBotBirth[int(aClass.x + 0.5)];
  float startAt = botBorn * 0.55 + pow(aClass.y, 2.4) * 0.55;
  float span = 0.12 * (0.75 + 0.5 * aSeed.z);
  float arrive = clamp((uGrow - startAt) / span, 0.0, 1.0);
  float spawn = smoothstep(-0.05, 0.0, uGrow - startAt);
  float settle = 1.0 - pow(1.0 - arrive, 2.2);
  if (arrive < 1.0) {
    vec3 cloudDirection = normalize((aSeed.xyz - 0.5) * 2.0 + normalize(position + vec3(0.001)) * 0.5);
    vec3 cloud = p + cloudDirection * (0.9 + 1.8 * aSeed.y);
    vec3 along = mix(cloud, p, settle);
    vec3 swirl = curlFlow(along, uTime * 1.5) * sin(3.14159265 * settle) * 0.45 * (1.0 - uCalm);
    p = along + swirl;
  }
  float envelope = sin(3.14159265 * age);
  envelope *= envelope;
  float twinkle = 0.7 + 0.3 * sin(uTime * (1.4 + aSeed.z * 2.6) + aSeed.x * 40.0);
  float ridge = texture(uRidge, (shellP - uFieldMin) / uFieldSize).r;
  ridge = mix(ridge, 1.0, uMorph);
  vec3 surfaceNormal = texture(uField, (shellP - uFieldMin) / uFieldSize).gba;
  float facing = dot(surfaceNormal, normalize(cameraPosition - shellP));
  float visibleSide = mix(0.05, 1.0, smoothstep(-0.2, 0.2, facing));
  vec3 lightDirection = normalize(normalize(cameraPosition - shellP) + vec3(-0.55, 0.95, 0.1));
  float relief = 0.5 + 0.5 * smoothstep(-0.4, 0.8, dot(surfaceNormal, lightDirection));
  float surfaceShade = mix(visibleSide * relief, 1.0, uMorph);
  vec4 region = regionColor(position, uFocus);
  bool neutral = aClass.x > BOT_COUNT - 0.5;
  vec3 brainColor = neutral ? REGION_COLOR[int(BOT_COUNT)] : region.rgb;
  float galaxyRadius = length(aGalaxy.xz);
  float bulge = exp(-galaxyRadius * galaxyRadius / 0.4);
  vec3 galaxyColor = mix(REGION_COLOR[int(aClass.x + 0.5)], vec3(1.0, 0.8, 0.5), bulge * 0.8);
  vec3 systemColor = !freeSystem ? REGION_COLOR[max(int(aSystem.w + 0.5), 0)] : (starSystem ? mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.78, 0.55), aSeed.z) : vec3(0.76, 0.62, 0.44));
  float systemFraction = uMorph > 0.001 ? clamp(uSystem / uMorph, 0.0, 1.0) : 0.0;
  float galaxyBoost = 2.3 + 4.5 * bulge + 1.2 * exp(-galaxyRadius * 0.5);
  float systemBoost = !freeSystem ? 1.0 : (starSystem ? 0.9 : 0.55);
  float farBoost = mix(galaxyBoost, systemBoost, systemFraction);
  float weight = neutral ? 1.0 : region.a;
  float focusMul = focusGain(uFocus, mix(weight, abs(aClass.x - uFocus) < 0.5 ? 1.0 : 0.0, uMorph));
  float brightness = aSeed.w * envelope * twinkle * (0.05 + 0.95 * ridge * ridge) * surfaceShade * focusMul * spawn * mix(0.22, 1.0, settle * settle) * mix(BRAIN_BOOST, farBoost, uMorph) * uParticleGain;
  vColor = mix(brainColor, mix(galaxyColor, systemColor, systemFraction), uMorph) * brightness;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPointScale * 0.0085 * uParticleSize * mix(0.62, 1.0, uMorph) * (0.55 + aSeed.z) * (0.85 + 0.3 * twinkle) / -mv.z, 1.5, 8.0);
}
`;

const PARTICLE_FRAGMENT = `
${PRECISION}
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 3.2);
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

const STAR_VERTEX = `
${PRECISION}
uniform float uTime;
uniform float uPixelRatio;
attribute vec4 aStar;
varying vec3 vColor;
varying float vIntensity;
varying float vSize;
void main() {
  float flicker = 0.5 + 0.5 * sin(uTime * 0.7 + aStar.z * 13.0);
  float twinkle = 0.6 + 0.4 * sin(uTime * (1.6 + aStar.z * 3.2) + aStar.z * 40.0) * (0.4 + 0.6 * flicker);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aStar.x * uPixelRatio * (0.85 + 0.3 * twinkle);
  vColor = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.74, 0.52), aStar.w);
  vIntensity = aStar.y * twinkle;
  vSize = aStar.x;
}
`;

const STAR_FRAGMENT = `
${PRECISION}
varying vec3 vColor;
varying float vIntensity;
varying float vSize;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  float core = exp(-r2 * 7.0);
  float spikes = vSize > 4.0 ? (exp(-abs(c.x) * 30.0) * exp(-abs(c.y) * 3.0) + exp(-abs(c.y) * 30.0) * exp(-abs(c.x) * 3.0)) * 0.7 : 0.0;
  float fade = smoothstep(1.0, 0.8, sqrt(r2));
  gl_FragColor = vec4(vColor * (core + spikes) * vIntensity * fade, 1.0);
}
`;

const ITEM_VERTEX = `
${PRECISION}
uniform float uTime;
uniform float uPointScale;
uniform float uFocus;
uniform float uHovered;
uniform float uSelected;
attribute vec3 aGalaxy;
attribute vec4 aSystem;
attribute vec4 aItem;
attribute vec3 aMeta;
attribute vec3 aPrevious;
attribute vec3 aPreviousGalaxy;
attribute vec4 aOrigin;
varying vec3 vColor;
varying float vIntensity;
varying float vKind;
varying float vPhase;
${REGION_GLSL}
${MORPH_GLSL}
void main() {
  float kind = aItem.z;
  float phase = aMeta.x;
  float index = aMeta.y;
  float twinkle = 1.0 + 0.22 * sin(uTime * (1.7 + fract(phase * 7.0) * 2.2) + phase * 31.0) * sin(uTime * 0.9 + phase * 17.0);
  float breathe = kind > 0.5 ? 0.84 + 0.16 * sin(uTime * 2.4 + phase * 6.2831) : 1.0;
  float boost = (abs(index - uHovered) < 0.5 ? 1.7 : 1.0) * (abs(index - uSelected) < 0.5 ? 1.4 : 1.0);
  float focusMul = uFocus < 0.0 ? 1.0 : (abs(aItem.w - uFocus) < 0.5 ? 1.5 : 0.25);
  bool moon = kind > 0.5;
  int bot = int(aItem.w + 0.5);
  vec3 systemPosition = boundPosition(bot, aSystem.x, aSystem.y, aSystem.z, localOmega(moon, aSystem.x), uSpin);
  vec3 finalPosition = layoutPosition(position, aGalaxy, systemPosition);
  float since = uGrow - aMeta.z;
  float born = step(0.0, since);
  float fly = uCalm > 0.5 ? 1.0 : clamp(since / FLY, 0.0, 1.0);
  vec3 previousPosition = layoutPosition(aPrevious, aPreviousGalaxy, planetCenter(bot, uSpin));
  vec3 origin = aOrigin.w > 0.5 ? previousPosition : finalPosition + aOrigin.xyz * 4.5;
  vec3 placed = mix(origin, finalPosition, easeOutCubic(fly));
  float flash = uCalm > 0.5 ? 0.0 : exp(-max(since, 0.0) / 0.03);
  vec4 mv = modelViewMatrix * vec4(placed, 1.0);
  gl_Position = projectionMatrix * mv;
  float moonScale = moon ? mix(1.0, 0.55, uSystem) : 1.0;
  gl_PointSize = clamp(aItem.x * boost * uPointScale / -mv.z * (1.0 + 0.7 * flash) * moonScale, 3.0, 230.0);
  vColor = REGION_COLOR[int(aItem.w + 0.5)];
  float level = kind > 0.5 ? 7.0 : mix(0.16, 1.5, pow(aItem.y, 1.3));
  vIntensity = level * twinkle * breathe * boost * focusMul * born * (1.0 + 3.2 * flash);
  vKind = kind;
  vPhase = phase;
}
`;

const STREAK_VERTEX = `
${PRECISION}
uniform float uPointScale;
attribute vec3 aGalaxy;
attribute vec4 aSystem;
attribute vec4 aItem;
attribute vec3 aMeta;
attribute vec3 aPrevious;
attribute vec3 aPreviousGalaxy;
attribute vec4 aOrigin;
attribute float aStep;
varying vec3 vColor;
varying float vIntensity;
${REGION_GLSL}
${MORPH_GLSL}
void main() {
  bool moon = aItem.z > 0.5;
  int bot = int(aItem.w + 0.5);
  vec3 systemPosition = boundPosition(bot, aSystem.x, aSystem.y, aSystem.z, localOmega(moon, aSystem.x), uSpin);
  vec3 finalPosition = layoutPosition(position, aGalaxy, systemPosition);
  float since = uGrow - aMeta.z;
  float fly = clamp(since / FLY, 0.0, 1.0);
  float lagged = clamp(fly - aStep * 0.55, 0.0, 1.0);
  vec3 previousPosition = layoutPosition(aPrevious, aPreviousGalaxy, planetCenter(bot, uSpin));
  vec3 origin = aOrigin.w > 0.5 ? previousPosition : finalPosition + aOrigin.xyz * 4.5;
  vec3 placed = mix(origin, finalPosition, easeOutCubic(lagged));
  vec4 mv = modelViewMatrix * vec4(placed, 1.0);
  gl_Position = projectionMatrix * mv;
  float alive = uCalm > 0.5 ? 0.0 : step(0.0, since) * (1.0 - smoothstep(FLY, FLY * 1.7, since));
  float fall = 1.0 - aStep;
  gl_PointSize = clamp(uPointScale * 0.05 * (0.35 + 0.65 * fall) / -mv.z, 2.0, 60.0) * alive;
  vColor = mix(REGION_COLOR[bot], vec3(1.0), 0.45);
  vIntensity = alive * fall * fall * 3.2;
}
`;

const STREAK_FRAGMENT = `
${PRECISION}
varying vec3 vColor;
varying float vIntensity;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r2 * 3.5) * vIntensity, 1.0);
}
`;

const ITEM_FRAGMENT = `
${PRECISION}
uniform float uTime;
varying vec3 vColor;
varying float vIntensity;
varying float vKind;
varying float vPhase;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  bool live = vKind > 0.5;
  float coreWidth = live ? 150.0 : 90.0;
  float core = exp(-r * r * coreWidth);
  float glow = exp(-r * r * (live ? 14.0 : 11.0)) * 0.5 + exp(-r * 4.5) * 0.12;
  float armLength = live ? 2.2 : 3.4;
  float spikes = (exp(-abs(c.x) * 46.0) * exp(-abs(c.y) * armLength) + exp(-abs(c.y) * 46.0) * exp(-abs(c.x) * armLength)) * (live ? 1.2 : 0.8);
  vec2 d = vec2(c.x + c.y, c.x - c.y) * 0.70710678;
  float diagonal = (exp(-abs(d.x) * 70.0) * exp(-abs(d.y) * 7.0) + exp(-abs(d.y) * 70.0) * exp(-abs(d.x) * 7.0)) * (live ? 0.45 : 0.18);
  float extra = 0.0;
  if (vKind > 0.5 && vKind < 1.5) {
    float cycle = fract(uTime * 0.42 + vPhase);
    extra += exp(-pow((r - cycle * 0.92) / 0.03, 2.0)) * pow(1.0 - cycle, 1.4) * 1.1;
    extra += exp(-pow((r - 0.3) / 0.018, 2.0)) * 0.22;
  }
  if (vKind > 1.5) {
    float angle = atan(c.y, c.x);
    float spin = uTime * 1.5 + vPhase * 6.2831;
    float dash = smoothstep(0.2, 0.7, sin((angle + spin) * 3.0));
    extra += exp(-pow((r - 0.36) / 0.022, 2.0)) * dash * 1.1;
    float dashOuter = smoothstep(0.35, 0.8, sin((angle - spin * 0.6) * 2.0));
    extra += exp(-pow((r - 0.55) / 0.016, 2.0)) * dashOuter * 0.55;
    vec2 satellite = vec2(cos(spin * 1.6), sin(spin * 1.6)) * 0.36;
    extra += exp(-dot(c - satellite, c - satellite) * 900.0) * 2.4;
  }
  float fade = smoothstep(1.0, 0.82, r);
  vec3 hot = mix(vColor, vec3(1.0), 0.72);
  vec3 color = vColor * (glow + spikes + diagonal + extra) + hot * core;
  gl_FragColor = vec4(color * vIntensity * fade, 1.0);
}
`;

const FILAMENT_VERTEX = `
${PRECISION}
uniform float uWidth;
uniform vec2 uViewport;
uniform float uFocus;
attribute vec3 aControl;
attribute vec3 aEnd;
attribute vec3 aStartG;
attribute vec3 aControlG;
attribute vec3 aEndG;
attribute vec3 aColorA;
attribute vec3 aColorB;
attribute vec4 aShape;
attribute vec4 aInfo;
varying float vSide;
varying float vT;
varying float vBright;
varying float vTrail;
varying float vSpan;
varying float vFade;
varying float vReveal;
varying float vDrawing;
varying vec3 vColor;
${MORPH_GLSL}
void main() {
  float t = aShape.x;
  float side = aShape.y;
  float u = 1.0 - t;
  vec3 a = layoutPosition(position, aStartG, galaxyRotate(aStartG, uSpin));
  vec3 c = layoutPosition(aControl, aControlG, galaxyRotate(aControlG, uSpin));
  vec3 b = layoutPosition(aEnd, aEndG, galaxyRotate(aEndG, uSpin));
  float crossLink = aInfo.y > 9.5 ? 1.0 : 0.0;
  float linkBot = aInfo.y - 10.0 * crossLink;
  vec3 p = u * u * a + 2.0 * u * t * c + t * t * b;
  vec3 tangent = 2.0 * u * (c - a) + 2.0 * t * (b - c);
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vec4 ahead = projectionMatrix * viewMatrix * vec4(p + normalize(tangent) * 0.02, 1.0);
  vec2 here = clip.xy / clip.w * uViewport * 0.5;
  vec2 there = ahead.xy / ahead.w * uViewport * 0.5;
  vec2 direction = normalize(there - here + vec2(1e-5));
  vec2 normal = vec2(-direction.y, direction.x);
  float width = uWidth * (aInfo.x > 0.99 ? 1.25 : 1.0);
  clip.xy += normal * side * width / (uViewport * 0.5) * clip.w;
  gl_Position = clip;
  vSide = side;
  vT = t;
  vBright = aShape.z;
  float drawn = uCalm > 0.5 ? step(aInfo.z + FLY, uGrow) : clamp((uGrow - aInfo.z - FLY) / DRAW, 0.0, 1.0);
  float along = aInfo.w > 0.0 ? t : 1.0 - t;
  vReveal = drawn - along;
  vDrawing = drawn < 1.0 ? 1.0 : 0.0;
  vFade = (1.0 - uSystem) * (1.0 - crossLink * (uMorph - uSystem)) * (1.0 - 0.55 * (uMorph - uSystem));
  vTrail = aShape.w >= 0.0 ? aShape.w + t * aInfo.x : -1.0;
  vSpan = aInfo.x;
  float focusMul = uFocus < 0.0 ? 1.0 : (abs(linkBot - uFocus) < 0.5 ? 1.6 : 0.2);
  vColor = mix(aColorA, aColorB, t) * focusMul;
}
`;

const FILAMENT_FRAGMENT = `
${PRECISION}
uniform float uTime;
uniform float uMorph;
varying float vSide;
varying float vT;
varying float vBright;
varying float vTrail;
varying float vSpan;
varying float vFade;
varying float vReveal;
varying float vDrawing;
varying vec3 vColor;
void main() {
  float s2 = vSide * vSide;
  float core = exp(-s2 * 55.0);
  float glow = exp(-s2 * 6.5);
  float shimmer = 0.82 + 0.18 * sin(uTime * 1.3 + vT * 9.0 + vBright * 23.0);
  float shown = vDrawing > 0.5 ? smoothstep(0.0, 0.01, vReveal) : 1.0;
  float head = vDrawing > 0.5 ? exp(-max(vReveal, 0.0) * 55.0) * step(0.0, vReveal) : 0.0;
  float level = vBright * shimmer * shown;
  float pulse = 0.0;
  if (vTrail >= 0.0) {
    float speed = vSpan > 0.99 ? 0.55 : 0.17;
    float head = fract(uTime * speed);
    float d1 = fract(vTrail - head + 0.5) - 0.5;
    float d2 = fract(vTrail - head) - 0.5;
    float width = vSpan > 0.99 ? 380.0 : 1300.0;
    pulse = exp(-d1 * d1 * width) + exp(-d2 * d2 * width) * 0.8;
    level *= 1.6;
  }
  vec3 color = vColor * (core * 0.75 + glow * 0.22) * level * 1.5;
  color += (vColor * 0.4 + 0.6) * (core * 1.1 + glow * 0.3) * (pulse * 2.6 + head * 3.2);
  gl_FragColor = vec4(color * vFade * mix(0.4, 1.0, uMorph), 1.0);
}
`;


const GEM_VERTEX = `
${PRECISION}
uniform float uPointScale;
uniform float uFocus;
uniform float uTime;
uniform float uPlanetIdle[${botCount}];
attribute vec3 aGalaxy;
attribute vec2 aGem;
varying vec3 vColor;
varying float vShape;
varying float vFocus;
${REGION_GLSL}
${MORPH_GLSL}
void main() {
  int bot = int(aGem.x + 0.5);
  vec4 mv = modelViewMatrix * vec4(layoutPosition(position, aGalaxy, planetCenter(bot, uSpin)), 1.0);
  gl_Position = projectionMatrix * mv;
  float since = uGrow - (uBotBirth[bot] + FLY);
  float lit = smoothstep(0.0, 0.012, since);
  float pop = uCalm > 0.5 ? 0.0 : exp(-max(since, 0.0) / 0.045);
  gl_PointSize = clamp(0.2 * uPointScale / -mv.z * mix(1.0, PLANET_SCALE[bot], uSystem) * (0.35 + 0.65 * lit) * (1.0 + 0.9 * pop), 6.0, 190.0) * step(0.0001, lit);
  vColor = REGION_COLOR[int(aGem.x + 0.5)];
  vShape = aGem.y;
  vFocus = (uFocus < 0.0 ? 1.0 : (abs(aGem.x - uFocus) < 0.5 ? 1.5 : 0.3)) * mix(1.0, mix(1.0, 0.4, uPlanetIdle[bot]), uSystem) * lit * (1.0 + 2.2 * pop);
}
`;

const GEM_FRAGMENT = `
${PRECISION}
uniform float uTime;
varying vec3 vColor;
varying float vShape;
varying float vFocus;

float polygon(vec2 p, float sides, float radius) {
  float angle = atan(p.x, p.y) + 3.14159265;
  float slice = 6.2831853 / sides;
  return cos(floor(0.5 + angle / slice) * slice - angle) * length(p) - radius * cos(3.14159265 / sides);
}

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  c.y = -c.y;
  float r = length(c);
  float pulse = 0.9 + 0.1 * sin(uTime * 1.6 + vShape * 2.0);
  float shape = floor(vShape + 0.5);
  float sdf;
  if (shape < 0.5) sdf = abs(c.x) * 0.72 + abs(c.y) - 0.3;
  else if (shape < 1.5) sdf = polygon(c * vec2(1.0, -1.0) + vec2(0.0, 0.06), 3.0, 0.3);
  else if (shape < 2.5) sdf = polygon(c, 6.0, 0.28);
  else if (shape < 3.5) sdf = r - 0.27;
  else if (shape < 4.5) sdf = max(abs(c.x), abs(c.y)) - 0.23;
  else sdf = polygon(c, 5.0, 0.28);
  float outline = smoothstep(0.035, 0.0, abs(sdf));
  float inside = smoothstep(0.02, -0.12, sdf);
  float facet = 0.5 + 0.5 * sin(atan(c.y, c.x) * 3.0 + uTime * 0.4);
  float halo = exp(-r * r * 7.0) * 0.55 + exp(-r * 2.5) * 0.12;
  float spark = exp(-r * r * 160.0);
  vec3 color = vColor * (outline * 2.2 + inside * (0.35 + 0.35 * facet) + halo) + mix(vColor, vec3(1.0), 0.8) * spark * 1.8;
  float fade = smoothstep(1.0, 0.75, r);
  gl_FragColor = vec4(color * pulse * vFocus * fade, 1.0);
}
`;

const FINAL_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BLOOM_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BLOOM_DOWN_FRAGMENT = `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uPrefilter;
varying vec2 vUv;

vec3 tap(vec2 uv) {
  vec3 c = texture2D(tSource, uv).rgb;
  if (uPrefilter > 0.5) {
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    c *= smoothstep(uThreshold, uThreshold + 0.01, lum);
  }
  return c;
}

void main() {
  vec2 o = uTexel;
  vec3 sum = tap(vUv + vec2(-o.x, -o.y)) + tap(vUv + vec2(o.x, -o.y)) + tap(vUv + vec2(-o.x, o.y)) + tap(vUv + vec2(o.x, o.y));
  gl_FragColor = vec4(sum * 0.25, 1.0);
}
`;

const BLOOM_UP_FRAGMENT = `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;

void main() {
  vec2 o = uTexel * 0.5;
  vec3 sum = texture2D(tSource, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSource, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSource, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSource, vUv + vec2(o.x, o.y)).rgb;
  gl_FragColor = vec4(sum * 0.25 * uWeight, 1.0);
}
`;

const FINAL_FRAGMENT = `
uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uTime;
uniform vec2 uResolution;
varying vec2 vUv;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 encodeSrgb(vec3 linear) {
  return mix(linear * 12.92, 1.055 * pow(linear, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, linear));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 centered = vUv - 0.5;
  float radial = dot(centered, centered);
  vec2 shift = centered * (0.0012 + 0.014 * radial);
  vec3 color;
  color.r = texture2D(tDiffuse, vUv + shift).r;
  color.g = texture2D(tDiffuse, vUv).g;
  color.b = texture2D(tDiffuse, vUv - shift).b;
  color += texture2D(tBloom, vUv).rgb * uBloom;
  color *= 1.15;
  color = aces(color);
  color = mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, 1.12);
  vec2 aspectCentered = centered * vec2(uResolution.x / uResolution.y, 1.0);
  color *= 1.0 - 0.62 * smoothstep(0.32, 1.05, length(aspectCentered) * 1.25);
  color = encodeSrgb(color);
  float grain = hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
  color += grain * 0.032 * (1.0 - 0.5 * dot(color, vec3(0.333)));
  gl_FragColor = vec4(color, 1.0);
}
`;

const TRAIL_VERTEX = `
${PRECISION}
uniform float uPointScale;
attribute vec4 aSystem;
attribute vec2 aTrail;
varying vec3 vColor;
varying float vAlpha;
${REGION_GLSL}
${MORPH_GLSL}
void main() {
  int bot = int(aTrail.y + 0.5);
  float lag = aTrail.x * 1.15;
  vec3 p = boundPosition(bot, aSystem.x, aSystem.y, aSystem.z, localOmega(true, aSystem.x), uSpin - lag);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float visible = smoothstep(0.35, 1.0, uSystem);
  gl_PointSize = visible > 0.01 ? clamp(uPointScale * 0.034 * (1.0 - aTrail.x * 0.75) / -mv.z, 1.5, 22.0) : 0.0;
  vColor = mix(REGION_COLOR[bot], vec3(1.0), 0.35);
  vAlpha = visible * (1.0 - aTrail.x) * 0.9;
}
`;

const TRAIL_FRAGMENT = `
${PRECISION}
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r2 * 3.0) * vAlpha, 1.0);
}
`;

const SUN_VERTEX = `
${PRECISION}
uniform float uPointScale;
uniform float uSystem;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSystem > 0.01 ? clamp(uPointScale * 1.7 / -mv.z, 60.0, 420.0) : 0.0;
}
`;

const SUN_FRAGMENT = `
${PRECISION}
uniform sampler3D uNoise;
uniform float uTime;
uniform float uSystem;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  float turbulence = texture(uNoise, vec3(c * 0.9 + 0.5, uTime * 0.03)).a * 0.6 + texture(uNoise, vec3(c * 2.2 + 0.2, uTime * 0.05 + 0.3)).a * 0.4;
  float surface = smoothstep(0.27, 0.23, r);
  vec3 ember = vec3(1.0, 0.5, 0.1);
  vec3 white = vec3(1.0, 0.95, 0.78);
  vec3 body = mix(ember, white, clamp(turbulence * 1.1 + (0.27 - r) * 2.0, 0.0, 1.0));
  float corona = exp(-max(r - 0.23, 0.0) * 6.0) * 0.95;
  float angle = atan(c.y, c.x);
  float rays = pow(abs(sin(angle * 7.0 + turbulence * 4.0 + uTime * 0.05)), 10.0) * exp(-r * 3.4) * 0.45;
  float streak = exp(-abs(c.y) * 42.0) * exp(-abs(c.x) * 2.0) * 0.6 + exp(-abs(c.x) * 42.0) * exp(-abs(c.y) * 3.0) * 0.28;
  vec3 color = body * surface * 1.3 + vec3(1.0, 0.58, 0.2) * (corona + rays) + vec3(1.0, 0.82, 0.55) * streak;
  float fade = smoothstep(1.0, 0.8, r);
  gl_FragColor = vec4(color * fade * uSystem * uSystem, 1.0);
}
`;

const ORBIT_VERTEX = `
${PRECISION}
uniform float uSystem;
attribute vec3 aColor;
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vColor = aColor;
  vAlpha = smoothstep(0.5, 1.0, uSystem) * 0.34;
}
`;

const ORBIT_FRAGMENT = `
${PRECISION}
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.4) * vAlpha, 1.0);
}
`;

  return {
    QUAD_VERTEX,
    NEBULA_FRAGMENT,
    BACKGROUND_FRAGMENT,
    BACKGROUND_VERTEX,
    PARTICLE_VERTEX,
    PARTICLE_FRAGMENT,
    STAR_VERTEX,
    STAR_FRAGMENT,
    ITEM_VERTEX,
    STREAK_VERTEX,
    STREAK_FRAGMENT,
    ITEM_FRAGMENT,
    FILAMENT_VERTEX,
    FILAMENT_FRAGMENT,
    GEM_VERTEX,
    GEM_FRAGMENT,
    FINAL_VERTEX,
    BLOOM_VERTEX,
    BLOOM_DOWN_FRAGMENT,
    BLOOM_UP_FRAGMENT,
    FINAL_FRAGMENT,
    TRAIL_VERTEX,
    TRAIL_FRAGMENT,
    SUN_VERTEX,
    SUN_FRAGMENT,
    ORBIT_VERTEX,
    ORBIT_FRAGMENT,
  };
}
