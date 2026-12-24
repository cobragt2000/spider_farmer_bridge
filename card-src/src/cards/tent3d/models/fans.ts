// Circulation fans that spin and swing at the real speed. Clip fans (three sizes)
// hold on to the tent's nearest pole by themselves; then wall, pedestal, tower, box,
// floor and axial fans. Drawn after the usual types, not after one maker's product.
import type * as THREE from "three";
import { ribbed } from "../duct";
import { Local, type Kit, type Vec } from "../kit";
import type { P3, Spec } from "../layout";
import { Eased, Puffs, type BuildCtx, type Part } from "../part";
import type { FanKind, Place } from "../settings";
import { guard, hoop, knob, propeller, round, stand } from "./shapes";

export interface FanPart extends Part {
  /** Strength now, 0…1. */
  blow(): number;
  /** Unit vector the fan's centre line points to (x, z), without the swing. */
  aim(): [number, number];
}

const HALF = Math.PI / 2, TAU = Math.PI * 2;
/** Distance of the frame's poles from the walls, and how far a clip fan's arm reaches. */
export const POLE = 1.2, REACH = 34;

interface Look { r: number; blades: number; tilt: number; swings: boolean; /** Height of its middle when it stands on its own foot. */ mid?: number }
export const FANS: Record<FanKind, Look> = {
  clip: { r: 8.8, blades: 5, tilt: 0.2, swings: true }, clip20: { r: 11.6, blades: 5, tilt: 0.2, swings: true }, mini: { r: 6.4, blades: 5, tilt: 0.14, swings: false },
  axial: { r: 5.8, blades: 7, tilt: 0.1, swings: false }, wall: { r: 15, blades: 3, tilt: 0.24, swings: true }, pedestal: { r: 19, blades: 5, tilt: 0.08, swings: true },
  tower: { r: 7, blades: 0, tilt: 0, swings: true, mid: 46 }, box: { r: 16, blades: 5, tilt: 0, swings: false, mid: 21 }, floor: { r: 16, blades: 3, tilt: -0.3, swings: false, mid: 21 },
};

/** Kinds that stand on the floor. */
export const isStanding = (kind: FanKind | undefined): kind is "pedestal" | "tower" | "box" | "floor" => kind === "pedestal" || kind === "tower" || kind === "box" || kind === "floor";
/** How far from a wall the middle of a wall fan is. */
export const WALL_FAN = 20.6;
/** Where a head turns when it is not over its foot: the axis is this far behind its middle. */
const PIVOT: Partial<Record<FanKind, number>> = { wall: -9.9, pedestal: -12.2 };
/** Below the cage: where the gearbox (or the neck) of a clip fan starts. */
const footOf = (kind: FanKind): number => (kind === "mini" ? -FANS.mini.r - 1 : -FANS[kind].r * 1.1 - 1.6);
/** Where its cable leaves it, in its own frame; `y`: how high the fan is placed. */
export function plugOf(kind: FanKind, y: number): Vec {
  switch (kind) {
    case "clip": case "clip20": return [0, footOf(kind) - 6.6, 0];
    case "mini": return [0, -2, -5];
    case "axial": return [0, -7, -0.6];
    case "wall": return [0, -22.2, -19];
    case "pedestal": return [0, 2 - y, PIVOT.pedestal! - 17];
    case "tower": return [0, 1.4, -14.5];
    case "box": return [12, 2, -5];
    default: return [0, 1.4, -14];
  }
}

/** The nearest pole of the frame, seen from a fan in its own frame (x, z); null when none is within reach. */
export function poleNear(p: Place, tent: Spec["tent"]): [number, number] | null {
  if (tent.style === "room") return null;
  const dx = (Math.sign(p.x) || 1) * (tent.w / 2 - POLE) - p.x, dz = (Math.sign(p.z) || 1) * (tent.d / 2 - POLE) - p.z;
  if (Math.hypot(dx, dz) > REACH || p.y > tent.h) return null;
  const c = Math.cos(p.ry), s = Math.sin(p.ry);
  return [dx * c - dz * s, dx * s + dz * c];
}

