// Everything that has to do with the water: more looks of pumps, air pumps, chillers and
// dosers, and heaters, UV lamps, filters, mixers, meters and valves. Things that hang over
// the rim of the tank have their zero at the rim, its outside at z = 0 and the water at -z.
import { Local, type Kit, type Vec } from "../kit";
import { across, castors, dashes, display, dome, feet, grip, lead, spin, type Draw } from "./cabinet";
import { gauge, guard, hoop, knob, louvres, propeller, round, seam, stand } from "./shapes";

const HALF = Math.PI / 2, TAU = Math.PI * 2, BRASS = "*c79a4b";
/** A hose tail with its nut, pointing up (`rot` turns it). */
export function tail(k: Kit, at: Vec, rot: Vec = [0, 0, 0], r = 1.3, nut = "blue"): void {
  const q = new Local(k, k.matrix(at, rot));
  q.add(nut, new k.T.CylinderGeometry(r * 1.6, r * 1.6, 1.3, 8), q.matrix([0, 0.65, 0])); stand(q, "pvc", [[1.2, r], [4.6, r * 0.9], [4.6, 0]], 16); for (let i = 0; i < 3; i++) q.ring("pvc", r, 0.16, [0, 2 + i * 0.9, 0], [HALF, 0, 0], 16);
}
/** A filter housing: head with its two threads, the bowl below. `m`: the bowl. */
function housing(k: Kit, x: number, y: number, z: number, r: number, h: number, m: string, low: boolean): void {
  const seg = low ? 18 : 30;
  stand(k, m, [[y, 0], [y, r * 0.62], [y + 0.8, r * 0.86], [y + 2, r * 0.92], [y + h, r]], seg, [x, 0, z]); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; k.box(m, [0.5, h * 0.5, 0.5], [x + Math.cos(a) * r * 0.96, y + h * 0.3, z + Math.sin(a) * r * 0.96], [0, -a, 0]); }
  stand(k, "black", [[y + h - 0.6, r + 0.5], [y + h + 3.4, r + 0.6], [y + h + 4.4, r * 0.8], [y + h + 5, r * 0.4], [y + h + 5, 0]], seg, [x, 0, z]);
}
const blades = (r: number, n: number, m = "fanBlade") => (k: Kit): void => propeller(k, m, n, { r0: r * 0.2, r1: r * 0.92, chord: r * 0.72, root: 0.5, tip: 0.3, sweep: 0.3, cup: 0.04 }, "black");

export const pumps: Record<"diaphragm" | "pressure", Draw> = {
  diaphragm(k, low) {
    // Small membrane pump on rubber feet: motor behind, the head with its ports in front.
    const seg = low ? 16 : 28; k.soft("rubber", [12, 1, 16], [0, 0.5, 0], [0, 0, 0], 0.4); for (const x of [-4.4, 4.4]) for (const z of [-5.6, 5.6]) k.cyl("rubber", 1.1, 0.9, 1.6, [x, 1.6, z], [0, 0, 0], 12);
    k.soft("steel", [10, 0.6, 13], [0, 2.6, 0], [0, 0, 0], 0.2); round(k, "steel", [[-7.4, 0], [-7.4, 2.4], [-6.8, 2.9], [1, 2.9], [1, 0]], seg, [0, 5.6, 0]); round(k, "black", [[-7.6, 0], [-7.6, 1.2], [-7.2, 1.4], [-7.2, 0]], 16, [0, 5.6, 0]);
    k.soft("white", [6.6, 6.6, 2.6], [0, 5.6, 2.4], [0, 0, 0], 0.5).soft("black", [7.4, 7.4, 3.4], [0, 5.6, 5.2], [0, 0, 0], 0.9, 2); for (const x of [-2.6, 2.6]) for (const y of [3, 8.2]) k.cyl("wire", 0.4, 0.4, 0.5, [x, y, 7], [HALF, 0, 0], 8);
    k.soft("black", [4, 2.6, 5], [0, 9.6, -2], [0, 0, 0], 0.4); round(k, "pvc", [[6.4, 1.1], [8.8, 0.9], [8.8, 0]], 14, [0, 5.4, 0]); k.tube("cable", [[1.4, 10, -4], [3, 9, -8], [5, 2, -11], [7, 0.5, -15]], 0.28, 18, 6);
    return { top: 15, lamp: [0, 11, -2], hum: true, glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => g.ring(m, 3.1, 0.18, [0, 5.6, 1.1], [0, 0, 0], 26) } };
  },
  pressure(k, low) {
    // Pressure set: a pump with a gauge on a steel tank that keeps the pressure for mist nozzles.
    const seg = low ? 20 : 36, q = new Local(k, k.matrix([0, 12.6, -1]));
    round(q, "#b5342c", [[-15, 0], [-14.8, 3], [-13.4, 6.6], [-11, 8.6], [-8.4, 9.2], [8.4, 9.2], [11, 8.6], [13.4, 6.6], [14.8, 3], [15, 0]], seg); q.cyl("black", 9.3, 9.3, 1.2, [0, 0, 0], [HALF, 0, 0], seg, true);
    for (const z of [-9, 7]) k.soft("black", [15, 1.2, 2.6], [0, 0.6, z], [0, 0, 0], 0.3).box("black", [11, 5, 0.7], [0, 3, z]);
    k.soft("steel", [8.4, 0.7, 12], [0, 22.1, -1], [0, 0, 0], 0.2); round(k, "black", [[-8.4, 0], [-8.4, 2.6], [-7.6, 3.2], [0, 3.2], [0, 0]], seg, [0, 26, -1]); k.soft("steel", [7, 7, 5.6], [0, 26, 1.8], [0, 0, 0], 1, 2); k.soft("black", [3.6, 2, 5], [0, 30, -4], [0, 0, 0], 0.4);
    gauge(k, 2.6, [0, 32.6, 3.4], 1.1); k.rod(BRASS, [0, 29, 2.4], [0, 31, 2.8], 0.7, 0.7, 10); k.tube("wire", [[3.4, 25, 3], [8, 24, 5], [9.6, 16, 7], [7, 9, 8.4], [2, 5.8, 8.6]], 0.6, 28, 8);
    round(k, BRASS, [[6.4, 1.4], [8.8, 1.2], [8.8, 0]], 14, [0, 5.4, 0]); k.soft(BRASS, [3.4, 3.2, 3], [0, 5.4, 6.4], [0, 0, 0], 0.5); lead(k, [-2, 28, -9]);
    return { top: 40, lamp: [0, 31.4, -3], hum: true, glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => g.ring(m, 3.4, 0.2, [0, 26, -0.6], [0, 0, 0], 26) } };
  },
};

