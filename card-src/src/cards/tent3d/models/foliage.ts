// Leaves, limbs and flowers of the plants. A plant makes a few hand-shaped leaves and
// flower spikes once and places them over and over, turned and sized; the kit merges
// the copies into one mesh per material. Lengths in cm.
//
// Every plant is drawn twice from the same numbers: in full for close by, and for a distance
// (`kit.far`) with every part in its place but made of a few faces. Whatever is drawn at
// random must therefore ask for the same random numbers in both.
import type * as THREE from "three";
import { moved, turned, type Kit, type Three, type Tint, type Vec } from "../kit";
import { sweep } from "./shapes";

type Rnd = () => number;
const TAU = Math.PI * 2;
/** Angle between one leaf and the next up a stem: none hides the one below. */
export const GOLDEN = 2.39996;
/** How finely a plant is modelled: 0 for many plants or a slow device … 2 for a few seen close. */
export type Detail = 0 | 1 | 2;

/** Collects triangles. Each part keeps to one column of the texture (its tint). */
class Shape {
  private pos: Float32Array = new Float32Array(1536);
  private nor: Float32Array = new Float32Array(1536);
  private uv: Float32Array = new Float32Array(1024);
  private idx = new Uint16Array(3072);
  private n = 0;
  private i = 0;
  private readonly nm: THREE.Matrix3;
  constructor(private readonly T: Three) {
    this.nm = new T.Matrix3();
  }
  get empty(): boolean {
    return !this.i;
  }
  /** `lean` by `k`: normals pulled towards a direction, so that many small parts shade like one body. */
  put(g: THREE.BufferGeometry, m: THREE.Matrix4, tint: number, tints: number, lean: THREE.Vector3 | null = null, k = 0): this {
    const { position: p, normal, uv } = g.attributes, c = p.count, at = this.n * 3, I = g.index!, U = uv.array;
    if ((this.n + c) * 3 > this.pos.length) { this.pos = grown(this.pos, (this.n + c) * 3); this.nor = grown(this.nor, (this.n + c) * 3); this.uv = grown(this.uv, (this.n + c) * 2); }
    if (this.i + I.count > this.idx.length) { const more = new Uint16Array(Math.max(this.idx.length * 2, this.i + I.count)); more.set(this.idx); this.idx = more; }
    moved(p.array, c, m.elements, this.pos, at);
    const N = this.nor; turned(normal.array, c, this.nm.getNormalMatrix(m).elements, N, at);
    if (lean) for (let i = at; i < at + c * 3; i += 3) {
      const x = N[i] + (lean.x - N[i]) * k, y = N[i + 1] + (lean.y - N[i + 1]) * k, z = N[i + 2] + (lean.z - N[i + 2]) * k, l = Math.sqrt(x * x + y * y + z * z) || 1;
      N[i] = x / l; N[i + 1] = y / l; N[i + 2] = z / l;
    }
    for (let i = 0, o = this.n * 2; i < c * 2; i += 2, o += 2) { this.uv[o] = (tint + 0.04 + U[i] * 0.92) / tints; this.uv[o + 1] = U[i + 1]; }
    for (let i = 0; i < I.count; i++) this.idx[this.i++] = this.n + I.array[i];
    this.n += c;
    return this;
  }
  build(): THREE.BufferGeometry {
    const T = this.T, g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos.slice(0, this.n * 3), 3)); g.setAttribute("normal", new T.BufferAttribute(this.nor.slice(0, this.n * 3), 3));
    g.setAttribute("uv", new T.BufferAttribute(this.uv.slice(0, this.n * 2), 2)); g.setIndex(new T.BufferAttribute(this.idx.slice(0, this.i), 1));
    return g;
  }
}
const grown = (a: Float32Array, least: number): Float32Array => { const more = new Float32Array(Math.max(a.length * 2, least)); more.set(a); return more; };
function geometry(T: Three, pos: number[], uv: number[], idx: number[]): THREE.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** One leaflet along +y in `n` steps: folded along its middle, its tip hanging by `droop`, its edge toothed by `saw`. */
export function leaflet(T: Three, len: number, wide: number, n: number, droop: number, saw = 0): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = len * (t - droop * droop * 0.5 * t ** 3), z = -droop * len * t * t, tooth = saw > 0 && i > 0 && i < n;
    const half = i === n ? 0 : (wide / 2) * Math.sin(Math.PI * (0.05 + t * 0.95) ** 0.94) ** 1.25 * (tooth ? 1 + (i % 2 ? saw : -saw) : 1);
    const ahead = tooth && i % 2 ? (len / n) * saw * 1.4 : 0, u = 0.5 * Math.min(1, (half * 2) / wide);
    pos.push(-half, y + ahead, z + half * 0.42, 0, y, z, half, y + ahead, z + half * 0.42);
    uv.push(0.5 - u, t, 0.5, t, 0.5 + u, t);
    const a = i * 3; if (i < n - 1) idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); else if (i < n) idx.push(a, a + 1, a + 3, a + 1, a + 2, a + 4);
  }
  return geometry(T, pos, uv, idx);
}
/** A thread along +y that curls over: a flower's hair. `far`: one pointed face. */
function thread(T: Three, len: number, wide: number, curl: number, far: boolean): THREE.BufferGeometry {
  if (far) return geometry(T, [-wide * 0.62, 0, 0, wide * 0.62, 0, 0, 0, len, -curl * len * 0.8], [0, 0, 1, 0, 0.5, 1], [0, 1, 2]);
  const pos: number[] = [], uv: number[] = [];
  for (const t of [0, 0.5, 1]) for (const s of [-1, 1]) { pos.push((s * wide * (1 - t * 0.7)) / 2, len * t, -curl * len * t * t); uv.push(s > 0 ? 1 : 0, t); }
  return geometry(T, pos, uv, [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
}
/** A small pointed husk along +y, a little longer than 1: `round` swollen, for what is seen close; `cone` a mere cone, for a distance. */
type Husk = "round" | "plain" | "cone";
const HUSK: Record<Husk, readonly (readonly [number, number])[]> = { round: [[0.24, 0], [0.42, 0.26], [0.39, 0.58], [0.18, 0.92], [0, 1.16]], plain: [[0.4, 0.08], [0.4, 0.5], [0, 1.1]], cone: [[0.5, 0.12], [0, 1.16]] };
function husk(T: Three, sides: number, kind: Husk): THREE.BufferGeometry {
  const rings = HUSK[kind], pos: number[] = [], uv: number[] = [], idx: number[] = [];
  rings.forEach(([r, y], i) => {
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU, q = i * (sides + 1) + j, w = q - sides - 1;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r * 0.86); uv.push(j / sides, y / 1.1);
      if (!i || j === sides) continue;
      idx.push(w, q, w + 1);
      if (r) idx.push(w + 1, q, q + 1);
    }
  });
  return geometry(T, pos, uv, idx);
}

