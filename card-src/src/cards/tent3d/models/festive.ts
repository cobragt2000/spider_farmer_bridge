// The shapes the holiday decorations are made of: ornaments, hats, presents, and the
// pieces that stand on the floor. Everything is drawn from simple bodies in cm, with
// its foot at y = 0 (hanging things: their hook at y = 0). See models/decor.ts.
import type * as THREE from "three";
import type { Holiday } from "../decor";
import { Local, seeded, srgb, type Kit, type Materials, type Three, type Vec } from "../kit";

const TAU = Math.PI * 2, HALF = Math.PI / 2;
export type P2 = [number, number];
const GOLD = "*e3ad2b";

/** A place for something made of many pieces. */
export const at = (k: Kit, pos: Vec, rot: Vec = [0, 0, 0], scale: number | Vec = 1): Kit => new Local(k, k.matrix(pos, rot, scale));

// ── lamps ─────────────────────────────────────────────────────────────────────
/** Small coloured lamps that blink in groups, each with a soft glow around it. */
export class Lamps {
  private readonly spots: { p: Vec; g: number }[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];
  private glow: THREE.Points | null = null;
  private col = new Float32Array(0);
  private readonly rgb: THREE.Color[];
  /** `blink` 0…1: how deep they fade; `pace` how fast. */
  constructor(private readonly T: Three, private readonly M: Materials, private readonly colors: readonly number[], private readonly r = 1, private readonly blink = 0.75, private readonly pace = 1.5) {
    this.rgb = colors.map((c) => srgb(T, c));
  }
  put(p: Vec, g = this.spots.length): void {
    this.spots.push({ p, g: g % this.colors.length });
  }
  build(kit: () => Kit, low: boolean): THREE.Group {
    const T = this.T, k = kit();
    this.mats = this.colors.map((c) => this.M.own({ color: c, emissive: c, emissiveIntensity: 1, roughness: 0.4 }));
    for (const { p, g } of this.spots) k.ball(this.mats[g], this.r, p, [1, 1.35, 1], low ? 5 : 7, low ? 4 : 5);
    const group = k.build();
    if (this.spots.length) {
      const pos = new Float32Array(this.spots.flatMap((s) => [...s.p])), geo = new T.BufferGeometry();
      this.col = new Float32Array(this.spots.length * 3);
      geo.setAttribute("position", new T.BufferAttribute(pos, 3));
      geo.setAttribute("color", new T.BufferAttribute(this.col, 3));
      this.glow = new T.Points(geo, this.M.get("halo"));
      this.glow.renderOrder = 3; // after the light's beam
      group.add(this.glow);
      this.tick(0);
    }
    group.traverse((o) => { o.castShadow = false; });
    return group;
  }
  tick(t: number): void {
    const n = this.colors.length, v = this.colors.map((_, i) => 1 - this.blink * (0.5 + 0.5 * Math.sin(t * this.pace + (i * TAU) / n)));
    this.mats.forEach((m, i) => { m.emissiveIntensity = 0.25 + 1.35 * v[i]; });
    this.spots.forEach(({ g }, i) => { const c = this.rgb[g], q = v[g] * 0.85; this.col[i * 3] = c.r * q; this.col[i * 3 + 1] = c.g * q; this.col[i * 3 + 2] = c.b * q; });
    if (this.glow) this.glow.geometry.attributes.color.needsUpdate = true;
  }
}

/** What a decoration needs besides its solid parts. */
export interface Extra {
  kit: Kit;
  low: boolean;
  /** Flames and carved faces: they flicker. */
  fire: THREE.MeshStandardMaterial;
  lamps(colors: readonly number[], r?: number, blink?: number, pace?: number): Lamps;
  /** Something that moves on its own: draw it, then say how it moves. */
  loose(draw: (k: Kit) => void, move: (o: THREE.Group, t: number) => void): void;
}

