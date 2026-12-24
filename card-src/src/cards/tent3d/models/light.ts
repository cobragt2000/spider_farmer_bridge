// Grow light with the footprint and bar count of the chosen model (the PPFD card's
// catalogue): bars or board with their diodes, driver, wiring and the ratchet hangers
// up to the roof; a light cone and a glow that follow the dimmer.
import type * as THREE from "three";
import { Local, srgb, type Kit, type Vec } from "../kit";
import type { P3 } from "../layout";
import { Eased, type BuildCtx, type Part } from "../part";
import { knob, wires } from "./shapes";

export interface LightPart extends Part {
  /** Dimmer now shown, 0…1 (the engine's real light follows it). */
  glow(): number;
}

/** A downward strip or board of diodes, `pitch` cm apart. */
function diodes(k: Kit, m: THREE.Material, w: number, l: number, pitch: number, at: Vec): void {
  const g = new k.T.PlaneGeometry(w, l), uv = g.attributes.uv as THREE.BufferAttribute, rows = Math.max(1, Math.round(w / pitch)), cols = Math.max(1, Math.round(l / pitch));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rows, uv.getY(i) * cols);
  k.add(m, g, k.matrix(at, [Math.PI / 2, 0, 0]));
}

/** Where the hanging bars under the roof are: their z (they run along x). One per 60 cm of depth, at least two. */
export function roofBars(d: number): number[] {
  const n = Math.max(2, Math.round(d / 60));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) / n - 0.5) * d);
}
/** The two hooks of a light at `z` that is `l` deep and `w` wide, as [x, z] from its middle: on the bar before and the one behind, else side by side on one bar. */
export function hooksOn(bars: readonly number[], z: number, w: number, l: number): { hooks: [number, number][]; beside: boolean } {
  const near = (t: number): number => bars.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), bars[0]) - z, a = near(z - l * 0.36), b = near(z + l * 0.36);
  return a === b ? { hooks: [[-w * 0.38, a], [w * 0.38, a]], beside: true } : { hooks: [[0, a], [0, b]], beside: false };
}
/** What a light hangs on: two ropes with ratchets from the bars at height `up`, each with steel wires to two of its corners (±x, ±z). */
export function hangers(k: Kit, x: number, z: number, base: number, up: number, on: ReturnType<typeof hooksOn>): void {
  if (up - base < 6) return;
  const join = base + Math.min(17, (up - base) * 0.45), top = up - 0.4, turn = on.beside ? 0 : Math.PI / 2;
  on.hooks.forEach(([X, Z], i) => {
    const s = i ? 1 : -1, p = (y: number, side = 0): Vec => (on.beside ? [X, y, Z + side] : [X + side, y, Z]);
    k.add("wire", wires(k.T, [-1, 1].map((q): Vec[] => [on.beside ? [s * x, base, q * z] : [q * x, base, s * z], [X, join, Z]]), 0.11, 5)).ring("wire", 0.75, 0.16, p(join + 0.6), [0, Math.PI / 2 - turn, 0], 16);
    if (top - join > 9) k.soft("white", on.beside ? [1.7, 3.6, 2.2] : [2.2, 3.6, 1.7], p(join + 3.2), [0, 0, 0], 0.6).cyl("grey", 0.62, 0.62, 1.9, p(join + 3.9), on.beside ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], 12);
    k.rod("cable", p(join + 1.2, 0.35), p(top, 0.35), 0.16, 0.16, 6);
    if (top - join > 14) { const end = p(join + 4.8 + (top - join) * 0.55, -0.35); k.rod("cable", p(join + 4.8, -0.35), end, 0.16, 0.16, 6).ball("cable", 0.42, end, 1, 8, 6); }
    k.ring("wire", 1.15, 0.17, [X, up, Z], [0, Math.PI / 2, 0], 18);
  });
}