export const airPumps: Record<"piston" | "mini", Draw> = {
  piston(k, low) {
    // Piston compressor of ribbed aluminium with its brass manifold.
    const seg = low ? 16 : 28; for (const x of [-5.4, 5.4]) for (const z of [-3, 3]) k.cyl("rubber", 1.2, 1, 1.8, [x, 0.9, z], [0, 0, 0], 12);
    k.soft("alu", [15, 1.2, 9], [0, 2.3, 0], [0, 0, 0], 0.4); const q = new Local(k, k.matrix([0, 6.8, 0], [0, HALF, 0])); round(q, "alu", [[-7.6, 0], [-7.6, 3], [-7, 3.6], [7, 3.6], [7.6, 3], [7.6, 0]], seg); for (let i = 0; i < 11; i++) q.cyl("alu", 4.3, 4.3, 0.4, [0, 0, -5.6 + i * 1.12], [HALF, 0, 0], seg);
    k.soft("black", [4.4, 1.6, 4], [0, 11.2, 0], [0, 0, 0], 0.4); k.cyl(BRASS, 0.8, 0.8, 9, [0, 4.6, 5.6], [0, 0, HALF], 14).rod(BRASS, [0, 4.6, 5.4], [0, 6, 3], 0.6, 0.6, 10); for (let i = 0; i < 4; i++) { const x = -3.4 + i * 2.27; round(k, BRASS, [[5.6, 0.45], [7.4, 0.4], [7.4, 0]], 10, [x, 4.6, 0]); k.cyl("wire", 0.3, 0.3, 1.6, [x, 5.9, 5.6], [0, 0, 0], 8).box("wire", [1.5, 0.3, 0.5], [x, 6.7, 5.6]); }
    k.tube("cable", [[-7, 6, -2], [-9.4, 3.4, -3], [-11, 0.5, -5], [-13, 0.4, -10]], 0.3, 16, 6);
    return { top: 18, lamp: [0, 12.2, 1], hum: true };
  },
  mini(k, low) {
    // The quiet little one known from aquariums.
    const seg = low ? 20 : 36; for (const x of [-3, 3]) for (const z of [-2.4, 2.4]) k.cyl("rubber", 0.9, 0.8, 1, [x, 0.5, z], [0, 0, 0], 10);
    stand(k, "white", [[1, 0], [1, 5], [1.6, 5.6], ...dome(5.7, 2.6, 6, 12)], seg); seam(k, 11.3, 11.3, 5.6, [0, 2.6, 0]); k.ring("+9fd8ff", 1.8, 0.14, [0, 8.2, 0], [HALF, 0, 0], 22); round(k, "pvc", [[5, 0.8], [5.8, 0.6], [7.4, 0.5], [7.4, 0]], 12, [0, 4.6, 0]); knob(k, "grey", 0.8, 0.8, [3.4, 3.4, 4.9], HALF); lead(k, [0, 2.4, -5.2], 0.26);
    return { top: 14, lamp: [0, 8.6, 0], hum: true };
  },
};