/** The motor behind a cage: rounded, with a band and cooling slots. */
function motor(k: Kit, r: number, z0: number, z1: number, seg: number): void {
  const d = z1 - z0;
  round(k, "black", [[z0, 0], [z0 + 0.02 * d, r * 0.5], [z0 + 0.12 * d, r * 0.82], [z0 + 0.3 * d, r * 0.98], [z0 + 0.55 * d, r], [z1, r * 1.04]], seg);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; k.box("rubber", [0.35, d * 0.34, 0.5], [Math.cos(a) * r * 0.985, Math.sin(a) * r * 0.985, z0 + 0.52 * d], [HALF, a, 0]); }
}
/** Two jaws round an upright pole at the origin, with the screw that closes them; the arm comes from +z. */
function jaws(k: Kit, h: number): void {
  for (const [m, a, b, y] of [["black", 1.05, 2.05, h], ["rubber", 0.98, 1.3, h * 0.72]] as const)
    stand(k, m, [[-y / 2, a], [-y / 2, b - 0.2], [-y / 2 + 0.25, b], [y / 2 - 0.25, b], [y / 2, b - 0.2], [y / 2, a], [-y / 2, a]], 22);
  k.soft("black", [2.4, h * 0.8, 2.6], [2.5, 0, 0], [0, 0, 0], 0.4).box("rubber", [2.5, h * 0.82, 0.18], [2.5, 0, 0]);
  k.cyl("alu", 0.32, 0.32, 5, [2.7, 0, 0.6], [HALF, 0, 0], 10); knob(k, "grey", 1.25, 1.3, [2.7, 0, 3], HALF);
}

/** What holds a clip fan: an arm from its foot to the pole, or a clamp under it where there is no pole. */
function hold(k: Kit, kind: FanKind, foot: number, pole: [number, number] | null): void {
  const T = k.T, far = pole ? Math.hypot(...pole) : 0, arm = new Local(k, new T.Matrix4().makeRotationY(pole ? Math.atan2(-pole[0], -pole[1]) : 0)); // its -z points to the pole
  if (kind === "mini") {
    // A bendy neck up from a big spring clip; its jaws close round an upright pole, or on an edge below.
    const y = foot - 3.4, z = pole ? -far : -1.5, clip = new Local(arm, k.matrix([0, y, z], [0, 0, pole ? HALF : 0])), to = new T.Vector3(0, y, z + 7.6).applyMatrix4(arm.matrix([0, 0, 0], [0, pole ? Math.atan2(-pole[0], -pole[1]) : 0, 0]));
    const c = new T.CatmullRomCurve3([new T.Vector3(0, -0.2, -4.6), new T.Vector3(0, -1.4, -6.6), new T.Vector3(to.x * 0.4, foot * 0.55, -6.4 + to.z * 0.2), new T.Vector3(to.x, y + 2.6, to.z + 0.6), to], false, "centripetal");
    const { pos, nor, idx } = ribbed(c.getSpacedPoints(90).map((p): P3 => [p.x, p.y, p.z]), 0.6, 0.62, 0.1, 10, 6), g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
    k.add("steel", g); arm.ball("black", 1.1, [0, y, z + 7.4], [1, 1, 1.2], 12, 10);
    for (const s of [1, -1]) {
      clip.soft("black", [2.8, 0.8, 5.6], [0, s * 1.25, 5.2], [s * -0.16, 0, 0], 0.35).soft("black", [2.8, 0.8, 4.8], [0, s * 1.42, 0.3], [s * 0.1, 0, 0], 0.35).soft("rubber", [2.6, 0.5, 2.6], [0, s * 1.1, 0], [s * 0.1, 0, 0], 0.2);
      clip.ring("alu", 0.7, 0.18, [s * 1.1, 0, 3], [0, HALF, 0], 14);
    }
    clip.cyl("alu", 0.26, 0.26, 3.6, [0, 0, 3], [0, 0, HALF], 8);
    return;
  }
  const small = kind === "axial", y = small ? 0 : foot - 2.6, from = small ? -2 : -2.6, h = small ? 2.2 : 3.8, to = -far + 1.7;
  jaws(new Local(arm, pole ? k.matrix([0, y, -far]) : k.matrix([0, foot - 7.4, -0.4], [0, 0, HALF])), h);
  if (!pole) k.soft("black", [2.6, 3.4, 2.6], [0, foot - 5.4, -0.4]);
  else if (from > to) {
    arm.soft("black", [2.3, h * 0.55, from - to + 1], [0, y, (from + to) / 2], [0, 0, 0], 0.5);
    for (const s of [1, -1]) arm.soft("black", [0.5, h * 0.8, from - to], [s * 0.95, y, (from + to) / 2], [0, 0, 0], 0.2);
  }
}

