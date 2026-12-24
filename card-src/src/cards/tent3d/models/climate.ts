// More looks of the climate devices: the first look of each kind is in devices.ts.
// Drawn after the common types of such devices, without any maker's badge. All face +z.
import { Local, type Kit, type Vec } from "../kit";
import { across, castors, display, feet, grip, lead, spin, type Draw } from "./cabinet";
import { guard, hoop, hose, knob, louvres, propeller, round, stand } from "./shapes";

const HALF = Math.PI / 2, TAU = Math.PI * 2;
/** A dark round opening with its wire guard, on a surface at z = 0; the propeller (a rotor of its own) turns at z = 1. */
function mouth(k: Kit, r: number, low: boolean, cage = "steel", rim = "black"): void {
  const seg = low ? 20 : 40;
  k.disc("rubber", r, [0, 0, 0.12], [0, 0, 0], seg); hoop(k, rim, r + 0.3, 0.5, 1.2, seg, 1);
  guard(k, cage, { r0: r * 0.16, r1: r, z0: 2.7, z1: 1.9, n: 20, curl: 0.5, wire: 0.11, rings: [0.16, 0.44, 0.72, 0.93], seg: 4, round: seg }, low);
  k.cyl(cage, r * 0.17, r * 0.17, 0.4, [0, 0, 2.7], [HALF, 0, 0], 18);
}
const blades = (r: number, n: number, m = "fanBlade") => (k: Kit): void => propeller(k, m, n, { r0: r * 0.2, r1: r * 0.92, chord: r * 0.72, root: 0.3, tip: 0.18, sweep: 0.3, cup: 0.03 }, "black");
/** A wheel seen from the side, its axle along x. */
function wheel(k: Kit, r: number, wide: number, at: Vec): void {
  const [x, y, z] = at, q = new Local(k, k.matrix([x, y, z], [0, HALF, 0]));
  round(q, "rubber", [[-wide / 2, r * 0.6], [-wide / 2, r * 0.92], [-wide * 0.3, r], [wide * 0.3, r], [wide / 2, r * 0.92], [wide / 2, r * 0.6]], 26);
  round(q, "grey", [[-wide * 0.4, 0], [-wide * 0.4, r * 0.62], [wide * 0.4, r * 0.62], [wide * 0.4, 0]], 20); q.cyl("steel", r * 0.16, r * 0.16, wide * 1.15, [0, 0, 0], [HALF, 0, 0], 12);
}

