// Shapes that several models are made of: turned parts, wires, guards with their
// propeller, grilles, knobs, gauges, hoses. Lengths in cm, fronts face +z.
import type * as THREE from "three";
import { ribbed } from "../duct";
import { Local, type Kit, type Three, type Vec } from "../kit";
import type { P3 } from "../layout";

const HALF = Math.PI / 2, TAU = Math.PI * 2;

/** Round wires along paths, in one geometry. */
export function wires(T: Three, paths: Vec[][], r: number, sides: number): THREE.BufferGeometry {
  const n = paths.reduce((a, p) => a + p.length, 0) * sides, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new (n > 65535 ? Uint32Array : Uint16Array)((n - paths.length * sides) * 6);
  const t = new T.Vector3(), u = new T.Vector3(), v = new T.Vector3(), z = new T.Vector3(0, 0, 1), turn = Array.from({ length: sides }, (_, k) => [Math.cos((k / sides) * TAU), Math.sin((k / sides) * TAU)]);
  let q = 0, f = 0;
  for (const path of paths) {
    const base = q / 3;
    path.forEach((p, i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      u.crossVectors(z, t); if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
      u.normalize(); v.crossVectors(t, u);
      for (let k = 0; k < sides; k++) {
        const [c, s] = turn[k];
        nor[q] = u.x * c + v.x * s; pos[q] = p[0] + nor[q++] * r;
        nor[q] = u.y * c + v.y * s; pos[q] = p[1] + nor[q++] * r;
        nor[q] = u.z * c + v.z * s; pos[q] = p[2] + nor[q++] * r;
      }
      if (i) for (let k = 0; k < sides; k++) { const o = base + (i - 1) * sides, m = (k + 1) % sides; for (const e of [o + k, o + m, o + sides + k, o + m, o + sides + m, o + sides + k]) idx[f++] = e; }
    });
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

/** A round tube along the points `mid` (x, y, z of one after the other), `r(i)` thick at each; `u(i)` is its place along the texture. */
export function sweep(T: Three, mid: ArrayLike<number>, r: (i: number) => number, sides: number, u: (i: number) => number): THREE.BufferGeometry {
  const steps = mid.length / 3 - 1, row = sides + 1, count = (steps + 1) * row, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), idx = new Uint16Array(steps * sides * 6);
  // A frame that goes along without twisting: n and b across the tube, t along it.
  let nx = 0, ny = 0, nz = 0, o = 0, q = 0;
  for (let i = 0; i <= steps; i++) {
    const p = Math.max(0, i - 1) * 3, f = Math.min(steps, i + 1) * 3; let tx = mid[f] - mid[p], ty = mid[f + 1] - mid[p + 1], tz = mid[f + 2] - mid[p + 2], l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
    if (!i) { if (Math.abs(tx) < 0.7) nx = 1; else nz = 1; }
    let w = nx * tx + ny * ty + nz * tz; nx -= tx * w; ny -= ty * w; nz -= tz * w; l = Math.hypot(nx, ny, nz);
    if (l < 1e-4) { [nx, ny, nz] = Math.abs(ty) < 0.7 ? [0, 1, 0] : [0, 0, 1]; w = nx * tx + ny * ty + nz * tz; nx -= tx * w; ny -= ty * w; nz -= tz * w; l = Math.hypot(nx, ny, nz); }
    nx /= l; ny /= l; nz /= l;
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx, thick = r(i), along = u(i);
    for (let j = 0; j <= sides; j++, o++) {
      const a = (j / sides) * TAU, s = Math.sin(a), c = -Math.cos(a), x = c * nx + s * bx, y = c * ny + s * by, z = c * nz + s * bz;
      nor[o * 3] = x; nor[o * 3 + 1] = y; nor[o * 3 + 2] = z; pos[o * 3] = mid[i * 3] + x * thick; pos[o * 3 + 1] = mid[i * 3 + 1] + y * thick; pos[o * 3 + 2] = mid[i * 3 + 2] + z * thick; uv[o * 2] = along; uv[o * 2 + 1] = j / sides;
      if (i && j) { const d = o - 1, e = d - row; idx[q++] = e; idx[q++] = d; idx[q++] = e + 1; idx[q++] = d; idx[q++] = o; idx[q++] = e + 1; }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setAttribute("uv", new T.BufferAttribute(uv, 2)); g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

/** A part turned round z: its outline as [z, radius], from the back to the front. */
export function round(k: Kit, m: string, line: [number, number][], seg: number, at: Vec = [0, 0, 0]): void {
  k.add(m, new k.T.LatheGeometry(line.map(([z, r]) => new k.T.Vector2(r, z)), k.seg(seg)), k.matrix(at, [HALF, 0, 0]));
}
/** The same round y (standing): outline as [y, radius], from the foot up. */
export function stand(k: Kit, m: string, line: [number, number][], seg: number, at: Vec = [0, 0, 0]): void {
  k.add(m, new k.T.LatheGeometry(line.map(([y, r]) => new k.T.Vector2(r, y)), k.seg(seg)), k.matrix(at));
}
/** The hoop round a cage: `a` thick, `b` deep to each side of z = 0. */
export function hoop(k: Kit, m: string, r: number, a: number, b: number, seg: number, z = 0): void {
  round(k, m, Array.from({ length: 13 }, (_, i): [number, number] => {
    const q = -HALF + (i / 12) * TAU, c = Math.cos(q), s = Math.sin(q);
    return [z + Math.sign(s) * Math.abs(s) ** 0.7 * b, r + Math.sign(c) * Math.abs(c) ** 0.7 * a];
  }), seg);
}
export interface Guard { r0: number; r1: number; z0: number; z1: number; n: number; curl: number; wire: number; rings: number[]; seg: number; round: number }
/** A domed guard: `n` wires from the cap (r0, z0) to the hoop (r1, z1), curling by `curl`, tied by rings. */
export function guard(k: Kit, m: string, g: Guard, low: boolean): void {
  const z = (q: number): number => g.z1 + (g.z0 - g.z1) * Math.sqrt(1 - q ** 2.6), n = low ? Math.round(g.n / 2) : g.n, seg = low ? Math.ceil(g.seg / 2) : g.seg;
  k.add(m, wires(k.T, Array.from({ length: n }, (_, i) => Array.from({ length: seg + 1 }, (_, j): P3 => {
    const q = 1 - (1 - j / seg) ** 1.5, r = g.r0 + (g.r1 - g.r0) * q, a = (i / n) * TAU + g.curl * q;
    return [Math.cos(a) * r, Math.sin(a) * r, z(q)];
  })), g.wire, 3));
  for (const q of low && g.rings.length > 4 ? g.rings.filter((_, i) => i % 2) : g.rings) k.add(m, new k.T.TorusGeometry(g.r0 + (g.r1 - g.r0) * q, g.wire * 1.15, 3, g.round), k.matrix([0, 0, z(q)]));
}
export interface Blade { r0: number; r1: number; chord: number; root: number; tip: number; sweep: number; cup: number }
/** One twisted, cupped blade that points along x; the air goes to +z. */
function blade(T: Three, b: Blade): THREE.BufferGeometry {
  const nr = 9, nc = 6, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nr; i++) {
    const q = i / nr, r = b.r0 + (b.r1 - b.r0) * q, pitch = b.root + (b.tip - b.root) * q, end = Math.sqrt(1 - Math.max(0, (q - 0.72) / 0.28) ** 2.4 * 0.86);
    const chord = b.chord * (0.5 + 0.5 * Math.sin(Math.min(1, q * 1.35) * HALF)) * end;
    for (let j = 0; j <= nc; j++) {
      const s = j / nc - 0.5, a = b.sweep * q * q - (s * chord * Math.cos(pitch)) / r;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, s * chord * Math.sin(pitch) - b.cup * chord * (1 - 4 * s * s));
      if (i && j) { const o = i * (nc + 1) + j; idx.push(o - nc - 2, o - 1, o, o - nc - 2, o, o - nc - 1); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export function propeller(k: Kit, m: string, n: number, b: Blade, hub: string): void {
  const one = blade(k.T, b);
  for (let i = 0; i < n; i++) k.add(m, one, k.matrix([0, 0, 0], [0, 0, (i / n) * TAU]));
  const r = b.r0 * 1.3;
  round(k, hub, [[-r * 0.8, r * 0.86], [-r * 0.75, r], [r * 0.45, r], [r * 0.75, r * 0.82], [r * 0.92, r * 0.4], [r * 0.95, 0]], 24);
}
/** A grooved knob whose axis runs along x (`turn` 0) or z (HALF). */
export function knob(k: Kit, m: string, r: number, h: number, at: Vec, turn = 0): void {
  const g = k.matrix(at, [0, turn, 0]).multiply(k.matrix([0, 0, 0], [0, 0, HALF]));
  k.add(m, new k.T.CylinderGeometry(r * 0.94, r, h, k.seg(18)), g);
  if (k.low) return;
  const rib = new k.T.CylinderGeometry(r * 0.17, r * 0.17, h * 0.92, 5);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; k.add(m, rib, g.clone().multiply(k.matrix([Math.cos(a) * r * 0.97, 0, Math.sin(a) * r * 0.97]))); }
}

/** A dark opening with `n` tilted slats across it, in a frame. */
export function louvres(k: Kit, w: number, h: number, at: Vec, n: number, slat = "grey", tilt = 0.5, frame = ""): void {
  const [x, y, z] = at, t = Math.min(0.5, h / n / 3);
  k.box("rubber", [w, h, 0.3], [x, y, z - 0.1]);
  for (let i = 0; i < n; i++) k.box(slat, [w * 0.985, t, Math.min(1.5, (h / n) * 0.95)], [x, y - h / 2 + ((i + 0.5) * h) / n, z + 0.35], [tilt, 0, 0]);
  if (frame) for (const s of [-1, 1]) k.soft(frame, [w + 1.6, 0.8, 1.3], [x, y + s * (h / 2 + 0.4), z + 0.2], [0, 0, 0], 0.3).soft(frame, [0.8, h + 1.6, 1.3], [x + s * (w / 2 + 0.4), y, z + 0.2], [0, 0, 0], 0.3);
}
/** A round opening with its wire guard and the propeller behind it. */
export function porthole(k: Kit, r: number, blades: number, low: boolean): void {
  const seg = low ? 20 : 36;
  k.disc("rubber", r, [0, 0, -1.4], [0, 0, 0], seg);
  propeller(new Local(k, k.matrix([0, 0, -0.6])), "fanBlade", blades, { r0: r * 0.2, r1: r * 0.92, chord: r * 0.7, root: 0.45, tip: 0.28, sweep: 0.3, cup: 0.04 }, "black");
  hoop(k, "black", r + 0.3, 0.5, 0.7, seg);
  guard(k, "steel", { r0: r * 0.16, r1: r, z0: 1, z1: 0.3, n: 16, curl: 0.5, wire: 0.13, rings: [0.12, 0.32, 0.52, 0.72, 0.9], seg: 4, round: seg }, low);
  k.cyl("steel", r * 0.17, r * 0.17, 0.4, [0, 0, 1], [HALF, 0, 0], 18);
}
/** A corrugated hose along points, `r` thick. */
export function hose(k: Kit, m: string, pts: Vec[], r: number, wave: number, depth: number, sides = 14): void {
  const T = k.T, c = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)), false, "centripetal"), n = Math.max(8, Math.round((c.getLength() / wave) * 4));
  const { pos, nor, idx } = ribbed(c.getSpacedPoints(n).map((p): P3 => [p.x, p.y, p.z]), r, wave, depth, k.seg(sides), 4), g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
  k.add(m, g);
}
/** A dial with its needle, facing +z. */
export function gauge(k: Kit, r: number, at: Vec, needle: number): void {
  const [x, y, z] = at;
  round(k, "steel", [[0, 0], [0, r], [1.2, r], [1.4, r * 0.94], [1.4, r * 0.86]], 24, [x, y, z - 1.2]);
  k.disc("white", r * 0.88, [x, y, z + 0.02], [0, 0, 0], 24);
  for (let i = 0; i <= 8; i++) { const a = 3.9 - i * 0.585; k.box("black", [r * 0.05, r * 0.16, 0.04], [x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, z + 0.05], [0, 0, a - HALF]); }
  k.box("+ff5a3c", [r * 0.07, r * 0.6, 0.05], [x + Math.cos(needle) * r * 0.25, y + Math.sin(needle) * r * 0.25, z + 0.1], [0, 0, needle - HALF]).cyl("black", r * 0.12, r * 0.12, 0.2, [x, y, z + 0.1], [HALF, 0, 0], 10);
}
/** A line round a body of `w` x `d` with corners of radius `r`: the joint between two halves. */
export function seam(k: Kit, w: number, d: number, r: number, at: Vec, m = "rubber"): void {
  const pts: Vec[] = [];
  for (let c = 0; c < 4; c++) for (let i = 0; i <= 5; i++) {
    const a = c * HALF + (i / 5) * HALF, x = (c === 0 || c === 3 ? 1 : -1) * (w / 2 - r), z = (c < 2 ? 1 : -1) * (d / 2 - r);
    pts.push([at[0] + x + Math.cos(a) * r, at[1], at[2] + z + Math.sin(a) * r]);
  }
  k.add(m, wires(k.T, [[...pts, pts[0], pts[1]]], 0.13, 5));
}
/** A duct port of the tent that is not in use, seen from inside: the sleeve drawn shut by its cord. */
export function drawnPort(k: Kit, r: number, at: Vec, turn: Vec, low: boolean): void {
  const T = k.T, folds = low ? 12 : 20, nt = folds * 4, nr = low ? 5 : 8, pos: number[] = [], idx: number[] = [], q = new Local(k, k.matrix(at, turn));
  for (let i = 0; i <= nr; i++) for (let j = 0; j <= nt; j++) {
    // Folds deepen towards the knot; every other one is a little shallower.
    const s = 1 - i / nr, a = (j / nt) * TAU, f = Math.cos(a * folds) * (0.8 + 0.2 * Math.cos((a * folds) / 2)), ro = r * (0.13 + 0.87 * s);
    pos.push(Math.cos(a) * ro, Math.sin(a) * ro, 0.5 + (1 - s) ** 1.6 * r * 0.22 + f * Math.min(0.55, r * 0.05) * Math.min(1, (1 - s) * 3.4) * (0.35 + 0.65 * s));
    if (i && j) { const o = i * (nt + 1) + j; idx.push(o - nt - 2, o, o - nt - 1, o - nt - 2, o - 1, o); }
  }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  q.add("sleeve", g); hoop(q, "zip", r + 0.3, 0.55, 0.7, low ? 24 : 40, 0.3);
  const z = 0.5 + r * 0.22;
  hoop(q, "black", r * 0.14, 0.28, 0.35, 18, z); q.disc("rubber", r * 0.13, [0, 0, z - 0.1], [0, 0, 0], 16);
  q.add("cable", wires(T, [[[r * 0.1, 0, z + 0.3], [r * 0.16, -r * 0.16, z + 0.7], [r * 0.14, -r * 0.55, z + 0.5]], [[0, -r * 0.1, z + 0.3], [r * 0.08, -r * 0.24, z + 0.7], [r * 0.03, -r * 0.62, z + 0.5]]], 0.13, 5)).soft("black", [1.1, 1.5, 0.9], [r * 0.12, -r * 0.2, z + 0.7], [0, 0, 0.3], 0.35);
}
/** A mesh window with its frame and the rolled-up flap over it. */
export function meshVent(k: Kit, w: number, h: number, at: Vec, turn: Vec, cloth: string): void {
  const q = new Local(k, k.matrix(at, turn)), g = new k.T.PlaneGeometry(w, h), uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.round(w / 1.6), uv.getY(i) * Math.round(h / 1.6));
  q.add("net", g, q.matrix([0, 0, 0.2]));
  for (const s of [-1, 1]) q.soft("zip", [w + 1.8, 0.9, 0.7], [0, s * (h / 2 + 0.2), 0.3], [0, 0, 0], 0.25).soft("zip", [0.9, h + 1.4, 0.7], [s * (w / 2 + 0.4), 0, 0.3], [0, 0, 0], 0.25);
  q.cyl(cloth, 1.35, 1.35, w + 0.6, [0, h / 2 + 2, 1.2], [0, 0, HALF], 16);
  for (const s of [-1, 1]) q.ring(cloth, 0.75, 0.18, [s * (w / 2 + 0.3), h / 2 + 2, 1.2], [0, HALF, 0], 12).ring("black", 1.5, 0.22, [s * w * 0.28, h / 2 + 2, 1.2], [0, HALF, 0], 18);
}
