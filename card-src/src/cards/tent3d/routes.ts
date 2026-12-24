// The way of every hose, pipe, air line and cable, laid like an installer would: only
// straight runs and right angles, lines side by side in lanes, along the walls and in
// the aisles between the rows, never under a plant that is not theirs. Pure: points
// in cm; models/water.ts makes the tubes.
//
// Hoses: a row of pumps -> one ribbon into the tent -> along the wall -> the aisle
// behind the row -> up the pot's back. The lanes are ordered by where the lines go
// (front row first), so in the standard layout no line crosses another.
// Cables: from the strip around the back of the tent, or along the edges inside.
import { lookInfo } from "./catalog";
import { FOOT, sizeOf, tankSize, type Item, type Link, type P3, type Spec } from "./layout";
import { gasSize } from "./models/co2";
import { isStanding, plugOf } from "./models/fans";

export interface Route { link: Link; pts: P3[] }
export interface Foot { x: number; z: number; w: number; d: number }

/** Heights above the floor, distance between two lanes. */
const HOSE_Y = 1.1, CABLE_Y = 0.45, LANE = 1.9;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const turned = (i: Item, x: number, z: number): [number, number] => { const c = Math.cos(i.place.ry), s = Math.sin(i.place.ry); return [i.place.x + x * c + z * s, i.place.z - x * s + z * c]; };

/** Floor an item covers, as a box along the axes. */
export function footOf(i: Item): Foot | null {
  let size: [number, number];
  if (i.tank) { const t = tankSize(i.tank); size = [t.w, t.d]; } else if (i.gas) size = gasSize(i.gas).foot; else if (i.kind === "pot") { const q = i.pot!; if (q.site === "cup") return null; const r = (q.r + q.tray) * 2; size = [r, r]; } else if (i.kind === "device" && i.model !== "light") size = sizeOf(i.model!, i.look);
  else if (i.kind === "strip" || i.kind === "station") size = FOOT[i.kind];
  else if (i.kind === "fan" && isStanding(i.fan)) size = FOOT[i.fan];
  else return null;
  if (i.place.y > 30 && i.kind !== "fan" && i.kind !== "pot") return null;
  const c = Math.abs(Math.cos(i.place.ry)), s = Math.abs(Math.sin(i.place.ry));
  return { x: i.place.x, z: i.place.z, w: size[0] * c + size[1] * s, d: size[0] * s + size[1] * c };
}

// ── hoses ─────────────────────────────────────────────────────────────────────
interface Goal { link: Link; s: number; q: number; r: number; y: number; h: number; port?: { y: number; wall: boolean }; aisle: number }
interface Line { key: string; src: Item; back: boolean; kind: Link["kind"]; goals: Goal[] }

/** Looking at one wall from outside: s runs into the tent, q along the wall. */
interface Frame { lateral: boolean; half: number; span: number; s(x: number, z: number): number; q(x: number, z: number): number; at(s: number, q: number, y: number): P3 }
function frameOf(w: number, d: number, side: number): Frame {
  const n = side % 2 ? 1 : -1; // 0 left, 1 right, 2 back, 3 front
  return side < 2
    ? { lateral: true, half: w / 2, span: d / 2, s: (x) => -x * n, q: (_x, z) => z, at: (s, q, y) => [-s * n, y, q] }
    : { lateral: false, half: d / 2, span: w / 2, s: (_x, z) => -z * n, q: (x) => x, at: (s, q, y) => [q, y, -s * n] };
}
const sideOf = (w: number, d: number, x: number, z: number): number => {
  if (x < -w / 2) return 0;
  if (x > w / 2) return 1;
  if (z > d / 2) return 3;
  if (z < -d / 2) return 2;
  const gap = [x + w / 2, w / 2 - x, z + d / 2, d / 2 - z];
  return gap.indexOf(Math.min(...gap));
};