export const heaters: Record<"oil" | "tube" | "blower" | "panel" | "mat", Draw> = {
  oil(k, low) {
    // Oil-filled radiator: a row of fins, the box with its two dials at one end, on castors.
    const n = 9, gap = 4.1, x0 = -((n - 1) * gap) / 2 - 2.6;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * gap;
      k.soft("white", [1.1, 50, 14.4], [x, 33, 0], [0, 0, 0], 0.55, 2);
      // The two channels the oil runs through, and the folded edges that hide the hot plate.
      for (const z of [-3.6, 3.6]) k.soft("white", [2.5, 47, 3.4], [x, 33, z], [0, 0, 0], 1.2, 2);
      for (const z of [-1, 1]) k.soft("white", [3.3, 48, 0.7], [x, 33, z * 7.3], [0, 0, 0], 0.3);
      for (const y of [13, 53]) k.cyl("white", 2.1, 2.1, gap, [x + gap / 2, y, 0], [0, 0, HALF], low ? 10 : 18);
    }
    const x = x0 + n * gap + 2.6;
    k.soft("white", [7, 49, 15], [x, 33, 0], [0, 0, 0], 1.6, 3).soft("grey", [0.8, 26, 11], [x + 3.5, 40, 0], [0, 0, 0], 0.3);
    for (const [y, r] of [[47, 2.6], [38, 2.2]] as const) knob(k, "black", r, 1.6, [x + 4.6, y, 0]);
    k.box("+ff8a3a", [0.3, 0.8, 1.6], [x + 4, 31.6, 0]);
    // Cable holder, handle, feet with their castors.
    k.soft("grey", [2.2, 9, 9], [x + 4.4, 17, 0], [0, 0, 0], 0.8);
    k.tube("grey", [[x - 1, 57.4, -4], [x - 1, 61, -3.6], [x - 1, 61, 3.6], [x - 1, 57.4, 4]], 0.8, 18, 8);
    for (const q of [x0 + gap, x - 0.6]) { k.soft("grey", [2.4, 2, 26], [q, 6.6, 0], [0, 0, 0], 0.7); for (const z of [-11, 11]) wheel(k, 2.7, 1.8, [q, 2.7, z]); }
    lead(k, [x + 2, 12, -7]);
    return {
      top: 68, lamp: [x + 4, 43, 5],
      puff: { color: 0xffa25c, n: 18, speed: 0.4, at: (p, i) => ({ pos: [across(i) * 34 - 2, 56 + p * 44, across(i, 3, 7) * 10], dir: [0, 3 + p * 2, 0] }) },
    };
  },
  tube(k, low) {
    // Tube heater as used in greenhouses: a flat tube on two feet, a cage of wires round it.
    const L = 62, q = new Local(k, k.matrix([0, 8.4, 0], [0, 0, 0], [1, 1, 0.82])), body = new Local(q, q.matrix([0, 0, 0], [0, HALF, 0]));
    round(body, "white", [[-L / 2, 0], [-L / 2, 3.6], [-L / 2 + 0.8, 4.2], [L / 2 - 0.8, 4.2], [L / 2, 3.6], [L / 2, 0]], low ? 14 : 28);
    for (const s of [-1, 1]) round(body, "black", s > 0 ? [[L / 2 - 1.6, 4.4], [L / 2 + 1, 4.4], [L / 2 + 2, 3.4], [L / 2 + 2, 0]] : [[-L / 2 - 2, 0], [-L / 2 - 2, 3.4], [-L / 2 - 1, 4.4], [-L / 2 + 1.6, 4.4]], low ? 14 : 28);
    for (let i = 0; i < 9; i++) q.ring("wire", 6, 0.16, [(i / 8 - 0.5) * (L - 8), 0, 0], [0, HALF, 0], 26);
    for (let i = 0; i < 7; i++) { const a = (i / 6) * Math.PI * 1.36 - 0.56; q.rod("wire", [4 - L / 2, Math.sin(a) * 6, Math.cos(a) * 6], [L / 2 - 4, Math.sin(a) * 6, Math.cos(a) * 6], 0.16, 0.16, 5); }
    for (const s of [-1, 1]) k.soft("black", [2.6, 1.4, 11], [s * (L / 2 - 9), 0.7, 0], [0, 0, 0], 0.5).box("black", [1.6, 4, 2.6], [s * (L / 2 - 9), 3, 0]);
    k.box("+ff8a3a", [0.8, 0.8, 0.2], [L / 2 + 0.2, 10.6, 3]); lead(k, [-L / 2 - 1, 7, 0]);
    return {
      top: 22, lamp: [L / 2 + 2.2, 9.4, 1.6], glow: { color: 0xff5a1a, max: 0.5, draw: (g, m) => g.cyl(m, 2.6, 2.6, L - 7, [0, 5.3, 0], [0, 0, HALF], 16) },
      puff: { color: 0xffa25c, n: 18, speed: 0.42, at: (p, i) => ({ pos: [across(i, 7, 11) * 56, 14 + p * 40, across(i, 3, 7) * 5], dir: [0, 3.4, 0] }) },
    };
  },
  blower(k, low) {
    // The small upright fan heater: a round grille with the coils behind it, two dials on top.
    k.soft("white", [22, 24, 13], [0, 14, 0], [0, 0, 0], 3.4, 4).soft("grey", [23, 2.6, 14.4], [0, 1.7, 0], [0, 0, 0], 1, 2);
    const q = new Local(k, k.matrix([0, 13.6, 6.5])); mouth(q, 8, low, "black");
        for (const x of [-5, 5]) knob(k, "grey", 1.8, 1.6, [x, 26.6, 1], HALF);
    k.box("+ff8a3a", [1.4, 0.3, 0.6], [0, 26.1, 2]); k.tube("grey", [[-6, 25, -5.4], [-5, 28, -6.6], [5, 28, -6.6], [6, 25, -5.4]], 0.8, 20, 8); lead(k, [0, 5, -6.5]);
    return {
      top: 34, lamp: [0, 25.7, 3.2], rotors: [{ at: [0, 13.6, 7.7], rate: 24, draw: blades(8, 5) }],
      glow: { color: 0xff5a1a, max: 1.6, draw: (g, m) => { for (const r of [2.6, 4.6, 6.6]) g.ring(m, r, 0.26, [0, 13.6, 6.9], [0, 0, 0], 30); } },
      puff: { color: 0xffa25c, n: 16, speed: 0.8, at: (p, i) => { const a = spin(i), r = 6 * (0.4 + p); return { pos: [Math.cos(a) * r, 13.6 + Math.sin(a) * r * 0.8 + p * p * 10, 9 + p * 40], dir: [0, 0.8, 4.4] }; } },
    };
  },
  panel(k) {
    // Flat convector: a glass front, warm air out of the slot along the top, two feet.
    k.soft("white", [62, 40, 3], [0, 27, -1.4], [0, 0, 0], 0.8, 2).soft("#f3f5f6", [64, 41, 0.9], [0, 27, 1.2], [0, 0, 0], 0.4, 2);
    louvres(new Local(k, k.matrix([0, 47.2, -1.6], [-HALF, 0, 0])), 54, 2.2, [0, 0, 0], 2, "grey", 0.3);
    display(k, 9, 3, [22, 12.4, 1.8]); for (let i = 0; i < 9; i++) k.box("rubber", [46, 0.5, 0.2], [0, 11 + i * 0, -3]);
    for (const x of [-22, 22]) k.soft("grey", [3.4, 1.6, 22], [x, 0.9, -0.6], [0, 0, 0], 0.6).soft("grey", [2.6, 8, 2.4], [x, 4.6, -1.6], [0, 0, 0], 0.5);
    lead(k, [26, 14, -3]);
    return {
      top: 56, lamp: [16.6, 12.4, 1.8],
      puff: { color: 0xffa25c, n: 20, speed: 0.5, at: (p, i) => ({ pos: [across(i, 7, 11) * 54, 48 + p * 40, -1.6 + p * 3], dir: [0, 4 - p, 0.3] }) },
    };
  },
  mat(k) {
    // Heat mat for seedlings with its thermostat on the lead.
    k.soft("rubber", [52, 0.5, 27], [0, 0.35, 0], [0, 0, 0], 0.24).box("black", [50, 0.08, 25], [0, 0.63, 0]);
    k.soft("black", [6, 1.2, 4], [-23, 0.9, 11], [0, 0, 0], 0.4);
    k.tube("cable", [[-26, 0.8, 11], [-30, 0.5, 11], [-33, 0.4, 7], [-34, 0.5, 1]], 0.3, 18, 6);
    k.soft("white", [7, 2.6, 11], [-34, 1.4, -4], [0, 0, 0], 0.7, 2); const q = new Local(k, k.matrix([-34, 2.75, -4], [-HALF, 0, 0])); display(q, 5, 3.4, [0, 2.4, 0]); q.cyl("grey", 1.3, 1.3, 0.8, [0, -2.6, 0.3], [HALF, 0, 0], 16);
    k.tube("cable", [[-34, 0.9, -9], [-34, 0.5, -13], [-33, 0.4, -18]], 0.3, 12, 6);
    return {
      top: 10, lamp: [-31.6, 2.8, -7.6],
      glow: { color: 0xff6a1a, max: 0.9, draw: (g, m) => { for (let i = 0; i < 9; i++) g.box(m, [46, 0.08, 0.5], [0, 0.68, -11 + i * 2.75]); for (let i = 0; i < 8; i++) g.box(m, [0.5, 0.08, 2.8], [i % 2 ? 23 : -23, 0.68, -9.6 + i * 2.75]); } },
      puff: { color: 0xffb27a, n: 14, speed: 0.3, at: (p, i) => ({ pos: [across(i, 7, 11) * 46, 2 + p * 16, across(i, 3, 7) * 22], dir: [0, 1.8, 0] }) },
    };
  },
};

