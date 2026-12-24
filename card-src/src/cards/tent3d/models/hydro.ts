// Growing in water: the bucket, the net cup with its roots, and the bodies many plants
// share — channels, flood table, tub with a raft, mist box. Walls that hold water are
// see-through, like the tent's own front: the point is to see the water, the roots and
// the bubbles. Bubbles rise only while an air pump runs, water flows only while a pump does.
import type * as THREE from "three";
import { seeded, type Kit, type Vec } from "../kit";
import type { BedSpec, PotSpec } from "../layout";
import { bedPorts } from "../layout";
import { Bubbles, Cloud, Eased, type BuildCtx, type Frame, type Part } from "../part";
import { flowMaterial } from "./flow";

const HALF = Math.PI / 2;

/** White strands from the cup's bottom (y) downwards. */
function roots(k: Kit, y: number, depth: number, spread: number, seed: number, low: boolean): void {
  const rnd = seeded(seed), n = low ? 6 : 15;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rnd(), q = spread * (0.35 + 0.65 * rnd()), l = depth * (0.55 + 0.45 * rnd()), x = Math.cos(a), z = Math.sin(a), b = a + rnd() - 0.5;
    const pts: Vec[] = [[x * q * 0.25, y, z * q * 0.25], [x * q * 0.6, y - l * 0.35, z * q * 0.6], [Math.cos(b) * q * 0.75, y - l * 0.7, Math.sin(b) * q * 0.75], [Math.cos(b) * q, y - l, Math.sin(b) * q]];
    if (low) k.rod("root", pts[0], pts[2], 0.32, 0.12, 4); else k.tube("root", pts, 0.2, 7, 4);
  }
}
/** Net cup of radius r hanging from height y, filled with clay pebbles. */
function cup(k: Kit, r: number, y: number, depth: number, seed: number, low: boolean): void {
  k.cyl("black", r * 0.72, r, depth, [0, y - depth / 2, 0], [0, 0, 0], low ? 10 : 18, true).ring("black", r, Math.max(0.25, r * 0.09), [0, y, 0], [HALF, 0, 0], low ? 12 : 22);
  const rnd = seeded(seed);
  if (low) { k.cyl("clay", r * 0.9, r * 0.8, 0.8, [0, y + 0.1, 0], [0, 0, 0], 8); return; }
  for (let i = 0; i < 17; i++) { const a = i * 2.39996, q = r * 0.84 * Math.sqrt((i + 0.4) / 17), s = r * (0.17 + rnd() * 0.08); k.ball("clay", s, [Math.cos(a) * q, y + 0.1 + rnd() * r * 0.1, Math.sin(a) * q], [1, 0.8, 1], 6, 5); }
}
/** An air stone on the ground and the way its bubbles take up to the surface. */
const stone = (k: Kit, x: number, y: number, z: number, r = 2): void => { k.cyl("blue", r, r * 0.9, r * 1.3, [x, y + r * 0.65, z], [0, 0, 0], 12); };

export interface Vessel {
  /** Where the plant starts, cm above the pot's place. */
  y: number;
  add?(group: THREE.Group): void;
  set?(group: THREE.Group): void;
  tick?(f: Frame): void;
  busy?(): boolean;
  level?(share: number | null): void;
}

