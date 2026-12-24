// Kitchen garden, herbs and house plants. Each kind is a few hand-shaped parts (leaf,
// flower, fruit), made once and placed many times; the kit merges them per material.
// Lengths in cm, zero at the soil.
import type * as THREE from "three";
import type { Kit, Three, Vec } from "../kit";
import { aim, GOLDEN, limb, rise, outward, shade, type Detail, type Room } from "./foliage";

type Rnd = () => number;
const TAU = Math.PI * 2, HALF = Math.PI / 2;
/** Height and reach, how ripe, how finely modelled, and the space there is. */
export interface Grow { k: Kit; H: number; R: number; ripe: number; detail: Detail; rnd: Rnd; room: Room; /** Radius of the pot. */ pot: number }
type Outline = (t: number, i: number) => number;

/** Half the width of a leaf that is widest at `peak` (0…1), pointed at both ends. */
const oval = (w: number, peak: number, full = 1): Outline => { const p = Math.log(0.5) / Math.log(peak); return (t) => (w / 2) * Math.max(0, Math.sin(Math.PI * t ** p)) ** full; };
/** Half the width of a leaf with a round end: narrow at its foot (`foot`: share of the width), widest at `peak`. */
const rounded = (w: number, peak: number, foot = 0.3): Outline => (t) => (w / 2) * (t < peak ? foot + (1 - foot) * Math.sin((HALF * t) / peak) : Math.sqrt(Math.max(0, 1 - ((t - peak) / (1 - peak)) ** 2.8)));
/** The same with teeth: every other step stands out. */
const toothed = (o: Outline, saw: number): Outline => (t, i) => o(t, i) * (t > 0 && t < 1 ? 1 + (i % 2 ? saw : -saw) : 1);

interface Bend { n?: number; m?: number; droop?: number; cup?: number; wave?: number; waves?: number; tint?: number; phase?: number; /** Its veins run forward to the edge by this much of the width. */ sweep?: number; /** Steps closer together towards a round end. */ round?: boolean }
/**
 * A leaf or petal along +y, 1 long: it hangs by `droop`, its sides rise by `cup`, its edge ripples by `wave`; `tint`: which of the four leaves of its picture.
 * For a distance it is made in fewer steps with its teeth evened out, unless its edge is what one knows it by (ruffled, or cut in deep).
 */