// ── flat and turned shapes ────────────────────────────────────────────────────
const outline = (T: Three, pts: P2[]): THREE.Shape => new T.Shape(pts.map(([x, y]) => new T.Vector2(x, y)));
function solid(k: Kit, mat: string | THREE.Material, pts: P2[], depth: number, m: THREE.Matrix4, puff = 0): void {
  const T = k.T, g = new T.ExtrudeGeometry(outline(T, pts), puff ? { depth, bevelEnabled: true, bevelThickness: puff, bevelSize: puff * 0.8, bevelSegments: 3, steps: 1 } : { depth, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -depth / 2);
  k.add(mat, g, m);
}
export const starPts = (r: number, inner = 0.45, n = 5): P2[] => Array.from({ length: n * 2 }, (_, i) => { const a = HALF + (i * Math.PI) / n, q = i % 2 ? r * inner : r; return [Math.cos(a) * q, Math.sin(a) * q]; });
const heartPts = (r: number, n = 22): P2[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * TAU;
  return [(r * 16 * Math.sin(a) ** 3) / 16, (r * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 16];
});
/** A crescent open to the right: the outer round, then back along a smaller one. */
const moonPts = (r: number, n = 18): P2[] => {
  const tip = 0.96, cx = 0.25, x = Math.cos(tip) - cx, q = Math.hypot(x, Math.sin(tip)), a = Math.atan2(Math.sin(tip), x), out: P2[] = [];
  for (let i = 0; i <= n; i++) { const t = tip + ((TAU - 2 * tip) * i) / n; out.push([Math.cos(t) * r, Math.sin(t) * r]); }
  for (let i = 1; i < n; i++) { const t = -a - ((TAU - 2 * a) * i) / n; out.push([(cx + Math.cos(t) * q) * r, Math.sin(t) * q * r]); }
  return out;
};
const turned = (k: Kit, mat: string | THREE.Material, pts: P2[], m: THREE.Matrix4 | null = null, seg = 14): Kit => k.add(mat, new k.T.LatheGeometry(pts.map(([x, y]) => new k.T.Vector2(x, y)), seg), m);

export function star(k: Kit, mat: string, r: number, pos: Vec, rot: Vec = [0, 0, 0]): void { solid(k, mat, starPts(r), r * 0.18, k.matrix(pos, rot), r * 0.12); }
export function heart(k: Kit, mat: string, r: number, pos: Vec, rot: Vec = [0, 0, 0], thick = 0.35): void { solid(k, mat, heartPts(r, r > 4.5 ? 44 : 22), r * thick, k.matrix(pos, rot), r * thick * 0.6); }
export function moon(k: Kit, mat: string, r: number, pos: Vec, rot: Vec = [0, 0, 0]): void { solid(k, mat, moonPts(r), r * 0.18, k.matrix(pos, rot), r * 0.05); }
export function shamrock(k: Kit, mat: string, r: number, pos: Vec, rot: Vec = [0, 0, 0]): void {
  const q = at(k, pos, rot);
  for (const a of [0, 2.1, -2.1]) heart(q, mat, r * 0.46, [-Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5, 0], [0, 0, a], 0.2);
  q.rod(mat, [0, 0, 0], [r * 0.18, -r, 0], r * 0.08, r * 0.1);
}
/** An egg with two painted bands. */
export function egg(k: Kit, r: number, color: string, band: string, pos: Vec, rot: Vec = [0, 0, 0], low = false): void {
  const q = at(k, pos, rot), n = low ? 7 : 12, w = (t: number) => r * Math.sin(Math.PI * t) * (1 + 0.16 * Math.cos(Math.PI * t)), y = (t: number) => r * 1.3 * (1 - Math.cos(Math.PI * t));
  turned(q, color, Array.from({ length: n + 1 }, (_, i): P2 => [Math.max(0.001, w(i / n)), y(i / n)]), null, low ? 9 : 16);
  for (const t of low ? [0.5] : [0.36, 0.6]) q.ring(band, w(t), r * 0.09, [0, y(t), 0], [HALF, 0, 0], low ? 9 : 16);
}
const FLOWERS = ["~f28a12", "~f7b21b", "~e8620c"];
/** A marigold: a ball of ruffled petals. */
export function marigold(k: Kit, r: number, pos: Vec, i = 0): void {
  k.ball(FLOWERS[i % 3], r, pos, [1, 0.8, 1], 7, 5);
  k.add(FLOWERS[(i + 1) % 3], new k.T.OctahedronGeometry(r * 1.12, 0), k.matrix(pos, [0.3, i, 0.2], [1, 0.7, 1]));
}
/** Bow of a ribbon: two loops, two tails. */
export function bow(k: Kit, mat: string, r: number, pos: Vec, rot: Vec = [0, 0, 0]): void {
  const q = at(k, pos, rot);
  for (const s of [-1, 1]) {
    // A loop of wide ribbon, seen a little from its open side.
    q.add(mat, new k.T.CylinderGeometry(r * 0.36, r * 0.3, r * 0.46, 12, 1, false), k.matrix([s * r * 0.5, r * 0.14, 0], [HALF - 0.35, 0, s * 0.3], [1.35, 1, 0.8]));
    q.box(mat, [r * 0.3, r * 0.95, r * 0.08], [s * r * 0.32, -r * 0.45, 0.05], [0, 0, s * 0.45]);
  }
  q.ball(mat, r * 0.22, [0, 0.04 * r, r * 0.16], 1, 8, 6);
}
function flame(k: Kit, mat: THREE.Material, r: number, pos: Vec): void {
  turned(k, mat, [[0.001, 0], [r * 0.75, r * 0.7], [r, r * 1.3], [r * 0.6, r * 2.3], [0.001, r * 3.6]], k.matrix(pos), 8);
}
function candle(e: Extra, k: Kit, r: number, h: number, pos: Vec, color = "#f4ecd8"): void {
  k.cyl(color, r, r, h, [pos[0], pos[1] + h / 2, pos[2]], [0, 0, 0], 12).rod("black", [pos[0], pos[1] + h, pos[2]], [pos[0], pos[1] + h + r * 0.6, pos[2]], 0.12, 0.12, 4);
  flame(k, e.fire, r * 0.48, [pos[0], pos[1] + h + r * 0.4, pos[2]]);
}
/** A clay oil lamp. */
export function diya(e: Extra, k: Kit, r: number, pos: Vec, turn = 0): void {
  const q = at(k, pos, [0, turn, 0]);
  turned(q, "~b4552c", [[0.001, 0], [r * 0.55, 0], [r, r * 0.55], [r * 0.86, r * 0.6], [r * 0.7, r * 0.42], [0.001, r * 0.36]], q.matrix([0, 0, 0], [0, 0, 0], [1, 1, 1]), 14);
  q.add("~b4552c", new k.T.ConeGeometry(r * 0.34, r * 0.8, 6), q.matrix([0, r * 0.48, r * 1.05], [HALF, 0, 0], [1, 1, 0.5]));
  flame(q, e.fire, r * 0.3, [0, r * 0.55, r * 0.95]);
}

// ── hats ──────────────────────────────────────────────────────────────────────
/** What the tank wears; `r` is the radius of the head. */
export const HATS: Partial<Record<Holiday, (k: Kit, r: number, e: Extra) => void>> = {
  christmas(k, r) {
    k.ring("~f6f7f8", r, r * 0.24, [0, r * 0.2, 0], [HALF, 0, 0], 18);
    k.cyl("~c4131f", r * 0.98, r * 0.62, r * 0.95, [0, r * 0.62, 0], [0, 0, 0], 16).ball("~c4131f", r * 0.62, [0, r * 1.09, 0], 1, 14, 10);
    k.rod("~c4131f", [0, r * 1.1, 0], [r * 0.95, r * 1.45, 0], r * 0.6, r * 0.3, 14).ball("~c4131f", r * 0.3, [r * 0.95, r * 1.45, 0], 1, 10, 8).rod("~c4131f", [r * 0.95, r * 1.45, 0], [r * 1.5, r * 0.9, 0], r * 0.3, r * 0.14, 12);
    k.ball("~f6f7f8", r * 0.27, [r * 1.55, r * 0.78, 0], 1, 10, 8);
  },
  newyear(k, r) {
    k.cyl("*7a3fd1", r, 0.05, r * 2.3, [0, r * 1.15, 0], [0, 0, 0], 20);
    for (let i = 0; i < 4; i++) k.ring(GOLD, r * (0.88 - i * 0.22), r * 0.05, [0, r * (0.3 + i * 0.5), 0], [HALF, 0, 0.0], 18);
    k.ball(GOLD, r * 0.24, [0, r * 2.35, 0], 1, 8, 6);
  },
  lunar(k, r) { bow(k, "*d11a1a", r * 1.5, [0, r * 0.5, 0], [-0.5, 0.5, 0]); },
  valentine(k, r) { bow(k, "*e0245e", r * 1.6, [0, r * 0.5, 0], [-0.5, 0.5, 0]); },
  patrick(k, r) { leprechaun(k, r); },
  easter(k, r) {
    k.ring("~f3a9c0", r * 0.9, r * 0.09, [0, 0, 0], [0, 0, 0], 18, Math.PI);
    for (const s of [-1, 1]) k.ball("~f7f7f7", r * 0.34, [s * r * 0.42, r * 1.7, 0], [0.8, 2.6, 0.45], 12, 10).ball("~f3a9c0", r * 0.2, [s * r * 0.42, r * 1.65, r * 0.09], [0.75, 3.2, 0.5], 10, 8);
  },
  halloween(k, r) {
    k.cyl("~241b2e", r * 1.75, r * 1.65, r * 0.1, [0, r * 0.06, 0], [0, 0, 0], 24).cyl("~241b2e", r, r * 0.52, r * 1.2, [0, r * 0.7, 0], [0, 0, 0], 18).cyl("+f07818", r * 1.02, r * 0.92, r * 0.26, [0, r * 0.25, 0], [0, 0, 0], 18);
    k.ball("~241b2e", r * 0.52, [0, r * 1.3, 0], 1, 12, 8).rod("~241b2e", [0, r * 1.3, 0], [r * 0.5, r * 2.2, 0], r * 0.5, r * 0.05, 12).box(GOLD, [r * 0.36, r * 0.3, r * 0.06], [0, r * 0.26, r]);
  },
  dead(k, r) { for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; marigold(k, r * (i % 3 ? 0.27 : 0.36), [Math.cos(a) * r, r * 0.25, Math.sin(a) * r], i); } },
  diwali(k, r, e) { diya(e, k, r * 0.8, [0, 0, 0], 0.5); },
  eid(k, r) { lantern(k, r * 0.62, r * 2.2, [0, 0, 0], "+2fa8a0"); },
};
function leprechaun(k: Kit, r: number): void {
  k.cyl("~157a3a", r * 1.6, r * 1.6, r * 0.12, [0, r * 0.08, 0], [0, 0, 0], 24).cyl("~157a3a", r * 0.92, r * 1.02, r * 1.4, [0, r * 0.8, 0], [0, 0, 0], 20).cyl("#1c1c1c", r * 0.95, r * 0.96, r * 0.32, [0, r * 0.32, 0], [0, 0, 0], 20);
  for (const [w, h, x, y] of [[0.5, 0.09, 0, 0.17], [0.5, 0.09, 0, -0.17], [0.09, 0.42, 0.21, 0], [0.09, 0.42, -0.21, 0]]) k.box(GOLD, [r * w, r * h, r * 0.06], [r * x, r * (0.32 + y), r * 0.97]);
}