/** The caged head of a round fan, facing +z; the propeller goes into `rotor`. */
function cage(c: BuildCtx, kind: FanKind, head: THREE.Group, rotor: THREE.Group): void {
  const { r, blades: n } = FANS[kind], k = c.kit(), v = c.kit(), big = r > 13, seg = c.low ? 28 : 56, wire = big ? 0.13 : 0.12, m = big ? "wire" : "black";
  const deep = kind === "floor" ? 0.42 : big ? 0.26 : 0.3;
  hoop(k, "black", r, big ? 0.55 : 0.5, r * (big ? 0.09 : 0.17), seg);
  guard(k, m, { r0: r * 0.2, r1: r * 0.985, z0: r * (deep + 0.14), z1: r * 0.1, n: big ? 60 : kind === "mini" ? 24 : 40, curl: kind === "mini" ? 0 : big ? 0.75 : 1.05, wire, rings: big ? [0.34, 0.72] : [0.42], seg: 9, round: seg }, c.low);
  guard(k, m, { r0: r * 0.36, r1: r * 0.985, z0: -r * (deep + 0.2), z1: -r * 0.1, n: big ? 44 : 30, curl: 0, wire, rings: big ? [0.45] : [0.5], seg: 6, round: seg }, c.low);
  const f = r * (deep + 0.14);
  round(k, "black", [[f - 0.5, r * 0.235], [f, r * 0.24], [f + 0.35, r * 0.215], [f + 0.6, r * 0.13], [f + 0.66, 0]], 28);
  k.ring("alu", r * 0.17, 0.13, [0, 0, f + 0.52], [0, 0, 0], 28);
  motor(k, r * 0.36, -r * (kind === "mini" ? 0.78 : big ? 0.86 : 0.98), -r * (deep + 0.1), c.low ? 16 : 28);
  propeller(v, "fanBlade", n, n === 3 ? { r0: r * 0.17, r1: r * 0.9, chord: r * 1.02, root: 0.62, tip: 0.36, sweep: 0.32, cup: 0.06 } : { r0: r * 0.17, r1: r * 0.9, chord: r * 0.74, root: 0.66, tip: 0.4, sweep: 0.3, cup: 0.07 }, "black");
  k.build(head); v.build(rotor);
}

type Moved = Part["moved"];