/** Transform of something that points outwards at angle `a`, raised by `up` (0 = flat) and rolled about its own length. */
export function outward(T: Three, p: Vec, a: number, up: number, roll = 0, scale = 1): THREE.Matrix4 {
  const y = new T.Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up)), z = new T.Vector3(-Math.cos(a) * Math.sin(up), Math.cos(up), -Math.sin(a) * Math.sin(up));
  if (roll) z.applyAxisAngle(y, roll);
  return new T.Matrix4().makeBasis(y.clone().cross(z), y, z).scale(new T.Vector3(scale, scale, scale)).setPosition(p[0], p[1], p[2]);
}

/** Turns angle `a` so that something reaching `out` from `p` stays in the room it has: not through a wall or into the next plant. */
export function aim(room: Room, p: Vec, a: number, out: number): number {
  let dx = Math.cos(a), dz = Math.sin(a);
  if (p[0] + dx * out < room[0] || p[0] + dx * out > room[1]) dx = -Math.sign(p[0] - (room[0] + room[1]) / 2) * Math.abs(dx);
  if (p[2] + dz * out < room[2] || p[2] + dz * out > room[3]) dz = -Math.sign(p[2] - (room[2] + room[3]) / 2) * Math.abs(dz);
  return Math.atan2(dz, dx);
}

/** How far a leaf may go past the room of its plant: neighbours close up, a wall is just reached (cm). */
const PAST = 3;
/** Where even that is not enough, a leaf stands up along the wall: the angle at which its `span` fits. */
export function rise(room: Room, p: Vec, a: number, up: number, span: number): number {
  const c = Math.cos(a), s = Math.sin(a), free = Math.max(0, Math.min(c ? ((c > 0 ? room[1] : room[0]) - p[0]) / c : Infinity, s ? ((s > 0 ? room[3] : room[2]) - p[2]) / s : Infinity)) + PAST;
  return span * Math.cos(up) > free ? Math.max(up, Math.acos(Math.max(0.2, Math.min(1, free / span)))) : up;
}

