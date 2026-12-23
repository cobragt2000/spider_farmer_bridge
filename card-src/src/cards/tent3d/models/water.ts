// The tank, and the tubes of all hoses, pipes, air lines and cables (routes.ts says where they run).
import type * as THREE from "three";
import { tankSize, type Link, type P3, type Spec } from "../layout";
import { routes } from "../routes";
import { mergeGeometries } from "../kit";
import { Bubbles, Eased, type BuildCtx, type Part } from "../part";
import { flowMaterial, type FlowLook } from "./flow";

export function buildTank(c: BuildCtx): Part {
  const { T, M } = c, spec = c.item.tank!, k = c.kit();
  const { w, h, d } = tankSize(spec), y0 = spec.kind === "ibc" ? 12 : 1.5, solid = spec.kind === "bucket" || spec.kind === "drum";
  const round = solid, wall = solid ? (spec.kind === "drum" ? "blue" : "black") : "tank";
  if (round) k.cyl(wall, (w / 2) * (spec.kind === "bucket" ? 0.85 : 1), w / 2, h, [0, y0 + h / 2, 0], [0, 0, 0], 32).cyl(wall, w / 2 + 0.8, w / 2 + 0.8, 1.8, [0, y0 + h + 0.4, 0], [0, 0, 0], 32);
  else k.box(wall, [w, h, d], [0, y0 + h / 2, 0]);
  if (spec.kind === "drum") for (const q of [0.32, 0.66]) k.ring("steel", w / 2 + 0.2, 0.7, [0, y0 + h * q, 0], [Math.PI / 2, 0, 0], 32);
  if (spec.kind === "box") {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box("steel", [2, h + 1, 2], [(sx * w) / 2, y0 + h / 2, (sz * d) / 2]);
    k.box("white", [w + 2, 2, d + 2], [0, y0 + h + 1, 0]).box("grey", [w * 0.4, 1, d * 0.35], [0, y0 + h + 2.4, 0]);
  }
  if (spec.kind === "can") k.cyl("blue", 2.8, 2.8, 2.6, [-w / 4, y0 + h + 1.2, 0], [0, 0, 0], 18).ring("white", 5, 1, [w / 6, y0 + h - 0.6, 0], [0, 0, 0], 18, Math.PI);
  if (spec.kind === "ibc") {
    for (const z of [-d / 2 + 4, 0, d / 2 - 4]) k.box("wood", [w + 4, 7, 6], [0, 3.5, z]);
    for (let i = 0; i < 5; i++) k.box("wood", [w / 5 - 1.5, 2, d + 4], [((i + 0.5) / 5 - 0.5) * w, 8.5, 0]);
    for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) {
      const t = i / 5 - 0.5;
      k.box("alu", [0.7, h, 0.7], [t * w, y0 + h / 2, s * (d / 2 + 0.8)]).box("alu", [0.7, h, 0.7], [s * (w / 2 + 0.8), y0 + h / 2, t * d]);
    }
    for (const q of [0.02, 0.35, 0.68, 1]) for (const s of [-1, 1]) k.box("alu", [w + 2, 0.7, 0.7], [0, y0 + h * q, s * (d / 2 + 0.8)]).box("alu", [0.7, 0.7, d + 2], [s * (w / 2 + 0.8), y0 + h * q, 0]);
    k.cyl("blue", 6, 6, 3, [0, y0 + h + 1.5, 0], [0, 0, 0], 20);
  }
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

/** Straight runs with rounded corners through `pts`. */
function rounded(T: BuildCtx["T"], pts: P3[], r: number): THREE.CurvePath<THREE.Vector3> {
  const v = pts.map((p) => new T.Vector3(...p)).filter((p, i, a) => i === 0 || p.distanceTo(a[i - 1]) > 0.05);
  const path = new T.CurvePath<THREE.Vector3>();
  let from = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1], b = v[i], d = v[i + 1], q = Math.min(r, b.distanceTo(a) / 2, b.distanceTo(d) / 2);
    const s = b.clone().addScaledVector(b.clone().sub(a).normalize(), -q), e = b.clone().addScaledVector(d.clone().sub(b).normalize(), q);
    if (from.distanceTo(s) > 0.01) path.add(new T.LineCurve3(from, s));
    path.add(new T.QuadraticBezierCurve3(s, b, e));
    from = e;
  }
  path.add(new T.LineCurve3(from, v[v.length - 1]));
  return path;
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
    const { r, bend } = LOOKS[link.kind], path = rounded(T, pts, bend), len = path.getLength();
    // Straight runs need few segments; the corners get theirs from the curve's own points.
    const geo = new T.TubeGeometry(path, Math.max(8, Math.min(low ? 90 : 200, Math.round(len / (low ? 6 : 3)))), r, low ? 5 : 8, false), uv = geo.attributes.uv as THREE.BufferAttribute;
    if (link.kind === "cable") { cables.push(geo); continue; }
    // Lengths go into the texture coordinates, so lines of any length can share a material.
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len);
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
