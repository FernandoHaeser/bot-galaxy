export const POINT_VERTEX = `
attribute vec3 aColor;
attribute vec3 aNormal;
attribute float aSize;
attribute float aBright;
attribute float aPulse;
attribute float aPhase;
attribute float aBot;
uniform float uTime;
uniform float uScale;
uniform float uFocus;
uniform float uSelected;
varying vec3 vColor;
varying float vLevel;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 nv = normalize(normalMatrix * aNormal);
  float facing = dot(nv, normalize(-mv.xyz));
  float front = smoothstep(-0.3, 0.32, facing);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float fog = mix(0.3, 1.0, smoothstep(4.1, 2.3, -mv.z));
  float level = aBright * (0.12 + 0.88 * front) * (1.0 + rim * 0.9) * fog;
  float size = aSize;
  if (aPulse > 0.5) {
    float beat = 0.5 + 0.5 * sin(uTime * 3.4 + aPhase);
    level *= 0.85 + 1.1 * beat;
    size *= 1.0 + 0.45 * beat;
  }
  if (uFocus > -0.5 && abs(aBot - uFocus) > 0.5) level *= 0.18;
  vColor = aColor;
  vLevel = level;
  gl_PointSize = size * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const NEURON_FRAGMENT = `
varying vec3 vColor;
varying float vLevel;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 5.0);
  gl_FragColor = vec4(vColor * vLevel * a, 1.0);
}
`;

export const ITEM_FRAGMENT = `
varying vec3 vColor;
varying float vLevel;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.34, 0.12, d);
  float halo = exp(-d * d * 6.0) * 0.55;
  vec3 hot = mix(vColor, vec3(1.0), core * 0.55);
  gl_FragColor = vec4(hot * vLevel * (core * 1.5 + halo), 1.0);
}
`;

export const LINE_VERTEX = `
attribute vec3 aColor;
attribute vec3 aNormal;
attribute float aT;
attribute float aPhase;
attribute float aActive;
attribute float aBright;
attribute float aBot;
uniform float uFocus;
varying vec3 vColor;
varying float vT;
varying float vPhase;
varying float vActive;
varying float vLevel;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 nv = normalize(normalMatrix * aNormal);
  float facing = dot(nv, normalize(-mv.xyz));
  float front = smoothstep(-0.35, 0.3, facing);
  float fog = mix(0.3, 1.0, smoothstep(4.1, 2.3, -mv.z));
  float level = aBright * (0.1 + 0.9 * front) * fog;
  if (uFocus > -0.5 && abs(aBot - uFocus) > 0.5) level *= 0.15;
  vColor = aColor;
  vT = aT;
  vPhase = aPhase;
  vActive = aActive;
  vLevel = level;
  gl_Position = projectionMatrix * mv;
}
`;

export const LINE_FRAGMENT = `
uniform float uTime;
varying vec3 vColor;
varying float vT;
varying float vPhase;
varying float vActive;
varying float vLevel;
void main() {
  float head = fract(uTime * 0.38 + vPhase) * 1.5 - 0.25;
  float d = vT - head;
  float pulse = exp(-d * d * 190.0) * vActive * 3.2;
  float base = (0.34 + 0.25 * vActive) * vLevel;
  vec3 color = vColor * (base + pulse * vLevel) + vec3(pulse * vLevel * 0.35);
  gl_FragColor = vec4(color, 1.0);
}
`;