/** A bucket with a lid: water, air stone, roots. */
export function bucketVessel(c: BuildCtx, k: Kit, p: PotSpec): Vessel {
  const { T, M, low } = c, { r, h } = p, seg = low ? 18 : 30, foot = r * 0.86, rc = r * 0.46;
  k.cyl("clear", foot, r, h, [0, h / 2, 0], [0, 0, 0], seg, true).disc("white", foot, [0, 0.3, 0], [-HALF, 0, 0], seg);
  k.cyl("white", r * 1.03, r * 1.03, 1.8, [0, h + 0.3, 0], [0, 0, 0], seg).ring("white", r * 0.985, 0.5, [0, h * 0.86, 0], [HALF, 0, 0], seg);
  cup(k, rc, h + 1.9, Math.min(8, h * 0.3), p.n, low);
  stone(k, r * 0.42, 0.5, r * 0.2, Math.min(2, r * 0.16));
  if (p.roots > 0) roots(k, h * 0.76, p.roots, r * 0.62, p.n * 17, low);
  const water = new T.Mesh(new T.CylinderGeometry(r * 0.95, foot * 0.98, 1, seg), M.get("waterClear")), bubbles = new Bubbles(T, M, low ? 7 : 16, (i, n) => {
    const a = i * 2.39996, q = r * 0.17 * Math.sqrt(i / n);
    return [r * 0.42 + Math.cos(a) * q, r * 0.2 + Math.sin(a) * q];
  }), air = new Eased(0, 2);
  const put = (s: number): void => { const q = Math.max(0.5, h * 0.84 * s); water.scale.y = q; water.position.y = 0.5 + q / 2; bubbles.span(Math.min(3, q), 0.5 + q); };
  put(0.88);
  return {
    y: h + 2,
    add: (g) => { g.add(water, bubbles.points); },
    set: (g) => { air.to = g.userData.air === true ? 1 : 0; },
    tick: (f) => bubbles.tick(f.t, air.step(f.dt)),
    busy: () => air.moving || air.v > 0,
    level: (s) => put(s ?? 0.88),
  };
}
/** The net cup of a plant in a channel, raft or lid; its place is the top of that. */
export function cupVessel(c: BuildCtx, k: Kit, p: PotSpec): Vessel {
  cup(k, p.r, 0.7, Math.min(5, p.r * 1.3), p.n, c.low);
  if (p.roots > 0) roots(k, -Math.min(5, p.r * 1.3), p.roots - 4, Math.max(4, p.r * 1.9), p.n * 17, c.low);
  return { y: 0.9 };
}
/** Self-filling tray under a pot: a flat square tray with its valve in a corner. */
export function valveTray(k: Kit, r: number, rim: number): void {
  const s = (r + rim) * 2, c = Math.min(5.4, r * 0.29 + rim);
  k.box("plastic", [s, 0.6, s], [0, 0.3, 0]).box("water", [s - 1.4, 1.7, s - 1.4], [0, 1.45, 0]);
  for (const q of [-1, 1]) k.box("plastic", [s, 4.2, 0.7], [0, 2.1, (q * s) / 2]).box("plastic", [0.7, 4.2, s], [(q * s) / 2, 2.1, 0]);
  const v = s / 2 - c / 2 - 0.3;
  k.box("black", [c, 5, c], [-v, 3, v]).box("blue", [c * 0.63, 0.5, c * 0.63], [-v, 5.7, v]);
}

// ── bodies many plants share ───────────────────────────────────────────────────
interface Live { add: THREE.Object3D[]; tick(f: Frame, run: number, air: number): void; level?(share: number | null): void; dispose?(): void }

function legs(k: Kit, w: number, d: number, y: number): void {
  if (y < 5) return;
  const n = Math.max(2, Math.ceil(w / 150) + 1);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) k.box("alu", [3, y, 3], [(i / (n - 1) - 0.5) * (w - 6), y / 2, s * (d / 2 - 3)]);
  for (const s of [-1, 1]) k.box("alu", [w - 4, 2.5, 2.5], [0, y - 1.5, s * (d / 2 - 3)]);
}

function channels(c: BuildCtx, k: Kit, b: BedSpec): Live {
  const { T } = c, x = b.along === "x", len = (x ? b.w : b.d) - 10, tilt = Math.atan2(b.drop, len), W = b.wide, mid = b.y + b.h / 2 + b.drop / 2;
  const rot: Vec = x ? [0, 0, tilt] : [tilt, 0, 0], size = (l: number, h: number, w: number): Vec => (x ? [l, h, w] : [w, h, l]);
  /** u along the channels (low end negative), v across, y. */
  const at = (u: number, v: number, y: number): Vec => (x ? [u, y, v] : [-v, y, -u]);
  const flow = flowMaterial(T, { idle: 0x3b4a55, gap: 22 });
  const add: THREE.Object3D[] = [];
  flow.uniforms.len.value = len;
  for (const v of b.lanes) {
    k.box("white", size(len, 0.7, W), at(0, v, mid + b.h / 2 - 0.35), rot).box("white", size(len, 0.7, W), at(0, v, mid - b.h / 2 + 0.35), rot);
    for (const s of [-1, 1]) k.box("clear", size(len, b.h - 1.4, 0.35), at(0, v + (s * (W - 0.35)) / 2, mid), rot).box("white", size(0.8, b.h, W), at((s * len) / 2, v, mid + (s * b.drop) / 2), rot);
    // The film of water: its texture runs along +x, the water to the low end.
    const film = new T.Mesh(new T.BoxGeometry(len - 1.6, 0.8, W - 1), flow);
    film.position.set(...(at(0, v, mid - b.h / 2 + 1.1) as [number, number, number]));
    if (x) film.rotation.set(0, Math.PI, tilt, "ZYX"); else film.rotation.set(tilt, -HALF, 0, "XYZ");
    film.userData.nopick = true; add.push(film);
    // Feed at the high end, spout at the low one.
    k.rod("pvc", at(len / 2 + 1.5, v, b.y + b.h + b.drop + 1), at(len / 2 - 3, v, b.y + b.h + b.drop - 1), 0.5, 0.5, 6);
  }
  const A = (x ? b.d : b.w) / 2, v0 = b.lanes[0] + 3, v1 = b.lanes[b.lanes.length - 1] - 3;
  k.rod("pvc", at(len / 2 + 2, Math.min(A, v0 + 4), b.y + b.h + b.drop + 1), at(len / 2 + 2, v1, b.y + b.h + b.drop + 1), 1, 1, 10);
  // Gutter that collects what runs out of the channels.
  const gl = Math.min(2 * A, v0 - v1 + W + 2), gc = (v0 + v1) / 2, g = at(-len / 2 - 2.4, gc, b.y - 3.2);
  k.box("white", size(4.6, 0.6, gl), [g[0], g[1] - 2, g[2]]).box("water", size(3.6, 1.6, gl - 1), [g[0], g[1] - 1, g[2]]);
  for (const s of [-1, 1]) k.box("white", size(0.5, 4.4, gl), at(-len / 2 - 2.4 + s * 2.2, gc, b.y - 3.2)).box("white", size(4.6, 4.4, 0.5), at(-len / 2 - 2.4, gc + (s * gl) / 2, b.y - 3.2));
  // Trestles under the channels; their beams follow the fall.
  const n = Math.max(2, Math.ceil(len / 110) + 1);
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1) - 0.5) * (len - 24), y = b.y + b.drop * (u / len + 0.5) - 1, span = Math.max(16, v0 - v1 + W - 6);
    k.box("alu", size(2.4, 2, span), at(u, gc, y));
    for (const s of [-1, 1]) k.box("alu", size(2.4, Math.max(0.5, y - 1), 2.4), at(u, gc + (s * (span - 2.4)) / 2, (y - 1) / 2));
  }
  return { add, tick(f, run) { flow.uniforms.on.value = run; if (run > 0) flow.uniforms.t.value = f.t % 1000; }, dispose: () => flow.dispose() };
}

