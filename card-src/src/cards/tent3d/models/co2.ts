// The CO₂ supply: up to four cylinders in a rack, joined by a header; regulator with two
// gauges, solenoid valve and flow meter; and the ring over the plants that spreads the gas.
import type * as THREE from "three";
import type { P3 } from "../layout";
import { Local, type Kit, type Vec } from "../kit";
import { Cloud, Eased, type BuildCtx, type Part } from "../part";
import { gauge, round, stand } from "./shapes";

const HALF = Math.PI / 2, BRASS = "*c79a4b", FOOT_Y = 1.6;
const OPEN = 0xff8a2a, WARN = 0xff5a3c;
/** Radius and height up to the neck of a cylinder, by kilograms of gas. */
const CYLINDER: Record<number, [number, number]> = { 2: [5.3, 38], 5: [7, 57], 10: [8.9, 80], 20: [11.4, 116] };

export interface Gas { bottles: number; kg: number }
/** Measures of a supply: the cylinders, the header behind them, and where the regulator starts. */
function measure({ bottles: n, kg }: Gas) {
  const [r, h] = CYLINDER[kg] ?? CYLINDER[10], step = r * 2 + 2.8, neck = FOOT_Y + h, x0 = (-(n - 1) * step) / 2, rack = (n - 1) * step + r * 2 + 5, back = -r - 2.2, bar = neck + 10.5;
  const start: Vec = n > 1 ? [-x0 + r + 0.6, bar, back + 1.9] : [x0 + 1.1, neck + 4.2, 0];
  return { r, h, step, neck, x0, rack, back, bar, start };
}
/** Floor it takes (w x d, cm), and where the gas leaves it. */
export function gasSize(g: Gas): { foot: [number, number]; out: P3; top: number } {
  const m = measure(g), right = m.start[0] + 25.5;
  return { foot: [Math.round(Math.max(m.rack / 2, right) * 2), Math.round(m.r * 2 + 9)], out: [m.start[0] + 24.9, m.start[1] + 11.2, m.start[2]], top: Math.max(m.bar, m.start[1] + 12) + 4 };
}

function cylinder(k: Kit, x: number, r: number, h: number, neck: number, seg: number, low: boolean): void {
  const at: Vec = [x, 0, 0], shoulder = neck - r * 1.05;
  stand(k, "#3d444c", [[FOOT_Y, 0], [FOOT_Y, r - 1], [FOOT_Y + 0.4, r - 0.35], [FOOT_Y + 1.2, r], [shoulder, r]], seg, at);
  stand(k, "#a7aeb4", [[shoulder, r], [shoulder + r * 0.3, r * 0.965], [shoulder + r * 0.55, r * 0.86], [shoulder + r * 0.75, r * 0.69], [shoulder + r * 0.9, r * 0.48], [neck - 0.5, r * 0.32], [neck, r * 0.25], [neck + 1.5, r * 0.25], [neck + 1.5, 0]], seg, at);
  stand(k, "rubber", [[FOOT_Y - 0.1, 0], [FOOT_Y - 0.1, r - 0.2], [FOOT_Y + 0.5, r + 0.35], [FOOT_Y + 3.2, r + 0.35], [FOOT_Y + 3.7, r]], seg, at);
  // The strap that holds it to the rack, with its buckle.
  k.cyl("black", r + 0.14, r + 0.14, 1.8, [x, FOOT_Y + h * 0.66, 0], [0, 0, 0], seg, true).soft("wire", [2.6, 2.4, 0.7], [x + r * 0.62, FOOT_Y + h * 0.66, r * 0.82], [0, 0.65, 0], 0.25);
  // Brass valve and its hand wheel.
  stand(k, BRASS, [[neck + 1.4, 0], [neck + 1.4, 1.7], [neck + 2.4, 1.7], [neck + 2.8, 1.3], [neck + 5.6, 1.3], [neck + 6, 0.8], [neck + 7.2, 0.8], [neck + 7.2, 0]], 18, at);
  stand(k, "black", [[neck + 7, 0], [neck + 7, 1.9], [neck + 7.5, 2.4], [neck + 8.9, 2.4], [neck + 9.4, 1.9], [neck + 9.4, 0]], 20, at);
  if (!low) for (let j = 0; j < 10; j++) { const a = (j / 10) * Math.PI * 2; k.cyl("black", 0.34, 0.34, 1.7, [x + Math.cos(a) * 2.35, neck + 8.2, Math.sin(a) * 2.35], [0, 0, 0], 6); }
  k.add("co2Label", new k.T.CylinderGeometry(r + 0.07, r + 0.07, Math.min(h * 0.26, r * 2.1), low ? 14 : 26, 1, true, -1.05, 2.1), k.matrix([x, FOOT_Y + h * 0.43, 0]));
}