/** Clip and wall fans: the head on its joint, the foot that turns it, and what it holds on to. */
function mounted(c: BuildCtx, kind: FanKind, group: THREE.Group, swing: THREE.Group): Moved {
  const { r, tilt } = FANS[kind], k = c.kit(), s = c.kit(), foot = footOf(kind), cos = Math.cos(tilt), sin = Math.sin(tilt);
  /** A point of the tilted head as the neck sees it. */
  const lean = (y: number, z: number): Vec => [0, y * cos - z * sin, y * sin + z * cos];
  if (kind === "wall") {
    const j = lean(-r * 0.3, -r * 0.62), b = -r - 5.4;
    s.soft("black", [4.4, 5, 4.6], [0, j[1] - 1.2, j[2]], [0, 0, 0], 1.2, 2); knob(s, "grey", 1.5, 1.6, [3, j[1] - 1.2, j[2]]);
    s.cyl("black", 1.1, 1.3, 2.6, lean(r * 0.4, -r * 0.6)).build(swing);
    k.rod("black", [0, j[1] - 3, j[2]], [0, j[1] - 5.6, b + 3], 1.7, 2.1, 16).soft("black", [10, 21, 2.4], [0, j[1] - 5, b + 1.2], [0, 0, 0], 1.1, 2).soft("black", [8.2, 11.5, 4.2], [0, j[1] - 9, b + 3.2], [0, 0, 0], 1.4, 2);
    for (let i = 0; i < 4; i++) k.cyl(i ? "grey" : "white", 0.72, 0.62, 0.7, [-2.4 + i * 1.6, j[1] - 6.6, b + 5.5], [HALF, 0, 0], 14);
    k.box("lens", [5.4, 1.7, 0.2], [0, j[1] - 9.6, b + 5.32]).box("+8fe388", [0.5, 0.5, 0.25], [-1.9, j[1] - 9.6, b + 5.36]);
    for (const x of [-2.6, 2.6]) k.rod("cable", [x, j[1] - 14.6, b + 3.4], [x, j[1] - 25, b + 3.4], 0.09, 0.09, 5).ball("grey", 0.7, [x, j[1] - 25.6, b + 3.4], [1, 1.35, 1], 10, 8);
    k.build(group);
    return undefined;
  }
  if (kind !== "mini" && kind !== "axial") {
    // The joint with its two knobs, and the arm behind the cage down to the gearbox.
    const j = lean(-r * 0.4 - 0.9, -r * 0.62), pts: Vec[] = [[0, j[1], j[2]], [0, -r * 0.82, -r * 0.7], [0, -r * 1.05, -r * 0.42], [0, foot + 0.6, -0.2]];
    s.tube("black", pts, 1.05, 18, 10).soft("black", [r * 0.44, 2.6, 3], [0, j[1] + 0.5, j[2]], [0, 0, 0], 0.9, 2);
    for (const q of [1, -1]) knob(s, "grey", 1.2, 1.2, [q * (r * 0.22 + 0.6), j[1] + 0.3, j[2]]);
    stand(s, "black", [[foot - 0.2, 2.5], [foot + 0.5, 2.45], [foot + 1, 1.9], [foot + 1.3, 0]], 24); s.build(swing);
  }
  const base = new c.T.Group(); group.add(base);
  let was = "";
  return (p) => {
    let pole = poleNear(p, c.tent);
    const key = String(pole);
    if (key === was) return;
    was = key; group.position.set(0, 0, 0);
    // Put right on the pole, the fan keeps clear of it.
    if (pole) {
      const d = Math.hypot(...pole), u = d > 0.5 ? [pole[0] / d, pole[1] / d] : [0, -1], room = kind === "axial" ? 5 : kind === "mini" ? 9 : r + 2.6;
      if (d < room) { group.position.set(-u[0] * (room - d), 0, -u[1] * (room - d)); pole = [u[0] * room, u[1] * room]; }
    }
    base.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); base.clear();
    const b = c.kit();
    if (kind !== "mini" && kind !== "axial") {
      // Gearbox: speed knob, lamps, and the cable out below.
      stand(b, "black", [[foot - 6, 0], [foot - 6, 2.7], [foot - 5.6, 3.05], [foot - 0.9, 3.3], [foot - 0.5, 3.1], [foot - 0.4, 0]], 28);
      stand(b, "grey", [[foot - 0.45, 0], [foot - 0.45, 2.75], [foot - 0.2, 2.75], [foot - 0.2, 0]], 28);
      knob(b, "grey", 1.05, 1, [0, foot - 2.6, 3.5], HALF);
      for (const x of [-0.7, 0, 0.7]) b.box(x ? "grey" : "+8fe388", [0.32, 0.32, 0.3], [x, foot - 4.6, 3.02]);
      b.cyl("rubber", 0.45, 0.7, 1.4, [0, foot - 6.6, pole ? 0 : 1.6], [0, 0, 0], 10);
    }
    hold(b, kind, foot, pole); b.build(base);
  };
}