export const chillers: Record<"tower" | "mini", Draw> = {
  tower(k, low) {
    // Tall steel cabinet: the fan blows upwards, the water goes in and out behind it.
    castors(k, 34, 34); k.soft("white", [34, 60, 34], [0, 34.4, 0], [0, 0, 0], 1.6, 3).soft("black", [35, 3, 35], [0, 5, 0], [0, 0, 0], 0.8); display(k, 14, 5.4, [0, 56, 17]); louvres(k, 26, 34, [0, 30, 17], 18, "white", 0.55, "white");
    const up = new Local(k, k.matrix([0, 64.6, 3.4], [-HALF, 0, 0])), r = 11.6; up.disc("rubber", r, [0, 0, -0.1], [0, 0, 0], 36); hoop(up, "black", r + 0.3, 0.5, 0.7, low ? 22 : 40); guard(up, "steel", { r0: 1.8, r1: r, z0: 1, z1: 0.3, n: 18, curl: 0.5, wire: 0.14, rings: [0.2, 0.4, 0.6, 0.8, 0.95], seg: 4, round: 36 }, low); up.cyl("steel", 2, 2, 0.4, [0, 0, 1], [HALF, 0, 0], 16);
    for (const x of [-8, 8]) tail(k, [x, 64.3, -13]); grip(k, 16.9, 54, 10); lead(k, [0, 12, -17]);
    return { top: 78, lamp: [11, 56, 17.2], rotors: [{ at: [0, 64.2, 3.4], rot: [-HALF, 0, 0], rate: 22, draw: blades(11.6, 5) }], puff: { color: 0xffd9b0, n: 14, speed: 0.6, at: (p, i) => { const a = spin(i), q = 9 * (((i * 3) % 7) / 7) * (1 + p * 0.5); return { pos: [Math.cos(a) * q, 67 + p * 30, 3.4 + Math.sin(a) * q], dir: [0, 4, 0] }; } } };
  },
  mini(k, low) {
    // Small Peltier cooler: water block, fins, two fans.
    feet(k, 18, 11, 1, 1.1); k.soft("black", [22, 5, 14], [0, 3.6, 0], [0, 0, 0], 0.9, 2); display(k, 9, 2.6, [-4, 3.8, 7]); k.soft("alu", [20, 2, 12.4], [0, 7, 0], [0, 0, 0], 0.3); for (let i = 0; i < 22; i++) k.box("alu", [0.34, 7, 12], [-9.6 + i * 0.914, 11.4, 0]);
    for (const x of [-5, 5]) { k.soft("black", [9.8, 2.4, 12], [x, 16.2, 0], [0, 0, 0], 0.5); const q = new Local(k, k.matrix([x, 17.5, 0], [-HALF, 0, 0])); q.disc("rubber", 4.4, [0, 0, 0], [0, 0, 0], 26); for (const r of [1.4, 2.6, 3.8]) q.ring("wire", r, 0.12, [0, 0, 0.5], [0, 0, 0], 24); for (const a of [0.78, 2.36]) q.box("wire", [9.4, 0.22, 0.2], [0, 0, 0.45], [0, 0, a]); }
    for (const x of [-8, 8]) tail(k, [x, 5, -7], [-HALF, 0, 0], 0.9); k.tube("cable", [[10, 3, 0], [13, 1.6, 0], [15, 0.4, -3], [17, 0.4, -9]], 0.3, 14, 6);
    return { top: 24, lamp: [2, 3.8, 7.2], rotors: [-5, 5].map((x) => ({ at: [x, 17.3, 0] as Vec, rot: [-HALF, 0, 0] as Vec, rate: 26, draw: blades(4.6, 7) })), puff: { color: 0xffd9b0, n: 10, speed: 0.6, at: (p, i) => ({ pos: [(i % 2 ? 5 : -5) + across(i, 3, 7) * 7, 19 + p * 18, across(i) * 7], dir: [0, 3, 0] }) } };
  },
};