function sheet(k: Kit, half: Outline, { n = 6, m = 1, droop = 0.3, cup = 0.3, wave = 0, waves = 3, tint = 0, phase = 0, sweep = 0, round = false }: Bend = {}): THREE.BufferGeometry {
  let rows = Array.from({ length: n + 1 }, (_, i): [t: number, half: number] => { const t = round ? 1 - (1 - i / n) ** 1.5 : i / n; return [t, half(t, i)]; });
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], most = rows.reduce((a, r) => Math.max(a, r[1]), 1e-6);
  if (k.far && n > 3 && wave < 0.05 && !sweep) {
    const all = rows, few = Math.max(3, Math.round(n * 0.45)); m = 1;
    rows = Array.from({ length: few + 1 }, (_, q) => { const i = Math.round((q * n) / few), [t, w] = all[i]; return [t, q && q < few ? (all[i - 1][1] + 2 * w + all[i + 1][1]) / 4 : w]; });
  }
  const row = 2 * m + 1;
  rows.forEach(([t, w], i) => {
    const y = t - droop * droop * 0.5 * t ** 3, z = -droop * t * t, next = rows[i + 1];
    for (let j = -m; j <= m; j++) {
      const s = j / m, q = Math.abs(s);
      pos.push(s * w, y + sweep * q * w * (1 - t ** 3), z + cup * w * q ** 1.5 + wave * q ** (m > 2 ? 3 : 2) * Math.sin(t * waves * TAU + (s > 0 ? 0 : 2.1) + phase));
      uv.push((tint + 0.04 + (0.5 + (0.5 * s * w) / most) * 0.92) / 4, t); // the veins run straight to the edge
    }
    // At a pointed end one of the two faces is nothing.
    if (next) for (let j = 0; j < 2 * m; j++) { const a = i * row + j; if (w > 1e-6) idx.push(a, a + 1, a + row); if (next[1] > 1e-6) idx.push(a + 1, a + row + 1, a + row); }
  });
  return shaped(k.T, pos, uv, idx);
}
/** A round leaf held at its middle: `far(a)` is how far it reaches at angle `a` from +y. */
function palm(T: Three, far: (a: number) => number, spokes: number, rings: number, droop: number, tint: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0], uv: number[] = [(tint + 0.5) / 4, 0.5], idx: number[] = [], gap = 0.24;
  for (let j = 1; j <= rings; j++) for (let i = 0; i <= spokes; i++) {
    const a = -Math.PI + gap + (i / spokes) * (TAU - 2 * gap), q = j / rings, r = far(a) * q, x = Math.sin(a) * r, y = Math.cos(a) * r;
    pos.push(x, y, 0.09 * q * Math.sin(Math.PI * q) - droop * q * q * r + 0.035 * q * Math.cos(a * 5));
    uv.push((tint + 0.04 + (0.5 + x * 0.49) * 0.92) / 4, 0.5 + y * 0.49);
  }
  const at = (j: number, i: number): number => (j ? 1 + (j - 1) * (spokes + 1) + i : 0);
  for (let j = 0; j < rings; j++) for (let i = 0; i < spokes; i++) { if (j) idx.push(at(j, i), at(j + 1, i), at(j, i + 1)); idx.push(at(j, i + 1), at(j + 1, i), at(j + 1, i + 1)); }
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  return shaped(T, pos, uv, idx);
}
function shaped(T: Three, pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Something round about +y from its outline [y, radius]; with `lobes` its girth swells and shrinks round it by `by`. */
function turned(k: Kit, line: readonly (readonly [number, number])[], seg: number, lobes = 0, by = 0): THREE.BufferGeometry {
  if (k.far) seg = Math.min(seg, Math.max(7, by > 0.05 ? 2 * lobes + 2 : 0, Math.round(seg / 2)));
  const T = k.T, g = new T.LatheGeometry(line.map(([y, r]) => new T.Vector2(r, y)), seg), p = g.attributes.position;
  if (lobes) { for (let i = 0; i < p.count; i++) { const f = 1 + by * Math.cos(lobes * Math.atan2(p.getZ(i), p.getX(i))); p.setXYZ(i, p.getX(i) * f, p.getY(i), p.getZ(i) * f); } g.computeVertexNormals(); }
  return g;
}
const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const polar = (a: number, r: number, y: number): Vec => [Math.cos(a) * r, y, Math.sin(a) * r];

/** A few shapes of one leaf, in the tints of its picture, and the placing of them. */
class Leafage {
  private readonly shapes: THREE.BufferGeometry[];
  constructor(private readonly g: Grow, private readonly mat: string, make: (tint: number) => THREE.BufferGeometry, n = [3, 5, 7][g.detail]) {
    this.shapes = Array.from({ length: n + 1 }, (_, i) => make(i < n ? i % 3 : 3));
  }
  /** One leaf of length `len` that leaves `p` at angle `a`, raised by `up`; `lit` 0…1 is the light it gets, `age` 0…1 turns it yellow. */
  put(p: Vec, a: number, up: number, len: number, lit = 1, roll = 0, age = 0): void {
    const { k, rnd, room } = this.g, n = this.shapes.length - 1; a = aim(room, p, a, len * Math.cos(up));
    k.add(this.mat, this.shapes[rnd() < age ? n : Math.floor(rnd() * n)], outward(k.T, p, a, rise(room, p, a, up, len), roll + (rnd() - 0.5) * 0.36, len * (0.92 + rnd() * 0.16)), shade(rnd, lit));
  }
}
/** A flower of `n` petals that looks along (a, up): petals `open` 0 (a bell) … 1 (flat). */
function blossom(g: Grow, petal: THREE.BufferGeometry, mat: string, n: number, at: Vec, a: number, up: number, size: number, open: number, turn = 0): THREE.Matrix4 {
  const { k } = g, m = outward(k.T, at, a, up, 0, size);
  for (let i = 0; i < n; i++) k.add(mat, petal, m.clone().multiply(k.matrix([0, 0, 0], [0, (i / n) * TAU + turn, 0])).multiply(k.matrix([0, 0, 0], [-HALF * open, 0, 0])));
  return m;
}
/** Something that hangs from `p` by a stalk `s` long; returns where it hangs. */
function hung(g: Grow, p: Vec, a: number, s: number, m = "stem", r = 0.16): Vec {
  const end: Vec = [p[0] + Math.cos(a) * s * 0.55, p[1] - s * 0.55, p[2] + Math.sin(a) * s * 0.55];
  limb(g.k, [p, [p[0] + Math.cos(a) * s * 0.42, p[1] + s * 0.08, p[2] + Math.sin(a) * s * 0.42], end], r, r * 0.8, g.detail ? 4 : 2, 4);
  return end;
}
/** The green star that holds a fruit. */
function calyx(g: Grow, at: Vec, size: number, n = 5): void {
  if (!g.detail) return;
  const p = sheet(g.k, oval(0.34, 0.35), { n: 2, droop: 0.5, cup: 0.2, tint: 0 });
  blossom(g, p, "leaf-tomato", n, at, 0, HALF, size, 0.9, at[0]);
}

// ── fruit bushes ──────────────────────────────────────────────────────────────
interface Bushy { leaf: string; shape: Outline; size: number; cup: number; petal: string; heart: string; flower: number; many: number; fruit(at: Vec, a: number, done: number, i: number): void }
/** Pepper, chilli and aubergine: a stem that forks again and again, a fruit or flower at most forks. */
function forked(g: Grow, o: Bushy): void {
  const { k, H, detail, rnd, ripe } = g, T = k.T, levels = [2, 3, 4][detail], fork = H * 0.24, size = Math.min(o.size, H * 0.24), thick = Math.min(1, 0.32 + H * 0.007), q = 0.8;
  const leaves = new Leafage(g, o.leaf, (tint) => sheet(k, o.shape, { n: [3, 5, 7][detail], m: detail > 1 ? 2 : 1, droop: 0.25 + rnd() * 0.45, cup: o.cup, wave: 0.02, tint }));
  let sum = 0; for (let i = 0; i < levels; i++) sum += q ** i;
  const step = (H - fork - size * 0.35) / (sum * 0.86), wide = Math.min(0.5, (g.R * 0.86) / (step * sum * 0.8)), spots: { p: Vec; a: number }[] = [];
  const lit = (p: Vec): number => 0.12 + 0.45 * Math.min(1, Math.hypot(p[0], p[2]) / g.R) + 0.5 * (p[1] / H) ** 1.3;
  limb(k, [[0, -2, 0], [0.4, fork * 0.5, -0.3], [0, fork, 0]], thick, thick * 0.8, 4, [5, 6, 8][detail]);
  for (let i = 0; i < 3 + detail; i++) leaves.put([0, fork * (0.4 + i * 0.15), 0], i * GOLDEN + 0.5, 0.05 - rnd() * 0.3, size * 0.9, 0.2, 0, Math.max(0, ripe - 0.7) * 1.2);
  const grow = (p: Vec, a: number, i: number): void => {
    const l = step * q ** i * (0.86 + rnd() * 0.28), x = p[0] + Math.cos(a) * l * wide, z = p[2] + Math.sin(a) * l * wide, dome = H * (0.24 * Math.min(1, Math.hypot(x, z) / g.R) ** 1.5 + 0.05 * rnd());
    const end: Vec = [x, Math.max(p[1] + l * 0.3, Math.min(H - size * 0.25 - dome, p[1] + l * 0.86)), z], half = mix(p, end, 0.5), mid: Vec = [half[0], half[1] - l * 0.05, half[2]];
    limb(k, [p, mid, end], thick * 0.72 ** (i + 1), thick * 0.72 ** (i + 1.6), [2, 3, 4][detail], [4, 5, 6][detail]);
    // Leaves on their stalks all along the shoot, more of them the lighter it is.
    for (let j = 0; j < 1 + detail; j++) {
      const f = (j + 0.7) / (1 + detail), at = mix(p, end, f), b = a + j * GOLDEN + i + rnd() * 0.6, up = 0.25 - rnd() * 0.5, l = size * (1.04 - i * 0.07), s = l * 0.24, q: Vec = [at[0] + Math.cos(b) * s, at[1] + s * 0.4, at[2] + Math.sin(b) * s];
      k.rod("stem", at, q, 0.12, 0.09, 3); leaves.put(q, b, up, l, lit(at));
    }
    spots.push({ p: end, a: a + 2 + rnd() * 2 });
    if (i + 1 < levels) { const w = 1.05 + rnd() * 0.5; grow(end, a + w, i + 1); grow(end, a - w + rnd() * 0.4, i + 1); return; }
    for (let j = 0; j < 3 + detail; j++) leaves.put(end, a + j * GOLDEN, 0.25 + j * 0.24, size * (0.86 - j * 0.12), lit(end) + 0.1);
  };
  const turn = rnd() * TAU; for (const s of [0, Math.PI]) grow([0, fork, 0], turn + s, 0);
  // Fruit sets from the lowest fork up; flowers above it.
  const petal = sheet(k, oval(0.62, 0.45), { n: 3, droop: 0.25, cup: 0.25 }), n = Math.min(spots.length, o.many);
  spots.sort((a, b) => a.p[1] - b.p[1]);
  for (let i = 0; i < n; i++) {
    const { p, a } = spots[Math.floor((i * spots.length) / n)], t = i / n, done = ripe * 1.5 - t * 0.75;
    if (done > 0.12) { o.fruit(p, a, done, i); continue; }
    const m = blossom(g, petal, o.petal, 5, hung(g, p, a, 2.2), a, -0.6, o.flower, 0.86); k.add(o.heart, new T.SphereGeometry(0.2, 6, 5), m.clone().multiply(k.matrix([0, 0.16, 0], [0, 0, 0], [1, 1.6, 1])));
  }
}
function pepper(g: Grow): void {
  const { k, rnd, detail } = g, T = k.T, seg = [10, 16, 24][detail], s = Math.min(1, g.H / 55);
  const body = turned(k, [[-8, 0], [-8.3, 0.9], [-7.9, 2.1], [-6.4, 2.9], [-3.6, 3.5], [-1.4, 3.6], [-0.4, 3], [-0.1, 1.9], [-0.7, 0.7], [-0.7, 0]], seg, 4, 0.085);
  forked(g, {
    leaf: "leaf-pepper", shape: oval(0.52, 0.4), size: 13, cup: 0.22, petal: "=f4f5ee", heart: "=e8dc9a", flower: 1.5, many: [4, 7, 9][detail],
    fruit(p, a, done, i) {
      const at = hung(g, p, a, 3, "stem", 0.3), f = s * (0.55 + 0.45 * Math.min(1, done * 1.6)), c = done > 0.75 ? ["^c8201a", "^e0a418", "^c8201a"][i % 3] : done > 0.55 ? "^8a5a1c" : "^2f7a24";
      k.add(c, body, k.matrix(at, [(rnd() - 0.5) * 0.3, rnd() * 3, (rnd() - 0.5) * 0.3], f)); k.add("stem", new T.CylinderGeometry(0.34, 0.85, 0.8, 7), k.matrix([at[0], at[1] - 0.1 * f, at[2]], [0, 0, 0], f));
    },
  });
}
function chilli(g: Grow): void {
  const { k, rnd, detail } = g, T = k.T, fine = k.far ? 0 : detail, pods = Array.from({ length: 3 }, (_, i) => {
    const l = 6.2 + i * 0.9, b = new T.TubeGeometry(new T.CatmullRomCurve3([[0, 0, 0], [0.1, -l * 0.4, 0.2 + i * 0.2], [0.5 - i * 0.4, -l * 0.8, 0.7], [0.9 - i * 0.7, -l, 1.4]].map((p) => new T.Vector3(...p))), [4, 7, 10][fine], 1, [5, 7, 9][fine], false), p = b.attributes.position as THREE.BufferAttribute, n = b.attributes.normal, ring = [5, 7, 9][fine] + 1, rows = p.count / ring;
    for (let q = 0; q < p.count; q++) { const t = Math.floor(q / ring) / (rows - 1), r = 0.72 * Math.min(1, 0.55 + t * 4) * (1 - t ** 2.4) - 1; p.setXYZ(q, p.getX(q) + n.getX(q) * r, p.getY(q) + n.getY(q) * r, p.getZ(q) + n.getZ(q) * r); }
    return b;
  });
  forked(g, {
    leaf: "leaf-pepper", shape: oval(0.44, 0.38), size: 9.5, cup: 0.24, petal: "=f4f5ee", heart: "=c9d49a", flower: 1.2, many: [8, 14, 26][detail],
    fruit(p, a, done, i) {
      const at = hung(g, p, a, 2.2, "stem", 0.16), c = done > 0.62 ? "^d11f14" : done > 0.42 ? "^e07a1c" : "^3f8a2a";
      k.add(c, pods[i % 3], k.matrix(at, [0, rnd() * TAU, 0], 0.7 + 0.3 * Math.min(1, done))); k.add("stem", new T.CylinderGeometry(0.2, 0.62, 0.7, 6), k.matrix([at[0], at[1] + 0.1, at[2]]));
    },
  });
}
function aubergine(g: Grow): void {
  const { k, rnd, detail } = g, s = Math.min(1, g.H / 60);
  const body = turned(k, [[-17, 0], [-16.8, 1.3], [-15.6, 2.8], [-12.6, 3.9], [-9, 3.9], [-5, 3], [-2, 2.2], [-0.4, 1.9], [0, 0]], [10, 16, 24][detail]), cap = turned(k, [[-3, 2.75], [-1.6, 2.4], [0, 2.1], [0.5, 0.9], [1.6, 0.6], [1.8, 0]], [10, 15, 20][detail], 5, 0.12);
  forked(g, {
    leaf: "leaf-egg", shape: (t) => oval(0.7, 0.42)(t, 0) * (1 + 0.1 * Math.sin(t * 19)), size: 17, cup: 0.2, petal: "=9a7ac8", heart: "=f0c93a", flower: 2.3, many: [3, 4, 6][detail],
    fruit(p, a, done) { const at = hung(g, p, a, 3.4, "stem", 0.36), m = k.matrix(at, [(rnd() - 0.5) * 0.2, rnd() * 3, (rnd() - 0.5) * 0.2], s * (0.45 + 0.55 * Math.min(1, done * 1.3))); k.add(done > 0.35 ? "^2b1433" : "^6b3f7c", body, m).add("^5b7f3a", cap, m); },
  });
}

// ── herbs ─────────────────────────────────────────────────────────────────────
/** Basil and mint: many stems from the foot, leaves in pairs, each pair across the one below. */
function herb(g: Grow, o: { leaf: string; shape: Outline; size: number; cup: number; wave: number; steps: number }): void {
  const { k, H, R, detail, rnd } = g, size = Math.min(o.size, H * 0.2), stems = [6, 11, 19][detail], reach = Math.min(R, H * 0.62);
  const leaves = new Leafage(g, o.leaf, (tint) => sheet(k, o.shape, { n: [3, 5, o.steps][detail], m: detail > 1 ? 2 : 1, droop: 0.22 + rnd() * 0.4, cup: o.cup, wave: o.wave, waves: 4, tint, phase: rnd() * 6 }));
  for (let s = 0; s < stems; s++) {
    const a = s * GOLDEN, f = Math.sqrt((s + 0.4) / stems), out = reach * 0.8 * f, h = H * (1 - 0.34 * f * f) * (0.88 + rnd() * 0.14) - size * 0.4, foot = polar(a, 0.6 + out * 0.2, -0.5), top = polar(a + 0.2, out, h), mid = polar(a, out * 0.62, h * 0.52);
    limb(k, [foot, mid, top], 0.24, 0.13, [2, 4, 6][detail], 5);
    const nodes = Math.max(3, Math.min([4, 6, 9][detail], Math.round(h / (size * 0.6)))), start = rnd();
    for (let n = 0; n < nodes; n++) {
      const t = (n + 0.3 + start) / (nodes + 0.3), p: Vec = t < 0.5 ? mix(foot, mid, t * 2) : mix(mid, top, t * 2 - 1); if (t < 0.2) continue;
      for (const q of [0, Math.PI]) leaves.put(p, n * HALF + q + s + rnd() * 0.5, 0.05 + 0.5 * t + (rnd() - 0.5) * 0.55, size * (1.14 - 0.42 * t), 0.1 + 0.5 * f * t + 0.5 * t * t);
    }
    for (let q = 0; q < 2 + detail; q++) leaves.put(top, nodes * HALF + s + q * HALF * (q > 1 ? 1 : 2), 0.7 + q * 0.16, size * (0.56 - q * 0.07), 1.05);
  }
}

// ── salad ─────────────────────────────────────────────────────────────────────
/** Lettuce and kale: ruffled leaves round a heart, the outer ones low and wide. */
function rosette(g: Grow, o: { leaf: string; n: number; wide: number; wave: number; steps: number; tall: number; trunk: number }): void {
  const { k, H, R, detail, rnd } = g, h = Math.min(H, o.tall), trunk = h * o.trunk, reach = Math.min(R * 1.02, h * 0.95), n = Math.round(o.n * [0.5, 0.75, 1][detail]);
  const leaves = new Leafage(g, o.leaf, (tint) => sheet(k, rounded(o.wide * 2, 0.6, 0.26), { n: [5, 10, o.steps][detail], m: [1, 2, 4][detail], droop: 0.26 + rnd() * 0.26, cup: 0.42, wave: o.wave * [0.35, 0.8, 1.15][detail], waves: (o.steps / 5.2) * [0.35, 0.5, 1][detail], tint, phase: rnd() * 6, round: true }));
  if (trunk) limb(k, [[0, -2, 0], [0.3, trunk * 0.5, 0], [0, trunk + h * 0.1, 0]], 1.1, 0.8, 4, 8);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = i * GOLDEN + rnd() * 0.3, up = (trunk ? 0.1 : 0.14) + 1.28 * t ** 0.8, len = Math.min(reach, (h - trunk) * 1.05) * (1.04 - 0.46 * t), y = trunk ? trunk * (0.35 + 0.72 * t) + 1 : 0.3 + t * 1.6;
    leaves.put(polar(a, trunk ? 0.7 : 0.9 * (1 - t), y), a, up, len, 0.35 + 0.6 * t, 0, trunk && t < 0.12 ? 0.3 : 0);
  }
}