/** The mast of a pedestal fan from its head to the floor, with the buttons on it. */
function pedestal(c: BuildCtx, group: THREE.Group, swing: THREE.Group): Moved {
  const { r } = FANS.pedestal, s = c.kit(), z = PIVOT.pedestal!, y = -r - 4, k = c.kit();
  s.soft("black", [4.8, 6.4, 5.4], [0, -r * 0.34, z], [0, 0, 0], 1.4, 2); knob(s, "grey", 1.6, 1.8, [3.2, -r * 0.34, z]);
  s.rod("black", [0, -r * 0.34, z], [0, y + 6, z], 1.9, 1.7, 18).build(swing);
  stand(k, "black", [[y + 5.4, 0], [y + 5.4, 2.4], [y + 6.2, 2.2], [y + 6.2, 0]], 20, [0, 0, z]);
  k.soft("black", [9, 15, 6], [0, y - 2.4, z + 0.6], [0, 0, 0], 1.8, 2).soft("lens", [6.6, 4.4, 0.5], [0, y + 1.4, z + 3.5], [0, 0, 0], 0.2);
  for (const x of [-1.4, 0, 1.4]) k.box(x < 1 ? "+8fe388" : "grey", [0.7, 0.35, 0.2], [x, y + 1.4, z + 3.78]);
  for (let i = 0; i < 4; i++) k.cyl(i ? "grey" : "white", 0.95, 0.85, 0.7, [i % 2 ? 1.7 : -1.7, y - 3 - Math.floor(i / 2) * 3.2, z + 3.7], [HALF, 0, 0], 16);
  k.build(group);
  const mast = new c.T.Group(); group.add(mast);
  let was = NaN;
  return (p) => {
    const floor = -p.y, top = y - 9, low = Math.min(top - 2, floor + 2), mid = low + (top - low) * 0.52;
    if (Math.abs(p.y - was) < 0.05) return;
    was = p.y;
    mast.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); mast.clear();
    const b = c.kit();
    b.rod("alu", [0, low, z], [0, top + 1, z], 1.15, 1.15, 18).rod("black", [0, mid, z], [0, top + 1, z], 1.75, 1.75, 20);
    stand(b, "black", [[mid - 2.2, 0], [mid - 2.2, 2.1], [mid - 1.8, 2.5], [mid + 1.6, 2.5], [mid + 2, 2.1], [mid + 2, 0]], 20, [0, 0, z]); knob(b, "grey", 1.1, 1.8, [3, mid, z]);
    stand(b, "black", [[0, 0], [0, 18.4], [0.5, 19], [1.4, 19], [2.1, 18], [3, 8], [4, 3.6], [6.4, 2.2], [6.6, 0]], 44, [0, floor, z]);
    stand(b, "rubber", [[0, 18.6], [0, 19.3], [0.5, 19.3], [0.6, 18.8]], 44, [0, floor, z]);
    b.build(mast);
  };
}