function hoses(spec: Spec, at: Map<string, Item>): Route[] {
  const { w, d } = spec.tent, out: Route[] = [], walls: Line[][] = [[], [], [], []];
  const bed = at.get("bed")?.bed;
  let over = 0;
  for (const link of spec.links) {
    if (link.kind === "cable") continue;
    const a = at.get(link.from), b = at.get(link.to);
    if (!b || (!a && link.from !== "tray")) continue;
    if (a?.pot && b.pot) { const p = betweenPots(a, b, link.low ?? 6); if (p) out.push({ link, pts: p }); continue; }
    if (b.ring) { if (a?.gas) out.push({ link, pts: toRing(a, b, w, d) }); continue; }
    const back = b.kind === "tank" && (!a || a.kind === "pot" || a.kind === "bed"), src = back ? b : a!, goal = back ? a : b;
    if (goal && goal.kind !== "pot" && goal.kind !== "bed") { out.push(...beside(link, a!, b, portsOf(a!) ?? portsOf(b) ? over++ : 0, [w, d])); continue; }
    const side = sideOf(w, d, src.place.x, src.place.z), f = frameOf(w, d, side), key = `${link.device}|${link.kind}`;
    let line = walls[side].find((l) => l.key === key && l.back === back);
    if (!line) walls[side].push((line = { key, src, back, kind: link.kind, goals: [] }));
    if (goal?.pot) line.goals.push({ link, s: f.s(goal.place.x, goal.place.z), q: f.q(goal.place.x, goal.place.z), r: goal.pot.r + goal.pot.tray, y: goal.place.y, h: goal.pot.h, aisle: 0 });
    else { const p = link.at!; line.goals.push({ link, s: f.s(p[0], p[2]), q: f.q(p[0], p[2]), r: 0, y: 0, h: 0, port: { y: p[1], wall: bed?.system === "raft" || bed?.system === "aero" }, aisle: f.q(p[0], p[2]) }); }
  }
  walls.forEach((lines, side) => { if (lines.length) out.push(...ribbon(lines, frameOf(w, d, side), spec)); });
  return out;
}