export const humidifiers: Record<"tower" | "drop" | "hose" | "bucket", Draw> = {
  tower(k) {
    // A slim column: the clear tank above, the works below, mist out of the top.
    k.soft("black", [23, 2, 23], [0, 1, 0], [0, 0, 0], 0.9).soft("white", [21, 30, 21], [0, 17, 0], [0, 0, 0], 4.6, 4);
    k.soft("tank", [20.6, 45, 20.6], [0, 48, 0], [0, 0, 0], 4.6, 4).soft("water", [18.6, 24, 18.6], [0, 42, 0], [0, 0, 0], 4, 3);
    k.soft("white", [21, 9, 21], [0, 67.4, 0], [0, 0, 0], 4.4, 4);
    stand(k, "grey", [[71, 0], [71, 4.4], [72.4, 4], [73, 2.8], [73, 1.4], [71.8, 1.2]], 26);
    display(k, 9, 4, [0, 25, 10.5]); k.ring("+9fd8ff", 2.1, 0.2, [0, 17, 10.6], [0, 0, 0], 24);
    for (let i = 0; i < 6; i++) k.box("grey", [i % 2 ? 1.2 : 2.2, 0.18, 0.1], [7, 36 + i * 4.6, 10.25]);
    lead(k, [0, 4, -10.5]);
    return {
      top: 80, lamp: [3.6, 25, 10.8],
      puff: { color: 0xeaf6ff, n: 32, speed: 0.4, at: (p, i) => { const a = spin(i), q = p * 16 * (0.3 + ((i * 3) % 7) / 8); return { pos: [Math.cos(a) * q, 73 + p * 34 - p * p * 6, Math.sin(a) * q], dir: [Math.cos(a) * 1.8, 3.2 - p * 2, Math.sin(a) * 1.8] }; } },
    };
  },
  drop(k, low) {
    // The small one in the shape of a drop.
    const seg = low ? 24 : 44;
    stand(k, "rubber", [[0, 0], [0, 7.4], [0.8, 7.8], [0.8, 0]], seg); stand(k, "white", [[0.8, 7.9], [2, 9], [5, 9.8], [8.4, 9.9], [8.8, 9.6]], seg);
    stand(k, "#dfeaf0", [[8.8, 9.7], [11, 9.6], [15, 8.7], [19, 7], [22.6, 4.9], [25.2, 3], [26.4, 2.2], [26.8, 1.4], [26.2, 1.1]], seg);
    k.ring("+9fd8ff", 9.75, 0.2, [0, 8.7, 0], [HALF, 0, 0], seg); knob(k, "grey", 1.5, 1.2, [0, 4.6, 9.9], HALF); lead(k, [0, 3, -9.4], 0.28);
    return {
      top: 34, lamp: [3.4, 4.6, 9.2],
      puff: { color: 0xeaf6ff, n: 22, speed: 0.45, at: (p, i) => { const a = spin(i), q = p * 9 * (0.3 + ((i * 3) % 7) / 8); return { pos: [Math.cos(a) * q, 27 + p * 26, Math.sin(a) * q], dir: [Math.cos(a) * 1.2, 2.8 - p * 1.6, Math.sin(a) * 1.2] }; } },
    };
  },
  hose(k) {
    // A box with a big tank on top; two hoses carry the mist up to where it is wanted.
    feet(k, 26, 18); k.soft("black", [31, 13, 22], [0, 7.7, 0], [0, 0, 0], 1.8, 3); k.soft("tank", [29.6, 23, 20.6], [0, 25.8, 0], [0, 0, 0], 2.2, 3).box("water", [27.4, 12.6, 18.4], [0, 21, 0]);
    k.soft("black", [30.4, 2.2, 21.4], [0, 38, 0], [0, 0, 0], 0.9, 2).tube("black", [[-6, 38.8, 0], [-5.4, 41.4, 0], [5.4, 41.4, 0], [6, 38.8, 0]], 0.8, 20, 8);
    display(k, 11, 4.4, [-6, 8.4, 11]); knob(k, "grey", 1.7, 1.4, [9, 8.4, 11.6], HALF);
    for (let i = 0; i < 5; i++) k.box("grey", [i % 2 ? 1.2 : 2, 0.18, 0.1], [11.4, 17.4 + i * 3.8, 10.4]);
    for (const s of [-1, 1]) {
      k.cyl("grey", 2.9, 2.9, 3, [s * 7.6, 10, -11.6], [HALF, 0, 0], 20);
      hose(k, "ductBlack", [[s * 7.6, 10, -12.6], [s * 7.8, 10.6, -17], [s * 8.6, 20, -20.6], [s * 9.4, 44, -20.8], [s * 10, 66, -20], [s * 10.6, 74, -15.4], [s * 11, 75.4, -10]], 2.5, 1.7, 0.36, 12);
      stand(new Local(k, k.matrix([s * 11, 75.4, -10], [HALF, 0, 0])), "grey", [[-0.6, 2.6], [1.6, 2.9], [4.4, 4], [4.8, 4], [4.6, 3.6]], 22);
    }
    lead(k, [13, 4, -11]);
    return {
      top: 84, lamp: [2.6, 8.4, 11.2],
      puff: { color: 0xeaf6ff, n: 34, speed: 0.45, at: (p, i) => { const s = i % 2 ? 1 : -1, a = spin(i), q = (0.6 + p * 7) * (0.4 + ((i * 3) % 7) / 9); return { pos: [s * 11 + Math.cos(a) * q, 75.4 - p * p * 26 + Math.sin(a) * q * 0.6, -5 + p * 34], dir: [Math.cos(a) * 0.8, -1.6 * p, 3.4] }; } },
    };
  },
  bucket(k, low) {
    // Fogger in a bucket: ultrasonic discs in the water, a small fan on the lid, a pipe that lets the mist out.
    const seg = low ? 24 : 44, R = 15.6;
    stand(k, "black", [[0, 0], [0, R * 0.84], [0.5, R * 0.86], [28, R * 0.97], [28, R + 0.7], [29.4, R + 0.7], [29.4, R], [33, R + 0.1]], seg);
    stand(k, "black", [[32, R + 0.5], [32, R + 1], [34.6, R + 1], [35.2, R + 0.3], [35.2, R - 1], [34.4, R - 1.6], [34.4, 0]], seg);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; k.box("black", [R * 0.5, 0.5, 0.7], [Math.cos(a) * R * 0.62, 34.6, Math.sin(a) * R * 0.62], [0, -a, 0]); }
    k.tube("wire", Array.from({ length: 9 }, (_, i): Vec => { const a = (i / 8) * Math.PI; return [Math.cos(a) * (R + 1), 28.6 - Math.sin(a) * 15, Math.sin(a) * (R * 0.4)]; }), 0.26, 24, 6);
    // Fan that pushes air in, and the PVC pipe with its elbow.
    k.soft("black", [9.6, 2.6, 9.6], [7.6, 36, 3], [0, 0, 0], 0.7); const q = new Local(k, k.matrix([7.6, 37.5, 3], [-HALF, 0, 0])); q.ring("wire", 3.4, 0.14, [0, 0, 0.2], [0, 0, 0], 22).ring("wire", 2, 0.14, [0, 0, 0.3], [0, 0, 0], 18); for (const a of [0, HALF]) q.box("wire", [8.2, 0.24, 0.24], [0, 0, 0.2], [0, 0, a + 0.78]);
    k.cyl("pvc", 5.5, 5.5, 34, [-6, 51, -2], [0, 0, 0], 26, true); k.cyl("pvc", 6, 6, 3.6, [-6, 36, -2], [0, 0, 0], 26, true).cyl("pvc", 6, 6, 4, [-6, 67.4, -2], [0, 0, 0], 26, true);
    k.tube("pvc", [[-6, 67, -2], [-6, 71, -1.8], [-6, 74.6, 1], [-6, 76, 5.4], [-6, 76.2, 9]], 5.6, 22, 18); hoop(new Local(k, k.matrix([-6, 76.2, 9.4])), "pvc", 5.9, 0.5, 1.6, 28); k.disc("rubber", 5.4, [-6, 76.2, 9.1], [0, 0, 0], 26);
    k.tube("cable", [[4, 34.8, -8], [5, 37, -9], [8, 33, -15.4], [9, 14, -16.2], [10, 1, -18], [13, 0.4, -24]], 0.34, 34, 6).soft("black", [4.6, 2.6, 8], [15, 1.3, -26], [0, 0.4, 0], 0.7);
    return {
      top: 88, lamp: [7.6, 37.5, 8.3], rotors: [{ at: [7.6, 36.6, 3], rot: [-HALF, 0, 0], rate: 30, draw: blades(4, 7) }],
      puff: { color: 0xeaf6ff, n: 34, speed: 0.4, at: (p, i) => { const a = spin(i), q = (2 + p * 9) * (0.3 + ((i * 3) % 7) / 8); return { pos: [-6 + Math.cos(a) * q, 76 - p * p * 34 + Math.sin(a) * q * 0.7, 10 + p * 30], dir: [Math.cos(a), -2.4 * p, 3] }; } },
    };
  },
};