/** A standing column that breathes out through a tall slot. */
function tower(c: BuildCtx, group: THREE.Group, swing: THREE.Group, rotor: THREE.Group): void {
  const f = c.kit(), k = c.kit(), v = c.kit(), T = c.T, seg = c.low ? 20 : 36, gap = 0.82;
  stand(f, "black", [[0, 0], [0, 14.4], [0.5, 15], [1.2, 15], [2, 14.2], [2.6, 9], [3.4, 6.2], [5, 5.6], [5, 0]], 40); stand(f, "rubber", [[0, 14.6], [0, 15.3], [0.4, 15.3]], 40); f.build(group);
  const shell: [number, number][] = [[5, 6.6], [5.4, 7.3], [8, 7.6], [84, 6.9], [86.4, 6.6], [88, 5.7], [88.5, 4.6]];
  // Closed below and above the slot; between them the front is open.
  stand(k, "black", [[5, 0], [5, 6.6], [5.4, 7.3], [8, 7.6], [14, 7.55], [14, 5.6]], seg); stand(k, "black", [[74, 5.6], [74, 6.98], ...shell.slice(3), [88.5, 0]], seg);
  k.add("black", new T.LatheGeometry([[14, 7.55], [74, 6.98]].map(([y, r]) => new T.Vector2(r, y)), seg, gap, TAU - 2 * gap));
  k.cyl("rubber", 5.7, 5.6, 60, [0, 44, 0], [0, 0, 0], 24, true);
  for (let i = 0; i <= 12; i++) { const a = -gap + (i / 12) * 2 * gap; k.rod(i % 12 ? "steel" : "black", [Math.sin(a) * 7.45, 14, Math.cos(a) * 7.45], [Math.sin(a) * 6.9, 74, Math.cos(a) * 6.9], i % 12 ? 0.16 : 0.5, i % 12 ? 0.16 : 0.5, 6); }
  for (let i = 1; i < 10; i++) k.add("black", new T.TorusGeometry(7.42 - i * 0.05, 0.2, 5, 16, 2 * gap), k.matrix([0, 14 + i * 6, 0], [-HALF, 0, -HALF - gap]));
  k.cyl("lens", 4.5, 4.5, 0.2, [0, 88.55, 0], [0, 0, 0], 28); for (let i = 0; i < 5; i++) k.cyl(i ? "grey" : "+8fe388", 0.42, 0.42, 0.16, [-2.4 + i * 1.2, 88.7, 1.2], [0, 0, 0], 12);
  k.box("+9fd8ff", [2.6, 0.12, 0.9], [0, 88.68, -1.4]).build(swing);
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; v.box("fanBlade", [0.22, 58, 2.1], [Math.cos(a) * 5.75, 0, Math.sin(a) * 5.75], [0, -a + 0.6, 0]); }
  v.build(rotor); rotor.position.y = 44;
}

