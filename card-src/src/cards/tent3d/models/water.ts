// Reservoir, hoses and cables. Hoses run as in a real tent: along the floor, under
// the wall nearest to the pump, down their own lane inside and up the pot's side;
// they are routed for any position of pump, pot and tent (also a pump inside).
import type * as THREE from "three";
import type { Link, Spec } from "../layout";
import { Eased, type BuildCtx, type Part } from "../part";

export interface TankPart extends Part { level(share: number | null): void }

const TANKS = {
  box: { w: 44, h: 46, d: 54 }, drum: { w: 44, h: 62, d: 44 }, can: { w: 26, h: 38, d: 20 }, bucket: { w: 32, h: 36, d: 32 }, ibc: { w: 62, h: 60, d: 62 },
} as const;

export function buildTank(c: BuildCtx): TankPart {
  const { T, M } = c, spec = c.item.tank!, k = c.kit();
  // Sizes follow the litres (the table holds each kind's shape), within what fits a card.
  const base = TANKS[spec.kind], vol = (base.w * base.h * base.d * (spec.kind === "box" || spec.kind === "ibc" || spec.kind === "can" ? 1 : 0.785)) / 1000;
  const f = Math.max(0.55, Math.min(1.5, Math.cbrt(spec.litres / vol)));
  const w = base.w * f, h = base.h * f, d = base.d * f, y0 = spec.kind === "ibc" ? 12 : 1.5, solid = spec.kind === "bucket" || spec.kind === "drum";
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
  const group = k.build();
  // Water: inside see-through tanks, plus a gauge on solid ones when a level is known.
  const water = new T.Mesh(new T.BoxGeometry(w - 2, 1, d - 2), M.get("water")); water.visible = !solid; group.add(water);
  const gauge = new T.Mesh(new T.BoxGeometry(2, 1, 1), M.get("water")); gauge.visible = false; group.add(gauge);
  const put = (s: number): void => {
    const q = Math.max(0.5, (h - 2) * s);
    water.scale.y = q; water.position.y = y0 + 1 + q / 2;
    gauge.scale.y = q; gauge.position.set(0, y0 + 1 + q / 2, d / 2 + 0.6);
  };
  put(0.7);
  return { group, top: y0 + h + 8, level(s) { put(s ?? 0.7); gauge.visible = solid && s !== null; } };
}

type P3 = [number, number, number];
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

/**
 * Floor route from outside point `a` to pot `b` (radius r, rim height `rim`).
 * Worked out in a frame whose +s axis points from the nearest wall into the tent.
 */
export function hoseRoute(spec: Spec, a: P3, b: { x: number; z: number; y: number; r: number; h: number }, lane: number): P3[] {
  const { w, d } = spec.tent, Y = 1.1;
  const gaps: [number, number, number][] = [[-a[0] - w / 2, -1, 0], [a[0] - w / 2, 1, 0], [-a[2] - d / 2, 0, -1], [a[2] - d / 2, 0, 1]];
  const [gap, nx, nz] = gaps.reduce((m, g) => (g[0] > m[0] ? g : m));
  // s: into the tent, q: along the wall.
  const S = (x: number, z: number) => -(x * nx + z * nz), Q = (x: number, z: number) => x * nz + z * nx;
  const back = (s: number, q: number, y: number): P3 => [-s * nx + q * nz, y, -s * nz + q * nx];
  const half = nx ? w / 2 : d / 2, sa = S(a[0], a[2]), qa = Q(a[0], a[2]), sb = S(b.x, b.z), qb = Q(b.x, b.z);
  const side = lane % 2 ? 1 : -1, qr = qb + side * Math.min(3, b.r * 0.3), up = b.y + b.h + 3;
  const edge = sb - b.r - 2, sl = Math.min(-half + 4 + lane * 1.7, edge - 1);
  const pts: P3[] = [a];
  if (gap > 0) {
    // Outside: along the ground to the wall, under it at the pump's own height along the wall.
    const span = nx ? d / 2 : w / 2, qw = Math.max(-span + 4, Math.min(span - 4, qa + (lane - 2) * 1.7));
    pts.push(back(sa + 4, qa, a[1]), back(sa + 4, qa, Y), back(Math.max(sa + 4, -half - 6), qw, Y), back(sl, qw, Y), back(sl, qr, Y));
  } else pts.push([a[0], Y, a[2]], back(sa, qr, Y));
  // Up the pot's near side (over the table's edge where there is one) and to its middle.
  const s0 = gap > 0 || sa <= edge ? edge : sb + b.r + 2;
  pts.push(back(s0, qr, Y), back(s0, qr, up), back(sb + (s0 > sb ? 1 : -1) * b.r * 0.55, qr, up), back(sb + (s0 > sb ? 1 : -1) * b.r * 0.55, qr, up - 2.4));
  return pts;
}