/** All lines that enter through one wall. */
function ribbon(lines: Line[], f: Frame, spec: Spec): Route[] {
  // The rows of plants as seen from this wall, and the aisle behind each.
  const pots = spec.items.filter((i) => i.pot && i.pot.site !== "cup").map((i) => ({ s: f.s(i.place.x, i.place.z), q: f.q(i.place.x, i.place.z), r: i.pot!.r + i.pot!.tray })).sort((a, b) => a.q - b.q);
  const rows: { lo: number; hi: number }[] = [];
  for (const p of pots) { const r = rows[rows.length - 1]; if (r && p.q - (r.lo + r.hi) / 2 < p.r * 1.2) { r.lo = Math.min(r.lo, p.q - p.r); r.hi = Math.max(r.hi, p.q + p.r); } else rows.push({ lo: p.q - p.r, hi: p.q + p.r }); }
  rows.forEach((row, n) => {
    const mine = (g: Goal) => !g.port && g.q >= row.lo && g.q <= row.hi, near = (l: Line) => Math.min(...l.goals.filter(mine).map((g) => g.s));
    const users = lines.filter((l) => l.goals.some(mine)).sort((a, b) => near(a) - near(b)), gap = row.lo - (n ? rows[n - 1].hi : -f.span);
    // The line to the nearest plant runs next to the row: the others pass behind it.
    users.forEach((l, k) => { for (const g of l.goals) if (mine(g)) g.aisle = row.lo - Math.min(2.4 + LANE * k, (Math.max(1, gap) * (k + 1)) / (users.length + 1)); });
  });
  const first = (l: Line) => Math.max(...l.goals.map((g) => g.aisle));
  lines.sort((a, b) => first(b) - first(a));
  const N = lines.length, room = Math.min(20, ...pots.map((p) => p.s - p.r + f.half)), step = N > 1 ? clamp((room - 4) / (N - 1), 0.9, LANE) : LANE;
  const nose = (l: Line) => f.q(...turned(l.src, 0, FRONT(l.src))), ahead = lines.filter((l) => l.src.kind !== "tank" && nose(l) + 2 > f.span - 3), front = Math.max(f.span, ...ahead.map(nose)) + 2.5;
  return lines.flatMap((l, i) => {
    const lane = -f.half + 2.6 + (N - 1 - i) * step, side = Math.min(-f.half - 3.4 - i * LANE, 0), Y = l.kind === "pipe" ? 1.6 : HOSE_Y, head: P3[] = [];
    let q: number;
    const p = l.src.place, qa = f.q(p.x, p.z);
    if (l.src.tank) {
      const t = tankSize(l.src.tank), along = f.lateral ? t.d : t.w, across = f.lateral ? t.w : t.d;
      const sa = f.s(p.x, p.z) + across / 2; q = qa + along * (l.back ? -0.32 : 0.22);
      const go = sa < -f.half ? Math.min(sa + 2.6, -f.half - 1.5) : sa + 2.6;
      head.push(f.at(sa - 3, q, p.y + 7), f.at(go, q, p.y + 7), f.at(go, q, Y));
      if (Math.abs(q) > f.span - 3) { const e = clamp(q, 3 - f.span, f.span - 3 - i * LANE); head.push(f.at(side, q, Y), f.at(side, e, Y)); q = e; }
    } else {
      const y = l.kind === "air" ? 4.6 : 5.4, n = turned(l.src, 0, FRONT(l.src)), s0 = f.s(...n), q0 = f.q(...n), inside = s0 > -f.half;
      head.push(f.at(s0, q0, p.y + y));
      q = ahead.includes(l) ? front + (N - 1 - i) * LANE : clamp(q0 + 2.5, 3 - f.span, Infinity);
      head.push(f.at(s0, q, p.y + y), f.at(s0, q, Y));
      if (q > f.span - 3 && !inside) { const e = Math.max(3 - f.span, f.span - 3 - i * LANE); head.push(f.at(side, q, Y), f.at(side, e, Y)); q = e; }
    }
    return l.goals.map((g): Route => {
      // On a table the lines climb the wall and run over its top.
      const Yi = g.port || g.y < 2 ? Y : g.y + Y, pts: P3[] = [...head, f.at(lane, q, Y), f.at(lane, q, Yi), f.at(lane, g.aisle, Yi)];
      if (g.port) {
        if (g.port.wall) {
          pts.push(f.at(lane, g.aisle, g.port.y + (l.kind === "pipe" ? 0 : 2)), f.at(Math.max(lane, g.s) + 4, g.aisle, g.port.y + (l.kind === "pipe" ? 0 : 2)));
          if (l.kind !== "pipe") pts.push(f.at(Math.max(lane, g.s) + 4, g.aisle, g.port.y - 2));
        } else pts.push(f.at(g.s, g.aisle, Y), f.at(g.s, g.aisle, g.port.y));
      } else {
        const s = g.s + (l.kind === "air" ? 1 : l.kind === "hose" ? -1 : 0) * Math.min(4, g.r * 0.3), up = Math.max(g.aisle, g.q - g.r - 1.1), top = g.link.low === undefined ? g.y + g.h + 3 : g.y + g.link.low;
        pts.push(f.at(s, g.aisle, Yi), f.at(s, up, Yi), f.at(s, up, top));
        if (g.link.low === undefined) pts.push(f.at(s, g.q - g.r * 0.55, top), f.at(s, g.q - g.r * 0.55, top - 2.4)); else pts.push(f.at(s, g.q - g.r * 0.7, top));
      }
      return { link: g.link, pts: l.back ? pts.reverse() : pts };
    });
  });
}
/** Where a pump's hose leaves it, in front of its middle. */
const FRONT = (i: Item): number => (i.model === "airpump" ? 7.4 : i.model === "pump" ? 8.8 : 0);

function betweenPots(a: Item, b: Item, low: number): P3[] | null {
  const dx = b.place.x - a.place.x, dz = b.place.z - a.place.z, len = Math.hypot(dx, dz), p = a.pot!.r * 0.84, q = b.pot!.r * 0.84;
  if (len < a.pot!.r + b.pot!.r + 1) return null;
  return [[a.place.x + (dx / len) * p, a.place.y + low, a.place.z + (dz / len) * p], [b.place.x - (dx / len) * q, b.place.y + low, b.place.z - (dz / len) * q]];
}

/** From the flow meter down to the floor, into the tent at the nearest pole, up that pole and over to the ring. */
function toRing(a: Item, b: Item, w: number, d: number): P3[] {
  const o = gasSize(a.gas!).out, [x, z] = turned(a, o[0], o[2]), [ex, ez] = turned(a, o[0] + 3, o[2]), f = frameOf(w, d, sideOf(w, d, a.place.x, a.place.z)), y = b.place.y, R = b.ring!;
  const s = f.s(ex, ez), q = f.q(ex, ez), pole = (f.span - 3.6) * Math.sign(q || 1), lane = 3.6 - f.half, half = (f.lateral ? R.w : R.d) / 2, side = (f.lateral ? R.d : R.w) / 2;
  const outside = Math.min(s, -f.half - 5), into = Math.max(-side * 0.5, Math.min(side * 0.5, pole));
  return [[x, a.place.y + o[1], z], [ex, a.place.y + o[1], ez], f.at(s, q, 0.6), f.at(outside, q, 0.6), f.at(outside, pole, 0.6), f.at(lane, pole, 0.6), f.at(lane, pole, y), f.at(lane, into, y), f.at(-half, into, y)];
}