export const dosers: Record<"station" | "inline" | "single", Draw> = {
  station(k, low) {
    // Dosing station: a controller on a stand, five roller pumps, a canister for each.
    const seg = low ? 14 : 24; k.soft("steel", [47, 1.6, 22], [0, 0.8, 0], [0, 0, 0], 0.5); for (const x of [-20, 20]) k.soft("steel", [2, 44, 1.6], [x, 23, -8], [0, 0, 0], 0.3);
    k.soft("white", [46, 23, 9], [0, 43, -5], [0, 0, 0], 1.6, 3); k.soft("lens", [22, 9, 0.6], [-9, 48.6, -0.4], [0, 0, 0], 0.3); for (let i = 0; i < 5; i++) k.box(i % 2 ? "+7ee0a0" : "+9fd8ff", [3 + ((i * 5) % 4), 0.7, 0.1], [-15 + (i % 3) * 6, 51 - Math.floor(i / 3) * 3.4, 0]);
    k.soft("+ff8a3a", [2.6, 2.6, 0.7], [16, 50.6, -0.4], [0, 0, 0], 0.4); for (let i = 0; i < 3; i++) k.cyl("grey", 1.1, 1.1, 0.7, [7 + i * 3.4, 47, -0.3], [HALF, 0, 0], 14);
    ["blue", "tomatoGreen", "clay", "gas", "#7b5aa6"].forEach((m, i) => {
      const x = -17.6 + i * 8.8; round(k, "black", [[0, 3.1], [1.4, 3.1], [1.8, 2.7], [1.8, 0]], seg, [x, 37.6, -0.6]); k.cyl("clear", 2.7, 2.7, 0.9, [x, 37.6, 1.6], [HALF, 0, 0], seg); for (let j = 0; j < 3; j++) { const a = (j / 3) * TAU + i; k.cyl("wire", 0.7, 0.7, 0.8, [x + Math.cos(a) * 1.5, 37.6 + Math.sin(a) * 1.5, 1.5], [HALF, 0, 0], 10); }
      k.soft("tank", [7.6, 15, 11], [x, 9.2, 3.4], [0, 0, 0], 1.4, 2).soft(m, [6.6, 9.6, 9.8], [x, 6.8, 3.4], [0, 0, 0], 1, 2); k.cyl("white", 1.7, 1.7, 1.8, [x, 17.4, 5.6], [0, 0, 0], 16).tube("tank", [[x, 16.4, 2.6], [x, 19, 1.6], [x, 19, -0.6], [x, 16.4, -1.2]], 0.7, 14, 8); k.box("white", [5, 5, 0.1], [x, 9.6, 9]).box(m, [4, 1, 0.12], [x, 11, 9.02]);
      k.tube("clear", [[x, 18.2, 5.6], [x + 0.2, 23, 5], [x + 1.4, 30, 2.4], [x + 1.6, 34.8, 0.8]], 0.3, 16, 6).tube("clear", [[x - 1.6, 34.8, 0.8], [x - 2, 32.6, -1], [x - 1.8, 31, -4]], 0.3, 10, 6);
    });
    k.cyl("pvc", 0.9, 0.9, 41, [0, 30.6, -4.4], [0, 0, HALF], 14); k.rod("pvc", [0, 30.6, -4.4], [0, 30, -9.6], 0.8, 0.8, 12); lead(k, [18, 34, -9.4]);
    return { top: 60, lamp: [19.4, 45.6, -0.3], glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => { for (let i = 0; i < 5; i++) g.ring(m, 2.9, 0.18, [-17.6 + i * 8.8, 37.6, 1.2], [0, 0, 0], 24); } } };
  },
  inline(k, low) {
    // Proportional injector: the water that runs through it draws the feed out of a can. No power needed.
    const seg = low ? 18 : 32; k.soft("steel", [20, 1.2, 17], [0, 0.6, 0], [0, 0, 0], 0.4).soft("steel", [2, 34, 1.4], [0, 17.6, -5.4], [0, 0, 0], 0.3).soft("steel", [9, 2, 6], [0, 24, -2.6], [0, 0, 0], 0.4);
    stand(k, "#2f7f86", [[24, 0], [24, 3.6], [25, 5], [28, 5.4], [36.4, 5.4], [38.4, 4.6], [39.4, 2.6], [39.6, 0]], seg); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; k.box("#2f7f86", [0.7, 8, 0.7], [Math.cos(a) * 5.4, 32.2, Math.sin(a) * 5.4], [0, -a, 0]); } stand(k, "black", [[22.6, 3], [22.6, 5.6], [24.6, 5.8], [25.2, 5.2]], seg);
    stand(k, "clear", [[13.4, 0], [13.4, 1.7], [22.6, 2.2]], 22); stand(k, "white", [[13, 0], [13, 1], [22, 1]], 16); for (let i = 0; i < 6; i++) k.box("black", [1.2, 0.14, 0.1], [0, 14.6 + i * 1.2, 1.9]);
    for (const s of [-1, 1]) { k.rod("pvc", [s * 5, 27, 0], [s * 8, 27, 0], 1.7, 1.7, 14); tail(k, [s * 7.4, 27, 0], [0, 0, -s * HALF]); }
    k.tube("clear", [[0, 13.4, 0], [0.4, 10.6, 1.4], [4, 11.4, 4], [6.4, 16, 5], [7, 12, 5], [7, 5, 5]], 0.42, 26, 8); k.soft("tank", [8, 11, 7], [6.6, 6.8, 5], [0, 0, 0], 1.3, 2).soft("tomatoGreen", [7, 6.4, 6], [6.6, 4.8, 5], [0, 0, 0], 1, 2).cyl("white", 1.6, 1.6, 1.5, [7, 13, 5], [0, 0, 0], 14);
    return { top: 47, lamp: [0, 39.6, 1.2], glow: { color: 0x30c8ff, max: 1.1, draw: (g, m) => g.ring(m, 5.5, 0.22, [0, 28, 0], [HALF, 0, 0], 30) } };
  },
  single(k, low) {
    // One roller pump with its bottle.
    const seg = low ? 14 : 26; k.soft("white", [11, 14, 8], [-4.6, 7.6, 0], [0, 0, 0], 1.6, 3).soft("rubber", [9.6, 0.8, 7], [-4.6, 0.4, 0], [0, 0, 0], 0.3); display(k, 6.6, 2.2, [-4.6, 12, 4.05]); round(k, "black", [[0, 3], [1.4, 3], [1.7, 2.6], [1.7, 0]], seg, [-4.6, 6.4, 4]); k.cyl("clear", 2.6, 2.6, 0.9, [-4.6, 6.4, 6], [HALF, 0, 0], seg);
    for (let j = 0; j < 3; j++) { const a = (j / 3) * TAU; k.cyl("wire", 0.7, 0.7, 0.8, [-4.6 + Math.cos(a) * 1.4, 6.4 + Math.sin(a) * 1.4, 5.9], [HALF, 0, 0], 10); }
    stand(k, "blue", [[0, 0], [0, 3], [0.5, 3.4], [9, 3.4], [10.6, 2.6], [11.4, 1.5], [12, 1.5]], seg, [6, 0, 0]); stand(k, "white", [[11.8, 0], [11.8, 1.8], [13.6, 1.7], [13.6, 0]], seg, [6, 0, 0]); k.cyl("white", 3.44, 3.44, 5, [6, 5.4, 0], [0, 0, 0], seg, true).box("black", [2.6, 0.4, 0.1], [6, 6.6, 3.46]);
    k.tube("clear", [[6, 13.6, 0], [5.6, 16.6, 1], [1, 15, 4], [-2.4, 9.4, 5.2]], 0.32, 22, 6).tube("clear", [[-6.6, 9.4, 5.2], [-8.6, 14, 4.4], [-7, 18.6, 1], [-4.6, 19.4, -2]], 0.32, 22, 6); lead(k, [-4.6, 3, -4]);
    return { top: 25, lamp: [-1.4, 14, 4.2], glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => g.ring(m, 2.8, 0.18, [-4.6, 6.4, 5.5], [0, 0, 0], 24) } };
  },
};