export const dehumidifiers: Record<"mini" | "pro" | "duct", Draw> = {
  mini(k, low) {
    // The small one with a Peltier element: the works above, the clear tank below.
    k.soft("smoke", [16, 17, 13], [0, 9, 0], [0, 0, 0], 2.6, 4).soft("water", [14.4, 6, 11.4], [0, 4.6, 0], [0, 0, 0], 2, 3); k.soft("white", [16.6, 17, 13.6], [0, 19.4, 0], [0, 0, 0], 2.6, 4);
    const q = new Local(k, k.matrix([0, 21, 6.8])); mouth(q, 4.8, low, "white", "grey"); k.soft("rubber", [9, 0.6, 1], [0, 27.8, -1], [0, 0, 0], 0.2);
    for (let i = 0; i < 5; i++) k.box("grey", [9, 0.2, 0.7], [0, 27.95, -3 + i * 1.1]);
    k.ring("+9fd8ff", 1, 0.14, [5.6, 26, 6.7], [0, 0, 0], 18); lead(k, [0, 16, -6.8], 0.26);
    return {
      top: 34, lamp: [5.6, 26, 6.6], rotors: [{ at: [0, 21, 7.7], rate: 18, draw: blades(4.8, 7) }],
      puff: { color: 0xd5e6ef, n: 12, speed: 0.6, at: (p, i) => ({ pos: [across(i) * 8, 28 + p * 18, across(i, 3, 7) * 5 - 1], dir: [0, 3, 0] }) },
    };
  },
  pro(k, low) {
    // The kind used on building sites: steel body in a tube frame, two big wheels, a wide fan in front.
    const C = "#3f6d8f";
    k.soft(C, [44, 52, 38], [0, 38, 0], [0, 0, 0], 2.4, 3).soft("steel", [42, 5, 36], [0, 10.6, 0], [0, 0, 0], 1);
    const q = new Local(k, k.matrix([0, 37, 19.4])); q.soft("black", [36, 34, 1.4], [0, 0, 0], [0, 0, 0], 0.6); mouth(new Local(q, q.matrix([0, 0, 0.8])), 14.6, low);
    k.soft("black", [30, 8.4, 1.2], [0, 58.4, 19], [0, 0, 0], 0.5); display(k, 12, 4.6, [-6, 58.4, 19.6]); for (const x of [5, 10]) k.cyl("+9fd8ff", 1.1, 1.1, 0.6, [x, 58.4, 19.8], [HALF, 0, 0], 16);
    louvres(new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])), 34, 34, [0, 38, 19.1], 18, "steel", 0.5, "black");
    // Tube frame with the handle, wheels behind, a foot in front.
    for (const s of [-1, 1]) k.tube("black", [[s * 25, 9, 18], [s * 25, 40, 19.6], [s * 25, 66, 18.6], [s * 25, 71, 14], [s * 25, 72, 0], [s * 25, 72, -18], [s * 25, 78, -25], [s * 25, 88, -29]], 1.3, 40, 10).tube("black", [[s * 25, 9, 18], [s * 25, 7, 10], [s * 25, 8.6, -14], [s * 25, 40, -20.6], [s * 25, 72, -18]], 1.3, 34, 10);
    k.cyl("black", 1.3, 1.3, 50, [0, 88, -29], [0, 0, HALF], 12).cyl("rubber", 1.8, 1.8, 24, [0, 88, -29], [0, 0, HALF], 14).cyl("black", 1.3, 1.3, 50, [0, 9, 18], [0, 0, HALF], 12).cyl("black", 1.3, 1.3, 50, [0, 72, 0], [0, 0, HALF], 12);
    for (const s of [-1, 1]) { wheel(k, 10.4, 4.4, [s * 25.6, 10.4, -17]); k.soft("rubber", [3.4, 7.4, 3.4], [s * 25, 4.2, 17.4], [0, 0, 0], 0.8); }
    k.cyl("steel", 0.9, 0.9, 52, [0, 10.4, -17], [0, 0, HALF], 10); k.cyl("pvc", 1.2, 1.2, 4, [14, 14, -20], [HALF, 0, 0], 12); hose(k, "clear2", [[14, 14, -22], [14.6, 9, -26], [15, 2, -31], [18, 1.2, -40]], 1.1, 1, 0.12, 8);
    return {
      top: 96, lamp: [14.4, 58.4, 19.8], rotors: [{ at: [0, 37, 21.4], rate: 20, draw: blades(14.6, 5) }],
      puff: { color: 0xd5e6ef, n: 20, speed: 0.8, at: (p, i) => { const a = spin(i), r = 11 * (0.4 + ((i * 3) % 7) / 10); return { pos: [Math.cos(a) * r * (1 + p * 0.5), 37 + Math.sin(a) * r * (1 + p * 0.4), 22 + p * 46], dir: [0, 0, 5] }; } },
    };
  },
  duct(k, low) {
    // A flat metal case beside the tent, with a collar at either end for the duct of its air (layout.ts).
    const seg = low ? 22 : 40;
    k.soft("alu", [64, 33, 36], [0, 19.5, 0], [0, 0, 0], 0.9, 2).soft("black", [66, 2, 38], [0, 2.4, 0], [0, 0, 0], 0.6); feet(k, 56, 28, 1.6, 1.8);
    for (const x of [-18, 6]) k.box("steel", [0.4, 32, 36.3], [x, 19.5, 0]);
    // Doors with their latches: the filter on the left, the works on the right.
    for (const [x, w] of [[-25, 11.4], [-6, 21.4], [19, 23.4]]) k.soft("#dfe3e6", [w, 28, 0.7], [x, 19.5, 18.1], [0, 0, 0], 0.3).soft("black", [1.2, 4, 1.4], [x + w / 2 - 1.6, 19.5, 18.8], [0, 0, 0], 0.4);
    display(k, 13, 5.4, [19, 26, 18.6]); knob(k, "black", 1.8, 1.4, [12, 14.6, 19], HALF); for (let i = 0; i < 6; i++) k.box("rubber", [9, 0.4, 0.2], [22, 11 + i * 1.5, 18.55]);
    for (const s of [-1, 1]) { const q = new Local(k, k.matrix([s * 32, 19.5, 0], [0, s * HALF, 0])); round(q, "alu2", [[0, 13.4], [0.4, 13.4], [0.4, 10.2], [6, 10.2], [6, 9.8]], seg); q.disc("rubber", 10, [0, 0, 0.3], [0, 0, 0], seg); hoop(q, "alu", 10.25, 0.35, 0.5, seg, 4.4); }
    for (const x of [-28, 28]) for (const z of [-14, 14]) k.ring("wire", 1.5, 0.35, [x, 37.4, z], [0, 0, 0], 18).box("steel", [2.4, 0.6, 2.4], [x, 36, z]);
    k.cyl("pvc", 1.1, 1.1, 4, [26, 6.4, 20], [HALF, 0, 0], 12); hose(k, "clear2", [[26, 6.4, 22], [26.4, 4, 25], [27, 1.2, 29], [30, 1.1, 36]], 1, 1, 0.12, 8); lead(k, [22, 10, -18]);
    return {
      top: 46, lamp: [26.6, 26, 18.8], // (its air goes through its ducts)
    };
  },
};