/** Where hoses to the tank leave a device. */
const portsOf = (i: Item): readonly P3[] | undefined => (i.model ? lookInfo(i.model, i.look ?? "")?.ports : undefined);
/** Between the tank and what stands around it. `lane`: how many devices have their hoses there already. */
function beside(link: Link, a: Item, b: Item, lane: number, [w, d]: [number, number]): Route[] {
  const tank = a.tank ? a : b, dev = a.tank ? b : a, t = tankSize(tank.tank!), T = tank.place, p = dev.place, top = T.y + t.h + 6;
  const x = clamp(p.x, T.x - t.w / 2 + 4, T.x + t.w / 2 - 4), z = clamp(p.z, T.z - t.d / 2 + 4, T.z + t.d / 2 - 4);
  const ports = portsOf(dev);
  if (ports) {
    // Up, over the rim and into the water; each further device a step higher, so that the lines run side by side.
    const deep = T.y + t.h * 0.55, spots = ports.map(([px, , pz]) => turned(dev, px, pz)), level = (z: number): number => clamp(z, T.z - t.d / 2 + 4, T.z + t.d / 2 - 4);
    // Far away, or with the tent in between: down to the floor, around the tent and up the tank's side.
    const tent: Foot = { x: 0, z: 0, w, d }, last = spots[0][1];
    if (Math.abs(p.x - T.x) > 190 || crosses([p.x, last], [T.x, last], tent) || crosses([T.x, last], [T.x, T.z], tent)) {
      const dir = Math.sign(T.x - p.x) || -1, dev0 = footOf(dev), half = dev0 ? dev0.w / 2 : 12;
      return ports.map(([, py], k) => {
        const n = lane * 2 + k, [cx, cz] = spots[k], ring = new Ring(w, d, 7 + n * LANE), y0 = p.y + py, out = p.x + dir * (half + 2.4 + k * LANE), away = Math.sign(-T.x) || 1;
        const tz = T.z + (k - (ports.length - 1) / 2) * 6 - t.d * 0.2, side = T.x + away * (t.w / 2 + 2.4 + n * LANE), rim = Math.max(top, 14) + n * 0.8, from: P2 = [out, cz], a0 = ring.on(...from), b0 = ring.on(side, tz);
        const pts: P3[] = [[cx, y0, cz], [cx, y0 + 5, cz], [out, y0 + 5, cz], ...([from, a0, ...ring.between(a0, b0), b0, [side, tz]] as P2[]).map(([x, z]): P3 => [x, HOSE_Y, z]), [side, rim, tz], [T.x + away * t.w * 0.2, rim, tz], [T.x + away * t.w * 0.2, deep, tz]];
        return { link, pts: ports.length > 1 && !k ? pts.reverse() : pts };
      });
    }
    return ports.map(([, py], k) => {
      const [cx, cz] = spots[k], twin = spots.findIndex((q) => Math.abs(q[1] - cz) < LANE), high = Math.max(top, p.y + py + 5) + (lane * 2 + (k > twin ? 1 : 0)) * LANE;
      const side = Math.sign(cx - T.x || -1), to = T.x + side * Math.max(-t.w * 0.3, t.w * 0.22 - (lane * 2 + (k > twin ? 1 : 0)) * LANE), into = level(cz);
      const pts: P3[] = Math.abs(cx - T.x) < t.w / 2 - 3 ? [[cx, p.y + py, cz], [cx, high, cz], [cx, high, T.z + (k - (ports.length - 1) / 2) * 6], [cx, deep, T.z + (k - (ports.length - 1) / 2) * 6]] : [[cx, p.y + py, cz], [cx, high, cz], [to, high, cz], [to, high, into], [to, deep, into]];
      // Of two hoses the first brings the water.
      return { link, pts: ports.length > 1 && !k ? pts.reverse() : pts };
    });
  }
  // Pumps and air pumps: straight back to the tank's front when they stand before it.
  const before = p.z > T.z + t.d / 2, air = dev.model === "airpump", y = p.y + (air ? 4.6 : 5.4);
  let pts: P3[];
  if (before) {
    const edge = T.z + t.d / 2, turn = edge + 2.2 + Math.min(4, Math.abs(p.x - x) * 0.04), rear = p.z - (air ? 4.4 : 7);
    pts = [[p.x, y, rear], [p.x, y, turn], [x, y, turn], ...(air ? ([[x, top, turn], [x, top, edge - 5], [x, T.y + 5, edge - 5]] as P3[]) : ([[x, y, edge - 3]] as P3[]))];
  } else {
    const edge = T.x + Math.sign(p.x - T.x || 1) * (t.w / 2 - 3);
    pts = [[p.x, y, p.z], [p.x, HOSE_Y, p.z], [p.x, HOSE_Y, z], [edge, HOSE_Y, z], [edge, 6, z]];
  }
  return [{ link, pts: a.tank ? pts.reverse() : pts }];
}