export const waterHeaters: Record<"rod" | "titanium" | "inline", Draw> = {
  rod(k, low) {
    // Glass rod with its dial above the rim, the coil glowing in the water.
    const z = -7, seg = low ? 14 : 24; stand(k, "glass", [[-27, 0], [-26.8, 0.9], [-26, 1.5], [-4, 1.5]], seg, [0, 0, z]); stand(k, "wool", [[-24, 0], [-24, 0.8], [-8, 0.8], [-8, 0]], 12, [0, 0, z]);
    stand(k, "black", [[-5, 1.6], [-4.6, 1.9], [5, 1.9], [5.6, 2.3], [8, 2.3], [8.6, 1.6], [8.6, 0]], seg, [0, 0, z]); knob(k, "#c8372d", 1.5, 1.2, [0, 9.2, z]); k.box("white", [1.6, 5, 0.1], [0, 1.4, z + 1.9]); for (let i = 0; i < 5; i++) k.box("black", [0.8, 0.12, 0.05], [0, -0.4 + i * 0.9, z + 1.98]);
    // Clip over the rim, and the cable that leaves over it.
    k.soft("black", [2.6, 0.7, 9], [0, 1.6, -3], [0, 0, 0], 0.3).soft("black", [2.6, 6, 0.7], [0, -1.2, 1], [0, 0, 0], 0.3); for (const y of [-10, -20]) { k.ring("black", 1.7, 0.24, [0, y, z], [HALF, 0, 0], 18); }
    k.tube("cable", [[0.8, 8.4, z], [2.4, 11, z + 1], [4, 9, -1], [4.4, 2, 1.6], [4.6, -12, 2], [5, -26, 2.4]], 0.3, 34, 6);
    return { top: 16, lamp: [0, 6.6, z + 2.2], glow: { color: 0xff5a1a, max: 1.7, draw: (g, m) => { g.tube(m, Array.from({ length: 60 }, (_, i): Vec => { const a = i * 0.9; return [Math.cos(a) * 1.05, -23.4 + i * 0.25, z + Math.sin(a) * 1.05]; }), 0.13, low ? 90 : 170, 5); } } };
  },
  titanium(k, low) {
    // Titanium rod in the water, the controller with its display outside on the wall of the tank.
    k.soft("black", [10, 15, 3.6], [0, -13, 2.4], [0, 0, 0], 1.2, 3); k.soft("lens", [7.6, 4.4, 0.4], [0, -9.4, 4.1], [0, 0, 0], 0.2); dashes(k, "+ff5a3c", 3, 1.5, [0, -9.4, 4.34]); for (let i = 0; i < 3; i++) k.cyl("grey", 0.7, 0.7, 0.5, [-2.6 + i * 2.6, -15.6, 4.2], [HALF, 0, 0], 14);
    k.soft("black", [3, 0.7, 7], [0, 1.5, -1.6], [0, 0, 0], 0.3).soft("black", [3, 7, 0.7], [0, -2.4, 1], [0, 0, 0], 0.3).soft("black", [3, 4, 0.7], [0, -0.4, -4.8], [0, 0, 0], 0.3);
    const z = -9; k.tube("alu", [[-1.6, -5, z], [-1.6, -24, z], [-1.2, -27, z], [0, -28, z], [1.2, -27, z], [1.6, -24, z], [1.6, -5, z]], 0.62, 44, 10); k.soft("black", [5.6, 5, 3], [0, -4, z], [0, 0, 0], 0.7, 2);
    k.tube("cable", [[0, -1.6, z], [0, 2.6, z + 1.4], [1.6, 3.4, -4], [3, 2.6, 0.8], [3.2, -5.6, 2.4]], 0.34, 28, 6).tube("wire", [[-3, -8, z + 1], [-3, 1.8, z + 2], [-3, 3, -4], [-3.2, 1.6, 0.8], [-3.2, -5.6, 2.4]], 0.2, 28, 5).tube("cable", [[0, -20.4, 2.4], [0.4, -26, 3.4], [2, -31, 4]], 0.34, 14, 6);
    return { top: 10, lamp: [3.4, -12.6, 4.2], glow: { color: 0xff7a3a, max: 0.8, draw: (g, m) => { for (const x of [-1.6, 1.6]) g.cyl(m, 0.7, 0.7, low ? 14 : 15, [x, -17, z], [0, 0, 0], 10); } } };
  },
  inline(k, low) {
    // The water runs through a steel tube with the element inside; its controller on top.
    const seg = low ? 18 : 32, q = new Local(k, k.matrix([0, 9, 0], [0, HALF, 0])); round(q, "alu", [[-17, 0], [-17, 3], [-16, 4.4], [16, 4.4], [17, 3], [17, 0]], seg); for (const s of [-1, 1]) round(q, "black", s > 0 ? [[11.6, 4.7], [15.4, 4.7], [16.4, 3.6], [16.4, 2]] : [[-16.4, 2], [-16.4, 3.6], [-15.4, 4.7], [-11.6, 4.7]], seg);
    for (const s of [-1, 1]) { k.soft("black", [2, 6, 9], [s * 10, 3, 0], [0, 0, 0], 0.5).soft("black", [3.4, 1, 12], [s * 10, 0.5, 0], [0, 0, 0], 0.4); tail(k, [s * 13.6, 13, 0]); }
    k.soft("black", [15, 7, 8], [0, 16, 0], [0, 0, 0], 1, 2); display(k, 9, 3.4, [-1, 16.4, 4.1]); k.box("+ff5a3c", [1.2, 0.5, 0.1], [5.4, 16.4, 4.05]); lead(k, [4, 15, -4]);
    return { top: 28, lamp: [5.4, 14.4, 4.1], glow: { color: 0xff6a1a, max: 0.9, draw: (g, m) => { for (const x of [-6, 0, 6]) g.ring(m, 4.5, 0.22, [x, 9, 0], [0, HALF, 0], 30); } } };
  },
};

