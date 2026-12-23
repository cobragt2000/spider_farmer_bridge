// Moving water and air in hoses, pipes and channels: one small shader. `on` 0…1 blends
// from the hose's own colour to running water with pulses along +u.
import type * as THREE from "three";
import type { Three } from "../kit";

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }";
const FRAG = `uniform float t; uniform float on; uniform float len; uniform float gap; uniform vec3 idle; uniform vec3 wet; uniform vec3 pulse; varying vec2 vUv;
void main(){
  float p = smoothstep(0.5, 1.0, fract(vUv.x * len / gap - t * 1.5));
  float shade = 0.72 + 0.28 * sin(vUv.y * 6.2832);
  gl_FragColor = vec4(mix(idle, wet + pulse * p, on) * shade, 1.0);
}`;

export interface FlowLook { idle: number; wet: number; pulse: number; gap: number }
const HOSE: FlowLook = { idle: 0x4d5c69, wet: 0x1a9edb, pulse: 0x595c24, gap: 14 };
/** Colours are used as they are (this shader writes screen colours). */
const vec = (T: Three, c: number): THREE.Vector3 => new T.Vector3(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);

export function flowMaterial(T: Three, look: Partial<FlowLook> = {}): THREE.ShaderMaterial {
  const q = { ...HOSE, ...look };
  return new T.ShaderMaterial({
    uniforms: { t: { value: 0 }, on: { value: 0 }, len: { value: 1 }, gap: { value: q.gap }, idle: { value: vec(T, q.idle) }, wet: { value: vec(T, q.wet) }, pulse: { value: vec(T, q.pulse) } },
    vertexShader: VERT, fragmentShader: FRAG,
  });
}
