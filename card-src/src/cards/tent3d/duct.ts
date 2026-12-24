// How the duct of an exhaust fan (or of a dehumidifier) runs: out of the machine in line with
// it, straight on as far as it can, a bend, a straight run, a bend and out, the way an installer
// lays it, with the bends as wide as they fit. The user only says where it ends. Pure; lengths in cm.
import type { P3 } from "./layout";
import type { Place } from "./settings";

interface Room { w: number; d: number; h: number }
/** Where the duct leaves the fan's body, along the fan's x axis. */
export const OUTLET = 9.2;
/** How far a duct reaches above the roof it leaves through. */
export const ABOVE = 14;
const WIDE = 16, TIGHT = 6.5;

const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: P3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: P3, or: P3): P3 => { const l = size(a); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : or; };
const lim = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const smooth = (v: number): number => { const t = lim(v, 0, 1); return t * t * (3 - 2 * t); };
/** Which way to go round when neither side is closer. */
const aside = (n: P3): P3 => (Math.abs(n[1]) < 0.9 ? [0, -1, 0] : [0, 0, 1]);

/** Where a duct joins a machine: the place and the way it leaves, seen from the machine; its radius, and whether air is drawn in there. */
export interface Mouth { at: P3; out: P3; r: number; sucks: boolean }
/** Mouth of the fan and the way the air leaves it. */
export function outlet(fan: Place, mouth?: Mouth): { from: P3; out: P3 } {
  if (mouth) {
    const c = Math.cos(fan.ry), s = Math.sin(fan.ry), turned = ([x, y, z]: P3): P3 => [x * c + z * s, y, z * c - x * s];
    return { from: add([fan.x, fan.y, fan.z], turned(mouth.at)), out: turned(mouth.out) };
  }
  const out: P3 = [Math.cos(fan.ry), 0, -Math.sin(fan.ry)];
  return { from: add([fan.x, fan.y, fan.z], out, OUTLET), out };
}
/** How far the duct's middle keeps from a bar of the roof, and from the walls with their poles. */
const CLEAR = 8.4, EDGE = 10;
/**
 * Where the duct ends until the user moves it: beside the fan's mouth, up through the roof;
 * inside the frame, and not through one of the `bars` the lights hang on (their z).
 */
export function ductEnd(fan: Place, room: Room, bars: readonly number[] = []): Place {
  const { out } = outlet(fan), [X, Z] = [room.w / 2 - EDGE + 0.01, room.d / 2 - EDGE + 0.01], under = Math.abs(fan.x) < X && Math.abs(fan.z) < Z;
  const at = (turn: number): [number, number] => { const c = Math.cos(turn) * 22, s = Math.sin(turn) * 22; return [fan.x + out[0] * c - out[2] * s, fan.z + out[2] * c + out[0] * s]; };
  const good = ([x, z]: [number, number]): boolean => (!under || (Math.abs(x) <= X && Math.abs(z) <= Z)) && bars.every((b) => Math.abs(z - b) > CLEAR);
  // Straight ahead if that is free, else as little to the side as it takes.
  const ways = Array.from({ length: 61 }, (_, i) => at(Math.ceil(i / 2) * 0.05 * (i % 2 ? 1 : -1))), [x, z] = ways.find(good) ?? at(0);
  return { x, y: Math.max(fan.y + 10, room.h + ABOVE), z, ry: 0 };
}
const within = (p: P3, { w, d, h }: Room): boolean => Math.abs(p[0]) < w / 2 && Math.abs(p[2]) < d / 2 && p[1] < h && p[1] > 0;
/** The wall something outside the tent stands at: which way it faces, and how far it is from the middle. */
function wallAt([x, , z]: P3, { w, d }: Room): { n: P3; half: number } {
  return Math.abs(x) - w / 2 >= Math.abs(z) - d / 2 ? { n: [x < 0 ? -1 : 1, 0, 0], half: w / 2 } : { n: [0, 0, z < 0 ? -1 : 1], half: d / 2 };
}
/**
 * Where the duct of a machine beside the tent ends until the user moves it: a hand's breadth inside
 * the nearest wall, at the height of its mouth's side; air goes in above and is drawn out below.
 */