/** The point at `t` (0…1) of a smooth curve through the points (centripetal Catmull-Rom). */
function onCurve(pts: readonly Vec[], t: number, to: Float32Array, at: number): void {
  const last = pts.length - 1, i = Math.min(last - 1, Math.floor(t * last)), u = t * last - i, b = pts[i], c = pts[i + 1];
  const a = i ? pts[i - 1] : [2 * b[0] - c[0], 2 * b[1] - c[1], 2 * b[2] - c[2]], d = i + 2 <= last ? pts[i + 2] : [2 * c[0] - b[0], 2 * c[1] - b[1], 2 * c[2] - b[2]];
  const gap = (p: readonly number[], q: readonly number[]): number => Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  const h1 = gap(b, c) || 1, h0 = gap(a, b) || h1, h2 = gap(c, d) || h1;
  for (let e = 0; e < 3; e++) {
    const m1 = ((b[e] - a[e]) / h0 - (c[e] - a[e]) / (h0 + h1) + (c[e] - b[e]) / h1) * h1, m2 = ((c[e] - b[e]) / h1 - (d[e] - b[e]) / (h1 + h2) + (d[e] - c[e]) / h2) * h1;
    to[at + e] = b[e] + u * (m1 + u * (3 * (c[e] - b[e]) - 2 * m1 - m2 + u * (2 * (b[e] - c[e]) + m1 + m2)));
  }
}
/** Tapered limb through the points. */
export function limb(k: Kit, pts: Vec[], r0: number, r1: number, steps: number, sides: number, m = "stem"): void {
  if (k.far) { sides = Math.min(sides, r0 > 0.9 ? 6 : 4); steps = Math.max(Math.min(steps, 2), Math.ceil(steps * 0.6)); }
  const mid = new Float32Array((steps + 1) * 3); for (let i = 0; i <= steps; i++) onCurve(pts, i / steps, mid, i * 3);
  k.add(m, sweep(k.T, mid, (i) => r0 + ((r1 - r0) * i) / steps, sides, (i) => i / steps));
}

/** Fingers of a leaf, from the middle outwards: angle, length. */
const FAN: readonly (readonly [number, number])[] = [[0, 1], [-0.5, 0.92], [0.5, 0.92], [-1.02, 0.72], [1.02, 0.72], [-1.62, 0.42], [1.62, 0.42]];
const FAN9: readonly (readonly [number, number])[] = [[0, 1], [-0.4, 0.96], [0.4, 0.96], [-0.8, 0.84], [0.8, 0.84], [-1.24, 0.6], [1.24, 0.6], [-1.76, 0.33], [1.76, 0.33]];

/** What sets one variety apart from another. Factors are to the usual hybrid. */
export interface Strain {
  /** Materials of its leaves, of the small ones in its flowers and of their husks. */
  leaf: string; sugar: string; husk: string;
  /** Width of a finger, how many there are, and the size of a leaf. */
  wide: number; fingers: 5 | 7 | 9; size: number;
  /** How far its branches reach, how many of them there are, how thick and long its spikes are, and how loose. */
  reach: number; branches: number; fat: number; long: number; airy: number;
  /** One great spike on top and little beside it. */
  lone?: boolean;
}
const strain = (o: Partial<Strain>): Strain => ({ leaf: "foliage", sugar: "sugar", husk: "husk", wide: 1, fingers: 7, size: 1, reach: 1, branches: 1, fat: 1, long: 1, airy: 1, ...o });
export const STRAINS = {
  hybrid: strain({}),
  indica: strain({ leaf: "foliage-dark", sugar: "sugar-dark", husk: "husk-dark", wide: 1.5, size: 1.05, reach: 1.16, branches: 1.25, fat: 1.3, long: 0.86 }),
  sativa: strain({ leaf: "foliage-pale", sugar: "sugar-pale", husk: "husk-pale", wide: 0.6, fingers: 9, size: 1.18, reach: 0.92, branches: 0.8, fat: 0.76, long: 1.32, airy: 1.25 }),
  purple: strain({ leaf: "foliage-purple", sugar: "sugar-purple", husk: "husk-purple", wide: 1.2, reach: 1.04, branches: 1.1, fat: 1.12 }),
  white: strain({ sugar: "sugar-white", husk: "husk-white", wide: 1.1, fat: 1.16 }),
  auto: strain({ wide: 1.15, fingers: 5, size: 0.82, reach: 0.72, branches: 0.72, fat: 1.12, long: 1.1, lone: true }),
} as const satisfies Record<string, Strain>;
export type StrainKind = keyof typeof STRAINS;