// ── cables ────────────────────────────────────────────────────────────────────
/** Middle of outlet n on its strip, and the strip's size. */
export function outletSpot(n: number, total: number): { x: number; z: number; len: number; wide: number; per: number; rows: number } {
  const rows = total > 5 ? 2 : 1, per = Math.ceil(total / rows), i = clamp(n - 1, 0, total - 1);
  const len = per * 7.4 + 10, wide = rows * 8 + 2.5;
  return { x: -len / 2 + 12.5 + (i % per) * 7.4, z: rows === 1 ? 0 : (Math.floor(i / per) - 0.5) * 8, len, wide, per, rows };
}

type P2 = [number, number];
/** The rectangle `m` outside the tent (inside when negative), and ways along it. */
class Ring {
  readonly X: number;
  readonly Z: number;
  constructor(w: number, d: number, m: number) { this.X = Math.max(4, w / 2 + m); this.Z = Math.max(4, d / 2 + m); }
  /** Nearest point on it. */
  on(x: number, z: number): P2 {
    const { X, Z } = this;
    if (Math.abs(x) >= X || Math.abs(z) >= Z) return [clamp(x, -X, X), clamp(z, -Z, Z)];
    return X - Math.abs(x) < Z - Math.abs(z) ? [X * Math.sign(x || 1), z] : [x, Z * Math.sign(z || -1)];
  }
  /** Distance along it from the front right corner, towards the back. */
  private t([x, z]: P2): number {
    const { X, Z } = this;
    if (x >= X - 1e-6) return Z - z;
    if (z <= -Z + 1e-6) return 2 * Z + X - x;
    if (x <= -X + 1e-6) return 2 * Z + 2 * X + z + Z;
    return 4 * Z + 2 * X + x + X;
  }
  /** Corners passed on the way from a to b; the front of the tent only when it is much shorter. */
  between(a: P2, b: P2): P2[] {
    const { X, Z } = this, C: [number, P2][] = [[0, [X, Z]], [2 * Z, [X, -Z]], [2 * Z + 2 * X, [-X, -Z]], [4 * Z + 2 * X, [-X, Z]]], full = 4 * (X + Z), ta = this.t(a), tb = this.t(b);
    const up = C.map(([t, p]): [number, P2] => [(t - ta + full) % full, p]).filter(([t]) => t > 1e-6 && t < (tb - ta + full) % full - 1e-6).sort((p, q) => p[0] - q[0]).map(([, p]) => p);
    const down = C.map(([t, p]): [number, P2] => [(ta - t + full) % full, p]).filter(([t]) => t > 1e-6 && t < (ta - tb + full) % full - 1e-6).sort((p, q) => p[0] - q[0]).map(([, p]) => p);
    const cost = (way: P2[]) => { let c = 0, p = a; for (const q of [...way, b]) { c += (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1])) * (p[1] > Z - 0.01 && q[1] > Z - 0.01 ? 3 : 1); p = q; } return c; };
    return cost(up) <= cost(down) ? up : down;
  }
}
const crosses = (a: P2, b: P2, f: Foot): boolean =>
  Math.min(a[0], b[0]) < f.x + f.w / 2 && Math.max(a[0], b[0]) > f.x - f.w / 2 && Math.min(a[1], b[1]) < f.z + f.d / 2 && Math.max(a[1], b[1]) > f.z - f.d / 2;