export const uvLamps: Record<"tube", Draw> = {
  tube(k, low) {
    // UV steriliser: the water runs past a violet lamp in a tube with windows.
    const seg = low ? 18 : 32, q = new Local(k, k.matrix([0, 8.6, 0], [0, HALF, 0])); round(q, "smoke", [[-19, 4], [19, 4]], seg); for (const s of [-1, 1]) { round(q, "black", s > 0 ? [[17.4, 4.4], [22, 4.4], [23.4, 3.4], [23.4, 0]] : [[-23.4, 0], [-23.4, 3.4], [-22, 4.4], [-17.4, 4.4]], seg); k.ring("steel", 4.3, 0.36, [s * 17.2, 8.6, 0], [0, HALF, 0], 28); }
    for (const x of [-6, 6]) k.cyl("black", 4.3, 4.3, 1.4, [x, 8.6, 0], [0, 0, HALF], seg, true);
    for (const s of [-1, 1]) { k.soft("black", [2, 5, 8], [s * 13, 2.8, 0], [0, 0, 0], 0.4).soft("black", [3, 0.9, 11], [s * 13, 0.45, 0], [0, 0, 0], 0.3); tail(k, [s * 15, 12.6, 0]); }
    k.soft("white", [6.6, 4.4, 12], [22, 2.3, -12], [0, 0.3, 0], 0.8, 2).tube("cable", [[23.4, 8.6, 0], [27, 8, -1], [27, 3, -6], [24, 2.4, -7]], 0.36, 22, 6).tube("cable", [[20, 2.2, -18], [19, 0.8, -21], [17, 0.4, -27]], 0.32, 12, 6); k.soft("#ffd23c", [4.4, 3, 0.1], [0, 8.6, 4.4], [0, 0, 0], 0.05);
    return { top: 24, lamp: [22, 5.2, -9], glow: { color: 0x7a5bff, max: 2.4, draw: (g, m) => g.cyl(m, 1.1, 1.1, 35, [0, 8.6, 0], [0, 0, HALF], 14) } };
  },
};

export const osmosis: Record<"frame" | "tank", Draw> = {
  frame(k, low) { return purify(k, low, false); },
  tank(k, low) { return purify(k, low, true); },
};
/** Reverse osmosis: three housings under a bracket, the membranes on top, tubes in their colours. */
function purify(k: Kit, low: boolean, tank: boolean): ReturnType<Draw> {
  const x0 = tank ? -14 : 0; k.soft("steel", [34, 1.2, 20], [x0, 0.6, 0], [0, 0, 0], 0.4); for (const s of [-1, 1]) k.soft("steel", [2, 50, 1.6], [x0 + s * 14.6, 26, -6.6], [0, 0, 0], 0.3); k.soft("white", [34, 20, 1.2], [x0, 42, -5.6], [0, 0, 0], 0.5, 2).soft("white", [34, 1.4, 11], [x0, 36.4, 0], [0, 0, 0], 0.4);
  [["white", 0], ["white", 0], ["blue", 0]].forEach(([m], i) => { housing(k, x0 - 10.6 + i * 10.6, 6, 0, 4.4, 24, m as string, low); k.cyl("white", 4.5, 4.5, 9, [x0 - 10.6 + i * 10.6, 18, 0], [0, 0, 0], low ? 18 : 30, true).box(i === 2 ? "white" : "blue", [4, 1, 0.1], [x0 - 10.6 + i * 10.6, 20, 4.56]).box("black", [3, 0.5, 0.1], [x0 - 10.6 + i * 10.6, 17.6, 4.56]); });
  for (const [y, r] of [[41.6, 2.7], [48.6, 2.7]] as const) { const q = new Local(k, k.matrix([x0, y, -1.6], [0, HALF, 0])); round(q, "white", [[-14, 0], [-14, r * 0.7], [-13, r], [13, r], [14, r * 0.7], [14, 0]], low ? 14 : 24); for (const s of [-1, 1]) { q.cyl("blue", r + 0.3, r + 0.3, 2.4, [0, 0, s * 11.4], [HALF, 0, 0], 20); k.cyl("black", 0.8, 0.8, 1.6, [x0 + s * 14.6, y, -1.6], [0, 0, HALF], 10); } }
  k.tube("blue", [[x0 + 10.6, 35, 2.6], [x0 + 15, 37, 3.6], [x0 + 17.4, 41, 1], [x0 + 15.4, 41.6, -1.6]], 0.36, 20, 6).tube("#c8372d", [[x0 - 15.4, 48.6, -1.6], [x0 - 18, 46, 0], [x0 - 18.4, 24, 1], [x0 - 18, 6, 2], [x0 - 20, 0.6, 5], [x0 - 24, 0.4, 9]], 0.36, 34, 6).tube("white", [[x0 + 15.4, 48.6, -1.6], [x0 + 18, 46, -1], [x0 + 17.4, 43.4, -1], [x0 + 15.4, 41.6, -1.6]], 0.36, 16, 6);
  gauge(k, 2, [x0, 54.4, -2], 1.4); k.rod(BRASS, [x0, 50.6, -1.8], [x0, 52.6, -1.8], 0.5, 0.5, 8);
  if (tank) { const s = low ? 22 : 40; stand(k, "black", [[0, 0], [0, 7], [1.4, 7.4], [1.4, 0]], s, [19, 0, 0]); stand(k, "white", [[1.4, 6.4], [3, 10], [6, 12.6], [10, 13], [27, 13], [31, 12.4], [34, 9.6], [35.6, 5], [36, 1.4], [38, 1.4]], s, [19, 0, 0]); k.ring("grey", 13, 0.24, [19, 18.4, 0], [HALF, 0, 0], s); k.soft("blue", [3, 2.4, 2.4], [19, 39.2, 0], [0, 0, 0], 0.4).box("blue", [5, 0.7, 1.1], [20.4, 41, 0]); k.tube("blue", [[x0 + 14.6, 41.6, -1.6], [6, 46, 0], [14, 45, 0], [18, 41.6, 0]], 0.36, 22, 6); }
  return { top: 62, lamp: [x0 + 12, 52.6, -4.6], glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => g.ring(m, 2.9, 0.2, [x0 + 6, 41.6, -1.6], [0, HALF, 0], 24).ring(m, 2.9, 0.2, [x0 + 6, 48.6, -1.6], [0, HALF, 0], 24) } };
}