// ── tomato and cucumber, tied to a cane or a string ───────────────────────────
function tomato(g: Grow): void {
  const { k, H, R, detail, rnd, ripe } = g, reach = Math.min(R * 1.06, Math.max(9, H * 0.38)), nodes = Math.max(4, Math.min([6, 9, 13][detail], Math.round(H / 7.5))), thick = Math.min(0.9, 0.35 + H * 0.005);
  k.rod("wood", [1.5, -4, 0.3], [1.5, H + 5, 0.3], 0.5, 0.46, 7);
  const stem = (y: number): Vec => [Math.sin(y * 0.16) * 0.7, y, Math.cos(y * 0.13) * 0.6], at = Array.from({ length: 7 }, (_, i) => stem(-2 + ((H + 1) * i) / 6));
  limb(k, at, thick, 0.3, [6, 10, 16][detail], [5, 6, 8][detail]);
  // Each leaflet is deeply toothed; a leaf is three or four pairs of them and one at the end.
  const leaves = new Leafage(g, "leaf-tomato", (tint) => sheet(k, toothed(oval(0.56, 0.36), detail > 1 ? 0.24 : 0), { n: [2, 4, 8][detail], droop: 0.25 + rnd() * 0.35, cup: 0.3, wave: 0.03, tint }));
  const leaf = (p: Vec, a: number, len: number, lit: number, age: number): void => {
    a = aim(g.room, p, a, len);
    const axis = (t: number): Vec => polar2(p, a, len * 0.8 * t * (1 - 0.1 * t), len * (0.3 * t - 0.52 * t * t)), pairs = detail + 2;
    limb(k, [axis(0), axis(0.33), axis(0.66), axis(1)], 0.2, 0.1, [2, 3, 5][detail], 4);
    for (let i = 0; i < pairs; i++) { const t = 0.28 + (i / pairs) * 0.66, l = len * (0.36 - 0.06 * Math.abs(i - 1)); for (const s of [-1, 1]) leaves.put(axis(t), a + s * (1.15 - 0.2 * t), 0.05 - 0.35 * t, l, lit, s * 0.25, age); }
    leaves.put(axis(0.98), a, -0.35, len * 0.36, lit, 0, age);
  };
  for (let i = 0; i < nodes; i++) {
    const t = (i + 0.6) / nodes, y = H * t, a = i * GOLDEN + rnd() * 0.4, lit = 0.25 + 0.7 * t;
    leaf(stem(y), a, reach * (1.24 - 0.5 * t) * (0.9 + rnd() * 0.2), lit, Math.max(0, ripe - 0.5) * (0.7 - t)); if (detail) leaf(stem(y + H / nodes / 2), a + 2.3, reach * (1.08 - 0.45 * t), lit, 0);
  }
  for (let q = 0; q < 3; q++) leaf(stem(H - 1), q * 2.1, reach * 0.4, 1, 0);
  // Trusses ripen from the lowest up and from the stem outwards.
  const fruit = turned(k, [[-1.62, 0], [-1.6, 0.5], [-1.3, 1.25], [-0.6, 1.86], [0.2, 1.9], [0.85, 1.5], [1.2, 0.85], [1.12, 0.3], [1.02, 0]], [9, 14, 20][detail], 5, 0.025), petal = sheet(k, oval(0.34, 0.4), { n: 2, droop: 0.4 }), trusses = [2, 3, 5][detail];
  for (let i = 0; i < trusses; i++) {
    const t = (i + 0.7) / (trusses + 0.3), p = stem(H * t * 0.92), a = i * 2.2 + 1.1, l = Math.min(13, 5 + H * 0.09), arc = (u: number): Vec => polar2(p, a, l * 0.55 * Math.sin(u * 1.7), -l * u * u * 0.95), n = [4, 6, 8][detail];
    limb(k, [p, arc(0.33), arc(0.66), arc(1)], 0.24, 0.12, 5, 5);
    for (let q = 0; q < n; q++) {
      const s = q % 2 ? 1 : -1, u = 0.3 + (0.7 * q) / n, c = arc(u), done = ripe * 1.55 - t * 0.8 - q * 0.05, b = a + s * 1.35, end: Vec = [c[0] + Math.cos(b) * 1.7, c[1] - 0.5, c[2] + Math.sin(b) * 1.7]; k.rod("stemTomato", c, end, 0.1, 0.1, 4);
      if (done < 0.1) { blossom(g, petal, "blossom", 5, end, b, -0.7, 1.3, 0.8); continue; }
      const f = (0.62 + 0.48 * Math.min(1, done * 1.5)) * (1 - q * 0.03); k.add(done > 0.62 ? "^cf2a17" : done > 0.48 ? "^e08a2a" : "^7fa63c", fruit, k.matrix([end[0], end[1] - 1.2 * f, end[2]], [(rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5], f)); calyx(g, [end[0], end[1] + 0.02, end[2]], 1.5 * f);
    }
  }
}
const polar2 = (p: Vec, a: number, r: number, y: number): Vec => [p[0] + Math.cos(a) * r, p[1] + y, p[2] + Math.sin(a) * r];

function cucumber(g: Grow): void {
  const { k, H, R, detail, rnd, ripe } = g, T = k.T, size = Math.min(17, R * 0.62, H * 0.24), nodes = Math.max(5, Math.min([7, 12, 19][detail], Math.round(H / 5.6)));
  k.rod("wool", [0, -1, 0], [0, H + 6, 0], 0.12, 0.12, 4);
  const stem = (y: number): Vec => [Math.sin(y * 0.22) * 1.1, y, Math.cos(y * 0.22) * 1.1]; limb(k, Array.from({ length: 14 }, (_, i) => stem((H * i) / 13)), 0.45, 0.26, [10, 20, 32][detail], [4, 5, 6][detail]);
  // Five pointed lobes.
  const far = (a: number): number => { let v = 0; for (const [q, l] of [[0, 1], [0.92, 0.9], [-0.92, 0.9], [1.95, 0.72], [-1.95, 0.72]]) v = Math.max(v, l * Math.exp(-(((a - q) / 0.52) ** 2))); return 0.5 + 0.48 * v; };
  const leaves = new Leafage(g, "leaf-cucumber", (tint) => palm(T, (a) => far(a) * (detail > 1 ? 1 + 0.035 * Math.sin(a * 23) : 1), [10, 20, 40][detail], [1, 2, 3][detail], 0.18 + rnd() * 0.22, tint), 4);
  const petal = sheet(k, oval(0.62, 0.5), { n: 3, droop: 0.2, cup: 0.3 }), fruit = turned(k, [[-15, 0], [-14.8, 0.8], [-13.8, 1.6], [-10, 1.95], [-5, 1.9], [-1.4, 1.5], [-0.2, 0.7], [0, 0]], [8, 12, 18][detail], 6, 0.03), curl = new T.TubeGeometry(new T.CatmullRomCurve3(Array.from({ length: 22 }, (_, i) => new T.Vector3(i * 0.28, 0.6 * Math.sin(i * 0.95) * (i > 6 ? 1 : 0), 0.6 * Math.cos(i * 0.95) * (i > 6 ? 1 : 0)))), 44, 0.07, 3);
  for (let i = 0; i < nodes; i++) {
    const t = (i + 0.7) / nodes, p = stem(H * t), a = aim(g.room, p, i * GOLDEN, size * 1.5), l = size * (0.85 - 0.45 * t), end = polar2(p, a, l * 0.86, l * 0.42);
    limb(k, [p, polar2(p, a, l * 0.5, l * 0.36), end], 0.22, 0.16, [2, 3, 5][detail], 4); leaves.put(end, a, -0.32 - rnd() * 0.35, size * (1 - 0.46 * t) * 0.82, 0.3 + 0.7 * t, 0, Math.max(0, ripe - 0.5) * (0.6 - t));
    if (detail && i % 2) k.add("stem", curl, k.matrix(p, [0, -a - 2, 0.3]));
    const b = a + 2.3, done = ripe * 1.5 - t; if (i % 2 || t > 0.9) continue;
    if (done > 0.1) { const at = hung(g, p, b, 2.4, "stem", 0.18), f = 0.4 + 0.6 * Math.min(1, done * 1.4); k.add("^2f6b22", fruit, k.matrix(at, [(rnd() - 0.5) * 0.24, rnd() * 3, (rnd() - 0.5) * 0.24], [f ** 0.7, f, f ** 0.7])); if (done < 0.5) blossom(g, petal, "blossom", 5, [at[0], at[1] - 15 * f, at[2]], b, -1.3, 1.5, 0.6); } else blossom(g, petal, "blossom", 5, polar2(p, b, 2.4, 0.8), b, 0.3, 2.6, 0.8);
  }
}

// ── strawberry ────────────────────────────────────────────────────────────────
function strawberry(g: Grow): void {
  const { k, R, detail, rnd, ripe } = g, T = k.T, h = Math.min(g.H, 27), reach = Math.min(R, 19), n = [10, 16, 24][detail], size = h * 0.29;
  const leaves = new Leafage(g, "leaf-berry", (tint) => sheet(k, toothed(oval(0.84, 0.56, 0.72), detail > 1 ? 0.09 : 0), { n: [3, 6, 11][detail], m: detail > 1 ? 2 : 1, droop: 0.12 + rnd() * 0.3, cup: 0.36, tint }));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, a = i * GOLDEN + rnd() * 0.3, out = reach * (0.22 + 0.62 * Math.sqrt(t)), y = h * (0.94 - 0.5 * t) * (0.88 + rnd() * 0.16), end = polar(a, out, y), s = size * (0.86 + rnd() * 0.26);
    limb(k, [[0, 0.2, 0], polar(a, out * 0.4, y * 0.72), end], 0.2, 0.13, [2, 4, 6][detail], 4);
    for (const q of [0, 1.15, -1.15]) leaves.put(end, a + q, 0.18 - 0.5 * t, s, 0.35 + 0.65 * (y / h), q * 0.2, Math.max(0, ripe - 0.75) * t);
  }
  const berry = turned(k, [[-3.2, 0], [-3.05, 0.42], [-2.3, 1.05], [-1.2, 1.46], [-0.4, 1.4], [0, 0.8], [0.02, 0]], [9, 13, 18][detail]), petal = sheet(k, (t) => 0.42 * Math.sqrt(Math.max(0, Math.sin(Math.PI * (0.06 + 0.9 * t)))), { n: 4, m: detail > 1 ? 2 : 1, droop: 0.1, cup: 0.35 }), many = [4, 8, 14][detail];
  for (let i = 0; i < many; i++) {
    // On thin stalks over the rim; the ripe ones hang lowest.
    const a = i * GOLDEN + 1, done = ripe * 1.5 - (i / many) * 0.9, out = reach * (0.74 + 0.22 * rnd()), up = done > 0.1 ? 0 : h * 0.62, y = done > 0.1 ? 1.6 + rnd() * 3 : h * 0.9;
    const end = polar(a, out, y); limb(k, [[0, 0.4, 0], polar(a, out * 0.42, h * 0.52 + up * 0.3), polar(a, out * 0.86, h * 0.36 + up * 0.7), end], 0.13, 0.09, [4, 6, 9][detail], 3);
    if (done < 0.1) { const m = blossom(g, petal, "=fbfbf6", 5, end, a, 0.9, 1.5, 0.92); k.add("^e3c23a", new T.SphereGeometry(0.34, 8, 6), m.clone().multiply(k.matrix([0, 0.1, 0], [0, 0, 0], [1, 0.7, 1]))); continue; }
    const f = 0.62 + 0.44 * Math.min(1, done * 1.6); k.add(done > 0.5 ? "berry" : done > 0.32 ? "berryPink" : "berryPale", berry, k.matrix(end, [(rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 0.5], f)); calyx(g, end, 1.5 * f, 7);
  }
}

// ── house plants ──────────────────────────────────────────────────────────────
function orchid(g: Grow): void {
  const { k, R, detail, rnd } = g, T = k.T, h = Math.min(g.H, 62), leafLen = Math.min(R, h * 0.42, 24);
  const strap = (tint: number): THREE.BufferGeometry => sheet(k, (t) => 0.15 * Math.max(0, Math.sin(Math.PI * (0.12 + 0.88 * t ** 1.1))) ** 0.55, { n: [4, 7, 12][detail], m: detail > 1 ? 2 : 1, droop: 0.42 + rnd() * 0.3, cup: 0.45, tint }), leaves = new Leafage(g, "leaf-orchid", strap, 4);
  for (let i = 0; i < 6; i++) leaves.put([0, 0.6 + i * 0.5, 0], (i % 2) * Math.PI + (rnd() - 0.5) * 0.5, 0.42 + i * 0.1, leafLen * (1.05 - i * 0.07), 0.55 + i * 0.08);
  for (let i = 0; i < 5; i++) { const a = i * 1.3 + 0.6; limb(k, [[0, 1, 0], polar(a, 4, 3.4), polar(a + 0.5, 8, 0.6)], 0.34, 0.24, 6, 6); }
  const petal = sheet(k, (t) => 0.56 * Math.sqrt(Math.max(0, Math.sin(Math.PI * (0.06 + 0.9 * t ** 0.86)))), { n: 5, m: 2, droop: 0.14, cup: 0.12, wave: 0.02 }), sepal = sheet(k, oval(0.62, 0.52, 0.8), { n: 5, droop: 0.12, cup: 0.14 }), pink = rnd() < 0.5;
  for (const [s, f] of g.detail ? [[1, 1], [-1, 0.82]] : [[1, 1]]) {
    // The spike climbs its stick, then arches over under the weight of its flowers.
    const a = 0.7 + s * 0.35, H = h * f, bow = Math.min(R * 0.95, H * 0.42), way = (t: number): Vec => polar(a, s * (1.5 + bow * Math.max(0, t - 0.5) ** 1.5 * 2.83), H * (t < 0.55 ? t * 1.42 : 0.781 + 0.219 * Math.sin(Math.min(1, (t - 0.55) / 0.3) * HALF) - Math.max(0, t - 0.82) * 0.9)), pts = Array.from({ length: 9 }, (_, i) => way(i / 8));
    limb(k, pts, 0.3, 0.12, [8, 14, 24][detail], 6); k.rod("wood", polar(a, s * 1.1, -2), polar(a, s * 1.3, H * 0.8), 0.18, 0.18, 6); k.soft("^5fb7a5", [0.9, 0.7, 0.9], polar(a, s * 1.5, H * 0.55), [0, 0, 0], 0.2);
    const n = [4, 6, 9][detail];
    for (let i = 0; i < n; i++) {
      const t = 0.56 + (0.42 * i) / n, p = way(t), q = a + (i % 2 ? 1 : -1) * 1.1 + (s < 0 ? Math.PI : 0), end = polar2(p, q, 2.6, 0.7); k.rod("stem", p, end, 0.12, 0.1, 4);
      if (i > n - 3) { k.ball("^a9bf72", 0.75 - (i - n + 2) * 0.18, end, [0.85, 1.15, 0.85], 8, 6); continue; }
      const c = pink ? "=d98bc0" : "=fbf9f6", m = blossom(g, sepal, c, 3, end, q, 0.12, 4.1, 0.94, Math.PI);
      for (const w of [-1, 1]) k.add(c, petal, m.clone().multiply(k.matrix([0, 0.05, 0], [0, w * 1.42 + Math.PI, 0])).multiply(k.matrix([0, 0, 0], [-HALF * 0.9, 0, 0], 0.98)));
      for (const w of [-0.9, 0, 0.9]) k.add(pink ? "=8a1f6a" : "=c2387f", sepal, m.clone().multiply(k.matrix([0, 0.12, 0], [0, w * 0.8, 0])).multiply(k.matrix([0, 0, 0], [-HALF * (w ? 0.35 : 0.62), 0, 0], [0.42, 0.44, 0.42])));
      k.add("^f0c33a", new T.SphereGeometry(0.1, 7, 5), m.clone().multiply(k.matrix([0, 0.16, 0])));
    }
  }
}
function monstera(g: Grow): void {
  const { k, H, R, detail, rnd } = g, n = [6, 9, 13][detail], big = Math.min(32, R * 0.92, H * 0.4);
  // A heart whose edge is cut in to near the midrib; young leaves are whole.
  const steps = [8, 18, 46][detail], heart: Outline = (t) => 0.7 * Math.max(0, Math.sin(Math.PI * (0.1 + 0.9 * t ** 0.62))) ** 0.7, lobes = detail > 1 ? [0.44, 0.84, 0.96, 1.02, 1.04, 1.04, 1.02, 0.97, 0.86] : [0.45, 1, 1], cut: Outline = (t, i) => heart(t, i) * (t < 0.14 || t > 0.9 ? 1 : lobes[i % lobes.length]);
  const make = (o: Outline) => (tint: number): THREE.BufferGeometry => sheet(k, o, { n: steps, m: detail > 1 ? 3 : 1, droop: 0.3 + rnd() * 0.3, cup: 0.12, tint, sweep: 0.3 }), old = new Leafage(g, "leaf-monstera", make(detail ? cut : heart), 5), young = new Leafage(g, "leaf-monstera", make(heart), 3);
  limb(k, [[0, -2, 0], [0.8, H * 0.09, 0.4], [0.2, H * 0.18, -0.4]], 1.7, 1.2, 5, 9);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = i * GOLDEN + rnd() * 0.3, y = H * (0.4 + 0.6 * t) * (0.95 + rnd() * 0.05), size = big * (0.72 + 0.42 * Math.sin(Math.PI * (0.25 + 0.6 * t))), b = aim(g.room, [0, y, 0], a, size * 0.6 + R * 0.5), out = R * 0.55 * (1 - 0.4 * t), p0: Vec = [0.3, H * (0.03 + 0.13 * t), 0], end = polar(b, out, y);
    limb(k, [p0, polar(b, out * 0.3, y * 0.62), end], 0.52, 0.32, [4, 7, 11][detail], [5, 6, 7][detail]);
    (t > 0.86 ? young : old).put(end, b + (rnd() - 0.5) * 0.5, -0.95 - 0.25 * rnd() + 0.45 * t, size, 0.35 + 0.65 * t, 0, t < 0.1 ? 0.3 : 0);
  }
}
/** Three ribbed columns with spines along every rib. */
function cactus(g: Grow): void {
  const { k, H, R, detail, rnd } = g, T = k.T, ribs = 7, seg = ribs * [2, 4, 6][detail], bud = k.far ? new T.TetrahedronGeometry(0.3) : new T.OctahedronGeometry(0.26), spine = k.far ? shaped(T, [-0.08, -0.75, 0, 0.08, -0.75, 0, 0, 0.75, 0], [0, 0, 1, 0, 0, 1], [0, 1, 2]) : new T.CylinderGeometry(0.01, 0.07, 1.5, 3, 1, true), columns = [[0, 0, 1], [0.62, 2.2, 0.72], [0.6, 4.4, 0.52]] as const;
  for (const [q, a, f] of columns) {
    const h = H * f, r = Math.min(5.4, R * 0.42, H * 0.12 + 1.6, g.pot * 0.36) * (0.8 + 0.2 * f), x = Math.cos(a) * q * (r * 2.7), z = Math.sin(a) * q * (r * 2.7), rows = Math.max(4, Math.round((h / 6) * [0.7, 1, 1.6][detail]));
    const girth = (y: number): number => r * (0.86 + 0.14 * Math.min(1, y / (r * 2))) * Math.sqrt(Math.max(0, 1 - Math.max(0, (y - (h - r)) / r) ** 2)) * (1 + 0.03 * Math.sin(y * 0.5 + a)), wave = (u: number): number => 1 - 0.2 * Math.abs(Math.sin(u * ribs * 0.5)) ** 0.8 * 1 + 0.02;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], ys = Array.from({ length: rows + 5 }, (_, i) => (i <= rows ? ((h - r) * i) / rows : h - r + r * Math.sin(((i - rows) / 4) * HALF)));
    ys.forEach((y, i) => { for (let j = 0; j <= seg; j++) { const u = (j / seg) * TAU, v = girth(y) * (1.2 - wave(u) + 0.8 * (2 * wave(u) - 1)); pos.push(x + Math.cos(u) * v, y - (i ? 0 : 1.5), z + Math.sin(u) * v); uv.push(j / seg, y / h); if (i && j < seg) { const c = i * (seg + 1) + j, d = c - seg - 1; idx.push(d, c, d + 1, d + 1, c, c + 1); } } });
    k.add("^4b7a4a", shaped(T, pos, uv, idx));
    // Spines sit on the crests.
    const gap = [6, 3.6, 2.5][detail];
    for (let i = 0; i < ribs; i++) for (let y = gap * (0.5 + (i % 2) * 0.5); y < h - 0.6; y += gap) {
      const u = (i / ribs) * TAU, v = girth(y) * 0.99, p: Vec = [x + Math.cos(u) * v, y, z + Math.sin(u) * v]; k.add("~e9e2cf", bud, k.matrix(p));
      for (let s = 0; s < [2, 4, 6][detail]; s++) k.add("=efe4c4", spine, outward(T, p, u + (rnd() - 0.5) * 1.7, (rnd() - 0.4) * 1.5, 0, 0.6 + rnd() * 0.6).multiply(k.matrix([0, 0.7, 0])));
    }
  }
}

