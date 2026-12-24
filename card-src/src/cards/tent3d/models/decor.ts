// Holiday decorations: strings of lamps, garlands and flags along the top of the tent,
// ornaments in the plants, something on the tank, what falls from the sky, and the
// pieces on the floor (shapes in festive.ts, which holiday when in ../decor.ts).
import type * as THREE from "three";
import type { Holiday } from "../decor";
import { Kit, seeded, srgb, type Materials, type Three, type Vec } from "../kit";
import { tankSize, type Item, type PotSpec, type Spec } from "../layout";
import type { BuildCtx, Frame, Part } from "../part";
import { at, bat, bow, egg, flag, FLOOR, HATS, heart, Lamps, marigold, ORNAMENTS, paperLantern, shamrock, star, topper, type Extra } from "./festive";

const GOLD = "*e3ad2b", FIR = ["=2f7a3d", "=256a34"];

/** Collects everything a decoration is made of and keeps its moving parts going. */
class Trim implements Extra {
  readonly kit: Kit;
  readonly group: THREE.Group;
  private readonly strings: Lamps[] = [];
  private readonly movers: ((t: number) => void)[] = [];
  private lit: THREE.MeshStandardMaterial | null = null;
  constructor(private readonly T: Three, private readonly M: Materials, readonly low: boolean) {
    this.kit = new Kit(T, M, low); this.group = new T.Group();
    this.group.userData.nopick = true;
  }
  get fire(): THREE.MeshStandardMaterial {
    return (this.lit ??= this.M.own({ color: 0xff9a26, emissive: 0xff7a0c, emissiveIntensity: 1, roughness: 0.6, side: this.T.DoubleSide }));
  }
  lamps(colors: readonly number[], r = 1, blink?: number, pace?: number): Lamps {
    const l = new Lamps(this.T, this.M, colors, r, blink, pace);
    this.strings.push(l);
    return l;
  }
  loose(draw: (k: Kit) => void, move: (o: THREE.Group, t: number) => void): void {
    const k = new Kit(this.T, this.M, this.low);
    draw(k);
    const o = k.build();
    this.movers.push((t) => move(o, t));
    this.group.add(o);
  }
  done(shadows: boolean): this {
    this.kit.build(this.group);
    if (!shadows) this.group.traverse((o) => { o.castShadow = false; });
    for (const l of this.strings) this.group.add(l.build(() => new Kit(this.T, this.M, this.low), this.low));
    this.tick(0);
    return this;
  }
  tick(t: number): void {
    for (const l of this.strings) l.tick(t);
    for (const m of this.movers) m(t);
    if (this.lit) this.lit.emissiveIntensity = 0.95 + 0.25 * Math.sin(t * 9) * Math.sin(t * 5.3 + 1) + 0.1 * Math.sin(t * 17);
  }
}