export const waterFilters: Record<"cartridge" | "disc", Draw> = {
  cartridge(k, low) {
    // One big housing with its cartridge, on a stand.
    k.soft("steel", [22, 1.2, 18], [0, 0.6, 0], [0, 0, 0], 0.4).soft("steel", [2, 40, 1.6], [0, 20.6, -7], [0, 0, 0], 0.3).soft("steel", [13, 1, 11], [0, 39.6, -2], [0, 0, 0], 0.3); housing(k, 0, 5, 0, 6.6, 28, "tank", low); k.cyl("wool", 3.6, 3.6, 25, [0, 20, 0], [0, 0, 0], low ? 16 : 28); for (let i = 0; i < 12; i++) k.ring("foam", 3.62, 0.12, [0, 9 + i * 2, 0], [HALF, 0, 0], 20);
    for (const s of [-1, 1]) { k.rod("black", [s * 5, 35.4, 0], [s * 8.4, 35.4, 0], 2, 2, 14); tail(k, [s * 7.8, 35.4, 0], [0, 0, -s * HALF]); } k.cyl("#c8372d", 0.9, 0.9, 1, [2.6, 38.4, 2.6], [0, 0, 0], 12);
    return { top: 48, lamp: [0, 37.4, 6.9], glow: { color: 0x30c8ff, max: 1, draw: (g, m) => g.ring(m, 6.8, 0.2, [0, 32.6, 0], [HALF, 0, 0], 34) } };
  },
  disc(k, low) {
    // Disc filter lying across its two fittings.
    const seg = low ? 18 : 32; k.soft("steel", [20, 1.2, 14], [0, 0.6, 0], [0, 0, 0], 0.4).soft("steel", [2, 10, 5], [0, 6, 0], [0, 0, 0], 0.4); k.rod("black", [-8, 12, 0], [8, 12, 0], 2.2, 2.2, 16); for (const s of [-1, 1]) tail(k, [s * 7.6, 12, 0], [0, 0, -s * HALF]);
    const q = new Local(k, k.matrix([0, 12, 0], [0.7, 0, 0])); stand(q, "black", [[0, 0], [0, 3.4], [2, 5.2], [4, 5.4]], seg); stand(q, "#c8372d", [[4.6, 5], [16, 4.6], [18.6, 3.4], [19.6, 1.6], [19.8, 0]], seg); stand(q, "steel", [[3.4, 5.6], [3.4, 6.2], [5, 6.2], [5, 5.6]], seg); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; q.box("#c8372d", [0.5, 11, 0.6], [Math.cos(a) * 4.9, 10, Math.sin(a) * 4.9], [0, -a, 0]); } q.soft("wire", [2, 4, 1.2], [6, 4.2, 0], [0, 0, 0], 0.3);
    return { top: 34, lamp: [0, 14.4, 2.4] };
  },
};

export const mixers: Record<"shaft", Draw> = {
  shaft(k, low) {
    // Mixer: a geared motor clamped to the rim, the shaft with its propeller in the water.
    const z = -11, seg = low ? 18 : 30; k.soft("steel", [6, 1.2, 15], [0, 2.4, -5], [0, 0, 0], 0.3).soft("steel", [6, 10, 1.2], [0, -2, 1.4], [0, 0, 0], 0.3); k.cyl("wire", 0.7, 0.7, 6, [0, -3, 3.4], [HALF, 0, 0], 10).cyl("black", 1.9, 1.9, 1, [0, -3, 6], [HALF, 0, 0], 16);
    stand(k, "blue", [[3, 0], [3, 4.6], [3.6, 5], [8, 5], [8.6, 4.4], [9, 3.9]], seg, [0, 0, z]); stand(k, "blue", [[9, 4.2], [18, 4.2], [18.6, 3.8], [18.6, 0]], seg, [0, 0, z]); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; k.box("blue", [0.3, 8, 0.9], [Math.cos(a) * 4.4, 13.4, z + Math.sin(a) * 4.4], [0, HALF - a, 0]); } stand(k, "black", [[18.6, 4.3], [21, 4.3], [21.6, 3.6], [21.6, 0]], seg, [0, 0, z]); k.soft("black", [4.4, 5, 3], [0, 13, z + 5], [0, 0, 0], 0.5);
    k.tube("cable", [[1, 11, z + 6.4], [3, 9, z + 9], [5, 2, 1], [5.6, -10, 2.4], [6, -26, 3]], 0.32, 30, 6);
    return { top: 30, lamp: [0, 16, z + 6.4], rotors: [{ at: [0, 0, z], rot: [HALF, 0, 0], rate: 9, draw: (q) => { q.cyl("wire", 0.6, 0.6, 30, [0, 0, 11], [HALF, 0, 0], 12); propeller(new Local(q, q.matrix([0, 0, 25])), "alu2", 3, { r0: 0.9, r1: 5.4, chord: 3.6, root: 0.8, tip: 0.5, sweep: 0.2, cup: 0.05 }, "wire"); q.box("wire", [1.4, 0.7, 1.6], [0, 0, 2]); } }] };
  },
};