export interface Hose { link: Link; to: string; tick(t: number, dt: number): void; busy(): boolean; on(v: boolean): void }
export interface Links { group: THREE.Group; hoses: Hose[]; dispose(): void }

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }";
const FRAG = `uniform float t; uniform float on; uniform float len; varying vec2 vUv;
void main(){
  float p = smoothstep(0.5, 1.0, fract(vUv.x * len / 14.0 - t * 1.5));
  vec3 idle = vec3(0.30,0.36,0.41); vec3 wet = vec3(0.10,0.62,0.86) + vec3(0.35,0.36,0.14) * p;
  float shade = 0.72 + 0.28 * sin(vUv.y * 6.2832);
  gl_FragColor = vec4(mix(idle, wet, on) * shade, 1.0);
}`;

export function buildLinks(T: BuildCtx["T"], M: BuildCtx["M"], spec: Spec, low: boolean): Links {
  const group = new T.Group(), hoses: Hose[] = [], own: THREE.Material[] = [];
  const at = new Map(spec.items.map((i) => [i.id, i]));
  const lanes = new Map<string, number>(), tube = (path: THREE.Curve<THREE.Vector3>, r: number, m: THREE.Material): THREE.Mesh => {
    const len = path.getLength();
    const mesh = new T.Mesh(new T.TubeGeometry(path, Math.max(12, Math.min(220, Math.round(len / (low ? 7 : 3.5)))), r, low ? 5 : 8, false), m);
    mesh.userData.nopick = true;
    group.add(mesh);
    return mesh;
  };
  for (const l of spec.links) {
    const a = at.get(l.from), b = at.get(l.to);
    if (!a || !b) continue;
    if (l.kind === "cable") {
      const from = new T.Vector3(a.place.x, a.place.y + 3, a.place.z), to = new T.Vector3(b.place.x, b.place.y + 2, b.place.z);
      const y = 0.6, m = from.clone().lerp(to, 0.5);
      const mid = b.place.y > 30 ? new T.Vector3(to.x, y, to.z) : new T.Vector3(m.x + (to.z - from.z) * 0.12, y, m.z - (to.x - from.x) * 0.12);
      const a1 = from.clone().lerp(mid, 0.25).setY(y), pts = [from, a1, mid, ...(b.place.y > 30 ? [] : [mid.clone().lerp(to, 0.75).setY(y)]), to];
      tube(new T.CatmullRomCurve3(pts, false, "centripetal"), 0.32, M.get("cable"));
      continue;
    }
    const lane = lanes.get(l.device) ?? lanes.size;
    lanes.set(l.device, lane);
    const mat = new T.ShaderMaterial({ uniforms: { t: { value: 0 }, on: { value: 0 }, len: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG });
    own.push(mat);
    let path: THREE.Curve<THREE.Vector3>;
    if (b.pot) path = rounded(T, hoseRoute(spec, [a.place.x, a.place.y + 12.5, a.place.z], { x: b.place.x, y: b.place.y, z: b.place.z, r: b.pot.r, h: b.pot.h }, lane), 3);
    else path = new T.CatmullRomCurve3([new T.Vector3(a.place.x, 6, a.place.z), new T.Vector3((a.place.x + b.place.x) / 2, 2.4, (a.place.z + b.place.z) / 2), new T.Vector3(b.place.x, 5.4, b.place.z)]);
    mat.uniforms.len.value = path.getLength();
    tube(path, 0.75, mat);
    const v = new Eased(0, 4);
    hoses.push({
      link: l, to: l.to, on: (x) => { v.to = x ? 1 : 0; }, busy: () => v.moving || v.v > 0,
      tick(t, dt) { mat.uniforms.on.value = v.step(dt); if (v.v > 0) mat.uniforms.t.value = t % 1000; },
    });
  }
  return { group, hoses, dispose() { group.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.()); own.forEach((m) => m.dispose()); } };
}