// ── small crops ───────────────────────────────────────────────────────────────
/** A lawn of sprouts over the whole pot. */
function sprouts(g: Grow): void {
  const { k, detail, rnd } = g, h = Math.min(g.H, 8), R = Math.min(g.R, Math.max(4, g.pot * 0.93)), n = Math.round(Math.min([110, 230, 420][detail], R * R * 1.5)), leaves = new Leafage(g, "leaf-seed", (tint) => sheet(k, (t) => 0.42 * Math.max(0, Math.sin(Math.PI * (0.08 + 0.86 * t))) ** 0.6, { n: detail > 1 ? 4 : 2, droop: 0.2, cup: 0.4, tint }));
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN, r = R * Math.sqrt((i + 0.5) / n), p = polar(a, r, 0), y = h * (0.7 + rnd() * 0.3) * (1 - 0.14 * (r / R) ** 3), b = rnd() * TAU, top: Vec = [p[0] + (rnd() - 0.5) * 1.6, y, p[2] + (rnd() - 0.5) * 1.6];
    k.rod("^cfe0b0", [p[0], -0.3, p[2]], top, 0.09, 0.08, 3); for (const s of [0, Math.PI]) leaves.put(top, b + s, 0.35 + rnd() * 0.3, h * 0.24, 0.45 + 0.6 * (y / h));
  }
}
/** Oyster mushrooms: a bunch of caps, one over the other. */
function mushrooms(g: Grow): void {
  const { k, detail, rnd } = g, h = Math.min(g.H, 17), R = Math.min(g.R, Math.max(5, g.pot * 1.05), 15), n = [7, 12, 19][detail], seg = [10, 16, 24][detail];
  const cap = turned(k, [[-0.2, 0.99], [-0.13, 1.03], [-0.02, 0.97], [0.07, 0.74], [0.06, 0.42], [-0.05, 0.16], [-0.09, 0]], seg, 3, 0.07), gills = turned(k, [[-0.6, 0.13], [-0.4, 0.4], [-0.19, 0.99]], seg, 3, 0.07);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = i * GOLDEN + rnd() * 0.4, out = R * (0.86 - 0.66 * t), y = h * (0.3 + 0.62 * t) * (0.92 + rnd() * 0.12), s = R * (0.34 + 0.16 * rnd()) * (1 - 0.24 * t), m = k.matrix(polar(a, out, y), [Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42], [s, s, s]);
    limb(k, [polar(a, out * 0.2, -0.5), polar(a, out * 0.62, y * 0.6), polar(a, out * 0.98, y - s * 0.4)], s * 0.2, s * 0.17, 5, 7, "~efe7d8"); k.add(["~8f8172", "~a39482", "~7b6e62"][i % 3], cap, m).add("=eee4d2", gills, m);
  }
}
/** The first leaves: two round ones and two pairs of real ones. */
function seedling(g: Grow): void {
  const { k, detail, rnd } = g, h = Math.min(g.H, 14), top = h * 0.72; limb(k, [[0, -1, 0], [0.25, top * 0.5, 0.1], [0, top, 0]], 0.17, 0.12, 4, 6);
  const round = new Leafage(g, "leaf-seed", (tint) => sheet(k, (t) => 0.27 * Math.sqrt(Math.max(0, Math.sin(Math.PI * (0.05 + 0.9 * t)))), { n: 5, droop: 0.16, cup: 0.3, tint }), 2), real = new Leafage(g, "foliage", (tint) => sheet(k, toothed(oval(0.4, 0.45), detail > 1 ? 0.13 : 0), { n: [4, 6, 11][detail], droop: 0.2 + rnd() * 0.2, cup: 0.35, tint }), 3);
  for (const s of [0, Math.PI]) { round.put([0, top * 0.55, 0], s + 0.4, 0.15, h * 0.32, 0.8); real.put([0, top * 0.98, 0], s + 1.97, 0.3, h * 0.54); for (const q of [-0.55, 0.55]) real.put([0, top, 0], s + 1.97 + q, 0.34, h * 0.36); real.put([0, top, 0], s + 0.4, 0.85, h * 0.3); }
}