/** Metal lantern with coloured glass and a crescent on top. */
export function lantern(k: Kit, r: number, h: number, pos: Vec, glass: string): void {
  const q = at(k, pos), b = h * 0.14, t = h * 0.6;
  q.cyl(GOLD, r, r * 0.8, b, [0, b / 2, 0], [0, 0.52, 0], 6).cyl(glass, r * 0.72, r * 0.86, t - b, [0, (b + t) / 2, 0], [0, 0.52, 0], 6);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.52; q.rod(GOLD, [Math.sin(a) * r * 0.76, b, Math.cos(a) * r * 0.76], [Math.sin(a) * r * 0.9, t, Math.cos(a) * r * 0.9], r * 0.07, r * 0.07, 5); }
  q.ring(GOLD, r * 0.8, r * 0.06, [0, (b + t) / 2, 0], [HALF, 0, 0.52], 6);
  turned(q, GOLD, [[r * 1.02, t], [r * 0.95, t + h * 0.04], [r * 0.62, t + h * 0.14], [r * 0.2, t + h * 0.2], [0.001, t + h * 0.22]], null, 12);
  moon(q, GOLD, h * 0.09, [0, h * 0.91, 0], [0, 0, -0.5]);
}

// ── ornaments ─────────────────────────────────────────────────────────────────
const PICK = <X>(list: readonly X[], i: number): X => list[i % list.length];
/** What hangs in the plants, by holiday: `i` varies the colour, `r` is its size, the hook is at y = 0. */
export const ORNAMENTS: Record<Holiday, (k: Kit, r: number, i: number, low: boolean) => void> = {
  christmas(k, r, i, low) { ball(k, PICK(["*c81624", GOLD, "*c81624", "*2f6fc0"], i), r, low); },
  newyear(k, r, i, low) { ball(k, PICK([GOLD, "*c9ced6", "*7a3fd1"], i), r, low); },
  lunar(k, r, i) {
    if (i % 3 === 2) { k.ball("+c9211b", r * 0.95, [0, -r * 1.1, 0], [1, 0.85, 1], 10, 8).cyl(GOLD, r * 0.45, r * 0.45, r * 0.24, [0, -r * 0.25, 0], [0, 0, 0], 8).cyl(GOLD, r * 0.45, r * 0.45, r * 0.24, [0, -r * 1.95, 0], [0, 0, 0], 8).rod(GOLD, [0, -r * 2, 0], [0, -r * 3, 0], r * 0.12, r * 0.24, 5); return; }
    k.box("#cf1b1b", [r * 1.3, r * 2.1, r * 0.12], [0, -r * 1.2, 0], [0, i, 0]).box(GOLD, [r * 0.6, r * 0.6, r * 0.18], [0, -r * 1.2, 0], [0, i, 0]);
  },
  valentine(k, r, i) { heart(k, PICK(["*e0245e", "#f58fb0", "*c01232"], i), r, [0, -r * 1.05, 0], [0, i * 1.3, 0]); },
  patrick(k, r, i) { if (i % 4 === 3) k.cyl(GOLD, r * 0.9, r * 0.9, r * 0.2, [0, -r * 0.9, 0], [HALF, 0, i], 14); else shamrock(k, PICK(["#1f9e4a", "#35b85f"], i), r * 1.15, [0, -r * 1.2, 0], [0, i * 1.3, 0]); },
  easter(k, r, i, low) { const [a, b] = PICK(EGGS, i); egg(k, r * 0.8, a, b, [0, -r * 2.2, 0], [0, 0, 0], low); },
  eid(k, r, i) { if (i % 2) moon(k, GOLD, r, [0, -r, 0], [0, i, -0.5]); else star(k, PICK([GOLD, "*c9ced6"], i >> 1), r * 0.95, [0, -r, 0], [0, i, 0]); },
  halloween(k, r, i, low) { if (i % 3 === 1) ghost(k, r * 1.05, [0, -r * 2.5, 0], [0, 0.5, 0], low); else pumpkin(k, r * 0.95, [0, -r * 1.7, 0], low); },
  dead(k, r, i) { marigold(k, r, [0, -r, 0], i); },
  diwali(k, r, i) { marigold(k, r * 0.9, [0, -r, 0], i); },
};
const EGGS: readonly [string, string][] = [["#f6a5c0", "#ffffff"], ["#8fc9f2", "#f7e27a"], ["#f7e27a", "#e58bd0"], ["#a8dfa0", "#ffffff"], ["#c5a7ec", "#f7e27a"], ["#ffb27d", "#ffffff"]];
function ball(k: Kit, mat: string, r: number, low: boolean): void {
  k.ball(mat, r, [0, -r * 1.2, 0], 1, low ? 8 : 12, low ? 6 : 9).cyl(GOLD, r * 0.28, r * 0.28, r * 0.3, [0, -r * 0.14, 0], [0, 0, 0], 6);
}
/** On the tip of a plant. */
export function topper(k: Kit, h: Holiday, r: number, e: Extra): void {
  if (h === "christmas" || h === "eid") star(k, GOLD, r, [0, r * 0.8, 0], [0, 0.5, 0]);
  else if (h === "newyear") HATS.newyear!(at(k, [0, -r * 0.2, 0], [0, 0, 0.12], 0.62), r, e);
  else if (h === "patrick") leprechaun(at(k, [0, -r * 0.2, 0], [0, 0.4, 0.12], 0.62), r);
  else if (h === "valentine") heart(k, "*e0245e", r, [0, r * 0.8, 0], [0, 0.5, 0]);
  else if (h === "halloween") HATS.halloween!(at(k, [0, -r * 0.3, 0], [0, 0.4, 0.12], 0.58), r, e);
  else if (h === "easter") bow(k, "#f58fb0", r * 1.2, [0, 0, 0], [0, 0.5, 0]);
  else if (h === "lunar") bow(k, "*d11a1a", r * 1.2, [0, 0, 0], [0, 0.5, 0]);
}