function floodTable(c: BuildCtx, k: Kit, b: BedSpec): Live {
  const { T, M } = c, { w, d, h, y } = b, p = bedPorts(b);
  k.box("tray", [w, 1.4, d], [0, y + 0.7, 0]);
  for (const s of [-1, 1]) k.box("tray", [w, h, 1.4], [0, y + h / 2, (s * (d - 1.4)) / 2]).box("tray", [1.4, h, d], [(s * (w - 1.4)) / 2, y + h / 2, 0]).box("white", [w + 1.6, 1, 3], [0, y + h, (s * (d - 1)) / 2]).box("white", [3, 1, d + 1.6], [(s * (w - 1)) / 2, y + h, 0]);
  legs(k, w, d, y);
  // Fill fitting, and the taller overflow pipe the water leaves through.
  k.cyl("pvc", 2, 2, 2.4, [p.in[0], y + 2, p.in[2]], [0, 0, 0], 14).cyl("pvc", 1.7, 1.7, 9, [p.out[0], y + 5, p.out[2]], [0, 0, 0], 14).cyl("grey", 2.6, 2.6, 1, [p.out[0], y + 9.6, p.out[2]], [0, 0, 0], 14);
  const water = new T.Mesh(new T.BoxGeometry(w - 3, 1, d - 3), M.get("water"));
  water.userData.nopick = true;
  return {
    add: [water],
    tick(_f, run) { water.visible = run > 0.01; const q = 0.2 + 6.4 * run; water.scale.y = q; water.position.y = y + 1.4 + q / 2; },
  };
}