/** From the cylinders to the right: regulator with its gauges, solenoid valve, flow meter. */
function regulator(q: Kit, floor: number, low: boolean): void {
  const T = q.T, nut = (m: string, x: number, r: number, l: number) => q.add(m, new T.CylinderGeometry(r, r, l, 6), q.matrix([x, 0, 0], [0, 0, HALF]));
  nut("wire", 1.6, 1.75, 1.9); q.cyl("alu", 0.95, 0.95, 3, [3.6, 0, 0], [0, 0, HALF], 14);
  stand(q, "alu", [[-2.2, 0], [-2.2, 1.9], [-1.7, 2.5], [2, 2.5], [2.7, 1.9], [2.7, 0]], 26, [6.6, 0, 0]); round(q, "black", [[2.2, 0], [2.2, 1.6], [2.9, 1.95], [5, 1.95], [5.5, 1.5], [5.5, 0]], 22, [6.6, 0, 0]);
  for (const [x, a] of [[3.9, 2.35], [9.3, 0.95]]) { q.rod("alu", [6.6, 2, 0], [x, 4.4, 0.4], 0.5, 0.5, 8); gauge(q, 2.35, [x, 6.4, 1.3], a); }
  // Valve body in brass, its coil on top, and the cable to the outlet.
  q.cyl("alu", 0.85, 0.85, 3, [10.2, 0, 0], [0, 0, HALF], 14); nut(BRASS, 12, 1.5, 1.4); q.soft(BRASS, [4.2, 3.3, 3.5], [14.8, 0, 0], [0, 0, 0], 0.5, 2); nut(BRASS, 17.6, 1.5, 1.4);
  q.cyl("wire", 1.05, 1.05, 1.6, [14.8, 2.3, 0], [0, 0, 0], 14).soft("black", [4.4, 4.8, 4.4], [14.8, 5.3, 0], [0, 0, 0], 0.8, 2).add("wire", new T.CylinderGeometry(1.1, 1.1, 0.7, 6), q.matrix([14.8, 8, 0]));
  q.soft("steel", [2.8, 3, 2.4], [14.8, 5.5, 3.1], [0, 0, 0], 0.45, 2).cyl("black", 0.6, 0.6, 1, [14.8, 3.6, 3.2], [0, 0, 0], 10);
  q.tube("cable", [[14.8, 3.2, 3.2], [15, 0.4, 4], [15.2, floor * 0.25, 4.2], [14.8, floor * 0.7, 3.4], [14.4, floor + 4, 2.4], [13.4, floor + 0.5, -0.6], [9, floor + 0.4, -8]], 0.3, low ? 24 : 44, 6);
  // Flow meter: a scale behind a clear tube, its knob below.
  q.cyl("alu", 0.75, 0.75, 2.2, [19.2, 0, 0], [0, 0, HALF], 12).soft("alu", [3.4, 2.8, 2.8], [21.6, 0, 0], [0, 0, 0], 0.4); round(q, "black", [[1.4, 0], [1.4, 0.6], [1.9, 1.15], [3, 1.15], [3.3, 0.8], [3.3, 0]], 16, [21.6, 0, 0]);
  q.box("white", [2, 8.8, 0.14], [21.6, 5.8, -1.3]); for (let i = 0; i < 8; i++) q.box("black", [i % 2 ? 0.6 : 1.1, 0.12, 0.06], [21.6, 2.2 + i * 1.05, -1.2]);
  q.cyl("clear", 1.2, 1.2, 9, [21.6, 5.9, 0], [0, 0, 0], 20).soft("alu", [3.2, 1.9, 2.8], [21.6, 11.2, 0], [0, 0, 0], 0.4).cyl("alu", 0.5, 0.42, 1.9, [24, 11.2, 0], [0, 0, HALF], 12);
}

