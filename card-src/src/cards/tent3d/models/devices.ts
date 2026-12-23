// Climate devices and everything else that stands on the floor or hangs in the
// tent. One model per kind, whether it is a Spider Farmer accessory, something on
// an outlet or any other Home Assistant entity. All face +z.
import type * as THREE from "three";
import type { Kit, Vec } from "../kit";
import type { Device } from "../equipment";
import type { LoadModel } from "../layout";
import { Eased, Puffs, type BuildCtx, type Part, type Puff } from "../part";

const HALF = Math.PI / 2, OK = 0x39d98a, WARN = 0xff5a3c;

interface Shape {
  top: number;
  /** Rises with the device's level. */
  glow?: { color: number; max: number; draw: (k: Kit, m: THREE.Material) => void };
  lamp: Vec;
  puff?: { color: number; n: number; speed: number; at: (ph: number, i: number) => Puff };
  /** Small shake while running (pumps). */
  hum?: boolean;
}

const spin = (i: number): number => i * 2.39996;
const shapes: Record<LoadModel, (k: Kit, low: boolean) => Shape> = {
  heater(k) {
    k.box("black", [23, 30, 14], [0, 17, 0]).box("rubber", [25, 2, 16], [0, 1, 0]).box("grey", [8, 2.6, 0.5], [0, 29, 7.1]);
    for (let i = 0; i < 9; i++) k.box("grey", [18, 0.5, 0.7], [0, 8 + i * 2.1, 7.5]);
    k.ring("black", 5, 0.8, [0, 32, 0], [0, 0, 0], 16, Math.PI);
    return {
      top: 40, lamp: [7.5, 29, 7.4],
      glow: { color: 0xff6a1a, max: 1.9, draw: (q, m) => q.box(m, [18, 18.5, 0.5], [0, 16.5, 7]) },
      puff: { color: 0xffa25c, n: 16, speed: 0.7, at: (p, i) => ({ pos: [(((i * 5) % 9) / 9 - 0.45) * 17, 9 + ((i * 7) % 8) * 1.9 + p * p * 16, 9 + p * 34], dir: [0, 1.2 + p * 2, 4] }) },
    };
  },
  humidifier(k) {
    k.cyl("white", 12, 11, 20, [0, 10, 0], [0, 0, 0], 32).cyl("glass", 11, 10.4, 15, [0, 27.5, 0], [0, 0, 0], 32, true).cyl("water", 10.4, 10.2, 9, [0, 24.5, 0], [0, 0, 0], 28);
    k.cyl("white", 10.8, 9.5, 3, [0, 36.5, 0], [0, 0, 0], 32).cyl("grey", 2.8, 2.2, 5, [0, 40, 0], [0, 0, 0], 18);
    return {
      top: 48, lamp: [0, 8, 11.9],
      puff: { color: 0xeaf6ff, n: 30, speed: 0.42, at: (p, i) => { const a = spin(i), q = p * 13 * (0.3 + ((i * 3) % 7) / 8); return { pos: [Math.cos(a) * q, 43 + p * 36, Math.sin(a) * q], dir: [Math.cos(a) * 1.6, 3.4 - p * 2, Math.sin(a) * 1.6] }; } },
    };
  },
  dehumidifier(k) {
    k.box("white", [32, 52, 24], [0, 28, 0]).box("black", [33, 3, 25], [0, 1.5, 0]).box("black", [13, 5, 0.4], [0, 48, 12.1]).box("glass", [24, 14, 0.8], [0, 13, 12.3]).box("water", [22, 6, 0.6], [0, 9.5, 12.2]);
    for (let i = 0; i < 9; i++) k.box("grey", [24, 0.7, 0.6], [0, 24 + i * 2.2, 12.2]);
    for (let i = 0; i < 6; i++) k.box("black", [22, 0.3, 1.4], [0, 54.2, -7 + i * 2.8]);
    return {
      top: 62, lamp: [10, 48, 12.4],
      puff: { color: 0xd5e6ef, n: 16, speed: 0.6, at: (p, i) => (i % 2 ? { pos: [(((i * 5) % 9) / 9 - 0.45) * 20, 55 + p * 26, (((i * 3) % 7) / 7 - 0.5) * 14], dir: [0, 4, 0] } : { pos: [(((i * 5) % 9) / 9 - 0.45) * 22, 25 + ((i * 7) % 9) * 2, 34 - p * 21], dir: [0, 0, -4] }) },
    };
  },
  ac(k) {
    k.box("white", [38, 66, 32], [0, 35, 0]).box("black", [39, 3, 33], [0, 1.5, 0]).box("black", [30, 7, 0.6], [0, 58, 16.1]);
    for (let i = 0; i < 4; i++) k.box("grey", [29, 0.5, 2], [0, 55.8 + i * 1.6, 16.6], [0.5, 0, 0]);
    for (let i = 0; i < 12; i++) k.box("grey", [28, 0.5, 0.5], [0, 14 + i * 2.4, 16.1]);
    k.tube("alu2", [[0, 46, -16], [0, 47, -26], [4, 56, -34], [6, 74, -36]], 6, 26, 12);
    return {
      top: 76, lamp: [13, 48, 16.4],
      puff: { color: 0x9fd8ff, n: 18, speed: 0.75, at: (p, i) => ({ pos: [(((i * 5) % 9) / 9 - 0.45) * 28, 58 - p * p * 20, 18 + p * 46], dir: [0, -1 - p * 2, 5] }) },
    };
  },
  purifier(k) {
    k.cyl("white", 13, 12, 52, [0, 28, 0], [0, 0, 0], 32).cyl("black", 13.4, 13.4, 2.4, [0, 1.2, 0], [0, 0, 0], 32).cyl("black", 10.6, 10.6, 0.8, [0, 54.3, 0], [0, 0, 0], 28);
    for (let i = 0; i < 9; i++) k.ring("grey", 12.95, 0.25, [0, 7 + i * 2.4, 0], [HALF, 0, 0], 32);
    return { top: 62, lamp: [0, 47, 12.3], puff: { color: 0xd8f2ff, n: 16, speed: 0.55, at: (p, i) => { const a = spin(i), q = 7 * (((i * 3) % 7) / 7) * (1 + p); return { pos: [Math.cos(a) * q, 56 + p * 30, Math.sin(a) * q], dir: [0, 4, 0] }; } } };
  },
  co2(k) {
    k.cyl("gas", 8, 8, 52, [0, 27, 0], [0, 0, 0], 28).ball("gas", 8, [0, 53, 0], [1, 0.7, 1], 24, 12).cyl("steel", 8.4, 8.4, 2, [0, 1, 0], [0, 0, 0], 28).cyl("alu", 1.8, 1.8, 6, [0, 60, 0], [0, 0, 0], 12);
    k.cyl("alu", 1.5, 1.5, 9, [4, 62, 0], [0, 0, HALF], 12).cyl("white", 3, 3, 1.4, [6, 66.5, 0.5], [HALF, 0, 0], 20).cyl("black", 2.2, 2.2, 5, [10, 62, 0], [0, 0, 0], 14);
    return { top: 74, lamp: [10, 65.2, 0], puff: { color: 0xcfe8d5, n: 12, speed: 0.4, at: (p, i) => { const a = spin(i); return { pos: [10 + Math.cos(a) * p * 9, 58 - p * 22, Math.sin(a) * p * 9], dir: [Math.cos(a), -2.4, Math.sin(a)] }; } } };
  },
  pump(k) {
    // Outlet to the front (towards the hoses), suction from behind.
    k.box("rubber", [11, 1.4, 15], [0, 0.7, 0]).cyl("black", 3.6, 3.6, 9, [0, 5.4, -2.4], [HALF, 0, 0], 22).cyl("blue", 4.2, 4.2, 3, [0, 5.4, 3.7], [HALF, 0, 0], 22);
    for (let i = 0; i < 4; i++) k.ring("grey", 3.7, 0.2, [0, 5.4, -5.4 + i * 1.8], [0, 0, 0], 22);
    k.cyl("pvc", 1, 1, 5, [0, 10, 3.7], [0, 0, 0], 12).cyl("pvc", 1, 1, 4, [0, 5.4, 6.8], [HALF, 0, 0], 12);
    return { top: 17, lamp: [0, 9.4, -2.4], hum: true, glow: { color: 0x30c8ff, max: 1.2, draw: (q, m) => q.ring(m, 4.3, 0.35, [0, 5.4, 5.3], [0, 0, 0], 26) } };
  },
  airpump(k) {
    k.box("blue", [14, 7, 9], [0, 4.4, 0]).box("rubber", [12, 1, 8], [0, 0.5, 0]);
    for (const x of [-3, 3]) k.cyl("pvc", 0.6, 0.6, 3, [x, 4.6, 5.8], [HALF, 0, 0], 10);
    return { top: 14, lamp: [5, 8.1, 0], hum: true };
  },
  chiller(k) {
    // A box with a grille on the side, a display and two water fittings on top.
    k.box("black", [28, 34, 36], [0, 18.5, 0]).box("rubber", [29, 2, 37], [0, 1, 0]).box("grey", [12, 5, 0.5], [-5, 30, 18.2]).box("lens", [7, 3, 0.3], [-5, 30, 18.6]);
    for (let i = 0; i < 9; i++) k.box("grey", [22, 0.6, 0.6], [0, 7 + i * 2.1, 18.2]);
    k.ring("steel", 9, 0.6, [14.2, 17, 0], [0, HALF, 0], 26);
    for (const a of [0, 1, 2]) k.box("steel", [0.5, 17, 0.8], [14.3, 17, 0], [(a * Math.PI) / 3, 0, 0]);
    for (const z of [-6, 6]) k.cyl("pvc", 1.5, 1.5, 5, [6, 37.5, z], [0, 0, 0], 14).cyl("blue", 2, 2, 1.4, [6, 36.2, z], [0, 0, 0], 14);
    return { top: 48, lamp: [6, 30, 18.4], puff: { color: 0xffd9b0, n: 10, speed: 0.6, at: (p, i) => ({ pos: [15 + p * 24, 11 + ((i * 7) % 9) * 1.5, (((i * 5) % 9) / 9 - 0.45) * 15], dir: [4, 0.4, 0] }) } };
  },
  doser(k) {
    // Four heads on a wall unit, a bottle in front of each.
    k.box("white", [23, 9, 6], [0, 17, -3]).box("rubber", [24, 1.2, 14], [0, 0.6, 0]).box("grey", [22, 12, 1], [0, 7, -5]);
    for (const [i, m] of ["blue", "tomatoGreen", "clay", "gas"].entries()) {
      const x = -8.2 + i * 5.5;
      k.cyl("black", 2, 2, 1.6, [x, 17, 0.6], [HALF, 0, 0], 16).ball("grey", 0.7, [x, 17, 1.6], 1, 8, 6);
      k.cyl(m, 2.1, 2.1, 8, [x, 5.2, 2.4], [0, 0, 0], 14).cyl("white", 1, 1, 1.6, [x, 10, 2.4], [0, 0, 0], 10).tube("glass", [[x, 10.6, 2.4], [x + 0.6, 13, 3.4], [x + 1, 15.4, 1.4]], 0.25, 8, 5);
    }
    return { top: 25, lamp: [0, 20, 0.2], glow: { color: 0x30c8ff, max: 1.2, draw: (q, m) => { for (let i = 0; i < 4; i++) q.ring(m, 2.1, 0.22, [-8.2 + i * 5.5, 17, 1.4], [0, 0, 0], 18); } } };
  },
  light(k) {
    k.box("alu", [42, 1.6, 3.4], [0, 1.2, 0]).box("black", [3, 2.4, 4], [-20.5, 1, 0]).box("black", [3, 2.4, 4], [20.5, 1, 0]);
    return { top: 8, lamp: [20.5, 2.5, 0], glow: { color: 0xffd9f0, max: 1.6, draw: (q, m) => q.box(m, [38, 0.5, 2.4], [0, 2.1, 0]).box(m, [38, 0.4, 2.2], [0, 0.3, 0]) } };
  },
  other(k) {
    k.box("white", [14, 9, 9], [0, 4.7, 0]).box("grey", [10, 4, 0.4], [0, 5.6, 4.6]).box("rubber", [12, 0.6, 7], [0, 0.3, 0]);
    return { top: 16, lamp: [5.4, 2, 4.6] };
  },
};