// ── along the top ─────────────────────────────────────────────────────────────
interface Top {
  lamps: readonly number[];
  /** A flag every 12 cm. */
  flags?: { kind: "tri" | "cut"; colors: readonly string[] };
  garland?: "fir" | "marigold" | "tinsel";
  /** Hangs on a thread every `step` cm, `drop` [least, more] cm below the edge. */
  hang?: { step: number; drop: readonly [number, number]; r: number; draw: (k: Kit, r: number, i: number, low: boolean) => void };
  /** Short strings of lamps hanging down from the edge. */
  curtain?: boolean;
  web?: boolean;
  star?: boolean;
  fall?: { n: number; colors: readonly number[]; speed: number };
}
const ORN = (h: Holiday) => (k: Kit, r: number, i: number, low: boolean): void => ORNAMENTS[h](k, r, i, low);
const TOPS: Record<Holiday, Top> = {
  christmas: { lamps: [0xffd23f, 0xff3b30, 0x37a0ff, 0x35d05a], garland: "fir", hang: { step: 17, drop: [1.5, 3], r: 1.9, draw: ORN("christmas") }, star: true, fall: { n: 230, colors: [0xffffff, 0xdcebf7], speed: 15 } },
  newyear: { lamps: [0xffe2a0, 0xffffff, 0xffc84a], garland: "tinsel", hang: { step: 15, drop: [5, 26], r: 3, draw: (k, r, i) => star(k, i % 2 ? GOLD : "*c9ced6", r, [0, -r, 0], [0, i * 0.9, 0]) }, fall: { n: 170, colors: [0xf2c14a, 0xd9dee6, 0x9a63e8, 0xffffff], speed: 20 } },
  lunar: { lamps: [0xffc04a, 0xff5a3c], hang: { step: 26, drop: [2, 7], r: 5, draw: (k, r, _i, low) => paperLantern(k, r, [0, 0, 0], low) } },
  valentine: { lamps: [0xff5d8f, 0xffd0de, 0xff2f55], hang: { step: 11, drop: [2, 13], r: 3, draw: (k, r, i) => heart(k, ["*e0245e", "#f58fb0", "#f7f2f4", "*b3122c"][i % 4], r, [0, -r, 0], [0, i * 0.5, 0]) }, fall: { n: 46, colors: [0xf58fb0, 0xf9c3d3, 0xe0506f], speed: 9 } },
  patrick: { lamps: [0x3ddc6b, 0xeafff0, 0xffc04a], flags: { kind: "tri", colors: ["=1f9e4a", "=f3f5f1", "=ef8a1f"] }, hang: { step: 24, drop: [14, 22], r: 3.4, draw: (k, r) => shamrock(k, "#35b85f", r, [0, -r, 0], [0, 0.4, 0]) } },
  easter: { lamps: [0xffe39a, 0xffb3cf, 0xaee3ff, 0xc3f0b0], flags: { kind: "tri", colors: ["=f6a5c0", "=f7e27a", "=8fc9f2", "=a8dfa0", "=c5a7ec"] }, hang: { step: 24, drop: [13, 18], r: 2.6, draw: (k, r, i, low) => ORNAMENTS.easter(k, r * 1.25, i, low) } },
  eid: { lamps: [0xffd98a, 0xffb84a], garland: "tinsel", hang: { step: 13, drop: [5, 24], r: 3.2, draw: ORN("eid") } },
  halloween: { lamps: [0xff7a1a, 0x9a4dff], flags: { kind: "tri", colors: ["=ee7a14", "=231a2d", "=6c3aa8"] }, hang: { step: 30, drop: [15, 38], r: 8, draw: (k, r, i) => bat(k, r * (0.75 + (i % 3) * 0.16), [0, -r * 0.3, 0], [0.1, 0.5 - (i % 4) * 0.3, 0.1 * (i % 2 ? 1 : -1)]) }, web: true },
  dead: { lamps: [0xffb347, 0xff6fae, 0x6fd6d0], flags: { kind: "cut", colors: ["=e2468c", "=6c3fb0", "=f28a12", "=2fa3c7", "=f2c52c", "=3fae5a"] }, garland: "marigold" },
  diwali: { lamps: [0xffc45a, 0xffa030], garland: "marigold", curtain: true },
};

interface Edge { a: Vec; b: Vec; len: number }
/** The four edges at the top (or, without a tent, along the frame on the floor), from the front left round to the left. */
function edgesOf({ tent: { w, d, h, style } }: Spec): Edge[] {
  const X = w / 2 + 2, Z = d / 2 + 2, y = style === "room" ? 2.4 : h + 1.4, c: Vec[] = [[-X, y, Z], [X, y, Z], [X, y, -Z], [-X, y, -Z]];
  return c.map((a, i) => { const b = c[(i + 1) % 4]; return { a, b, len: Math.hypot(b[0] - a[0], b[2] - a[2]) }; });
}
/** A point `u` 0…1 along an edge, on a line that hangs through between hooks about 45 cm apart. */
function along(e: Edge, u: number, sag: number): Vec {
  const n = Math.max(1, Math.round(e.len / 45)), v = (u * n) % 1;
  return [e.a[0] + (e.b[0] - e.a[0]) * u, e.a[1] - sag * 4 * v * (1 - v), e.a[2] + (e.b[2] - e.a[2]) * u];
}