// ── bigger things ─────────────────────────────────────────────────────────────
function ribs(k: Kit, mat: string, r: number, n: number, low: boolean): void {
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; k.ball(mat, r * 0.62, [Math.cos(a) * r * 0.42, r * 0.8, Math.sin(a) * r * 0.42], [1, 1.28, 1], low ? 8 : 12, low ? 6 : 9); }
}
function pumpkin(k: Kit, r: number, pos: Vec, low: boolean): void {
  const q = at(k, pos);
  ribs(q, "~ec7414", r, low ? 6 : 8, low);
  q.rod("~5d7a35", [0, r * 1.45, 0], [r * 0.18, r * 1.95, 0], r * 0.16, r * 0.1, 6);
}
/** A pumpkin with a carved, lit face looking along +z. */
function jack(e: Extra, k: Kit, r: number, pos: Vec, turn: number): void {
  const q = at(k, pos, [0, turn, 0]), T = k.T;
  pumpkin(q, r, [0, 0, 0], e.low);
  const skin = (x: number, y: number): Vec => { const u = x / (r * 1.04), v = (y - r * 0.8) / (r * 0.8); return [x, y, r * 1.02 * Math.sqrt(Math.max(0.05, 1 - u * u * 0.95 - v * v * 0.9)) + r * 0.03]; };
  const fan = (pts: P2[]): void => {
    const g = new T.BufferGeometry(), pos3: number[] = [], idx: number[] = [], c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length] as P2, [0, 0] as P2);
    for (const p of [c, ...pts]) pos3.push(...skin(p[0] * r, p[1] * r));
    pts.forEach((_, i) => idx.push(0, i + 1, ((i + 1) % pts.length) + 1));
    g.setAttribute("position", new T.Float32BufferAttribute(pos3, 3)); g.setIndex(idx); g.computeVertexNormals();
    q.add(e.fire, g);
  };
  for (const s of [-1, 1]) fan([[s * 0.2, 0.92], [s * 0.36, 1.2], [s * 0.56, 0.94]]);
  fan([[-0.08, 0.78], [0, 0.9], [0.08, 0.78]]);
  // The mouth in strips, so that it follows the round skin.
  const n = 8, top = (t: number) => 0.62 + 0.55 * (t - 0.5) ** 2, low = (t: number, i: number) => 0.4 + 0.75 * (t - 0.5) ** 2 + (i % 2 ? 0.1 : 0);
  for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, x = (t: number) => (t - 0.5) * 1.15; fan([[x(a), top(a)], [x(b), top(b)], [x(b), low(b, i + 1)], [x(a), low(a, i)]]); }
}
function ghost(k: Kit, r: number, pos: Vec, rot: Vec, low: boolean): void {
  const q = at(k, pos, rot), T = k.T, seg = low ? 12 : 24;
  const g = new T.LatheGeometry([[0.001, 2.6], [0.45, 2.5], [0.78, 2.15], [0.86, 1.7], [0.9, 1.1], [1.02, 0.5], [1.2, 0]].map(([x, y]) => new T.Vector2(x * r, y * r)), seg), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)); if (y < r) { const f = 1 + 0.12 * Math.sin(a * 6) * (1 - y / r); p.setXYZ(i, p.getX(i) * f, y + r * 0.12 * Math.sin(a * 6 + 1) * (1 - y / r), p.getZ(i) * f); } }
  g.computeVertexNormals();
  q.add("=f4f6fa", g);
  for (const s of [-1, 1]) q.ball("#15151a", r * 0.13, [s * r * 0.28, r * 1.95, r * 0.74], [0.8, 1.3, 0.5], 8, 6);
  q.ball("#15151a", r * 0.13, [0, r * 1.55, r * 0.85], [0.8, 1.2, 0.4], 8, 6);
}
export function bat(k: Kit, r: number, pos: Vec, rot: Vec): void {
  const T = k.T, half: P2[] = [[0, 0.24], [0.1, 0.38], [0.16, 0.2], [0.45, 0.42], [1, 0.3], [0.86, 0.02], [0.68, 0.1], [0.52, -0.12], [0.34, 0], [0.14, -0.26]], pts: P2[] = [...half, [0, -0.32], ...[...half].slice(1).reverse().map(([x, y]): P2 => [-x, y])];
  const g = new T.ShapeGeometry(outline(T, pts.map(([x, y]) => [x * r, y * r]))), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.35);
  g.computeVertexNormals();
  k.add("=1b1622", g, k.matrix(pos, rot));
}
function gift(k: Kit, w: number, h: number, d: number, paper: string, ribbon: string, pos: Vec, turn: number): void {
  const q = at(k, pos, [0, turn, 0]), l = Math.max(2, h * 0.2), t = Math.max(1.2, w * 0.13);
  q.box(paper, [w, h - l, d], [0, (h - l) / 2, 0]).box(paper, [w * 1.07, l, d * 1.07], [0, h - l / 2, 0]);
  q.box(ribbon, [t, h + 0.3, d * 1.09], [0, h / 2 + 0.15, 0]).box(ribbon, [w * 1.09, h + 0.3, t], [0, h / 2 + 0.15, 0]);
  bow(q, ribbon, w * 0.3, [0, h + w * 0.13, 0], [-0.35, 0.6, 0]);
}
function balloon(k: Kit, mat: string, r: number, foot: Vec, top: Vec): void {
  k.rod("white", foot, top, 0.1, 0.1, 3).add(mat, new k.T.ConeGeometry(r * 0.14, r * 0.2, 6), k.matrix([top[0], top[1], top[2]]));
  k.add(mat, new k.T.SphereGeometry(r, 16, 12), k.matrix([top[0], top[1] + r * 1.15, top[2]], [0, 0, 0], [1, 1.18, 1]));
}
/** A bunch of balloons that sways a little. */
function bunch(e: Extra, list: { mat: string; heart?: boolean }[], h: number, r: number): void {
  e.kit.cyl("*c9ced6", 4, 3, 4, [0, 2, 0], [0, 0, 0], 12);
  list.forEach((b, i) => {
    const a = i * 2.39996, q = i ? r * (0.9 + 0.25 * (i % 3)) : 0, y = h - r * 2.4 - (i % 3) * r * 0.95 - (i > 3 ? r * 1.1 : 0), top: Vec = [Math.cos(a) * q, y, Math.sin(a) * q];
    e.loose((k) => {
      if (b.heart) { k.rod("white", [0, 4, 0], top, 0.1, 0.1, 3); heart(k, b.mat, r, [top[0], top[1] + r * 1.05, top[2]], [0, 0.5 + i * 0.4, 0], 0.4); } else balloon(k, b.mat, r, [0, 4, 0], top);
    }, (o, t) => { o.rotation.z = Math.sin(t * 0.9 + i * 1.7) * 0.035; o.rotation.x = Math.cos(t * 0.75 + i) * 0.03; });
  });
}
/** Fir branches as a jagged skirt. */
function skirt(k: Kit, mat: string, r: number, h: number, y: number, n: number, turn: number): void {
  const g = new k.T.ConeGeometry(r, h, n * 2, 2, true), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = 0.5 - p.getY(i) / h, out = Math.round((Math.atan2(p.getX(i), p.getZ(i)) / TAU) * n * 2) % 2 === 0;
    if (t < 0.05) continue;
    const f = out ? 1 : 1 - 0.34 * t;
    p.setXYZ(i, p.getX(i) * f, p.getY(i) + (out ? -0.1 : 0.12) * h * t, p.getZ(i) * f);
  }
  const flat = g.toNonIndexed(); g.dispose(); flat.computeVertexNormals();
  k.add(mat, flat, k.matrix([0, y + h / 2, 0], [0, turn, 0]));
}
function fir(e: Extra, H: number): void {
  const { kit: k, low } = e, n = 7, R = H * 0.34, y0 = H * 0.12, lamps = e.lamps([0xffd23f, 0xff3b30, 0x37a0ff, 0x35d05a], H * 0.012);
  k.cyl("~6b4a2f", H * 0.035, H * 0.03, y0 * 1.6, [0, y0 * 0.8, 0], [0, 0, 0], 10).cyl("~a83232", H * 0.085, H * 0.1, H * 0.09, [0, H * 0.045, 0], [0, 0, 0], 18).ring(GOLD, H * 0.1, H * 0.008, [0, H * 0.09, 0], [HALF, 0, 0], 18);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), r = R * (1 - 0.82 * t), h = H * (0.25 - 0.05 * t), y = y0 + (H * 0.9 - y0 - H * 0.2) * t, m = low ? 7 : 11, turn = i * 0.7;
    skirt(k, i % 2 ? "=2f7a3d" : "=256a34", r, h, y, m, turn);
    for (let q = 0; q < m; q++) {
      const a = (q / m) * TAU + turn, x = Math.sin(a) * r, z = Math.cos(a) * r, yy = y - h * 0.1;
      if ((q + i) % 3 === 0 && i < n - 1) k.ball(PICK(["*c81624", GOLD, "*2f6fc0", "*c9ced6"], q + i), H * 0.022, [x * 0.97, yy - H * 0.012, z * 0.97], 1, 10, 8);
      else if ((q + i) % 3 === 1) lamps.put([x, yy + H * 0.012, z]);
      else if (!low) k.ball("~f4f8fb", H * 0.017, [x * 0.93, yy + H * 0.016, z * 0.93], [1.5, 0.6, 1.5], 7, 5);
    }
  }
  star(k, "+ffc93c", H * 0.06, [0, H * 0.95, 0], [0, 0.5, 0]);
}
function rabbit(k: Kit, H: number): void {
  const u = H / 46, q = at(k, [0, 0, 0], [0, 0, 0], u), fur = "~efe7dc", pink = "~f3a9c0";
  q.ball(fur, 11, [0, 11.5, 0], [1, 1.1, 0.95], 18, 14).ball(fur, 8, [0, 26, 2], [1, 0.95, 0.95], 16, 12).ball("~ffffff", 6.6, [0, 11, 5.2], [0.95, 1.15, 0.8], 14, 10);
  for (const s of [-1, 1]) {
    q.ball(fur, 2.5, [s * 3.6, 39, 0], [0.9, 3.3, 0.55], 12, 10).ball(pink, 1.6, [s * 3.6, 38.6, 0.9], [0.8, 3.8, 0.5], 10, 8);
    q.ball("#1b1b1f", 1.05, [s * 3.1, 27.4, 8.9], [0.9, 1.15, 0.6], 8, 6).ball(fur, 4.3, [s * 6.6, 2.8, 7], [0.9, 0.65, 1.7], 12, 8).ball(fur, 2.7, [s * 5.4, 16, 8], [0.9, 1.5, 0.9], 10, 8);
  }
  q.ball(pink, 0.95, [0, 25.6, 9.7], [1.2, 0.8, 0.7], 8, 6).ball("~ffffff", 3.6, [0, 8, -10.5], 1, 10, 8);
  egg(q, 3.4, "#8fc9f2", "#f7e27a", [0, 11.2, 10.4]);
  bow(q, "#7cc6a4", 4.6, [0, 19.6, 8.2]);
}
function skull(k: Kit, r: number, pos: Vec): void {
  const q = at(k, pos);
  q.ball("#f7f3ea", r, [0, r * 1.15, 0], [0.95, 1, 1.05], 18, 14).box("#f7f3ea", [r * 1.05, r * 0.6, r * 0.8], [0, r * 0.35, r * 0.35]);
  for (const s of [-1, 1]) { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; q.ball(s < 0 ? "#e2468c" : "#2fa3c7", r * 0.12, [s * r * 0.38 + Math.cos(a) * r * 0.27, r * 1.1 + Math.sin(a) * r * 0.27, r * 0.9], [1, 1, 0.6], 6, 5); } q.ball("#17171b", r * 0.24, [s * r * 0.38, r * 1.1, r * 0.86], [1, 1, 0.5], 10, 8); }
  heart(q, "#17171b", r * 0.12, [0, r * 0.78, r * 1.0], [0, 0, Math.PI], 0.3);
  for (let i = -2; i <= 2; i++) q.box("#17171b", [r * 0.04, r * 0.3, r * 0.05], [i * r * 0.18, r * 0.35, r * 0.76]);
  marigold(q, r * 0.24, [0, r * 1.72, r * 0.72], 1);
}
const CUPS = (k: Kit, r: number, h: number, mat: string): Kit => turned(k, mat, [[0.001, 0], [r * 0.7, 0], [r * 0.95, h * 0.3], [r, h * 0.6], [r * 0.8, h * 0.9], [r * 0.92, h], [r * 0.8, h * 0.98], [r * 0.7, h * 0.85]], null, 20);

