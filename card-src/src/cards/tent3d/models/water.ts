// The tank, and the tubes of all hoses, pipes, air lines and cables (routes.ts says where they run).
import type * as THREE from "three";
import { tankSize, type Link, type P3, type Spec } from "../layout";
import { routes } from "../routes";
import { Local, mergeGeometries, type Kit, type Vec } from "../kit";
import { Bubbles, Eased, type BuildCtx, type Part } from "../part";
import type { TankKind } from "../settings";
import { flowMaterial, type FlowLook } from "./flow";
import { round, seam, stand, sweep } from "./shapes";

const HALF = Math.PI / 2;

interface Size { w: number; h: number; d: number; y0: number; top: number; r: number; seg: number }
/** A ball valve at the foot of a tank, pointing to +z. */
export function tap(k: Kit, at: Vec, size = 1): void {
  const q = new Local(k, k.matrix(at, [0, 0, 0], size));
  round(q, "pvc", [[-1, 1.8], [0.2, 1.8], [0.2, 1.1], [2, 1.1], [2, 1.6], [4.6, 1.6], [4.6, 1.1], [6.4, 1.1], [6.4, 0.8]], 18);
  q.cyl("grey", 0.4, 0.4, 1.4, [0, 2, 3.3], [0, 0, 0], 10).soft("#c8372d", [4.6, 0.5, 1.1], [1.4, 2.8, 3.3], [0, 0, 0], 0.22);
}
export const TANKS: Record<TankKind, (k: Kit, s: Size) => void> = {
  box(k, { w, h, d, y0, top }) {
    // Clear sheet between four posts, a lid with its hatch, a scale and the tap.
    k.soft("tank", [w, h, d], [0, y0 + h / 2, 0], [0, 0, 0], 2.4, 2).soft("steel", [w + 1.6, 2.4, d + 1.6], [0, y0 + 0.4, 0], [0, 0, 0], 0.8);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl("steel", 1.15, 1.15, h + 1, [x * (w / 2 - 0.2), y0 + h / 2, z * (d / 2 - 0.2)], [0, 0, 0], 14);
    k.soft("white", [w + 3, 2.6, d + 3], [0, top + 1, 0], [0, 0, 0], 1.1, 2); seam(k, w + 3, d + 3, 1.1, [0, top + 0.2, 0], "grey");
    k.soft("white", [w * 0.46, 1.2, d * 0.4], [0, top + 2.6, 0], [0, 0, 0], 0.5).tube("grey", [[-3.4, top + 3, d * 0.1], [-3, top + 4.6, d * 0.1], [3, top + 4.6, d * 0.1], [3.4, top + 3, d * 0.1]], 0.45, 16, 8);
    for (const x of [-1, 1]) k.cyl("grey", 0.7, 0.7, 3, [x * w * 0.14, top + 3, -d * 0.2], [0, 0, HALF], 12);
    for (let i = 1; i < 10; i++) k.box("steel", [i % 5 ? 1.4 : 2.8, 0.18, 0.1], [w / 2 - 4.6 + (i % 5 ? 0.7 : 0), y0 + (h * i) / 10, d / 2 + 0.05]);
    tap(k, [-w * 0.28, y0 + 3.6, d / 2]);
  },
  drum(k, { h, y0, top, r, seg }) {
    // Barrel with two rolling hoops, clamp ring, bungs.
    stand(k, "blue", [[y0, 0], [y0, r - 1.6], [y0 + 0.8, r - 0.5], [y0 + 3, r], ...[0.32, 0.66].flatMap((q): [number, number][] => [[y0 + h * q - 1.8, r], [y0 + h * q - 0.8, r + 0.9], [y0 + h * q + 0.8, r + 0.9], [y0 + h * q + 1.8, r]]), [top - 4, r], [top - 1.5, r - 0.8], [top - 0.6, r - 0.8]], seg);
    stand(k, "blue", [[top - 0.8, r + 0.2], [top + 0.9, r + 0.4], [top + 1.3, r], [top + 1.1, r - 1.6], [top + 0.4, r - 2], [top + 0.4, 0]], seg); k.ring("wire", r + 0.35, 0.55, [0, top - 0.2, 0], [HALF, 0, 0], seg);
    k.soft("wire", [3.4, 1.4, 1.4], [0, top - 0.2, r + 1], [0, 0, 0], 0.4); for (const x of [-1, 1]) stand(k, "black", [[top, 0], [top, 3], [top + 1.6, 2.8], [top + 1.8, 2.2], [top + 1.8, 0]], 20, [x * r * 0.5, 0, 0]);
    for (const s of [-1, 1]) k.tube("black", [[s * (r - 0.2), top - 6, -4], [s * (r + 2.4), top - 6.6, -3.4], [s * (r + 2.4), top - 6.6, 3.4], [s * (r - 0.2), top - 6, 4]], 0.7, 18, 8);
    tap(k, [r * 0.5, y0 + 4, r * 0.84]);
  },
  can(k, { w, h, d, y0, top }) {
    // Canister: moulded panels, a handle through the shoulder, screw cap.
    k.soft("tank", [w, h - 1, d], [0, y0 + h / 2 - 0.5, 0], [0, 0, 0], 3, 3);
    for (const s of [-1, 1]) for (const q of [0.3, 0.5, 0.7]) k.soft("tank", [w * 0.72, 1.4, 0.8], [0, y0 + h * q, s * (d / 2 + 0.05)], [0, 0, 0], 0.35);
    k.tube("tank", [[-w * 0.06, top - 1.4, 0], [0, top + 3.4, 0], [w * 0.14, top + 4.2, 0], [w * 0.3, top + 3.4, 0], [w * 0.36, top - 1.4, 0]], 1.3, 24, 10);
    stand(k, "white", [[top - 1.4, 3], [top + 0.6, 3], [top + 0.6, 0]], 20, [-w / 4, 0, 0]); stand(k, "blue", [[top + 0.4, 0], [top + 0.4, 3.3], [top + 2.6, 3.2], [top + 3, 2.8], [top + 3, 0]], 24, [-w / 4, 0, 0]);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; k.box("blue", [0.4, 2, 0.4], [-w / 4 + Math.cos(a) * 3.25, top + 1.5, Math.sin(a) * 3.25], [0, -a, 0]); }
    for (let i = 1; i < 9; i++) k.box("steel", [i % 2 ? 0.9 : 1.6, 0.16, 0.1], [w / 2 - 4, y0 + (h * i) / 9.5, d / 2 + 0.04]);
  },
  bucket(k, { h, y0, top, r, seg }) {
    // Tapered bucket with stiffening rims, its lid and the bail.
    const at = (q: number): number => r * (0.85 + 0.15 * q);
    stand(k, "black", [[y0, 0], [y0, r * 0.82], [y0 + 0.5, at(0)], [y0 + h * 0.78, at(0.78)], [y0 + h * 0.78, at(0.78) + 0.8], [y0 + h * 0.81, at(0.81) + 0.8], [y0 + h * 0.81, at(0.81)], [y0 + h * 0.9, at(0.9)], [y0 + h * 0.9, at(0.9) + 0.8], [y0 + h * 0.93, at(0.93) + 0.8], [y0 + h * 0.93, at(0.93)], [top, r]], seg);
    stand(k, "black", [[top - 1.8, r + 0.6], [top - 1.6, r + 1], [top + 0.6, r + 1], [top + 1.2, r + 0.4], [top + 1.2, r - 0.8], [top + 0.4, r - 1.4], [top + 0.4, 0]], seg);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.box("black", [r * 0.62, 0.5, 0.7], [Math.cos(a) * r * 0.5, top + 0.6, Math.sin(a) * r * 0.5], [0, -a, 0]); }
    k.ring("black", r * 0.18, 0.4, [0, top + 0.6, 0], [HALF, 0, 0], 24);
    for (const s of [-1, 1]) k.cyl("black", 1.3, 1.3, 1.6, [s * (at(0.86) + 0.8), y0 + h * 0.86, 0], [0, 0, HALF], 14);
    const R = at(0.86) + 1.6; k.tube("wire", Array.from({ length: 9 }, (_, i): Vec => { const a = (i / 8) * Math.PI; return [Math.cos(a) * R, y0 + h * 0.86 - Math.sin(a) * h * 0.3, Math.sin(a) * R * 0.98]; }), 0.24, 40, 6);
  },
  ibc(k, { w, h, d, y0, top }) {
    // Caged tank on its pallet, screw lid on top, a big tap below.
    for (const z of [-d / 2 + 4, 0, d / 2 - 4]) for (const x of [-1, 0, 1]) k.box("wood", [12, 5, 8], [x * (w / 2 - 6), 4, z]);
    for (const z of [-d / 2 + 4, 0, d / 2 - 4]) k.box("wood", [w + 4, 1.4, 8], [0, 0.8, z]).box("wood", [w + 4, 1.2, 8], [0, 7, z]);
    for (let i = 0; i < 6; i++) k.box("wood", [w / 6 - 1.4, 1.4, d + 4], [((i + 0.5) / 6 - 0.5) * w, 8.4, 0]);
    k.soft("tank", [w, h, d], [0, y0 + h / 2, 0], [0, 0, 0], 4, 3);
    const X = w / 2 + 1, Z = d / 2 + 1, n = 6;
    for (let i = 0; i <= n; i++) { const t = i / n - 0.5; for (const s of [-1, 1]) k.rod("alu", [t * 2 * X, y0 - 1, s * Z], [t * 2 * X, top + 0.6, s * Z], 0.5, 0.5, 8).rod("alu", [s * X, y0 - 1, t * 2 * Z], [s * X, top + 0.6, t * 2 * Z], 0.5, 0.5, 8); }
    for (const q of [0, 0.24, 0.48, 0.72, 1]) for (const s of [-1, 1]) k.rod("alu", [-X, y0 + h * q, s * (Z + 0.6)], [X, y0 + h * q, s * (Z + 0.6)], 0.5, 0.5, 8).rod("alu", [s * (X + 0.6), y0 + h * q, -Z], [s * (X + 0.6), y0 + h * q, Z], 0.5, 0.5, 8);
    for (const x of [-0.24, 0.24]) k.box("alu", [2, 0.8, d + 2], [x * w, top + 0.9, 0]);
    k.soft("alu", [w * 0.4, h * 0.28, 0.4], [0, y0 + h * 0.6, Z + 1.3], [0, 0, 0], 0.18); k.box("white", [w * 0.34, h * 0.2, 0.1], [0, y0 + h * 0.6, Z + 1.54]);
    stand(k, "#c8372d", [[top, 6.6], [top + 2, 6.6], [top + 2.6, 6], [top + 2.6, 0]], 28); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; k.box("#c8372d", [0.6, 1.8, 0.6], [Math.cos(a) * 6.6, top + 1, Math.sin(a) * 6.6], [0, -a, 0]); }
    tap(k, [0, y0 + 5, d / 2], 1.7);
  },
};