/** The fixture itself, x along `span`; the bars take turns with the lit materials of `leds`. */
export function fixture(k: Kit, leds: THREE.Material[], L: { span: number; len: number; bars: number }): void {
  const { span, len } = L, T = k.T;
  // The driver lies across the middle, its ribs along it.
  const D = Math.min(26, span * 0.44), W = Math.min(9, len * 0.4), Y = L.bars > 0 ? 5.9 : 5;
  k.soft("black", [D, 3.6, W], [0, Y, 0], [0, 0, 0], 0.5);
  const ribs = Math.max(3, Math.round(W / 1.3));
  for (let i = 0; i < ribs; i++) k.box("black", [D * 0.94, 0.9, 0.42], [0, Y + 2.1, ((i + 0.5) / ribs - 0.5) * W * 0.92]);
  knob(k, "grey", Math.min(1, W * 0.16), 1, [D / 2 + 0.5, Y, W * 0.22]); k.box("+8fe388", [0.2, 0.45, 0.45], [D / 2 + 0.05, Y + 0.6, -W * 0.24]);
  k.cyl("rubber", 0.6, 0.6, 1.6, [-D / 2 - 0.7, Y, 0], [0, 0, Math.PI / 2], 10);
  for (const s of [-1, 1]) k.box("alu", [2.2, 0.35, W + 3], [s * D * 0.34, Y - 1.9, 0]);
  if (L.bars > 0) {
    const n = L.bars, bw = Math.min(4.2, (span / n) * 0.55), at = (i: number): number => (n === 1 ? 0 : -span / 2 + bw / 2 + ((span - bw) * i) / (n - 1));
    const run: P3[][] = [];
    for (let i = 0; i < n; i++) {
      const q = at(i);
      k.soft("bar", [bw, 1.5, len * 0.98], [q, 1.35, 0], [0, 0, 0], 0.35);
      for (const s of [-1, 0, 1]) k.box("bar", [bw * 0.12, 0.7, len * 0.94], [q + s * bw * 0.3, 2.4, 0]);
      for (const s of [-1, 1]) k.box("black", [bw * 0.98, 1.7, 0.7], [q, 1.35, s * len * 0.488]).cyl("wire", 0.42, 0.42, 0.3, [q, 4.18, s * len * 0.36], [0, 0, 0], 8);
      diodes(k, leds[i % leds.length], bw * 0.72, len * 0.93, 2, [q, 0.55, 0]);
      run.push([[Math.sign(q) * Math.min(Math.abs(q), D * 0.5), Y - 0.6, W * 0.42], [q * 0.98, 4.4, len * 0.17], [q, 3.6, len * 0.2], [q, 2.2, len * 0.21]]);
    }
    for (const s of [-1, 1]) k.soft("alu", [span + 1, 1.5, 2.8], [0, 3.35, s * len * 0.36], [0, 0, 0], 0.3);
    k.soft("alu", [Math.min(span, D * 0.68 + 6), 1.2, 2], [0, 3.6, 0], [0, 0, 0], 0.3).add("cable", wires(T, run, 0.2, 5));
    for (const s of [-1, 1]) k.box("alu", [2.2, 1.1, len * 0.72], [s * D * 0.34, 3.5, 0]);
  } else {
    k.soft("black", [span, 1.7, len], [0, 1.5, 0], [0, 0, 0], 0.4).box("bar", [span * 0.965, 0.3, len * 0.95], [0, 0.72, 0]);
    diodes(k, leds[0], span * 0.93, len * 0.88, 2.4, [0, 0.5, 0]);
    const fins = Math.min(22, Math.max(6, Math.round(span / 3.6)));
    for (let i = 0; i < fins; i++) k.box("steel", [0.4, 1.9, len * 0.84], [((i + 0.5) / fins - 0.5) * span * 0.92, 3.1, 0]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl("wire", 0.5, 0.5, 0.8, [x * span * 0.47, 2.6, z * len * 0.45], [0, 0, 0], 10);
  }
}

/** Steps round the beam. */
const SIDES = 48;
export function buildLight(c: BuildCtx): LightPart {
  const { T, M, tent } = c, L = c.item.light!;
  const led = M.lamp();
  // Bars run along the shorter side, spread over the longer one; long two-foot-deep models have them along the long side.
  const alongX = L.w >= L.l, long = Math.max(L.w, L.l), short = Math.min(L.w, L.l), narrow = L.bars > 0 && long / short > 2.2;
  const span = narrow ? short : long, len = narrow ? long : short, turned = new T.Matrix4().makeRotationY(alongX !== narrow ? 0 : Math.PI / 2);
  const group = new T.Group(), k = c.kit();
  fixture(new Local(k, turned), [led], { span, len, bars: L.bars }); k.build(group);
  const ropes = new T.Group(); group.add(ropes);
  // The beam fades towards the floor and where its side is seen edge-on, so it has no outline.
  const strength = { value: 0 }, haze = new T.ShaderMaterial({
    uniforms: { tint: { value: srgb(T, 0xffe2b0) }, strength }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: "varying vec3 vN; varying vec3 vP; varying float vUp; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vP = -p.xyz; vUp = uv.y; gl_Position = projectionMatrix * p; }",
    fragmentShader: "uniform vec3 tint; uniform float strength; varying vec3 vN; varying vec3 vP; varying float vUp; void main() { float f = abs(dot(normalize(vN), normalize(vP))); gl_FragColor = vec4(tint, strength * pow(f, 1.8) * vUp * vUp); }",
  });
  const cone = new T.Mesh(new T.BufferGeometry(), haze);
  cone.userData.nopick = true; cone.renderOrder = 5;
  group.add(cone);
  const dim = new Eased(0, 4);
  const paint = (): void => { led.emissiveIntensity = dim.v * 1.6; strength.value = dim.v * 0.2; cone.visible = dim.v > 0.01; };
  paint();
  let was = "";
  return {
    group, top: 12,
    set([d]) { dim.to = d && d.on ? Math.max(0.12, d.level) : 0; },
    tick(f) { if (dim.moving) { dim.step(f.dt); paint(); } },
    busy: () => dim.moving,
    glow: () => dim.v,
    moved(p) {
      const up = tent.h - 3 - p.y, on = hooksOn(roofBars(tent.d), p.z, L.w, L.l), key = `${up.toFixed(1)}|${on.hooks.join()}`;
      if (key !== was) {
        was = key;
        ropes.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); ropes.clear();
        const r = c.kit(), [x, z] = [L.w, L.l].map((v) => v * (v === len ? 0.36 : 0.44)); hangers(r, x, z, 4, up, on); r.build(ropes);
      }
      // The cone widens towards the floor but stays inside the tent.
      const drop = Math.max(6, p.y - 3), grow = 1 + Math.min(0.9, (drop / Math.max(30, long)) * 0.45);
      const hx = Math.min(tent.w / 2 - Math.abs(p.x) * 0.6, (L.w / 2) * grow), hz = Math.min(tent.d / 2 - Math.abs(p.z) * 0.6, (L.l / 2) * grow);
      // A rectangle with round corners at the fixture, a wider one below.
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], round = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.45;
      for (let i = 0; i <= SIDES; i++) {
        const a = (i / SIDES) * Math.PI * 2, x = round(Math.cos(a)), z = round(Math.sin(a));
        pos.push(x * L.w * 0.47, 0, z * L.l * 0.47, x * Math.max(5, hx), -drop, z * Math.max(5, hz)); uv.push(i / SIDES, 1, i / SIDES, 0);
        if (i < SIDES) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      }
      cone.geometry.dispose();
      const g = (cone.geometry = new T.BufferGeometry()) as THREE.BufferGeometry;
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    },
    dispose() { (haze as THREE.Material).dispose(); },
  };
}