function cables(spec: Spec, at: Map<string, Item>): Route[] {
  const { w, d, h, style } = spec.tent, W = w / 2, D = d / 2, out: Route[] = [];
  const feet = new Map<string, Foot>();
  for (const i of spec.items) { const f = footOf(i); if (f) feet.set(i.id, f); }
  const list = spec.links.filter((l) => l.kind === "cable" && at.has(l.from) && at.has(l.to)).map((link) => {
    const a = at.get(link.from)!, b = at.get(link.to)!, n = b.devices[0]?.outlet ?? 1;
    // Out of the socket, over the edge of the strip on the side of the tent, down to the floor.
    if (a.kind === "station") { const s = turned(a, 0, 3.4), e = turned(a, 0, 6.5); return { link, a, b, start: [[s[0], a.place.y + 4.6, s[1]], [e[0], a.place.y + 4.6, e[1]], [e[0], CABLE_Y, e[1]]] as P3[] }; }
    const o = outletSpot(n, a.outlets ?? 1), y = a.place.y + 5, edges = [1, -1].map((k) => turned(a, o.x, k * (o.wide / 2 + 1.6))).sort((p, q) => Math.hypot(...p) - Math.hypot(...q)), s = turned(a, o.x, o.z);
    return { link, a, b, start: [[s[0], y, s[1]], [s[0], y + 2, s[1]], [edges[0][0], y + 2, edges[0][1]], [edges[0][0], CABLE_Y, edges[0][1]]] as P3[] };
  });
  // Cables from the front of the strip run next to the tent, those from its back further out: no crossing.
  list.sort((p, q) => q.start[q.start.length - 1][2] - p.start[p.start.length - 1][2]);
  list.forEach(({ link, a, b, start }, k) => {
    const N = list.length, step = Math.min(0.9, 8 / N), s0 = start[start.length - 1], from: P2 = [s0[0], s0[2]], plug = b.fan ? plugOf(b.fan, b.place.y) : [0, 1, 0], to: P2 = turned(b, plug[0], plug[2]), end = b.place.y + plug[1];
    const outside = Math.abs(to[0]) > W || Math.abs(to[1]) > D, stands = b.place.y <= 30 || isStanding(b.fan);
    const lay = (pts: P2[], y = CABLE_Y): P3[] => pts.map(([x, z]) => [x, y, z]);
    if (outside) {
      const m = 3 + k * step, ring = new Ring(w, d, m), a0 = ring.on(...from), left = to[0] < 0 ? -1 : 1, off = 3 + k * step;
      const boxes = [...feet].filter(([id, f]) => id !== a.id && id !== b.id && (Math.abs(f.x) > W || Math.abs(f.z) > D)).map(([, f]) => f), mine = feet.get(b.id);
      const ways: P2[][] = [];
      const zs = [to[1], ...boxes.flatMap((f) => [f.z - f.d / 2 - off, f.z + f.d / 2 + off])], xs = [to[0], ...boxes.flatMap((f) => [f.x - f.w / 2 - off, f.x + f.w / 2 + off])];
      if (mine) { zs.push(mine.z - mine.d / 2 - off, mine.z + mine.d / 2 + off); xs.push(mine.x + (left * mine.w) / 2 + left * off); }
      for (const z of zs) { const e: P2 = [left * ring.X, clamp(z, -ring.Z, ring.Z)]; ways.push([from, a0, ...ring.between(a0, e), e, ...(e[1] === z ? [] : [[e[0], z] as P2]), [to[0], z], to]); }
      for (const x of xs) {
        const e: P2 = [clamp(x, -ring.X, ring.X), -ring.Z], base: P2[] = [from, a0, ...ring.between(a0, e), e, [x, -ring.Z]];
        ways.push([...base, [x, to[1]], to]);
        if (mine) ways.push([...base, [x, mine.z - mine.d / 2 - 2 - (k % 3) * 0.8], [to[0], mine.z - mine.d / 2 - 2 - (k % 3) * 0.8], to]);
      }
      let best = ways[0], least = Infinity;
      for (const way of ways) {
        let c = 0;
        for (let i = 1; i < way.length; i++) {
          const p = way[i - 1], q = way[i], len = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
          if (len < 0.01) continue;
          // Before the tent is where people look and walk.
          c += 12 + len * (Math.min(p[1], q[1]) > D && Math.max(p[0], q[0]) > -W ? 3 : 1);
          for (const f of boxes) if (crosses(p, q, f)) c += 400;
          if (crosses(p, q, { x: 0, z: 0, w: w - 1, d: d - 1 })) c += 2000;
        }
        if (c < least) { least = c; best = way; }
      }
      out.push({ link, pts: [...start, ...lay(best.slice(1)), ...(stands ? [] : [[to[0], end, to[1]] as P3])] });
      return;
    }
    const m = -(2.2 + (N - 1 - k) * step), ring = new Ring(w, d, m), a0 = ring.on(...from), X = ring.X, Z = ring.Z;
    if (stands || style === "room") {
      const ends: P2[] = [[X * Math.sign(to[0] || 1), to[1]], [to[0], -Z], [-X * Math.sign(to[0] || 1), to[1]], [to[0], Z]], pots = [...feet].filter(([id]) => id !== b.id && at.get(id)?.pot).map(([, f]) => f);
      let best: P2[] = [], least = Infinity;
      for (const e of ends) {
        e[0] = clamp(e[0], -X, X); e[1] = clamp(e[1], -Z, Z);
        const way: P2[] = [a0, ...ring.between(a0, e), e, to];
        let c = 0;
        for (let i = 1; i < way.length; i++) { c += Math.abs(way[i][0] - way[i - 1][0]) + Math.abs(way[i][1] - way[i - 1][1]); if (i === way.length - 1) for (const f of pots) if (crosses(way[i - 1], way[i], f)) c += 400; }
        if (c < least) { least = c; best = way; }
      }
      out.push({ link, pts: [...start, ...lay(best), ...(stands ? [] : [[to[0], end, to[1]] as P3])] });
      return;
    }
    // Hanging: up the nearest corner; then straight over, or along the roof and down.
    const corners: P2[] = [[X, -Z], [-X, -Z], [X, Z], [-X, Z]];
    const cost = (c: P2) => { let t = 0, p = a0; for (const q of [...ring.between(a0, c), c]) { t += Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]); p = q; } return t * 0.3 + Math.hypot(c[0] - to[0], c[1] - to[1]) + (c[1] > 0 ? 15 : 0); };
    const c = corners.sort((p, q) => cost(p) - cost(q))[0], close = Math.hypot(c[0] - to[0], c[1] - to[1]) < 30, y = close ? end : h - 3.4;
    out.push({ link, pts: [...start, ...lay([a0, ...ring.between(a0, c), c]), [c[0], y, c[1]], [to[0], y, c[1]], [to[0], y, to[1]], ...(close ? [] : [[to[0], end, to[1]] as P3])] });
  });
  return out;
}