/**
 * What stands on the floor: the first is the big one, `H` its height. All face +z.
 * Sizes at scale 1 are in decor.ts (PIECES).
 */
export const FLOOR: Record<Holiday, readonly ((e: Extra, H: number) => void)[]> = {
  christmas: [
    fir,
    ({ kit: k }, H) => {
      const u = H / 24, q = at(k, [0, 0, 0], [0, 0, 0], u);
      gift(q, 19, 15, 17, "#c81f2c", GOLD, [-7, 0, -3], 0.25); gift(q, 14, 11, 13, "#1f7a46", "#f4f4f4", [10, 0, 1], -0.35); gift(q, 10, 8, 10, "#2c5fa8", "*c9ced6", [0, 0, 11], 0.6);
    },
    ({ kit: k }, H) => {
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 50), snow = "~f3f7fa";
      q.ball(snow, 13, [0, 11, 0], [1, 0.92, 1], 18, 14).ball(snow, 9.6, [0, 26.5, 0], 1, 16, 12).ball(snow, 7, [0, 38.6, 0], 1, 16, 12);
      q.add("~f07c1c", new k.T.ConeGeometry(1.15, 7, 8), k.matrix([0, 38.4, 9.8], [HALF, 0, 0]));
      for (const s of [-1, 1]) q.ball("#17171b", 0.95, [s * 2.5, 40.6, 6], 1, 8, 6).rod("~5b4030", [s * 8, 28, 0], [s * 19, 35, 3], 0.6, 0.4, 5).rod("~5b4030", [s * 15, 32.4, 2], [s * 17, 37.5, 1], 0.4, 0.3, 4);
      for (const y of [22.5, 26.5, 30.5]) q.ball("#17171b", 0.95, [0, y, 9.7 - Math.abs(y - 26.5) * 0.18], 1, 8, 6);
      q.ring("~c4131f", 5.6, 1.7, [0, 33.4, 0], [HALF, 0, 0], 20).box("~c4131f", [3.2, 10, 1.4], [3.8, 28.5, 7.8], [-0.15, 0, 0.12]);
      q.cyl("#1f2126", 8.4, 8.4, 1, [0, 44.4, 0], [0.06, 0, 0.08], 22).cyl("#1f2126", 5.3, 5.6, 7.6, [-0.3, 48.4, 0], [0.06, 0, 0.08], 20).cyl("~c4131f", 5.5, 5.5, 1.6, [-0.1, 45.8, 0], [0.06, 0, 0.08], 20);
    },
  ],
  newyear: [
    (e, H) => bunch(e, [{ mat: GOLD }, { mat: "*c9ced6" }, { mat: "#24262c" }, { mat: "*7a3fd1" }, { mat: GOLD }, { mat: "*c9ced6" }], H, H * 0.105),
    ({ kit: k }, H) => {
      // A clock at five to twelve.
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 42), y = 24;
      q.box(GOLD, [18, 2, 9], [0, 1, 0]).rod(GOLD, [-6, 2, 0], [-7.5, 12, 0], 1.1, 1.1, 8).rod(GOLD, [6, 2, 0], [7.5, 12, 0], 1.1, 1.1, 8);
      q.cyl("#24262c", 15.5, 15.5, 4, [0, y, 0], [HALF, 0, 0], 36).ring(GOLD, 15.5, 1.3, [0, y, 1.6], [0, 0, 0], 36).disc("+f7f1df", 14.6, [0, y, 2.2], [0, 0, 0], 36);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, l = i % 3 ? 1.4 : 2.6; q.box("#24262c", [i % 3 ? 0.5 : 0.9, l, 0.3], [Math.sin(a) * (13 - l / 2), y + Math.cos(a) * (13 - l / 2), 2.4], [0, 0, -a]); }
      for (const [a, l, w] of [[-0.52, 10.6, 0.8], [-0.044, 7.2, 1.2]]) q.box("#24262c", [w, l, 0.4], [Math.sin(a) * l * 0.42, y + Math.cos(a) * l * 0.42, 2.8], [0, 0, -a]);
      q.ball(GOLD, 1.2, [0, y, 2.8], [1, 1, 0.6], 10, 8); star(q, "+ffc93c", 4.2, [0, 42.5, 0]);
    },
  ],
  lunar: [
    (e, H) => {
      // A kumquat tree with red envelopes and lanterns.
      const { kit: k, low } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 78), rnd = seeded(8);
      CUPS(q, 12, 17, "*c11a1a"); q.ring(GOLD, 11.4, 0.7, [0, 10.4, 0], [HALF, 0, 0], 22).disc("soil", 9.6, [0, 15, 0], [-HALF, 0, 0], 20).cyl("~6b4a2f", 1.7, 1.2, 20, [0, 25, 0], [0, 0, 0], 8);
      for (let i = 0; i < (low ? 14 : 26); i++) { const a = i * 2.39996, t = i / 26, u = Math.sin(Math.PI * (0.12 + 0.8 * t)), p: Vec = [Math.cos(a) * 14 * u, 30 + t * 40, Math.sin(a) * 14 * u]; q.add(i % 2 ? "~2f7a35" : "~3b8c3e", new k.T.IcosahedronGeometry(7.6 + rnd() * 2, 0), k.matrix(p, [rnd() * 3, rnd() * 3, 0])); }
      for (let i = 0; i < 26; i++) {
        const a = i * 2.39996 + 0.6, t = (i + 0.5) / 26, u = Math.sin(Math.PI * (0.12 + 0.8 * t)) * 14 + 7.6, p: Vec = [Math.cos(a) * u, 30 + t * 40, Math.sin(a) * u];
        if (i % 4 === 0) ORNAMENTS.lunar(at(q, p, [0, -a + HALF, 0]), 2.7, 0, low); else q.ball("#f59b1c", 2.1, p, 1, 10, 8);
      }
    },
    (e, H) => {
      const { kit: k } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 34);
      for (const [x, z, s] of [[-9, -2, 1], [9, 2, 0.8]]) {
        const l = at(q, [x, 0, z], [0, 0, 0], s);
        l.cyl(GOLD, 6, 5.4, 2.4, [0, 1.2, 0], [0, 0, 0], 16).add("+c9211b", new k.T.SphereGeometry(10.6, 16, 12), k.matrix([0, 11.6, 0], [0, 0, 0], [1, 0.9, 1])).cyl(GOLD, 5.4, 4.6, 2.4, [0, 21.6, 0], [0, 0, 0], 16);
        for (let i = 0; i < 8; i++) l.add(GOLD, new k.T.TorusGeometry(10.7, 0.22, 4, 20, Math.PI), k.matrix([0, 11.6, 0], [0, (i / 8) * TAU, -HALF], [0.9, 1, 1]));
        l.ring(GOLD, 3, 0.4, [0, 25, 0], [0, 0.5, 0], 14);
      }
    },
  ],
  valentine: [
    (e, H) => bunch(e, [{ mat: "*d8203f", heart: true }, { mat: "#f58fb0", heart: true }, { mat: "#f7f2f4", heart: true }, { mat: "*b3122c", heart: true }], H, H * 0.12),
    ({ kit: k }, H) => {
      // A bear holding a heart.
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 34), fur = "~a9754a", pale = "~d9b48c";
      q.ball(fur, 9.4, [0, 9.4, 0], [1, 1.05, 0.9], 16, 12).ball(fur, 7.6, [0, 23.6, 0.6], [1.05, 0.95, 0.95], 16, 12).ball(pale, 3.4, [0, 21.6, 6.9], [1.1, 0.85, 0.8], 12, 8).ball("#1b1b1f", 1.1, [0, 23, 9.4], [1.3, 0.9, 0.8], 8, 6);
      for (const s of [-1, 1]) q.ball(fur, 2.9, [s * 5.8, 30, 0], [1, 1, 0.6], 12, 8).ball(pale, 1.7, [s * 5.8, 30, 1.2], [1, 1, 0.5], 10, 6).ball("#1b1b1f", 0.85, [s * 2.8, 25.2, 7.4], 1, 8, 6).ball(fur, 4.2, [s * 7, 3.8, 7.4], [0.95, 0.95, 1.5], 12, 8).ball(pale, 2.6, [s * 7, 3.9, 13.2], [1, 1, 0.4], 10, 6).ball(fur, 3.1, [s * 8.2, 13, 5.6], [0.9, 0.9, 1.8], 12, 8);
      heart(q, "*d8203f", 6.4, [0, 12.6, 11.4], [0, 0, 0], 0.4);
    },
  ],
  patrick: [
    ({ kit: k, low }, H) => {
      // A pot of gold at the end of the rainbow.
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 62), R = 40, cx = -28;
      [0xe5322d, 0xf28a1c, 0xf6d32d, 0x35b44a, 0x2f7fd6, 0x7c45c4].forEach((c, i) => q.add(`#${c.toString(16).padStart(6, "0")}`, new k.T.TorusGeometry(R + 9 - i * 3, 1.62, 6, low ? 22 : 40, Math.PI), k.matrix([cx, 11, -4], [0, 0, 0], [1, 1, 0.8])));
      for (const x of [cx - R - 2, cx + R + 2]) if (x < 0) for (let i = 0; i < 6; i++) q.ball("~f4f7fa", 5.4 - (i % 3), [x + ((i % 3) - 1) * 6.5, 7 + (i > 2 ? 4 : 0), -4 + (i % 2 ? 3 : -3)], [1.15, 0.85, 1], 10, 8);
      const p = at(q, [14, 0, 2]);
      turned(p, "#1f2126", [[0.001, 1.5], [7, 2], [12, 7], [12.6, 12], [10.4, 17.4], [12, 19.4], [10.6, 19.4], [9.6, 17.4]], null, 24);
      for (const a of [0.6, 2.7, 4.7]) p.cyl("#1f2126", 1.3, 1.5, 3.4, [Math.cos(a) * 6.4, 1.6, Math.sin(a) * 6.4], [0, 0, 0], 8);
      const rnd = seeded(4);
      p.ball(GOLD, 9.6, [0, 17, 0], [1, 0.36, 1], 16, 8);
      for (let i = 0; i < 26; i++) { const a = i * 2.39996, r = 9.2 * Math.sqrt(i / 26); p.cyl(GOLD, 2.3, 2.3, 0.55, [Math.cos(a) * r, 18 + (1 - r / 9.2) * 3.4, Math.sin(a) * r], [rnd() * 0.9 - 0.45, 0, rnd() * 0.9 - 0.45], 12); }
      for (const [x, z] of [[14, 9], [17, 3], [-3, 15], [9, 14]]) p.cyl(GOLD, 2.3, 2.3, 0.55, [x, 0.4, z], [0, 0, 0], 12);
    },
    ({ kit: k }, H) => { leprechaun(at(k, [0, 0, 0], [0, 0.35, 0]), H / 1.55); shamrock(k, "#35b85f", H * 0.24, [H * 0.5, H * 0.62, H * 0.42], [0, 0.85, 0.2]); },
  ],
  easter: [
    ({ kit: k }, H) => rabbit(k, H),
    ({ kit: k, low }, H) => {
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 26), T = k.T;
      turned(q, "=b98a55", [[0.001, 0.4], [9, 0.4], [12.5, 10], [11.8, 10], [8.6, 1.4]], null, 22);
      for (let i = 0; i < 4; i++) q.ring(i % 2 ? "~a67742" : "~caa06a", 9.4 + i * 0.95, 0.8, [0, 1.6 + i * 2.7, 0], [HALF, 0, 0], 24);
      q.add("~a67742", new T.TorusGeometry(12, 0.8, 6, 22, Math.PI), k.matrix([0, 10, 0], [0, 0.4, 0], [1, 1.2, 1])).cyl("~7cb95a", 11.4, 11.4, 1, [0, 8.4, 0], [0, 0, 0], 20);
      for (let i = 0; i < 9; i++) { const a = i * 2.39996, r = i < 2 ? 2.6 : 7.2, [c, b] = PICK(EGGS, i); egg(q, 3.1, c, b, [Math.cos(a) * r, i < 2 ? 10.4 : 7.8, Math.sin(a) * r], [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5], low); }
    },
    ({ kit: k, low }, H) => {
      // Eggs in the grass, and a chick.
      const q = at(k, [0, 0, 0], [0, 0, 0], H / 12), rnd = seeded(12);
      q.cyl("~6aa84f", 17, 16, 1, [0, 0.5, 0], [0, 0, 0], 22);
      for (let i = 0; i < (low ? 24 : 60); i++) { const a = i * 2.39996, r = 16 * Math.sqrt((i + 0.5) / (low ? 24 : 60)); q.add(i % 2 ? "=5c9b43" : "=7dbb5c", new k.T.ConeGeometry(0.6, 3.4 + rnd() * 2.4, 3), k.matrix([Math.cos(a) * r, 2.2, Math.sin(a) * r], [rnd() * 0.6 - 0.3, rnd() * 3, rnd() * 0.6 - 0.3])); }
      [[-8, 3, 0], [-2, 9, 2], [9, -4, 1], [-6, -7, 4]].forEach(([x, z, i]) => { const [c, b] = PICK(EGGS, i); egg(q, 3.2, c, b, [x, 0.8, z], [0.25, i, 0.2], low); });
      q.ball("~f7d63f", 4, [6, 5, 5], 1, 12, 10).ball("~f7d63f", 2.9, [6, 10, 6], 1, 12, 8).add("~f0861c", new k.T.ConeGeometry(0.8, 1.9, 6), k.matrix([6, 9.8, 9.4], [HALF, 0, 0]));
      for (const s of [-1, 1]) q.ball("#1b1b1f", 0.45, [6 + s * 1.2, 10.8, 8.5], 1, 6, 5).ball("~f2c52c", 1.8, [6 + s * 3.6, 5.4, 4.6], [0.5, 1, 1.4], 8, 6);
    },
  ],
  eid: [
    (e, H) => { lantern(e.kit, H * 0.24, H, [0, 0, 0], "+f0a63a"); },
    (e, H) => { lantern(e.kit, H * 0.25, H, [-H * 0.36, 0, 0], "+2fa8a0"); lantern(e.kit, H * 0.19, H * 0.74, [H * 0.36, 0, H * 0.14], "+b0406e"); },
  ],
  halloween: [
    (e, H) => { const u = H / 46, q = at(e.kit, [0, 0, 0], [0, 0, 0], u); jack(e, q, 15, [0, 0, 0], 0.35); jack(e, q, 10.5, [1, 21.6, -1], 0.7); jack(e, q, 8, [18, 0, 9], 0.2); pumpkin(q, 6, [-17, 0, 9], e.low); },
    (e, H) => {
      // A cauldron over a fire.
      const { kit: k } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 27);
      turned(q, "#1f2126", [[0.001, 5], [7, 5.6], [11.6, 11], [12, 16], [9.8, 21], [11.4, 22.8], [10, 22.8], [9, 21]], null, 24).disc("+59d63a", 9.4, [0, 20.6, 0], [-HALF, 0, 0], 22);
      for (const [x, z, r] of [[-3, 2, 2.4], [3.4, -1, 1.9], [0.6, 5, 1.5], [-5.4, -3, 1.4], [5.2, 4, 1.1]]) q.ball("+7be858", r, [x, 20.8, z], [1, 0.8, 1], 10, 8);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; q.rod("~5b4030", [Math.cos(a) * 11, 1, Math.sin(a) * 11], [Math.cos(a) * 2, 2.6, Math.sin(a) * 2], 1.2, 1, 6); flame(q, e.fire, 1.6, [Math.cos(a + 0.5) * 5, 1, Math.sin(a + 0.5) * 5]); }
    },
    (e, H) => { e.loose((k) => { ghost(k, H / 3.4, [0, H * 0.2, 0], [0, 0.35, 0], e.low); }, (o, t) => { o.position.y = Math.sin(t * 1.3) * H * 0.05; o.rotation.y = Math.sin(t * 0.6) * 0.25; }); },
  ],
  dead: [
    (e, H) => {
      // An altar in three steps.
      const { kit: k } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 60), cloth = ["#c2317f", "#6c3fb0", "#e07b1a"];
      [[44, 14, 30, 0], [34, 12, 20, -5], [24, 12, 10, -10]].forEach(([w, h, d, z], i) => { const y = [0, 14, 26][i]; q.box(cloth[i], [w, h, d], [0, y + h / 2, z]).box("#f4efe4", [w + 1, 1, d + 1], [0, y + h, z]); for (let n = 0; n < w / 4; n++) marigold(q, 1.7, [-w / 2 + 2 + n * 4, y + h - 1.4, z + d / 2 + 1], n); });
      skull(q, 6, [0, 38.6, -9.6]);
      for (const s of [-1, 1]) { candle(e, q, 1.5, 12, [s * 9.4, 38.6, -10]); candle(e, q, 1.5, 9, [s * 14, 26.6, -1.4]); candle(e, q, 1.6, 7, [s * 19, 14.6, 10]); marigold(q, 3, [s * 9, 28.6, 0], 1); marigold(q, 3.4, [s * 11, 17, 9.6], 2); }
      skull(q, 3.4, [-4.6, 14.6, 10]); skull(q, 3.4, [4.6, 14.6, 10]);
    },
    (e, H) => { const { kit: k } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 26); CUPS(at(q, [-7, 0, 0]), 7, 11, "~b4552c"); for (let i = 0; i < 12; i++) { const a = i * 2.39996, r = 6.6 * Math.sqrt(i / 12); marigold(q, 2.9, [-7 + Math.cos(a) * r, 14.4 - r * 0.45, Math.sin(a) * r], i); } candle(e, q, 2, 14, [6, 0, -3], "#e07b1a"); candle(e, q, 2, 9, [11, 0, 2], "#c2317f"); candle(e, q, 2, 6, [6, 0, 5], "#6c3fb0"); },
  ],
  diwali: [
    (e, H) => {
      // A brass lamp with five flames on a tall foot.
      const { kit: k } = e, q = at(k, [0, 0, 0], [0, 0, 0], H / 60);
      turned(q, GOLD, [[0.001, 0], [12, 0], [12, 1.6], [7, 4], [3, 7], [2, 12], [3.4, 15], [2, 18], [1.8, 27], [3.2, 30], [1.8, 33], [1.8, 40], [4, 43], [11.4, 46.4], [12, 48.4], [10, 48], [3, 45.6], [1.6, 47], [1.4, 53], [2.4, 55], [0.001, 60]], null, 24);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.6; q.add(GOLD, new k.T.ConeGeometry(2, 5, 6), k.matrix([Math.sin(a) * 12.4, 47.6, Math.cos(a) * 12.4], [HALF, 0, -a], [1, 1, 0.5])); flame(q, e.fire, 1.5, [Math.sin(a) * 13.4, 48.2, Math.cos(a) * 13.4]); }
      for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; marigold(q, 2.2, [Math.cos(a) * 13, 1.6, Math.sin(a) * 13], i); }
    },
    (e) => {
      // A rangoli with lamps around it (flat: its size does not follow H).
      const { kit: k } = e, R = 22;
      k.cyl("~f3efe6", R, R, 0.3, [0, 0.15, 0], [0, 0, 0], 40);
      [["~d6246e", 12, 0.82], ["~f59b1c", 12, 0.6], ["~2f8fd0", 8, 0.42], ["~3fae5a", 8, 0.27]].forEach(([c, n, f], i) => { for (let j = 0; j < Number(n); j++) { const a = ((j + (i % 2) / 2) / Number(n)) * TAU, r = R * Number(f); k.cyl(String(c), R * 0.115, R * 0.115, 0.3, [Math.cos(a) * r, 0.36 + i * 0.06, Math.sin(a) * r], [0, -a, 0], 14); k.add("~f3efe6", new k.T.CylinderGeometry(R * 0.045, R * 0.045, 0.3, 10), k.matrix([Math.cos(a) * r, 0.46 + i * 0.06, Math.sin(a) * r])); } });
      k.cyl("~f7d63f", R * 0.13, R * 0.13, 0.5, [0, 0.5, 0], [0, 0, 0], 18);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; diya(e, k, 2.7, [Math.sin(a) * (R + 1), 0.2, Math.cos(a) * (R + 1)], a); }
    },
  ],
};