export function buildGas(c: BuildCtx): Part {
  const { T, M, low } = c, gas = c.item.gas!, m = measure(gas), k = c.kit(), seg = low ? 22 : 40, n = gas.bottles, [ix, iy, iz] = m.start;
  // Rack: base plate, two posts, two rails.
  k.soft("steel", [m.rack, 1.3, m.r * 2 + 7], [0, 0.95, -1.4], [0, 0, 0], 0.4);
  for (const x of [-1, 1]) for (const z of [m.r - 1, -m.r - 2.6]) k.cyl("rubber", 1.1, 1.1, 0.5, [x * (m.rack / 2 - 1.8), 0.25, z], [0, 0, 0], 12);
  const post = n > 1 ? m.bar + 1.2 : FOOT_Y + m.h * 0.74;
  for (const x of [-1, 1]) k.soft("steel", [2, post, 1.4], [x * (m.rack / 2 - 1.4), post / 2 + 0.6, m.back], [0, 0, 0], 0.3);
  for (const q of [0.28, 0.66]) k.soft("steel", [m.rack - 2, 2.2, 1], [0, FOOT_Y + m.h * q, m.back + 0.7], [0, 0, 0], 0.3);
  for (let i = 0; i < n; i++) {
    const x = m.x0 + i * m.step;
    cylinder(k, x, m.r, m.h, m.neck, seg, low);
    if (n < 2) continue;
    // Pigtail from the valve up to the header.
    k.cyl(BRASS, 0.95, 0.95, 2.6, [x, m.neck + 4.2, -2.2], [HALF, 0, 0], 14).add("wire", new T.CylinderGeometry(1.5, 1.5, 1.3, 6), k.matrix([x, m.neck + 4.2, -3.6], [HALF, 0, 0]));
    k.tube("wire", [[x, m.neck + 4.2, -4.2], [x, m.neck + 4.4, -5.8], [x, m.neck + 6.4, iz - 0.2], [x, m.bar - 1.6, iz]], 0.55, 18, 8).add("wire", new T.CylinderGeometry(1.3, 1.3, 1.2, 6), k.matrix([x, m.bar - 1.3, iz]));
  }
  if (n > 1) k.cyl("alu", 0.95, 0.95, m.r + 3.6 - m.x0 * 2, [(m.r - 1.4) / 2 - 0.3, m.bar, iz], [0, 0, HALF], 16).ball("alu", 1.05, [m.x0 - 2, m.bar, iz], 1, 14, 10);
  regulator(new Local(k, k.matrix(m.start)), -iy, low);
  // Lit while the valve is open, and the ball that the flow lifts.
  const lamp = M.own({ color: 0x2b1a10, emissive: OPEN, emissiveIntensity: 0, roughness: 0.5 }), ball = new T.Mesh(new T.SphereGeometry(0.68, 16, 12), M.get("+d2321e"));
  k.box(lamp, [1.5, 0.45, 0.2], [ix + 14.8, iy + 6.5, iz + 4.32]);
  const group = k.build(), valve = new Eased(0, 3);
  ball.position.set(ix + 21.6, iy + 2.1, iz); group.add(ball);
  let alert = false;
  return {
    group, top: gasSize(gas).top,
    set([d]) {
      alert = !!d?.alert; valve.to = d?.on && !d.offline ? 1 : 0;
      lamp.emissive.setHex(alert ? WARN : OPEN).convertSRGBToLinear();
      if (!valve.moving) lamp.emissiveIntensity = Math.max(valve.v * 1.8, alert ? 1 : 0);
    },
    tick(f) {
      const v = valve.step(f.dt);
      lamp.emissiveIntensity = alert ? 0.7 + 0.9 * (0.5 + 0.5 * Math.sin(f.t * 5)) : v * 1.8;
      ball.position.y = iy + 2.1 + v * (4.6 + Math.sin(f.t * 5.3) * 0.14);
    },
    busy: () => valve.moving || alert || valve.v > 0,
  };
}