/** Light 0…1 that reaches a part of a plant, as a tint: deep inside it is darker; no two parts are quite alike. */
export function shade(rnd: Rnd, lit: number, spread = 0.13): Tint {
  const v = (0.46 + 0.6 * Math.max(0, Math.min(1, lit))) * (1 - spread / 2 + rnd() * spread), w = (rnd() - 0.5) * 0.1;
  return [v * (1 + w), v, v * (1 - w * 0.7)];
}
/** How far a plant may reach from its foot: x from, x to, z from, z to. */
export type Room = readonly [number, number, number, number];
/** Tints of a leaf: dark, middle, light, turning yellow. */
const TINTS = 4;
export class Leaves {
  private readonly large: THREE.BufferGeometry[] = [];
  private readonly small: THREE.BufferGeometry[] = [];
  constructor(private readonly k: Kit, private readonly rnd: Rnd, private readonly detail: Detail, private readonly room: Room, private readonly strain: Strain = STRAINS.hybrid) {
    const T = k.T, most = strain.fingers, fan = most > 7 ? FAN9 : FAN, one = (tint: number, fingers: number, steps: number, saw: number): THREE.BufferGeometry => {
      const s = new Shape(T);
      for (const [a, l] of fan.slice(0, fingers)) {
        const f = leaflet(T, l, l * (0.21 + 0.03 * rnd()) * strain.wide, k.far && l < 0.8 ? 2 : steps, 0.2 + rnd() * 0.22 + Math.abs(a) * 0.05, saw);
        s.put(f, k.matrix([0, 0, 0], [0.05 - rnd() * 0.12, 0, -a * (0.94 + rnd() * 0.12)]), tint, TINTS); f.dispose();
      }
      return s.build();
    };
    const full = detail > 1 && !k.far;
    for (let i = 0; i < TINTS * 2; i++) {
      this.large.push(detail ? one(i >> 1, most, full ? 7 : k.far ? 3 : 4, full ? 0.13 : 0) : one(i >> 1, 5, 2, 0));
      this.small.push(one(i >> 1, detail ? Math.min(most, 5) : 3, full ? 3 : 2, 0));
    }
  }
  /** A leaf of the given length on a stalk that leaves `p` at angle `a`, raised by `up`; `age` 0…1 turns it yellow, `lit` 0…1 is the light it gets. */
  put(p: Vec, a: number, up: number, len: number, stalk: number, age = 0, lit = 1): void {
    const { k, rnd, room } = this, T = k.T; len *= this.strain.size;
    a = aim(room, p, a, (len + stalk) * Math.cos(up) * 0.9); up = rise(room, p, a, up, (len + stalk) * 0.94);
    const q: Vec = [p[0] + Math.cos(a) * stalk * Math.cos(up), p[1] + stalk * Math.sin(up + 0.25), p[2] + Math.sin(a) * stalk * Math.cos(up)];
    if (this.detail > 1 && stalk > 1.2) k.rod("stem", p, q, 0.15, 0.11, 3);
    const tint = rnd() < age ? 3 : Math.min(2, Math.floor(rnd() * 2.6)), list = len > 5.6 ? this.large : this.small;
    k.add(this.strain.leaf, list[tint * 2 + (rnd() < 0.5 ? 1 : 0)], outward(T, q, a, up - 0.12 - rnd() * 0.3, (rnd() - 0.5) * 0.5, len), shade(rnd, lit));
  }
}

/** Tints of the husks. */
const HUSKS = 4;
interface Spike { flower: THREE.BufferGeometry; sugar: THREE.BufferGeometry; rust: THREE.BufferGeometry | null; young: THREE.BufferGeometry | null }
/**
 * Flower spikes: clusters of husks round a stalk, small leaves between them, and hairs
 * that turn from white to rust as the plant ripens. Shapes are 1 long and `fat` thick.
 */