function cord(k: Kit, e: Edge, sag: number): void {
  const n = Math.max(1, Math.round(e.len / 45)) * (sag ? 5 : 1);
  for (let i = 0; i < n; i++) k.rod("cable", along(e, i / n, sag), i === n - 1 ? e.b : along(e, (i + 1) / n, sag), 0.22, 0.22, 4);
}

export interface DecorPart { group: THREE.Group; tick(f: Frame): void; /** Something falls: needs every frame. */ falls: boolean }

export function buildDecor(T: Three, M: Materials, spec: Spec, low: boolean): DecorPart {
  const h = spec.decor as Holiday, top = TOPS[h], t = new Trim(T, M, low), k = t.kit, rnd = seeded(21), tent = spec.tent, room = tent.style === "room";
  const edges = edgesOf(spec), round = edges.reduce((a, e) => a + e.len, 0), wide = Math.max(1, round / 620), threads: number[] = [];
  const lamps = t.lamps(top.lamps, low ? 1.1 : 0.95), sag = room ? 0 : top.flags ? 4 : 7;
  for (const e of edges) {
    const every = (step: number, f: (u: number, i: number) => void): void => { const n = Math.max(1, Math.round(e.len / step)); for (let i = 0; i < n; i++) f((i + 0.5) / n, i); };
    // Lamps on the garland or, without one, on a cord.
    every(11 * wide, (u) => { const p = along(e, u, sag); lamps.put([p[0], p[1] - (top.garland === "fir" ? 0.4 : 1.4), p[2]]); });
    if (!top.garland) cord(k, e, sag);
    if (room) continue;
    if (top.garland === "fir") every((low ? 5 : 2.5) * wide, (u, i) => {
      const p = along(e, u, sag), g = new T.OctahedronGeometry(1.75, 0);
      for (let q = 0; q < (low ? 2 : 3); q++) k.add(FIR[(i + q) % 2], g, k.matrix(p, [rnd() * 3, rnd() * 3, rnd() * 3], [0.62, 2.1 * wide ** 0.5, 0.62]));
    });
    else if (top.garland === "marigold") every((low ? 8 : 4.6) * wide, (u, i) => marigold(k, 2.3, along(e, u, sag), i));
    else if (top.garland === "tinsel") every((low ? 6 : 2.4) * wide, (u, i) => k.add(i % 3 ? GOLD : "*c9ced6", new T.OctahedronGeometry(1.5, 0), k.matrix(along(e, u, sag), [rnd() * 3, rnd() * 3, rnd() * 3], [0.45, 2.2, 0.45])));
    if (top.flags) {
      const { kind, colors } = top.flags, n = Math.max(2, Math.round(e.len / (kind === "cut" ? 15 : 11.5) / wide));
      for (let i = 0; i < n; i++) flag(k, kind, colors[i % colors.length], along(e, (i + 0.06) / n, sag), along(e, (i + 0.94) / n, sag), kind === "cut" ? 12 : 11);
    }
    if (top.hang) {
      const { step, drop, r, draw } = top.hang;
      every(step * wide, (u, i) => { const p = along(e, u, sag), y = p[1] - drop[0] - drop[1] * ((i * 0.618 + 0.2) % 1); threads.push(p[0], p[1], p[2], p[0], y, p[2]); draw(at(k, [p[0], y, p[2]], [0, -Math.atan2(e.b[2] - e.a[2], e.b[0] - e.a[0]), 0]), r, i, low); });
    }
    if (top.curtain) every(12 * wide, (u, i) => { const p = along(e, u, 0), n = 3 + ((i * 5) % 4); threads.push(p[0], p[1], p[2], p[0], p[1] - n * 7, p[2]); for (let q = 1; q <= n; q++) lamps.put([p[0], p[1] - q * 7, p[2]], q + i); });
    if (top.garland === "fir") for (let i = 0, n = Math.max(1, Math.round(e.len / 45)); i < n; i++) if (i || !low) bow(k, "*c81624", 4.6, along(e, i / n, sag), [0, i ? -Math.atan2(e.b[2] - e.a[2], e.b[0] - e.a[0]) : 0.78, 0]);
  }
  if (!room) {
    // Down the two poles at the front.
    const X = tent.w / 2 + 0.9, Z = tent.d / 2 + 0.9;
    for (const x of [-X, X]) {
      const step = top.garland === "fir" ? 5 : 6.5, n = Math.round(tent.h / step);
      for (let i = 0; i < n; i++) {
        const a = i * 1.05, y = tent.h - i * step - 3, p: Vec = [x + Math.cos(a) * 1.9, y, Z + Math.sin(a) * 1.9];
        if (i % 2 === 0) lamps.put(p, i >> 1);
        if (top.garland === "fir") for (let q = 0; q < (low ? 1 : 3); q++) k.add(FIR[q % 2], new T.OctahedronGeometry(1.6, 0), k.matrix([x + Math.cos(a + q * 0.35) * 1.7, y - q * 1.7, Z + Math.sin(a + q * 0.35) * 1.7], [rnd() * 3, rnd() * 3, rnd() * 3], [0.7, 2, 0.7]));
        else if (top.garland === "marigold" && i % 2) marigold(k, 2, p, i);
      }
    }
    const mid: Vec = [0, tent.h + 5, tent.d / 2 + 2.4];
    if (top.star) star(k, "+ffc93c", 8.5, mid);
    else if (h === "easter") egg(k, 5, "#f6a5c0", "#ffffff", [0, tent.h, tent.d / 2 + 2.6], [0, 0, 0], low);
    if (top.web) web(threads, tent);
  }
  if (threads.length) { const l = k.lines("rope", threads); t.group.add(l); }
  t.done(false);
  const fall = top.fall && !low ? new Falling(T, M, spec, top.fall) : null;
  if (fall) t.group.add(fall.points);
  return { group: t.group, falls: !!fall, tick(f) { t.tick(f.t); fall?.tick(f.t, f.air); } };
}