/** No slanted runs: a step across is made along x first, then z, then y. */
export function square(pts: P3[]): P3[] {
  const out: P3[] = [pts[0]];
  for (const b of pts.slice(1)) {
    const a = out[out.length - 1], off = [0, 1, 2].filter((k) => Math.abs(a[k] - b[k]) > 0.02);
    if (off.length > 1 && off.includes(0)) out.push([b[0], a[1], a[2]]);
    if (off.includes(1) && off.includes(2)) out.push([b[0], a[1], b[2]]);
    out.push(b);
  }
  return out;
}
/** Same point twice, or a point in the middle of a straight run: not needed. */
export function tidy(pts: P3[]): P3[] {
  const out: P3[] = [];
  for (const p of pts) {
    const a = out[out.length - 1], z = out[out.length - 2];
    if (a && Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]) < 0.05) continue;
    if (a && z && [0, 1, 2].filter((k) => Math.abs(p[k] - a[k]) > 0.01).join() === [0, 1, 2].filter((k) => Math.abs(a[k] - z[k]) > 0.01).join() && [0, 1, 2].every((k) => (p[k] - a[k]) * (a[k] - z[k]) >= 0) && [0, 1, 2].filter((k) => Math.abs(p[k] - a[k]) > 0.01).length === 1) { out[out.length - 1] = p; continue; }
    out.push(p);
  }
  return out;
}

export function routes(spec: Spec): Route[] {
  const at = new Map(spec.items.map((i) => [i.id, i]));
  return [...hoses(spec, at), ...cables(spec, at)].map((r) => ({ link: r.link, pts: tidy(at.get(r.link.from)?.pot && at.get(r.link.to)?.pot ? r.pts : square(r.pts)) })).filter((r) => r.pts.length > 1);
}