/** Square fans: the box fan, and the thin axial one with its finger guard. */
function square(c: BuildCtx, kind: "axial" | "box", head: THREE.Group, rotor: THREE.Group): void {
  const { r, blades: n } = FANS[kind], T = c.T, k = c.kit(), v = c.kit(), thin = kind === "axial", a = r + (thin ? 0.8 : 2.4), deep = thin ? 2.5 : 11, seg = c.low ? 28 : 48;
  const plate = (z: number, t: number, bevel: number): void => {
    const s = new T.Shape(), q = a - bevel, e = thin ? 0.7 : 1.6, hole = new T.Path();
    s.moveTo(-q + e, -q); s.lineTo(q - e, -q); s.absarc(q - e, -q + e, e, -HALF, 0, false); s.lineTo(q, q - e); s.absarc(q - e, q - e, e, 0, HALF, false);
    s.lineTo(-q + e, q); s.absarc(-q + e, q - e, e, HALF, Math.PI, false); s.lineTo(-q, -q + e); s.absarc(-q + e, -q + e, e, Math.PI, Math.PI * 1.5, false);
    hole.absarc(0, 0, r + bevel + 0.05, 0, TAU, true); s.holes.push(hole);
    k.add("black", new T.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: c.low ? 14 : 24, steps: 1 }), k.matrix([0, 0, z]));
  };
  const f = deep / 2;
  if (thin) {
    plate(-f + 0.2, deep - 0.4, 0.2);
    for (const [q, w] of [[0.3, 1], [0.53, 1], [0.76, 1], [0.985, 1]]) k.add("alu", new T.TorusGeometry(r * q, 0.12 * w, 5, seg), k.matrix([0, 0, f + 0.35]));
    for (const s of [1, -1]) k.rod("alu", [-a + 0.9, s * (-a + 0.9), f + 0.2], [a - 0.9, s * (a - 0.9), f + 0.2], 0.13, 0.13, 6);
    for (const x of [1, -1]) for (const y of [1, -1]) k.cyl("alu", 0.5, 0.42, 0.4, [x * (a - 0.9), y * (a - 0.9), f + 0.3], [HALF, 0, 0], 12);
    for (let i = 0; i < 4; i++) { const q = (i / 4) * TAU + 0.5; k.rod("black", [Math.cos(q) * r * 0.3, Math.sin(q) * r * 0.3, -f + 0.3], [Math.cos(q + 0.2) * (r + 0.2), Math.sin(q + 0.2) * (r + 0.2), -f + 0.3], 0.35, 0.35, 6); }
    k.cyl("black", r * 0.36, r * 0.36, 0.5, [0, 0, -f + 0.3], [HALF, 0, 0], 24).box("rubber", [2, 1.2, 1.2], [0, -a - 0.2, -f + 0.8]);
    propeller(v, "fanBlade", n, { r0: r * 0.3, r1: r * 0.95, chord: r * 0.62, root: 0.72, tip: 0.5, sweep: 0.55, cup: 0.08 }, "black");
  } else {
    plate(f - 1, 0.7, 0.3); plate(-f + 0.3, 0.7, 0.3);
    for (const s of [1, -1]) k.soft("black", [2 * a, 1.2, deep - 1], [0, s * (a - 0.6), 0], [0, 0, 0], 0.5).soft("black", [1.2, 2 * a - 1, deep - 1], [s * (a - 0.6), 0, 0], [0, 0, 0], 0.5);
    for (const z of [f, -f]) guard(k, "wire", { r0: r * 0.17, r1: r * 1.02, z0: z + Math.sign(z) * 0.9, z1: z, n: 20, curl: 0, wire: 0.15, rings: [0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 0.985], seg: 5, round: seg }, c.low);
    round(k, "black", [[f + 0.2, 0], [f + 0.2, r * 0.19], [f + 1.1, r * 0.19], [f + 1.3, r * 0.16], [f + 1.3, 0]], 28); knob(k, "grey", 1.7, 1.6, [0, 0, f + 2], HALF); k.box("white", [0.3, 1.3, 0.2], [0, 0.6, f + 2.85]);
    round(k, "black", [[-f - 0.2, 0], [-f - 0.2, r * 0.24], [-1.5, r * 0.26], [-1.5, 0]], 24);
    k.tube("black", [[-6.5, a - 0.4, 0], [-6, a + 2.6, 0], [0, a + 3.2, 0], [6, a + 2.6, 0], [6.5, a - 0.4, 0]], 0.85, 26, 10);
    for (const s of [1, -1]) k.soft("black", [2.6, 2.6, 19], [s * (a - 5), -a - 1, 0], [0, 0, 0], 0.8).box("rubber", [2.4, 0.3, 4], [s * (a - 5), -a - 2.35, 7.4]).box("rubber", [2.4, 0.3, 4], [s * (a - 5), -a - 2.35, -7.4]);
    propeller(v, "fanBlade", n, { r0: r * 0.19, r1: r * 0.94, chord: r * 0.78, root: 0.6, tip: 0.38, sweep: 0.25, cup: 0.07 }, "black");
  }
  k.build(head); v.build(rotor);
}

/** The drum of a floor fan and the bent tube it stands on. */
function drum(c: BuildCtx, group: THREE.Group, head: THREE.Group): void {
  const { r, mid } = FANS.floor, k = c.kit(), f = c.kit(), seg = c.low ? 28 : 56, a = r + 0.6, side = a + 2.4, low = -mid! + 1.1;
  round(k, "black", [[-7, a - 0.7], [-7.4, a - 0.2], [-7, a + 0.3], [-6, a + 0.1], [6.2, a + 0.1], [7.2, a + 0.5], [7.7, a], [7.2, a - 0.7], [-7, a - 0.7]], seg); k.build(head);
  for (const s of [1, -1]) {
    f.tube("steel", [[side, 0, 0], [side, low * 0.55, s * 3], [side, low * 0.96, s * 9.5], [side - 2.4, low, s * 13], [0, low, s * 13.6], [-side + 2.4, low, s * 13], [-side, low * 0.96, s * 9.5], [-side, low * 0.55, s * 3], [-side, 0, 0]], 1.05, 64, 10);
    knob(f, "grey", 2.1, 1.7, [s * (side + 1.5), 0, 0]); f.cyl("black", 1.5, 1.5, 2.4, [s * (a + 1.1), 0, 0], [0, 0, HALF], 16);
    for (const x of [-9, 9]) f.cyl("rubber", 1.35, 1.35, 3, [x, low, s * 13.4], [0, 0, HALF], 12);
  }
  f.build(group);
}