export function entryEnd(box: Place, mouth: Mouth, room: Room): Place {
  const { from } = outlet(box, mouth), at: P3 = [box.x, box.y + 1, box.z];
  if (within(at, room)) return { x: from[0], y: lim(from[1] + 34, 10, room.h - 12), z: from[2], ry: 0 };
  const { n, half } = wallAt(at, room), deep = half - 9, side = (v: number, size: number): number => lim(v, -size / 2 + mouth.r + 4, size / 2 - mouth.r - 4), y = lim(room.h * (mouth.sucks ? 0.26 : 0.6), mouth.r + 4, room.h - mouth.r - 4);
  return n[0] ? { x: n[0] * deep, y, z: side(from[2], room.d), ry: 0 } : { x: side(from[0], room.w), y, z: n[2] * deep, ry: 0 };
}
/** Where the end blows to: square to the wall or roof it leaves (or comes in) through, inside the tent the way it arrives. */
export function ductAim(from: P3, out: P3, to: P3, room: Room): P3 {
  const { w, d, h } = room, way = unit(add(to, add(from, out, Math.min(size(add(to, from, -1)) * 0.5, 22)), -1), out);
  const faces: [P3, number][] = [[[-1, 0, 0], -w / 2 - to[0]], [[1, 0, 0], to[0] - w / 2], [[0, 0, -1], -d / 2 - to[2]], [[0, 0, 1], to[2] - d / 2], [[0, 1, 0], to[1] - h]];
  if (!within(from, room) && within(to, room)) {
    // It comes in from outside: square through the wall it stands at, for as long as it ends near that wall.
    const { n, half } = wallAt(from, room), k = 1 - smooth((half - dot(to, n) - 16) / 24);
    return unit(add(add([0, 0, 0], n, -k), way, 1 - k), way);
  }
  let aim: P3 = [0, 0, 0], most = 0;
  for (const [face, past] of faces) { const k = smooth((past + 9) / 12); most = Math.max(most, k); aim = add(aim, face, k); }
  return unit(add(aim, way, 1 - most), way);
}