export function buildDevice(c: BuildCtx): Part {
  const { T, M } = c, k = c.kit(), s = shapes[c.item.model ?? "other"](k, c.low);
  const lamp = M.own({ color: 0x1c2126, emissive: OK, emissiveIntensity: 0, roughness: 0.4 });
  k.ball(lamp, 0.75, s.lamp, 1, 10, 6);
  let glow: THREE.MeshStandardMaterial | null = null;
  if (s.glow) { glow = M.own({ color: 0x23201e, emissive: s.glow.color, emissiveIntensity: 0, roughness: 0.6 }); s.glow.draw(k, glow); }
  const group = k.build(), body = new T.Group();
  // The body sits in its own group so a pump can hum without moving the item.
  for (const o of [...group.children]) body.add(o);
  group.add(body);
  const puffs = s.puff ? new Puffs(T, c.low ? Math.ceil(s.puff.n / 2) : s.puff.n, s.puff.color, s.puff.at, s.puff.speed) : null;
  if (puffs) group.add(puffs.lines);
  const run = new Eased(0, 2);
  let alert = false;
  const status = (d: Device | undefined): void => {
    alert = !!d?.alert;
    lamp.emissive.setHex(alert ? WARN : OK).convertSRGBToLinear();
    lamp.emissiveIntensity = !d || d.offline ? 0 : alert ? 1.6 : d.on ? 1.2 : d.standby ? 0.45 : 0;
    run.to = d?.on && !d.offline ? Math.max(0.2, d.level) : 0;
  };
  return {
    group, top: s.top,
    set([d]) { status(d); },
    tick(f) {
      const v = run.step(f.dt);
      if (glow && s.glow) glow.emissiveIntensity = v * s.glow.max * (0.94 + 0.06 * Math.sin(f.t * 3));
      if (alert) lamp.emissiveIntensity = 0.7 + 0.9 * (0.5 + 0.5 * Math.sin(f.t * 5));
      if (s.hum) body.position.y = v > 0.05 ? Math.sin(f.t * 47) * 0.06 : 0;
      puffs?.tick(f.t, f.air ? v : 0);
    },
    busy: () => run.moving || alert || (run.v > 0 && !!(s.hum || s.puff)),
    dispose: () => puffs?.dispose(),
  };
}