export function buildFan(c: BuildCtx): FanPart {
  const { T } = c, kind = c.item.fan!, { r, blades, tilt, swings, mid = 0 } = FANS[kind], pivot = PIVOT[kind] ?? 0;
  const group = new T.Group(), all = new T.Group(), swing = new T.Group(), body = new T.Group(), head = new T.Group(), rotor = new T.Group();
  // group > all > swing (turns) > body (the fan's own axes) > head (tilted) > rotor
  swing.position.z = pivot; body.position.z = -pivot; swing.add(body); all.add(swing); group.add(all); head.rotation.x = tilt; head.name = "head"; rotor.name = "rotor"; body.add(head);
  let moved: Moved;
  if (kind === "tower") { body.add(rotor); tower(c, all, body, rotor); }
  else {
    head.add(rotor);
    if (kind === "axial" || kind === "box") square(c, kind, head, rotor); else cage(c, kind, head, rotor);
    if (kind === "pedestal") moved = pedestal(c, all, body); else if (kind === "floor") drum(c, all, head); else if (kind !== "box") moved = mounted(c, kind, all, body);
    if (mid) all.children.forEach((o) => { o.position.y = mid; });
  }
  // The blades smear into a veil when they run fast.
  const veil = kind === "tower" ? null : c.M.own({ color: 0x59616a, roughness: 0.8, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
  const disc = veil ? new T.Mesh(new T.RingGeometry(r * 0.2, r * 0.9, c.low ? 24 : 48), veil) : null;
  if (disc) { disc.visible = false; disc.userData.nopick = true; head.add(disc); }
  const spd = new Eased(0, 1.6), amp = new Eased(0, 1.4), reach = 40 + r * 2.6;
  const puffs = new Puffs(T, c.low ? 12 : 26, 0xbfe4f7, (ph, i) => {
    const a = i * 2.4, q = r * 0.82 * Math.sqrt(((i * 7) % 11) / 11) * (1 + ph * 0.7);
    return kind === "tower"
      ? { pos: [Math.cos(a) * 4 * (1 + ph), 44 + (((i * 5) % 13) / 13 - 0.5) * 56, 10 + ph * reach], dir: [0, 0, 6] }
      : { pos: [Math.cos(a) * q, Math.sin(a) * q, r * 0.55 + ph * reach], dir: [0, 0, 6] };
  }, 0.8);
  (kind === "tower" ? body : head).add(puffs.lines);
  // Slow enough that 30 pictures a second never show the blades turning backwards.
  const turn = kind === "tower" ? 9 : (Math.PI / blades) * 0.8 * 30;
  let phase = c.item.id.length * 1.7;
  return {
    group, top: kind === "tower" ? 94 : mid + r + (kind === "box" ? 8 : 5),
    set([d]) { spd.to = d?.on ? Math.max(0.05, d.level) : 0; amp.to = d?.on && swings ? d.swing : 0; },
    tick(f) {
      const v = spd.step(f.dt); amp.step(f.dt);
      if (kind === "tower") rotor.rotation.y -= f.dt * v * turn; else rotor.rotation.z -= f.dt * v * turn;
      if (veil) { veil.opacity = 0.3 * Math.min(1, v * 1.3); disc!.visible = v > 0.02; }
      if (amp.v > 0.01) phase += f.dt * 0.7; // one sweep in about nine seconds
      swing.rotation.y = Math.sin(phase) * amp.v * 0.78;
      puffs.tick(f.t, f.air ? v : 0);
    },
    busy: () => spd.v > 0 || spd.moving || amp.moving,
    moved,
    blow: () => spd.v,
    aim: () => [Math.sin(group.rotation.y), Math.cos(group.rotation.y)],
    dispose: () => puffs.dispose(),
  };
}