export class Spikes {
  private readonly made: Spike[] = [];
  private pale: Tint | null = null;
  /** `fine`: size of the husks; long spikes need smaller and more of them to look their size. */
  constructor(private readonly k: Kit, private readonly rnd: Rnd, private readonly detail: Detail, private readonly fat: number, ripe: number, private readonly fine = 1, shapes = 2 + detail, private readonly strain: Strain = STRAINS.hybrid) {
    for (let i = 0; i < shapes; i++) this.made.push(this.shape(ripe));
  }
  private shape(ripe: number): Spike {
    const { rnd, fat, detail, fine, k: { T, far } } = this, flower = new Shape(T), sugar = new Shape(T), rust = new Shape(T), young = new Shape(T);
    const close = detail > 1 && fine < 1, one = far ? husk(T, 3, "cone") : husk(T, close ? 7 : detail ? 5 : 4, close ? "round" : "plain"), sky = new T.Vector3(0, 1, 0), lump = rnd() * 6;
    // Thickest below the middle, lumpy, ending in a point.
    const girth = (t: number): number => fat * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 1.25))) * (1 - 0.72 * t ** 2.1) * (1 + 0.1 * Math.sin(t * 21 + lump));
    const n = Math.round(([8, 14, 25][detail] + detail * 2 * rnd()) / fine ** 1.6), each = [2, 4, 5][detail], big = [1.5, 1.15, 0.86][detail] * fine;
    const core = new T.CylinderGeometry(fat * 0.12, fat * 0.58, 0.92, far ? 5 : detail ? 7 : 4, detail && !far ? 3 : 1, !detail || far);
    flower.put(core, new T.Matrix4().setPosition(0, 0.46, 0), 0, HUSKS); core.dispose();
    for (let c = 0; c < n; c++) {
      const t = ((c + 0.5) / n) ** 0.94, a = c * GOLDEN + rnd() * 0.5, g = girth(t), size = fat * big * (0.86 - 0.36 * t) * (0.86 + rnd() * 0.3);
      const out = new T.Vector3(Math.cos(a), 0.18 + t * 0.9, Math.sin(a)).normalize();
      for (let j = 0; j < each; j++) {
        // The first husk of a cluster points straight out, the others lie around it.
        const w = j * 1.57 + c, b = j ? a + Math.cos(w) * 0.62 : a, lift = (j ? Math.sin(w) * 0.55 : 0.12) + 0.5 + t * 0.75, q = g * (j ? 0.42 : 0.56);
        const at: Vec = [Math.cos(b) * q, Math.min(1.02, t + (j ? Math.sin(w) * size * 0.5 : 0)), Math.sin(b) * q];
        flower.put(one, outward(T, at, b, Math.min(1.45, lift), rnd() * 3, size * (j ? 0.8 + rnd() * 0.28 : 1.06)), Math.floor(rnd() * HUSKS), HUSKS, out, 0.45);
      }
      for (let j = 0; j < [0, 2, 5][detail]; j++) {
        const b = a + (rnd() - 0.5) * 1.6, q = g * 0.8 + size * 0.3, f = thread(T, fat * (0.26 + rnd() * 0.36) * fine ** 0.5, fat * (detail > 1 ? 0.055 : 0.09) * fine, 0.5 + rnd() * 1.1, far);
        (rnd() < ripe * 1.5 - 0.45 ? rust : young).put(f, outward(T, [Math.cos(b) * q, t + (rnd() - 0.3) * size * 0.6, Math.sin(b) * q], b + (rnd() - 0.5), 0.5 + rnd() * 0.8, rnd() * 3), 0, 1); f.dispose();
      }
      if (c % (detail ? Math.round(2 / fine) : 4) === 0) {
        const b = a + 0.9 + rnd() * 0.4, f = leaflet(T, fat * (1.7 - 0.8 * t) * (0.75 + rnd() * 0.5), fat * 0.27, detail && !far ? 3 : 2, 0.05 + rnd() * 0.5);
        sugar.put(f, outward(T, [Math.cos(b) * g * 0.45, t * 0.96, Math.sin(b) * g * 0.45], b, 0.25 + t * 0.7 + rnd() * 0.3), rnd() < 0.5 ? 1 : 2, TINTS, sky, 0.45); f.dispose();
      }
    }
    one.dispose();
    return { flower: flower.build(), sugar: sugar.build(), rust: rust.empty ? null : rust.build(), young: young.empty ? null : young.build() };
  }
  /** One spike standing on `p`, `len` long and `girth` times as thick as made, leaning by up to `lean`; `lit` 0…1 is the light it gets. */
  put(p: Vec, len: number, girth = 1, lean = 0.16, lit = 1): void {
    const { k, rnd, strain } = this, tint = shade(rnd, lit, 0.1), s = this.made[Math.floor(rnd() * this.made.length)], m = k.matrix(p, [(rnd() - 0.5) * lean, rnd() * TAU, (rnd() - 0.5) * lean], [len * girth, len, len * girth]);
    k.add(strain.husk, s.flower, m, tint);
    // From a distance the small leaves go with the large ones, in their own colour: one mesh and one picture less.
    if (k.far) { const [r, g, b] = this.pale ??= k.M.shift(strain.leaf, strain.sugar); k.add(strain.leaf, s.sugar, m, [tint[0] * r, tint[1] * g, tint[2] * b]); } else k.add(strain.sugar, s.sugar, m, tint);
    if (s.rust) k.add("hair", s.rust, m);
    if (s.young) k.add("hairYoung", s.young, m);
  }
}