/** Cobwebs in two upper corners. */
function web(out: number[], { w, d, h }: Spec["tent"]): void {
  const R = Math.min(38, w * 0.32, h * 0.25);
  for (const [cx, cz, sx] of [[-w / 2, d / 2 + 0.6, 1], [w / 2, -d / 2 + 0.6, -1]]) {
    const p = (a: number, r: number): Vec => [cx + sx * Math.cos(a) * r, h - Math.sin(a) * r, cz], rays = [0.06, 0.4, 0.78, 1.16, 1.5];
    for (const a of rays) out.push(...p(a, 0), ...p(a, R * (a > 0.3 && a < 1.3 ? 1 : 0.92)));
    for (let q = 1; q <= 5; q++) for (let i = 1; i < rays.length; i++) { const r = (R * q) / 5.4, m = (rays[i - 1] + rays[i]) / 2; out.push(...p(rays[i - 1], r), ...p(m, r * 0.86), ...p(m, r * 0.86), ...p(rays[i], r)); }
  }
}

/** Snow, confetti or petals around the tent (never inside it). */
class Falling {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly from: { x: number; z: number; s: number }[] = [];
  private readonly top: number;
  constructor(T: Three, M: Materials, spec: Spec, private readonly look: NonNullable<Top["fall"]>) {
    const { w, d, h, style } = spec.tent, rnd = seeded(3), n = Math.round(look.n * Math.min(2, Math.max(0.6, (w + d) / 240)));
    this.top = h + 40;
    this.pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3), rgb = look.colors.map((c) => srgb(T, c));
    for (let i = 0; i < n; i++) {
      let x = (rnd() * 2 - 1) * (w / 2 + 75), z = (rnd() * 2 - 1) * (d / 2 + 75);
      if (style !== "room" && Math.abs(x) < w / 2 + 4 && Math.abs(z) < d / 2 + 4) { if (rnd() < 0.5) z = (z < 0 ? -1 : 1) * (d / 2 + 5 + rnd() * 68); else x = (x < 0 ? -1 : 1) * (w / 2 + 5 + rnd() * 68); }
      this.from.push({ x, z, s: 0.7 + rnd() * 0.6 });
      const c = rgb[i % rgb.length]; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos, 3)); g.setAttribute("color", new T.BufferAttribute(col, 3));
    this.points = new T.Points(g, M.get("flake"));
    this.points.frustumCulled = false; this.points.renderOrder = 3; this.points.userData.nopick = true;
  }
  tick(t: number, on: boolean): void {
    this.points.visible = on;
    if (!on) return;
    this.from.forEach(({ x, z, s }, i) => {
      const ph = (i * 0.6180339 + (t * this.look.speed * s) / this.top) % 1, a = t * s + i;
      this.pos[i * 3] = x + Math.sin(a) * 3.5; this.pos[i * 3 + 1] = this.top * (1 - ph); this.pos[i * 3 + 2] = z + Math.cos(a * 0.8) * 3.5;
    });
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// ── in the plants and on the tank ─────────────────────────────────────────────
/** What an item wears, or null: it is added to the item, so it goes where the item goes. */
export function dress(T: Three, M: Materials, item: Item, h: Holiday, low: boolean): THREE.Group | null {
  if (item.tank) {
    const hat = HATS[h], s = tankSize(item.tank);
    if (!hat) return null;
    const t = new Trim(T, M, low), kind = item.tank.kind, r = Math.min(8, Math.min(s.w, s.d) * 0.2), y = s.h + (kind === "ibc" ? 12 : 1.5) + (kind === "box" ? 2 : kind === "can" || kind === "ibc" ? 0 : 1.3);
    hat(at(t.kit, [s.w * 0.24, y, s.d * 0.24], [0, 0.4, 0]), r, t);
    return t.done(true).group;
  }
  if (!item.pot || !wears(item)) return null;
  const t = new Trim(T, M, low);
  hangIn(t, item.pot, h);
  return t.done(false).group;
}
/** Only plants with branches carry ornaments. */
export const wears = (i: Item): boolean => !!i.tank || (!!i.pot && ["flower", "veg", "tomato"].includes(i.pot.plant) && i.pot.height >= 18);

function hangIn(t: Trim, p: PotSpec, h: Holiday): void {
  const { kit: k, low } = t, H = p.height, tomato = p.plant === "tomato", R = Math.min(p.spread, Math.max(6, H * (tomato ? 0.32 : p.flat ? 0.75 : 0.42)));
  const r = Math.max(1.3, Math.min(3, 1 + H * 0.016)), n = Math.round(Math.max(4, Math.min(low ? 6 : 12, H / 6)) * (p.flat ? 1.2 : 1)), thread: number[] = [];
  for (let i = 0; i < n; i++) {
    // Flat canopies carry them round the rim, others in a spiral from below up to the tip.
    const f = (i + 0.5) / n, a = i * 2.39996 + p.n, q = p.flat ? R * (0.72 + 0.28 * ((i * 0.618) % 1)) : R * (1.02 - 0.72 * f), y = p.flat ? H * (0.72 + 0.12 * ((i * 0.38) % 1)) : H * (0.3 + 0.55 * f), pos: Vec = [Math.cos(a) * q, y, Math.sin(a) * q];
    thread.push(pos[0], y + r * 0.9, pos[2], pos[0], y, pos[2]);
    ORNAMENTS[h](at(k, pos), r, i + p.n, low);
  }
  if (!low) t.group.add(k.lines("rope", thread));
  topper(at(k, [0, H - (p.plant === "flower" ? 0 : 1), 0]), h, Math.max(3, Math.min(7, H * 0.085)), t);
}

// ── on the floor ──────────────────────────────────────────────────────────────
export function buildPiece(c: BuildCtx): Part {
  const { name, n, h } = c.item.decor!, t = new Trim(c.T, c.M, c.low);
  FLOOR[name][n - 1]?.(t, h);
  t.done(true);
  const group = t.group;
  group.userData.nopick = false;
  return { group, top: h + 4, tick: (f: Frame) => t.tick(f.t) };
}