interface Bends { side: P3; turn: number; run: P3; len: number; last: number }
/** Bend, straight run and bend of radius `r` from `a` (leaving along `n`) to `b` (arriving along `f`), null when they do not fit. */
function bends(a: P3, n: P3, b: P3, f: P3, r: number): Bends | null {
  let t = 0, off = 1, out: Bends | null = null;
  for (let i = 0; i < 60 && off > 1e-4; i++) {
    // The corner of the second bend seen from the start: x ahead, y to the side.
    const v = add(add(b, f, -r * t), a, -1), x = dot(v, n), across = add(v, n, -x), y = size(across), side = unit(across, aside(n)), l2 = x * x + (y - r) ** 2 - r * r;
    if (l2 < 0) return null;
    const l = Math.sqrt(l2), turn = (Math.atan2(y - r, x) + Math.atan2(r, l) + Math.PI * 2 + 1e-9) % (Math.PI * 2);
    const run = add(add([0, 0, 0], n, Math.cos(turn)), side, Math.sin(turn)), c = lim(dot(run, f), -0.97, 1), t2 = Math.sqrt((1 - c) / (1 + c));
    off = Math.abs(t2 - t); t += (t2 - t) * (i < 20 ? 1 : 0.5);
    out = { side, turn, run, len: l - r * t2, last: Math.acos(c) };
  }
  return out && off < 1e-3 && out.len >= 0 && out.turn < 4.9 && dot(out.run, f) > -0.97 ? out : null;
}
/** n + 1 points, evenly spread, from `a` (leaving along `n0`) to `b` (arriving along `f`). */
export function ductPath(a: P3, n0: P3, b: P3, f: P3, n = 48): P3[] {
  const v = add(b, a, -1), ahead = dot(v, n0);
  // No room for bends (the end sits right at the mouth, or behind it): a soft loop past the fan.
  const loop = (): P3[] => {
    const l = size(v), across = add(v, n0, -ahead), c = size(across), more = Math.max(0, 27 - c) * smooth((6 - ahead) / 16), side = c > 0.5 ? unit(across, aside(n0)) : aside(n0), k = Math.max(16, l * 0.55);
    const p = add(add(a, n0, k), side, more), q = add(add(b, f, -Math.max(9, Math.min(k, l * 0.4 + 6))), side, more);
    return Array.from({ length: n + 1 }, (_, i): P3 => { const t = i / n, s = 1 - t, at = (j: 0 | 1 | 2): number => s * s * s * a[j] + 3 * s * s * t * p[j] + 3 * s * t * t * q[j] + t * t * t * b[j]; return [at(0), at(1), at(2)]; });
  };
  const same = Math.abs(dot(n0, f)), first = lim(Math.max(0, ahead - WIDE + 1) * (1 - same) + ahead * 0.22 * same, 0, 60), c = add(a, n0, first);
  let r = TIGHT, fit = bends(c, n0, b, f, r);
  if (!fit) return loop();
  const best = bends(c, n0, b, f, WIDE);
  if (best) { r = WIDE; fit = best; } else for (let hi = WIDE, i = 0; i < 10; i++) { const m = (r + hi) / 2, q = bends(c, n0, b, f, m); if (q) { r = m; fit = q; } else hi = m; }
  const { side, turn, run, len, last } = fit, arc = (p: P3, u: P3, w: P3, q: number): P3 => add(add(p, u, r * Math.sin(q)), w, r * (1 - Math.cos(q)));
  const p1 = arc(c, n0, side, turn), p2 = add(p1, run, len), in2 = unit(add(f, run, -dot(run, f)), [0, 0, 0]), total = first + r * turn + len + r * last;
  const path = Array.from({ length: n + 1 }, (_, i): P3 => {
    const s = (total * i) / n - first;
    return s <= 0 ? add(c, n0, s) : s <= r * turn ? arc(c, n0, side, s / r) : s <= r * turn + len ? add(p1, run, s - r * turn) : arc(p2, run, in2, Math.min(last, (s - r * turn - len) / r));
  });
  path[n] = [...b];
  const k = smooth((r - TIGHT) / 2);
  if (k >= 1) return path;
  const soft = loop();
  return path.map((p, i) => add(add([0, 0, 0], p, k), soft[i], 1 - k));
}
export const pathLength = (path: readonly P3[]): number => path.reduce((sum, p, i) => (i ? sum + size(add(p, path[i - 1], -1)) : 0), 0);
/** Where a path goes through the wall of the tent: the point outside it, and the way out. */
export function crossing(path: readonly P3[], room: Room): { at: P3; way: P3 } | null {
  for (let i = 1; i < path.length; i++) {
    const was = within(path[i - 1], room), is = within(path[i], room);
    if (was !== is) return { at: path[was ? i : i - 1], way: unit(add(path[Math.min(path.length - 1, i + 2)], path[Math.max(0, i - 3)], -1).map((v) => (was ? v : -v)) as unknown as P3, [0, 1, 0]) };
  }
  return null;
}
/**
 * A corrugated tube along evenly spread points, `rings` of them to a wave; the waves are in
 * the normals too, so they show in the light. It starts as narrow as the fan's `mouth`.
 */
export function ribbed(path: readonly P3[], radius: number, wave: number, depth: number, sides: number, rings = 4, mouth = radius): { pos: Float32Array; nor: Float32Array; idx: Uint32Array } {
  const n = path.length, per = sides + 1, pos = new Float32Array(n * per * 3), nor = new Float32Array(n * per * 3), idx = new Uint32Array((n - 1) * sides * 6);
  let u: P3 = [0, 0, 0], k = 0;
  for (let i = 0; i < n; i++) {
    const t = unit(add(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)], -1), [0, 1, 0]);
    if (!i) u = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    u = unit(add(u, t, -dot(u, t)), [1, 0, 0]);
    const v: P3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const turn = ((i % rings) / rings) * Math.PI * 2, r = radius - (radius - mouth) * (1 - smooth((i * wave) / rings / 5)) - depth * Math.cos(turn);
    const slope = ((depth * Math.PI * 2) / wave) * Math.sin(turn), q = 1 / Math.hypot(1, slope);
    for (let j = 0; j <= sides; j++) {
      const g = (j / sides) * Math.PI * 2, x = Math.cos(g), y = Math.sin(g), o = (i * per + j) * 3;
      for (let e = 0; e < 3; e++) { const w = u[e] * x + v[e] * y; pos[o + e] = path[i][e] + w * r; nor[o + e] = (w - t[e] * slope) * q; }
      if (i && j < sides) { const c = (i - 1) * per + j; idx.set([c, c + 1, c + per, c + per, c + 1, c + per + 1], k); k += 6; }
    }
  }
  return { pos, nor, idx };
}