/** The ring: a tube with small holes that hangs over the plants; the gas is heavier than air and sinks. */
export function buildRing(c: BuildCtx): Part {
  const { T, M, tent, low } = c, { w, d } = c.item.ring!, k = c.kit(), r = Math.min(12, w * 0.2, d * 0.2), X = w / 2, Z = d / 2;
  const path = new T.CurvePath<THREE.Vector3>(), v = (x: number, z: number) => new T.Vector3(x, 0, z);
  const corners: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  corners.forEach(([sx, sz], i) => {
    // One corner, then the straight run to the next.
    const [nx, nz] = corners[(i + 1) % 4], a = i % 2 ? v(sx * (X - r), sz * Z) : v(sx * X, sz * (Z - r)), b = i % 2 ? v(sx * X, sz * (Z - r)) : v(sx * (X - r), sz * Z);
    path.add(new T.QuadraticBezierCurve3(a, v(sx * X, sz * Z), b));
    path.add(new T.LineCurve3(b, (i + 1) % 2 ? v(nx * (X - r), nz * Z) : v(nx * X, nz * (Z - r))));
  });
  k.add("clear2", new T.TubeGeometry(path, low ? 40 : 90, 0.55, low ? 5 : 8, false));
  // Where the line comes in, and the holes.
  const holes = low ? 12 : 28, spots = Array.from({ length: holes }, (_, i) => path.getPointAt((i + 0.5) / holes));
  for (const p of spots) k.cyl("black", 0.18, 0.18, 0.16, [p.x, -0.5, p.z], [0, 0, 0], 6);
  for (const [x, z] of corners) k.soft("grey", [1.7, 1.5, 1.7], [x * (X - r * 0.3), 0, z * (Z - r * 0.3)], [0, 0, 0], 0.3);
  const group = k.build(), ropes = new T.Group(), gas = new Cloud(T, M, "mist", low ? 26 : 70, (ph, i, t) => {
    const p = spots[i % holes], out = 1 + ph * 9;
    return [p.x * (1 + ph * 0.1) + Math.sin(i * 2.1 + t * 0.7) * out * 0.5, -1 - ph * 34, p.z * (1 + ph * 0.1) + Math.cos(i * 1.7 + t * 0.6) * out * 0.5];
  }, 0.16);
  group.add(ropes, gas.points);
  const flow = new Eased(0, 1.5);
  let hung = "";
  return {
    group, top: 4,
    set() { flow.to = group.userData.air === true ? 1 : 0; },
    tick(f) { gas.tick(f.t, f.air ? flow.step(f.dt) : (flow.step(f.dt), 0)); },
    busy: () => flow.moving || flow.v > 0,
    moved(p) {
      const up = Math.max(2, tent.h - 3 - p.y), key = up.toFixed(1);
      if (key === hung) return;
      hung = key;
      ropes.traverse((o) => (o as THREE.Line).geometry?.dispose()); ropes.clear();
      const q = c.kit(); ropes.add(q.lines("rope", corners.flatMap(([x, z]) => [x * (X - r * 0.3), 0.6, z * (Z - r * 0.3), x * (X - r * 0.3) * 0.96, up, z * (Z - r * 0.3) * 0.96])));
      ropes.userData.nopick = true;
    },
  };
}