/** How high each kind grows at most (0: as high as asked), and how to draw it. */
export const SPECIES = {
  tomato: { tall: 0, draw: tomato },
  pepper: { tall: 110, draw: pepper },
  chilli: { tall: 90, draw: chilli },
  aubergine: { tall: 110, draw: aubergine },
  cucumber: { tall: 0, draw: cucumber },
  strawberry: { tall: 27, draw: strawberry },
  lettuce: { tall: 28, draw: (g: Grow) => rosette(g, { leaf: "leaf-lettuce", n: 34, wide: 0.42, wave: 0.05, steps: 20, tall: 28, trunk: 0 }) },
  redLettuce: { tall: 28, draw: (g: Grow) => rosette(g, { leaf: "leaf-lettuce-red", n: 36, wide: 0.4, wave: 0.065, steps: 24, tall: 28, trunk: 0 }) },
  kale: { tall: 58, draw: (g: Grow) => rosette(g, { leaf: "leaf-kale", n: 26, wide: 0.25, wave: 0.075, steps: 30, tall: 58, trunk: 0.34 }) },
  basil: { tall: 42, draw: (g: Grow) => herb(g, { leaf: "leaf-basil", shape: oval(0.66, 0.46, 0.76), size: 8.4, cup: -0.34, wave: 0.015, steps: 8 }) },
  mint: { tall: 46, draw: (g: Grow) => herb(g, { leaf: "leaf-mint", shape: toothed(oval(0.56, 0.44, 0.85), 0.07), size: 6, cup: 0.2, wave: 0.03, steps: 11 }) },
  orchid: { tall: 62, draw: orchid },
  monstera: { tall: 130, draw: monstera },
  cactus: { tall: 0, draw: cactus },
  sprouts: { tall: 8, draw: sprouts },
  mushrooms: { tall: 17, draw: mushrooms },
  seedling: { tall: 14, draw: seedling },
} as const satisfies Record<string, { tall: number; draw(g: Grow): void }>;
export type SpeciesKind = keyof typeof SPECIES;