export function buildTank(c: BuildCtx): Part {
  const { T, M } = c, spec = c.item.tank!, k = c.kit();
  const { w, h, d } = tankSize(spec), y0 = spec.kind === "ibc" ? 12 : 1.5, solid = spec.kind === "bucket" || spec.kind === "drum", seg = c.low ? 24 : 44, top = y0 + h, r = w / 2;
  TANKS[spec.kind](k, { w, h, d, y0, top, r, seg });
  if (spec.air) k.cyl("blue", 2.2, 2, 2.8, [w * 0.2, y0 + 2, d * 0.2], [0, 0, 0], 14);
  const group = k.build();
  // Water: inside see-through tanks, plus a gauge on solid ones when a level is known.
  const water = new T.Mesh(new T.BoxGeometry(w - 2, 1, d - 2), M.get("water")); water.visible = !solid; group.add(water);
  const gauge = new T.Mesh(new T.BoxGeometry(2, 1, 1), M.get("water")); gauge.visible = false; group.add(gauge);
  const bubbles = spec.air && !solid ? new Bubbles(T, M, c.low ? 8 : 20, (i, n) => { const a = i * 2.39996, q = 3.2 * Math.sqrt(i / n); return [w * 0.2 + Math.cos(a) * q, d * 0.2 + Math.sin(a) * q]; }) : null, air = new Eased(0, 2);
  if (bubbles) group.add(bubbles.points);
  const put = (s: number): void => {
    const q = Math.max(0.5, (h - 2) * s);
    bubbles?.span(y0 + Math.min(4, q), y0 + 1 + q);
    water.scale.y = q; water.position.y = y0 + 1 + q / 2;
    gauge.scale.y = q; gauge.position.set(0, y0 + 1 + q / 2, d / 2 + 0.6);
  };
  put(0.7);
  return {
    group, top: y0 + h + 8, level(s) { put(s ?? 0.7); gauge.visible = solid && s !== null; },
    ...(bubbles ? { set: () => { air.to = group.userData.air === true ? 1 : 0; }, tick: (f) => bubbles.tick(f.t, air.step(f.dt)), busy: () => air.moving || air.v > 0 } satisfies Partial<Part> : {}),
  };
}