export const airCons: Record<"split" | "window" | "cooler", Draw> = {
  split(k) {
    // Indoor unit of a split system: the item is its lower edge, z = 0 the wall.
    k.soft("white", [80, 28, 17], [0, 14.4, 9], [0, 0, 0], 4.6, 4).soft("#f3f5f6", [78.6, 18.4, 2], [0, 16.6, 17.6], [0, 0, 0], 0.9, 3);
    k.box("rubber", [76, 0.3, 0.6], [0, 7, 17.5]).box("grey", [80.2, 0.24, 12], [0, 25.8, 9]);
    // Slot the cold air leaves through, its small upright vanes; intake grille on top.
    k.soft("rubber", [68, 4.8, 7], [0, 3.8, 13.6], [0.42, 0, 0], 0.6); for (let i = 0; i < 15; i++) k.box("grey", [0.3, 3.4, 4.6], [-31.5 + i * 4.5, 3.4, 13.4], [0.42, 0, 0]);
    const up = new Local(k, k.matrix([0, 28.3, 8.6], [-HALF, 0, 0])); louvres(up, 70, 11, [0, 0, 0], 12, "white", 0.4);
    for (let i = 0; i < 2; i++) k.box("+9fd8ff", [1.5, 0.3, 0.1], [29 + i * 2.6, 12, 18.7]).box("+9fd8ff", [1.5, 0.3, 0.1], [29 + i * 2.6, 14.4, 18.7]);
    return {
      top: 34, lamp: [35.6, 13.2, 18.4], wall: { w: 104, up: 46, pipe: 33 },
      flap: { at: [0, 5.6, 17], open: -0.95, draw: (q) => q.soft("white", [68.4, 6.2, 0.8], [0, -2.6, 0.2], [0.24, 0, 0], 0.35, 2) },
      puff: { color: 0x9fd8ff, n: 26, speed: 0.7, at: (p, i) => ({ pos: [across(i, 7, 13) * 66, 2 - p * 34 - p * p * 16, 17 + p * 44], dir: [0, -3.2 - p * 2, 3.6] }) },
    };
  },
  window(k) {
    // Sits in the lower half of a window: the item is the sill, z = 0 the wall.
    k.soft("white", [56, 37, 40], [0, 19.2, -4], [0, 0, 0], 1.8, 3).soft("#f3f5f6", [57, 38, 2.4], [0, 19.2, 16.6], [0, 0, 0], 1, 2);
    louvres(k, 39, 22, [-6.6, 12.8, 17.7], 15, "white", 0.5, "white");
    // Cold air above, through upright vanes; the controls on the right.
    k.soft("rubber", [40, 8.6, 1], [-6.6, 31, 17.6], [0, 0, 0], 0.4); for (let i = 0; i < 13; i++) k.soft("white", [0.5, 8, 2.2], [-25 + i * 3.06, 31, 18.2], [0, 0.4, 0], 0.2); for (const y of [28.8, 33.2]) k.box("white", [39, 0.4, 1], [-6.6, y, 17.9]);
    k.soft("grey", [11, 30, 0.7], [20.6, 19, 17.8], [0, 0, 0], 0.3); display(k, 8.4, 4.4, [20.6, 29, 18.2]); for (const y of [20.6, 12]) knob(k, "white", 2.7, 1.8, [20.6, y, 18.9], HALF);
    // Folding panels that close the rest of the opening.
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.soft("#dfe3e6", [1.9, 36, 1.3], [s * (29.4 + i * 1.8), 19, i % 2 ? 0.5 : -0.3], [0, (i % 2 ? 0.5 : -0.5), 0], 0.4);
    // Coil and louvres on the outside.
    louvres(new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])), 50, 31, [0, 19, 24.2], 18, "steel", 0.5, "white"); lead(new Local(k, k.matrix([26, 0, 18])), [0, 6, 0]);
    return {
      top: 46, lamp: [24.8, 24.6, 18.2], wall: { w: 108, up: 118, hole: [76, 98] },
      puff: { color: 0x9fd8ff, n: 22, speed: 0.75, at: (p, i) => ({ pos: [-6.6 + across(i, 7, 11) * 36, 31 - p * p * 26, 20 + p * 48], dir: [0, -0.8 - p * 2, 5] }) },
    };
  },
  cooler(k) {
    // Evaporative cooler: air drawn through a wet honeycomb behind; the water shows at the foot.
    castors(k, 32, 30); k.soft("white", [32, 74, 30], [0, 41, 0], [0, 0, 0], 3, 4).soft("black", [29, 66, 1.2], [0, 42, 14.8], [0, 0, 0], 0.6, 2);
    k.soft("rubber", [24, 31, 0.8], [0, 55, 15.3], [0, 0, 0], 0.4); for (let i = 0; i < 8; i++) k.soft("grey", [24, 0.7, 2.6], [0, 41.6 + i * 3.8, 16], [0.4, 0, 0], 0.25); for (let i = 0; i < 6; i++) k.box("steel", [0.4, 30, 1.4], [-10 + i * 4, 55, 15.8]);
    k.soft("glass", [22, 13, 0.8], [0, 20.4, 15.3], [0, 0, 0], 0.4).box("water", [20.6, 7.6, 0.5], [0, 17.8, 15.2]); for (let i = 0; i < 4; i++) k.box("white", [i % 2 ? 1 : 1.8, 0.2, 0.1], [9.4, 15.4 + i * 3, 15.75]);
    const up = new Local(k, k.matrix([0, 78.2, 3], [-HALF + 0.12, 0, 0])); display(up, 20, 9, [0, 0, 0]); k.soft("rubber", [22, 0.6, 8], [0, 78, -9], [0, 0, 0], 0.3);
    // The honeycomb behind its frame.
    const back = new Local(k, k.matrix([0, 48, -15], [0, Math.PI, 0])); back.soft("wool", [26, 44, 1], [0, 0, 0], [0, 0, 0], 0.4); for (let i = 0; i < 12; i++) back.box("wood", [26, 0.4, 0.5], [0, -20 + i * 3.6, 0.6], [0, 0, i % 2 ? 0.05 : -0.05]); for (const s of [-1, 1]) back.soft("white", [1.4, 47, 1.8], [s * 13.4, 0, 0.4], [0, 0, 0], 0.4).soft("white", [28, 1.4, 1.8], [0, s * 23, 0.4], [0, 0, 0], 0.4);
    grip(k, 15.9, 66, 10); lead(k, [10, 10, -15]);
    return {
      top: 86, lamp: [8.8, 74.4, 15.6],
      puff: { color: 0x9fd8ff, n: 22, speed: 0.8, at: (p, i) => ({ pos: [across(i, 7, 11) * 22 * (1 + p * 0.6), 43 + ((i * 7) % 9) * 3, 18 + p * 50], dir: [0, -0.6, 5] }) },
    };
  },
};