function tub(k: Kit, b: BedSpec, wall: "clear" | "smoke"): void {
  const { w, d, h, y } = b;
  k.box(wall, [w, h - 1, d], [0, y + h / 2 - 0.5, 0]).box("white", [w, 0.6, d], [0, y + 0.3, 0]);
  for (const s of [-1, 1]) k.box("white", [w + 2, 1.8, 2], [0, y + h - 0.9, (s * d) / 2]).box("white", [2, 1.8, d + 2], [(s * w) / 2, y + h - 0.9, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box("white", [1.6, h, 1.6], [(sx * w) / 2, y + h / 2, (sz * d) / 2]);
  legs(k, w, d, y);
}

function raft(c: BuildCtx, k: Kit, b: BedSpec): Live {
  const { T, M, low } = c, { w, d, h, y } = b, top = y + h - 2.6;
  tub(k, b, "clear");
  k.box("foam", [w - 2.4, 2.6, d - 2.4], [0, y + h - 1.3, 0]);
  // Air stones on a grid, joined by one line along the ground.
  const nx = Math.max(1, Math.min(6, Math.round(w / 65))), nz = Math.max(1, Math.min(6, Math.round(d / 65))), spots: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) spots.push([((i + 0.5) / nx - 0.5) * w, ((j + 0.5) / nz - 0.5) * d]);
  for (const [sx, sz] of spots) { stone(k, sx, y + 0.6, sz, 2.2); k.rod("glass", [sx, y + 1.2, sz], [sx, y + 1.2, d / 2 - 2], 0.4, 0.4, 5); }
  k.rod("glass", [-w / 2 + 2, y + 1.2, d / 2 - 2], [spots[spots.length - 1][0], y + 1.2, d / 2 - 2], 0.4, 0.4, 5);
  const water = new T.Mesh(new T.BoxGeometry(w - 1, 1, d - 1), M.get("waterClear")), per = low ? 5 : 11;
  water.userData.nopick = true;
  const bubbles = new Bubbles(T, M, spots.length * per, (i) => { const s = spots[i % spots.length], a = i * 2.39996, q = 4.5 * Math.sqrt((i % per) / per); return [s[0] + Math.cos(a) * q, s[1] + Math.sin(a) * q]; });
  const put = (s: number): void => { const q = Math.max(0.5, (h - 3.4) * s); water.scale.y = q; water.position.y = y + 0.7 + q / 2; bubbles.span(y + Math.min(3.5, q), Math.min(top, y + 0.7 + q)); };
  put(1);
  return { add: [water, bubbles.points], tick: (f, _run, air) => bubbles.tick(f.t, air), level: (s) => put(s ?? 1) };
}

function mistBox(c: BuildCtx, k: Kit, b: BedSpec): Live {
  const { T, M, low } = c, { w, d, h, y } = b, x = w >= d, len = (x ? w : d) - 14, Y = y + h * 0.45;
  // Darker walls: a mist can only be seen against something dark.
  tub(k, b, "smoke");
  k.box("white", [w + 1, 1.6, d + 1], [0, y + h - 0.8, 0]);
  const lines = Math.max(1, Math.min(4, Math.round((x ? d : w) / 60))), n = Math.max(2, Math.min(9, Math.round(len / 28))), at = (u: number, v: number, q: number): Vec => (x ? [u, q, v] : [v, q, u]);
  const heads: Vec[] = [];
  for (let j = 0; j < lines; j++) {
    const v = ((j + 0.5) / lines - 0.5) * (x ? d : w);
    k.rod("pvc", at(-len / 2, v, Y), at(len / 2, v, Y), 0.9, 0.9, 8);
    for (let i = 0; i < n; i++) { const p = at(((i + 0.5) / n - 0.5) * len, v, Y); heads.push(p); k.cyl("blue", 0.7, 0.35, 1.6, [p[0], Y + 1.5, p[2]], [0, 0, 0], 8); }
  }
  // The header the hose joins, along the short side.
  const e = (x ? d : w) * (0.5 - 0.5 / lines);
  k.rod("pvc", at(-len / 2, -Math.max(e, (x ? b.d : 0) * 0.25), Y), at(-len / 2, Math.max(e, (x ? b.d : 0) * 0.25), Y), 0.9, 0.9, 8);
  if (x) k.rod("pvc", [-w / 2, Y, d * 0.25], [-len / 2, Y, d * 0.25], 0.9, 0.9, 8);
  const water = new T.Mesh(new T.BoxGeometry(w - 1, 3.5, d - 1), M.get("water")); water.position.y = y + 2.4; water.userData.nopick = true;
  const mist = new Cloud(T, M, "mist", heads.length * (low ? 8 : 26), (ph, i) => {
    const p = heads[i % heads.length], a = i * 2.39996, q = Math.min(1, ph * 1.6) * 13 * (0.35 + ((i * 7) % 11) / 16);
    return [p[0] + Math.cos(a) * q, Y + 2 + Math.sin(ph * 2.7) * h * 0.4 - ph * ph * h * 0.25, p[2] + Math.sin(a) * q];
  }, 0.55);
  return { add: [water, mist.points], tick: (f, run) => mist.tick(f.t, run) };
}

export function buildBed(c: BuildCtx): Part {
  const b = c.item.bed!, k = c.kit();
  const live = { nft: channels, flood: floodTable, raft, aero: mistBox }[b.system](c, k, b);
  const group = k.build(), run = new Eased(0, b.system === "flood" ? 0.7 : 2), air = new Eased(0, 2);
  for (const o of live.add) group.add(o);
  live.tick({ t: 0, dt: 0, air: true, draught: 0 }, 0, 0);
  return {
    group, top: b.y + b.h * 0.5, side: [-b.w * 0.3, b.d / 2],
    set() { run.to = group.userData.run === true ? 1 : 0; air.to = group.userData.air === true ? 1 : 0; },
    tick(f) { live.tick(f, run.step(f.dt), air.step(f.dt)); },
    busy: () => run.moving || air.moving || air.v > 0 || (run.v > 0 && b.system !== "flood"),
    level: live.level,
    dispose: live.dispose,
  };
}