/** Red paper lantern on a line. */
export function paperLantern(k: Kit, r: number, pos: Vec, low: boolean): void {
  const q = at(k, pos);
  q.add("+c9211b", new k.T.SphereGeometry(r, low ? 8 : 14, low ? 6 : 10), k.matrix([0, -r * 1.35, 0], [0, 0, 0], [1, 0.86, 1])).cyl(GOLD, r * 0.5, r * 0.5, r * 0.26, [0, -r * 0.5, 0], [0, 0, 0], 10).cyl(GOLD, r * 0.5, r * 0.5, r * 0.26, [0, -r * 2.2, 0], [0, 0, 0], 10);
  q.rod("#d11a1a", [0, -r * 2.3, 0], [0, -r * 3.5, 0], r * 0.09, r * 0.24, 6).rod("rubber", [0, 0, 0], [0, -r * 0.5, 0], r * 0.05, r * 0.05, 3);
}
/** A flag of a bunting between two points: "tri" pennant or "cut" paper with holes. */
export function flag(k: Kit, kind: "tri" | "cut", mat: string, a: Vec, b: Vec, h: number): void {
  const T = k.T, w = Math.hypot(b[0] - a[0], b[2] - a[2]), m = k.matrix([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [0, -Math.atan2(b[2] - a[2], b[0] - a[0]), 0]);
  if (kind === "tri") { k.add(mat, new T.ShapeGeometry(outline(T, [[-w / 2, 0], [0, -h], [w / 2, 0]])), m); return; }
  const s = outline(T, [[-w / 2, 0], [-w / 2, -h * 0.86], [-w / 4, -h], [0, -h * 0.86], [w / 4, -h], [w / 2, -h * 0.86], [w / 2, 0]]), hole = (pts: P2[]) => s.holes.push(new T.Path(pts.map(([x, y]) => new T.Vector2(x, y))));
  hole(starPts(h * 0.2, 0.5, 6).map(([x, y]): P2 => [x, y - h * 0.42]));
  for (const x of [-0.33, 0.33]) for (const y of [-0.2, -0.64]) hole(starPts(h * 0.09, 0.99, 4).map(([u, v]): P2 => [u + x * w, v + y * h]));
  for (const x of [-0.16, 0.16]) hole(starPts(h * 0.06, 0.99, 4).map(([u, v]): P2 => [u + x * w, v - h * 0.76]));
  k.add(mat, new T.ShapeGeometry(s), m);
}