/**
 * A line through `pts`: straight runs with rounded corners, `bend` wide. It has rows of faces where
 * it turns and none in between. Its texture runs by length, so lines of any length share a material.
 */
export function pipe(T: BuildCtx["T"], pts: readonly P3[], r: number, bend: number, sides: number, turns = 5): THREE.BufferGeometry {
  const far = (a: P3, b: P3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), v = pts.filter((p, i) => !i || far(p, pts[i - 1]) > 0.05), mid: number[] = [], along: number[] = [];
  const add = (p: P3): void => { const n = mid.length, d = n ? far(p, [mid[n - 3], mid[n - 2], mid[n - 1]]) : 0; if (n && d < 0.01) return; mid.push(...p); along.push((along[along.length - 1] ?? 0) + d); };
  add(v[0]);
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1], b = v[i], d = v[i + 1], la = far(a, b), ld = far(b, d), q = Math.min(bend, la / 2, ld / 2), on = (p: P3, l: number): P3 => [b[0] + ((p[0] - b[0]) * q) / l, b[1] + ((p[1] - b[1]) * q) / l, b[2] + ((p[2] - b[2]) * q) / l], s = on(a, la), e = on(d, ld);
    for (let j = 0; j <= turns; j++) { const t = j / turns, x = (1 - t) ** 2, y = 2 * t * (1 - t), z = t * t; add([s[0] * x + b[0] * y + e[0] * z, s[1] * x + b[1] * y + e[1] * z, s[2] * x + b[2] * y + e[2] * z]); }
  }
  if (v.length > 1) add(v[v.length - 1]);
  if (mid.length < 6) { mid.push(mid[0], mid[1] + 0.1, mid[2]); along.push(0.1); }
  return sweep(T, mid, () => r, sides, (i) => along[i]);
}