export const meters: Record<"monitor", Draw> = {
  monitor(k) {
    // pH and EC monitor on the wall of the tank, its probes in the water.
    k.soft("white", [19, 12, 3.6], [0, -12, 2.4], [0, 0, 0], 1.4, 3); k.soft("lens", [15.6, 6.4, 0.4], [0, -10.6, 4.1], [0, 0, 0], 0.25); for (const [x, m] of [[-5, "+7ee0a0"], [0, "+9fd8ff"], [5, "+ffc46a"]] as const) { dashes(k, m, 3, 1, [x, -10.2, 4.34]); k.box("grey", [2.4, 0.2, 0.1], [x, -12.4, 4.34]); } for (let i = 0; i < 4; i++) k.cyl("grey", 0.55, 0.55, 0.5, [-4.5 + i * 3, -16.2, 4.2], [HALF, 0, 0], 12);
    k.soft("black", [3, 0.7, 7], [0, 1.5, -1.6], [0, 0, 0], 0.3).soft("black", [3, 8, 0.7], [0, -2.8, 1], [0, 0, 0], 0.3).soft("black", [3, 4, 0.7], [0, -0.4, -4.8], [0, 0, 0], 0.3);
    for (const [x, m, y] of [[-5, "blue", 0], [0, "black", -2], [5, "#c8372d", -1]] as const) { stand(k, m, [[y - 8, 0.8], [y - 1, 0.95], [y + 2, 0.8], [y + 3, 0.4]], 14, [x, 0, -8]); stand(k, "glass", [[y - 18, 0], [y - 17.4, 0.7], [y - 8, 0.75]], 14, [x, 0, -8]); k.tube("cable", [[x, y + 2.6, -8], [x, 5, -6], [x * 0.9, 4.6, -1], [x * 0.8, 1, 1.8], [x * 0.7, -6, 2.6]], 0.2, 26, 6); }
    return { top: 12, lamp: [7.6, -16.2, 4.2], glow: { color: 0x7ee0a0, max: 0.9, draw: (g, m) => g.box(m, [15, 0.16, 0.1], [0, -7.6, 4.32]) } };
  },
};

export const waterValves: Record<"solenoid", Draw> = {
  solenoid(k, low) {
    // Automatic filling: a tap, a solenoid valve and the pipe that leads to the tank.
    k.soft("steel", [16, 1.2, 14], [0, 0.6, 0], [0, 0, 0], 0.4).soft("steel", [2, 44, 1.6], [0, 22, -4.6], [0, 0, 0], 0.3); for (const y of [12, 38]) k.box("steel", [3.4, 1.4, 5], [0, y, -2.4]).ring("steel", 1.7, 0.4, [0, y, 0], [HALF, 0, 0], 16);
    k.cyl("wire", 1.2, 1.2, 14, [0, 8, 0], [0, 0, 0], 14); stand(k, BRASS, [[14, 1.6], [15, 2.2], [18, 2.2], [19, 1.6]], 20); k.rod(BRASS, [0, 16.5, 0], [0, 16.5, 4], 1, 1, 12); k.soft("#c8372d", [6.4, 0.7, 1.4], [2, 16.5, 4.4], [0, 0, 0], 0.3);
    k.soft(BRASS, [5, 6, 5], [0, 24, 0], [0, 0, 0], 0.7, 2); for (const y of [20.4, 27.6]) k.add(BRASS, new k.T.CylinderGeometry(2.1, 2.1, 1.8, 6), k.matrix([0, y, 0])); const q = new Local(k, k.matrix([0, 24, 2.4], [HALF, 0, 0])); q.cyl("wire", 1.3, 1.3, 2, [0, 1, 0], [0, 0, 0], 14).soft("black", [5.6, 5, 5.2], [0, 4.6, 0], [0, 0, 0], 0.8, 2).add("wire", new k.T.CylinderGeometry(1.2, 1.2, 0.7, 6), q.matrix([0, 7.4, 0]));
    k.soft("grey", [3, 2.6, 3], [3.6, 26, 6], [0, 0, 0], 0.4); k.tube("cable", [[5, 26, 6], [8, 23, 5], [8, 6, 2], [9, 0.6, -2], [12, 0.4, -9]], 0.3, 30, 6); k.cyl("pvc", 1.2, 1.2, 16, [0, 36.4, 0], [0, 0, 0], low ? 10 : 16); tail(k, [0, 43.6, 0]);
    return { top: 56, lamp: [0, 28.4, 6.4], glow: { color: 0x30c8ff, max: 1.2, draw: (g, m) => g.ring(m, 1.6, 0.24, [0, 29.6, 0], [HALF, 0, 0], 22) } };
  },
};