export const purifiers: Record<"square" | "scrubber" | "ozone", Draw> = {
  square(k, low) {
    // The flat kind with one big filter behind a perforated front.
    k.soft("white", [36, 52, 18], [0, 29, 0], [0, 0, 0], 3, 4); feet(k, 28, 12, 3, 1.6);
    const q = new Local(k, k.matrix([0, 26, 9]));
    q.disc("rubber", 14, [0, 0, 0.1], [0, 0, 0], low ? 24 : 48); for (let r = 1; r < 9; r++) { const n = low ? r * 4 : r * 6, one = new k.T.CylinderGeometry(0.5, 0.5, 0.3, 6); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; q.add("white", one, q.matrix([Math.cos(a) * r * 1.62, Math.sin(a) * r * 1.62, 0.2], [HALF, 0, 0])); } }
    hoop(q, "white", 14.6, 0.8, 0.8, low ? 26 : 50); q.ring("+9fd8ff", 15.8, 0.16, [0, 0, 0.1], [0, 0, 0], 50);
    k.soft("rubber", [28, 0.8, 9], [0, 55, -1], [0, 0, 0], 0.4); for (let i = 0; i < 8; i++) k.box("white", [27, 0.3, 0.6], [0, 55.4, -4.6 + i * 1.05], [0.6, 0, 0]);
    display(k, 11, 3.4, [0, 48.4, 9]); lead(k, [0, 6, -9]);
    return { top: 64, lamp: [4.8, 48.4, 9.2], puff: { color: 0xd8f2ff, n: 18, speed: 0.55, at: (p, i) => ({ pos: [across(i, 7, 11) * 24, 56 + p * 34, -1 + across(i, 3, 7) * 7], dir: [0, 4, 0] }) } };
  },
  scrubber(k, low) {
    // A carbon filter that stands by itself, with a fan on top: it cleans the air in the room.
    const seg = low ? 24 : 44, R = 13;
    k.soft("black", [31, 1.6, 31], [0, 4.6, 0], [0, 0, 0], 0.7); for (const x of [-12, 12]) for (const z of [-12, 12]) k.cyl("rubber", 1.8, 1.8, 1.5, [x, 1.9, z], [0, 0, HALF], 16);
    stand(k, "black", [[5.4, 0], [5.4, R + 0.7], [6, R + 1.2], [7.4, R + 1.2], [7.8, R]], seg); stand(k, "black", [[54.8, R], [55.2, R + 1.2], [56.6, R + 1.2], [57.2, R + 0.6], [57.4, 6]], seg);
    const sheet = new k.T.CylinderGeometry(R, R, 48, low ? 24 : 48, 1, true), uv = sheet.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 46, uv.getY(i) * 27); k.add("sheet", sheet, k.matrix([0, 31, 0]));
    for (let i = 1; i < 9; i++) k.ring("grey", R + 0.1, 0.18, [0, 7.4 + i * 5.3, 0], [HALF, 0, 0], low ? 22 : 44);
    // Fan: two cones round the motor, a guard over the outlet.
    stand(k, "alu2", [[57, 6.4], [59.6, 6.4], [62, 8.4]], seg); stand(k, "black", [[62, 8.6], [62.6, 9.2], [71.4, 9.2], [72, 8.6]], seg); stand(k, "alu2", [[72, 8.4], [74.4, 6.6], [77.6, 6.6]], seg); k.box("black", [6, 4.6, 3.4], [0, 67, 9.8]).box("grey", [5.4, 4, 0.5], [0, 67, 11.6]);
    guard(new Local(k, k.matrix([0, 77.6, 0], [-HALF, 0, 0])), "wire", { r0: 1.1, r1: 6.5, z0: 0.8, z1: 0.1, n: 14, curl: 0.4, wire: 0.13, rings: [0.3, 0.6, 0.9], seg: 4, round: 26 }, low); k.disc("rubber", 6.2, [0, 74.4, 0], [-HALF, 0, 0], 26);
    k.tube("cable", [[-2, 66, 9.8], [-7, 64, 11], [-15, 50, 6], [-15.6, 20, 2], [-16, 2, 0], [-20, 0.4, -6]], 0.34, 40, 6);
    return {
      top: 86, lamp: [2, 69.6, 11.6], rotors: [{ at: [0, 75.6, 0], rot: [-HALF, 0, 0], rate: 26, draw: blades(6, 7) }],
      puff: { color: 0xd8f2ff, n: 24, speed: 0.6, at: (p, i) => { const a = spin(i); if (i % 2) { const q = 5 * (((i * 3) % 7) / 7) * (1 + p); return { pos: [Math.cos(a) * q, 79 + p * 36, Math.sin(a) * q], dir: [0, 4.6, 0] }; } const r = 28 - p * 14; return { pos: [Math.cos(a) * r, 10 + ((i * 7) % 11) * 4, Math.sin(a) * r], dir: [-Math.cos(a) * 3.4, 0, -Math.sin(a) * 3.4] }; } },
    };
  },
  ozone(k, low) {
    // Ozone generator: a small steel case with a fan, a timer and a handle.
    feet(k, 15, 12); k.soft("#c9ced2", [20, 16, 17], [0, 9.4, 0], [0, 0, 0], 0.9, 2).soft("black", [20.6, 1.4, 17.6], [0, 1.9, 0], [0, 0, 0], 0.5);
    const q = new Local(k, k.matrix([-3.2, 9.6, 8.6])); mouth(q, 5.8, low); knob(k, "black", 1.9, 1.4, [6.8, 11.6, 9.2], HALF); for (let i = 0; i < 9; i++) { const a = 0.6 + (i / 8) * 4.2 + HALF; k.box("black", [0.14, 0.7, 0.05], [6.8 + Math.cos(a) * 2.7, 11.6 + Math.sin(a) * 2.7, 8.55], [0, 0, a - HALF]); }
    k.soft("+ff8a3a", [2.2, 1.4, 0.7], [6.8, 5.4, 8.7], [0, 0, 0], 0.2); k.tube("black", [[-6, 17, 0], [-5.6, 20.6, 0], [5.6, 20.6, 0], [6, 17, 0]], 0.85, 22, 8); louvres(new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])), 14, 10, [0, 9.6, 8.6], 7, "steel", 0.5); lead(k, [6, 5, -8.6]);
    return {
      top: 27, lamp: [6.8, 7.8, 8.7], rotors: [{ at: [-3.2, 9.6, 9.5], rate: 26, draw: blades(5.8, 5) }],
      glow: { color: 0x7a6bff, max: 1.1, draw: (g, m) => g.ring(m, 5.2, 0.2, [-3.2, 9.6, 8.9], [0, 0, 0], 28) },
      puff: { color: 0xbfc8ff, n: 14, speed: 0.7, at: (p, i) => { const a = spin(i), r = 4 * (0.4 + p); return { pos: [-3.2 + Math.cos(a) * r, 9.6 + Math.sin(a) * r, 11 + p * 34], dir: [0, 0, 4.4] }; } },
    };
  },
};