/** All lines of one device and kind: they run together, so they are one mesh. */
export interface Hose { link: Link; to: string[]; /** Pots it drips into from above. */ over: string[]; tick(t: number, dt: number): void; busy(): boolean; on(v: boolean): void }
export interface Links { group: THREE.Group; hoses: Hose[]; dispose(): void }

/** Radius, corner and colours by kind of line. */
const LOOKS: Record<Link["kind"], { r: number; bend: number; look: Partial<FlowLook> }> = {
  hose: { r: 0.75, bend: 2.2, look: {} }, pipe: { r: 1.5, bend: 3, look: { idle: 0x9aa3ab, gap: 20 } }, air: { r: 0.38, bend: 1.6, look: { idle: 0x6f8794, wet: 0xa9c6d3, pulse: 0x44332a, gap: 9 } }, cable: { r: 0.32, bend: 1.2, look: {} },
};

export function buildLinks(T: BuildCtx["T"], M: BuildCtx["M"], spec: Spec, low: boolean): Links {
  const group = new T.Group(), hoses: Hose[] = [], own: THREE.Material[] = [], over = new Set(spec.links.filter((l) => l.kind === "hose" && l.low === undefined && l.to.startsWith("pot:")));
  const show = (geo: THREE.BufferGeometry[], m: THREE.Material): void => {
    if (!geo.length) return;
    const mesh = new T.Mesh(mergeGeometries(T, geo.map((g) => ({ geo: g, m: null }))), m);
    mesh.userData.nopick = true;
    group.add(mesh);
  };
  const cables: THREE.BufferGeometry[] = [], lines = new Map<string, { link: Link; to: Set<string>; over: string[]; geo: THREE.BufferGeometry[] }>();
  for (const { link, pts } of routes(spec)) {
    const { r, bend } = LOOKS[link.kind], geo = pipe(T, pts, r, bend, low ? 5 : r < 0.5 ? 6 : 8, low ? 3 : 5);
    if (link.kind === "cable") { cables.push(geo); continue; }
    const key = `${link.device}|${link.kind}`, line = lines.get(key) ?? { link, to: new Set(), over: [], geo: [] };
    lines.set(key, line);
    line.to.add(link.to); line.geo.push(geo);
    if (over.has(link)) line.over.push(link.to);
  }
  show(cables, M.get("cable"));
  for (const { link, to, over: drips, geo } of lines.values()) {
    const mat = flowMaterial(T, LOOKS[link.kind].look), v = new Eased(0, 4);
    own.push(mat);
    show(geo, mat);
    hoses.push({
      link, to: [...to], over: drips, on: (x) => { v.to = x ? 1 : 0; }, busy: () => v.moving || v.v > 0,
      tick(t, dt) { mat.uniforms.on.value = v.step(dt); if (v.v > 0) mat.uniforms.t.value = t % 1000; },
    });
  }
  return { group, hoses, dispose() { group.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.()); own.forEach((m) => m.dispose()); } };
}
