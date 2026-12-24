// Climate devices and everything else that stands on the floor or hangs in the tent,
// whether it is a Spider Farmer accessory, something on an outlet or any other Home
// Assistant entity. Here are the usual look of each kind and what makes all of them
// live; the other looks are in climate.ts, gear.ts and garden.ts. All face +z.
import type * as THREE from "three";
import { lookOf } from "../catalog";
import type { Device } from "../equipment";
import { Local, srgb, type Vec } from "../kit";
import { Bubbles, Eased, Puffs, type BuildCtx, type Part } from "../part";
import { castors, display, grip, spin, type Draw, type Shape } from "./cabinet";
import { airCons, dehumidifiers, heaters, humidifiers, purifiers } from "./climate";
import { brewers, cloners, cones, controllers, dryers, feeders, fishFilters, fishTanks, lightsMore, propagators, safety, scales, sensors, sprayers, sulfurs, tensiometers, traps, trimmers, upses, wormBins } from "./garden";
import { airPumps, chillers, dosers, meters, mixers, osmosis, pumps, uvLamps, waterFilters, waterHeaters, waterValves } from "./gear";
import { guard, hose, knob, louvres, porthole, round, seam, stand } from "./shapes";

const HALF = Math.PI / 2, OK = 0x39d98a, WARN = 0xff5a3c;

/** The usual look of each kind. */
const usual: Record<"heater" | "humidifier" | "dehumidifier" | "ac" | "purifier" | "pump" | "airpump" | "chiller" | "doser" | "light" | "other", Draw> = {
  heater(k) {
    // Ceramic heater: glowing honeycomb behind slats, two dials, a carrying handle.
    k.soft("black", [23, 29, 14], [0, 17, 0], [0, 0, 0], 2.4, 3).soft("steel", [19.6, 20, 0.8], [0, 16.4, 6.8], [0, 0, 0], 0.4);
    for (let i = 0; i < 11; i++) k.box("black", [18.4, 0.32, 1.5], [0, 8 + i * 1.68, 7.7], [0.45, 0, 0]);
    for (const x of [-6, 0, 6]) k.box("black", [0.4, 18.4, 0.6], [x, 16.4, 8.1]);
    for (const s of [-1, 1]) k.soft("black", [20.8, 1, 1.8], [0, 16.4 + s * 9.8, 7.4], [0, 0, 0], 0.4).soft("black", [1, 20.6, 1.8], [s * 10, 16.4, 7.4], [0, 0, 0], 0.4);
    display(k, 7, 2.6, [-5, 28.9, 7]);
    knob(k, "grey", 1.2, 1.1, [2.4, 28.9, 7.5], HALF);
    k.tube("black", [[-6.4, 30.6, 0], [-6.2, 34.6, 0], [-3.6, 36.4, 0], [3.6, 36.4, 0], [6.2, 34.6, 0], [6.4, 30.6, 0]], 0.95, 30, 10).soft("rubber", [8, 2.3, 2.3], [0, 36.4, 0], [0, 0, 0], 0.9);
    for (const x of [-8, 8]) k.soft("rubber", [3, 2.2, 18], [x, 1.1, 0], [0, 0, 0], 0.8);
    louvres(new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])), 15, 13, [0, 17, 7.1], 9, "steel");
    hose(k, "cable", [[6, 6, -7], [6, 3, -9], [7, 0.6, -13], [10, 0.5, -19]], 0.4, 0.8, 0.02, 7);
    return {
      top: 41, lamp: [7.4, 28.9, 7.2],
      glow: { color: 0xff6a1a, max: 1.9, draw: (q, m) => q.box(m, [18.4, 18.4, 0.5], [0, 16.4, 7.05]) },
      puff: { color: 0xffa25c, n: 16, speed: 0.7, at: (p, i) => ({ pos: [(((i * 5) % 9) / 9 - 0.45) * 17, 9 + ((i * 7) % 8) * 1.9 + p * p * 16, 9 + p * 34], dir: [0, 1.2 + p * 2, 4] }) },
    };
  },
  humidifier(k, low) {
    // Clear tank on a round base, a turning mist nozzle on top.
    const seg = low ? 26 : 44;
    stand(k, "rubber", [[0, 0], [0, 10], [0.8, 10.4], [0.8, 0]], seg);
    stand(k, "white", [[0.8, 10.6], [2.2, 11.8], [5, 12.2], [16, 11.9], [18.4, 11.2], [19.4, 10], [19.4, 0]], seg);
    k.ring("+9fd8ff", 11.55, 0.16, [0, 17.4, 0], [HALF, 0, 0], seg);
    stand(k, "clear", [[19.4, 10.6], [20.4, 11.4], [32, 11], [34.4, 10.2]], seg); k.cyl("water", 11, 10.9, 9, [0, 24.4, 0], [0, 0, 0], seg);
    for (const y of [22, 25, 28, 31]) k.box("grey", [y % 2 ? 1.1 : 1.8, 0.16, 0.1], [y % 2 ? -0.35 : 0, y, 11.25]);
    stand(k, "white", [[33.8, 0], [33.8, 10.7], [34.4, 11], [35.4, 10.8], [37, 8.6], [38, 5], [38.2, 3.2], [38.2, 0]], seg);
    stand(k, "grey", [[38.2, 3], [39, 3.1], [41.6, 2.5], [43, 1.9], [43, 1.2], [41, 1.2]], 22);
    k.tube("white", [[-8, 36, 0], [-8.6, 39, 0], [-6, 41, 0], [-3.4, 39.6, 0]], 0.7, 18, 8);
    display(k, 7.6, 2.6, [0, 12.8, 11.9]); knob(k, "grey", 1.5, 1.4, [0, 5.4, 12.6], HALF);
    return {
      top: 48, lamp: [4.6, 5.4, 11.6],
      puff: { color: 0xeaf6ff, n: 30, speed: 0.42, at: (p, i) => { const a = spin(i), q = p * 13 * (0.3 + ((i * 3) % 7) / 8); return { pos: [Math.cos(a) * q, 43 + p * 36, Math.sin(a) * q], dir: [Math.cos(a) * 1.6, 3.4 - p * 2, Math.sin(a) * 1.6] }; } },
    };
  },
  dehumidifier(k) {
    // Tall cabinet on castors: outlet on top, intake behind, the water bucket with its window in front.
    castors(k, 32, 24); k.soft("white", [32, 50, 24], [0, 29, 0], [0, 0, 0], 3, 3);
    display(k, 15, 4.6, [-2, 47, 11.95]); louvres(k, 23, 17, [0, 32.6, 12], 10, "grey", 0.55, "white");
    k.soft("white", [27, 15.4, 1.6], [0, 13, 12], [0, 0, 0], 0.7, 2).box("rubber", [27.6, 0.35, 0.4], [0, 21, 12]).soft("rubber", [9, 1.8, 0.8], [0, 18.6, 12.7], [0, 0, 0], 0.5);
    k.soft("glass", [4, 9, 0.7], [-8.5, 11, 12.8], [0, 0, 0], 0.3).box("water", [3.2, 5, 0.4], [-8.5, 9.2, 12.8]);
    for (let i = 0; i < 4; i++) k.box("grey", [i % 2 ? 0.8 : 1.4, 0.16, 0.1], [-5.6, 7.6 + i * 2.2, 12.85]);
    k.soft("rubber", [24, 0.8, 11], [0, 54, -2], [0, 0, 0], 0.3); for (let i = 0; i < 9; i++) k.box("grey", [23, 0.3, 1], [0, 54.6, -6.6 + i * 1.18], [0.7, 0, 0]);
    grip(k, 15.9, 43, 9);
    louvres(new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])), 24, 28, [0, 34, 12.1], 16, "white", 0.4, "white");
    k.cyl("pvc", 1, 1, 3, [9, 9, -13], [HALF, 0, 0], 12);
    return {
      top: 62, lamp: [10.4, 47, 12.2],
      puff: { color: 0xd5e6ef, n: 16, speed: 0.6, at: (p, i) => (i % 2 ? { pos: [(((i * 5) % 9) / 9 - 0.45) * 20, 55 + p * 26, -2 + (((i * 3) % 7) / 7 - 0.5) * 9], dir: [0, 4, 0] } : { pos: [(((i * 5) % 9) / 9 - 0.45) * 22, 25 + ((i * 7) % 9) * 2, -34 + p * 21], dir: [0, 0, 4] }) },
    };
  },
  ac(k) {
    // Portable unit: swing flap above, large intake below, hot air leaves through the hose behind.
    castors(k, 38, 32); k.soft("white", [38, 64, 32], [0, 36, 0], [0, 0, 0], 4, 3);
    k.soft("rubber", [31, 9.4, 1], [0, 59, 15.8], [0, 0, 0], 0.4); for (let i = 0; i < 5; i++) k.soft("white", [30, 0.55, 3.2], [0, 55.8 + i * 1.7, 16.6], [0.55, 0, 0], 0.2);
    for (let i = 0; i < 7; i++) k.box("grey", [0.3, 8, 1.6], [-12.6 + i * 4.2, 59, 16]);
    display(k, 12, 3.8, [0, 49.4, 15.95]); louvres(k, 28, 30, [0, 27, 16], 20, "white", 0.5, "white"); k.box("rubber", [34, 0.35, 0.4], [0, 45.6, 16]);
    grip(k, 18.9, 52, 12); k.soft("rubber", [22, 0.6, 10], [0, 68, -3], [0, 0, 0], 0.3);
    const back = new Local(k, k.matrix([0, 0, 0], [0, Math.PI, 0])); louvres(back, 24, 16, [0, 24, 16.1], 9, "grey", 0.5, "white");
    round(k, "white", [[-19.4, 6.2], [-19.2, 7.6], [-16, 8.2], [-15.4, 8.2]], 30, [0, 46, 0]);
    hose(k, "foil", [[0, 46, -18.6], [0, 46.6, -25], [2, 52, -32], [5, 63, -35], [6, 76, -36]], 6.6, 1.7, 0.55, 22);
    return {
      top: 76, lamp: [11.6, 49.4, 16.2],
      puff: { color: 0x9fd8ff, n: 18, speed: 0.75, at: (p, i) => ({ pos: [(((i * 5) % 9) / 9 - 0.45) * 28, 58 - p * p * 20, 18 + p * 46], dir: [0, -1 - p * 2, 5] }) },
    };
  },
  purifier(k, low) {
    const seg = low ? 28 : 48;
    stand(k, "rubber", [[0, 0], [0, 12.6], [1.2, 13.2], [2, 13], [2, 0]], seg);
    stand(k, "white", [[2, 13], [3, 13.6], [48, 13.2], [52, 12.4], [54, 10.8], [54.4, 9.8]], seg);
    // Slots all round for the air that goes in, a turbine grille for what comes out.
    const one = new k.T.BoxGeometry(0.5, 4.2, 0.3), n = low ? 24 : 40;
    for (let j = 0; j < 5; j++) for (let i = 0; i < n; i++) { const a = ((i + (j % 2) / 2) / n) * Math.PI * 2, y = 7.4 + j * 5; k.add("rubber", one, k.matrix([Math.sin(a) * 13.52, y, Math.cos(a) * 13.52], [0, a, 0])); }
    k.cyl("rubber", 10, 10, 0.4, [0, 53.6, 0], [0, 0, 0], seg);
    guard(new Local(k, k.matrix([0, 53.8, 0], [-HALF, 0, 0])), "white", { r0: 3, r1: 10.2, z0: 1.2, z1: 0.4, n: 36, curl: 0.8, wire: 0.2, rings: [0.35, 0.7], seg: 6, round: seg }, low);
    stand(k, "lens", [[54.4, 0], [54.4, 3.2], [55.2, 3.1], [55.5, 2.6], [55.5, 0]], 28); k.ring("+9fd8ff", 2.4, 0.1, [0, 55.52, 0], [HALF, 0, 0], 28);
    display(k, 6, 2.2, [0, 44, 13.1]); k.box("rubber", [0.1, 34, 0.35], [0, 21, -13.55]);
    return { top: 62, lamp: [0, 40.6, 13.4], puff: { color: 0xd8f2ff, n: 16, speed: 0.55, at: (p, i) => { const a = spin(i), q = 7 * (((i * 3) % 7) / 7) * (1 + p); return { pos: [Math.cos(a) * q, 56 + p * 30, Math.sin(a) * q], dir: [0, 4, 0] }; } } };
  },
  pump(k, low) {
    // Outlet to the front (towards the hoses), suction on top.
    const seg = low ? 18 : 30;
    k.soft("rubber", [11, 1.4, 15.4], [0, 0.7, 0], [0, 0, 0], 0.5); for (const x of [-4, 4]) for (const z of [-6, 6]) k.cyl("wire", 0.55, 0.55, 0.5, [x, 1.6, z], [0, 0, 0], 6);
    round(k, "black", [[-7.6, 0], [-7.6, 2.6], [-7.2, 3.3], [-5.6, 3.5], [-5.6, 3.35], [1.9, 3.35], [1.9, 3.7], [2.3, 3.7], [2.3, 0]], seg, [0, 5.4, 0]);
    // Cooling ribs along the motor, the slotted cover of its fan.
    const rib = new k.T.BoxGeometry(0.28, 0.75, 7); for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; if (Math.sin(a) > -0.82) k.add("black", rib, k.matrix([Math.cos(a) * 3.55, 5.4 + Math.sin(a) * 3.55, -1.9], [0, 0, a - HALF])); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.box("grey", [0.28, 1.5, 0.12], [Math.cos(a) * 1.7, 5.4 + Math.sin(a) * 1.7, -7.62], [0, 0, a - HALF]); }
    k.soft("black", [2.8, 1.8, 4], [0, 9.2, -2.2], [0, 0, 0], 0.4).soft("rubber", [5, 2, 5], [0, 2.1, -2], [0, 0, 0], 0.3);
    round(k, "blue", [[2.2, 0], [2.2, 4], [2.6, 4.4], [4.6, 4.4], [5.2, 3.9], [5.5, 2.6], [5.6, 0]], seg, [0, 5.4, 0]); k.soft("blue", [2.6, 4.6, 2.4], [0, 9, 3.6], [0, 0, 0], 0.6);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.5; k.cyl("wire", 0.35, 0.35, 0.5, [Math.cos(a) * 3.5, 5.4 + Math.sin(a) * 3.5, 5.3], [HALF, 0, 0], 6); }
    for (const [at, rot] of [[[0, 11.8, 3.6], [0, 0, 0]], [[0, 5.4, 7], [HALF, 0, 0]]] as [Vec, Vec][]) { const q = new Local(k, k.matrix(at, rot)); stand(q, "pvc", [[-1.6, 1.35], [-0.6, 1.35], [-0.6, 0.95], [1.9, 0.85], [1.9, 0]], 14); for (let i = 0; i < 3; i++) q.ring("pvc", 0.98, 0.14, [0, 0.1 + i * 0.6, 0], [HALF, 0, 0], 14); q.ring("wire", 1.1, 0.14, [0, 0.7, 0], [HALF, 0, 0], 16); }
    return { top: 17, lamp: [0, 10.2, -2.2], hum: true, glow: { color: 0x30c8ff, max: 1.2, draw: (q, m) => q.ring(m, 4.15, 0.22, [0, 5.4, 5.05], [0, 0, 0], 30) } };
  },
  airpump(k) {
    k.soft("blue", [14, 6.6, 9], [0, 4.6, 0], [0, 0, 0], 1.6, 3); seam(k, 14, 9, 1.6, [0, 3, 0]);
    for (let i = 0; i < 5; i++) k.soft("blue", [0.7, 0.7, 7], [-4.6 + i * 1.5, 8, 0], [0, 0, 0], 0.3);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl("rubber", 1.2, 1, 1.4, [x * 5, 0.7, z * 2.8], [0, 0, 0], 14);
    for (const x of [-3, 3]) { round(k, "pvc", [[4.2, 1.1], [4.9, 1.1], [4.9, 0.55], [7.4, 0.5], [7.4, 0]], 14, [x, 4.6, 0]); for (let i = 0; i < 3; i++) k.ring("pvc", 0.55, 0.1, [x, 4.6, 5.6 + i * 0.6], [0, 0, 0], 12); }
    knob(k, "grey", 0.9, 0.8, [0, 5, 4.8], HALF); k.tube("cable", [[-7, 3, -2], [-8.6, 1.6, -2.6], [-10, 0.5, -4], [-12, 0.4, -9]], 0.3, 14, 6);
    return { top: 14, lamp: [5, 8, 0], hum: true };
  },
  chiller(k, low) {
    // A box with louvres in front, its fan on the side, a display and two water fittings on top.
    for (const x of [-10, 10]) for (const z of [-14, 14]) k.cyl("rubber", 1.8, 1.5, 2, [x, 1, z], [0, 0, 0], 14);
    k.soft("black", [28, 34, 36], [0, 19, 0], [0, 0, 0], 2.2, 3); louvres(k, 21, 17, [0, 14.4, 18], 10, "steel", 0.55, "black"); display(k, 12, 4.4, [-5, 30, 18]);
    porthole(new Local(k, k.matrix([14, 18, 0], [0, HALF, 0])), 9.4, 5, low); grip(k, 13.95, 31, 10);
    for (const z of [-6, 6]) { stand(k, "pvc", [[36, 0], [36, 1.9], [37.2, 1.9], [37.2, 1.3], [41, 1.2], [41, 0]], 18, [6, 0, z]); k.add("blue", new k.T.CylinderGeometry(2.2, 2.2, 1.3, 8), k.matrix([6, 36.8, z])); for (let i = 0; i < 3; i++) k.ring("pvc", 1.3, 0.16, [6, 38.4 + i * 0.8, z], [HALF, 0, 0], 16); }
    k.tube("cable", [[-9, 6, -18], [-9, 3, -20], [-10, 0.6, -24], [-13, 0.5, -30]], 0.45, 14, 6);
    return { top: 48, lamp: [6, 30, 18.2], puff: { color: 0xffd9b0, n: 10, speed: 0.6, at: (p, i) => ({ pos: [15 + p * 24, 11 + ((i * 7) % 9) * 1.5, (((i * 5) % 9) / 9 - 0.45) * 15], dir: [4, 0.4, 0] }) } };
  },
  doser(k, low) {
    // Four roller pumps on a wall unit, a bottle in front of each.
    const seg = low ? 14 : 22;
    k.soft("white", [23.6, 9.4, 6.4], [0, 17, -3], [0, 0, 0], 1.4, 2).soft("rubber", [24.6, 1.4, 14], [0, 0.7, 0], [0, 0, 0], 0.5).soft("steel", [22, 12.4, 0.8], [0, 7, -5], [0, 0, 0], 0.3); seam(k, 23.6, 6.4, 1.4, [0, 14.4, -3]);
    for (const [i, m] of ["blue", "tomatoGreen", "clay", "gas"].entries()) {
      const x = -8.2 + i * 5.5;
      round(k, "black", [[0, 2.35], [1.1, 2.35], [1.4, 2.1], [1.4, 0]], seg, [x, 17, 0]); k.cyl("clear", 2, 2, 0.8, [x, 17, 1.9], [HALF, 0, 0], seg);
      for (let j = 0; j < 3; j++) { const a = (j / 3) * Math.PI * 2 + i; k.cyl("wire", 0.55, 0.55, 0.7, [x + Math.cos(a) * 1.1, 17 + Math.sin(a) * 1.1, 1.8], [HALF, 0, 0], 10); }
      stand(k, m, [[1.4, 0], [1.4, 2], [1.8, 2.25], [7.6, 2.25], [8.8, 1.8], [9.5, 1.05], [10, 1.05], [10, 0]], seg, [x, 0, 2.4]); stand(k, "white", [[9.8, 0], [9.8, 1.25], [11, 1.2], [11, 0]], seg, [x, 0, 2.4]); k.cyl("white", 2.29, 2.29, 3, [x, 4.6, 2.4], [0, 0, 0], seg, true); k.box("black", [1.8, 0.3, 0.06], [x, 5.2, 4.7]).box("black", [1.3, 0.2, 0.06], [x, 4.4, 4.7]);
      k.tube("clear", [[x, 11, 2.4], [x + 0.2, 12.6, 3.2], [x + 0.9, 14.2, 2.6], [x + 1.1, 15.6, 1.6]], 0.28, 12, 6);
    }
    display(k, 7, 1.6, [0, 20.2, 0.05]);
    return { top: 25, lamp: [8.6, 20.2, 0.2], glow: { color: 0x30c8ff, max: 1.2, draw: (q, m) => { for (let i = 0; i < 4; i++) q.ring(m, 2.2, 0.16, [-8.2 + i * 5.5, 17, 1.45], [0, 0, 0], 22); } } };
  },
  light(k) {
    // A slim extra bar (UV, IR) that hangs or lies.
    k.soft("bar", [41, 1.5, 3.4], [0, 1.2, 0], [0, 0, 0], 0.4); for (const s of [-1, 1]) k.soft("black", [2.4, 2.2, 4], [s * 20.8, 1.2, 0], [0, 0, 0], 0.5).ring("wire", 0.8, 0.14, [s * 15, 2.9, 0], [0, 0, 0], 14);
    k.tube("cable", [[22, 1.2, 0], [24, 1.2, 0.4], [26, 0.8, 2], [28, 0.4, 6]], 0.3, 12, 6);
    return { top: 8, lamp: [20.8, 2.4, 0], glow: { color: 0xffd9f0, max: 1.6, draw: (q, m) => q.box(m, [38, 0.4, 2.4], [0, 2.05, 0]).box(m, [38, 0.4, 2.2], [0, 0.35, 0]) } };
  },
  other(k) {
    k.soft("white", [14, 8.6, 9], [0, 4.9, 0], [0, 0, 0], 1.5, 3); seam(k, 14, 9, 1.5, [0, 3, 0]); display(k, 8.6, 3.2, [-1.6, 6, 4.5]);
    for (let i = 0; i < 6; i++) k.box("rubber", [6, 0.12, 0.5], [0, 9.2, -2.4 + i]);
    for (const x of [-5, 5]) k.soft("rubber", [2, 0.9, 7], [x, 0.4, 0], [0, 0, 0], 0.3);
    k.tube("cable", [[5, 3, -4.5], [5.4, 1.4, -6.6], [6, 0.5, -9], [8, 0.4, -14]], 0.35, 14, 6);
    return { top: 16, lamp: [5.2, 6, 4.6] };
  },
};

const MODELS: Readonly<Record<string, Readonly<Record<string, Draw>>>> = {
  heater: { ceramic: usual.heater, ...heaters }, humidifier: { round: usual.humidifier, ...humidifiers }, dehumidifier: { cabinet: usual.dehumidifier, ...dehumidifiers },
  ac: { portable: usual.ac, ...airCons }, purifier: { round: usual.purifier, ...purifiers }, sulfur: sulfurs,
  pump: { surface: usual.pump, ...pumps }, airpump: { box: usual.airpump, ...airPumps }, chiller: { box: usual.chiller, ...chillers }, doser: { rack: usual.doser, ...dosers },
  waterheater: waterHeaters, uv: uvLamps, osmosis, filter: waterFilters, mixer: mixers, meter: meters, valve: waterValves,
  fishtank: fishTanks, fishfilter: fishFilters, feeder: feeders, worms: wormBins, brewer: brewers, cones, tensiometer: tensiometers, sprayer: sprayers, trap: traps,
  propagator: propagators, cloner: cloners, controller: controllers, sensor: sensors, ups: upses, safety, dryer: dryers, scale: scales, trimmer: trimmers,
  light: { bar: usual.light, ...lightsMore }, other: { box: usual.other },
};
/** How to draw a kind in one of its looks. */
export const drawingOf = (kind: string, look: string | undefined): Draw => { const all = MODELS[kind] ?? MODELS.other; return all[lookOf(kind, look)] ?? Object.values(all)[0]; };

/**
 * Fish that swim round in their tank, each on a way of its own. All of them are drawn at once:
 * one body, belly, pair of eyes and tail, repeated in their sizes and colours.
 */
class Shoal {
  readonly group: THREE.Group;
  private readonly parts: THREE.InstancedMesh[];
  private readonly tail: THREE.InstancedMesh;
  private readonly m: readonly [THREE.Matrix4, THREE.Matrix4];
  private readonly turn: THREE.Euler;
  private readonly q: THREE.Quaternion;
  private readonly at: THREE.Vector3;
  private readonly size: THREE.Vector3;
  constructor(c: BuildCtx, private readonly f: NonNullable<Shape["fish"]>) {
    const { T, M } = c, k = c.kit(), skin = M.own({ color: 0xffffff, roughness: 0.42 }), belly = M.own({ color: 0xe9edf0, roughness: 0.5 }), eye = M.own({ color: 0x0c0e10, roughness: 0.3 });
    this.group = new T.Group(); this.group.userData.nopick = true;
    this.m = [new T.Matrix4(), new T.Matrix4()]; this.turn = new T.Euler(); this.q = new T.Quaternion(); this.at = new T.Vector3(); this.size = new T.Vector3();
    // One long, its head to +x.
    k.ball(skin, 0.5, [0, 0, 0], [1, 0.42, 0.24], 12, 8).ball(skin, 0.2, [0, 0.16, 0], [1.1, 0.6, 0.12], 8, 5).ball(belly, 0.3, [0.04, -0.07, 0], [1.1, 0.34, 0.36], 10, 6);
    for (const s of [-1, 1]) k.ball(eye, 0.045, [0.33, 0.05, s * 0.075], 1, 6, 5);
    const tail = c.kit().add(skin, new T.ConeGeometry(0.2, 0.3, 4), k.matrix([-0.14, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 0.16]));
    const many = (g: THREE.Group): THREE.InstancedMesh[] => g.children.map((o) => {
      const one = o as THREE.Mesh, all = new T.InstancedMesh(one.geometry, one.material, f.n);
      all.frustumCulled = false; this.group.add(all); return all;
    });
    this.parts = many(k.build()); this.tail = many(tail.build())[0];
    const colors = (f.round ? [0x5c6b70, 0x6d7a78, 0x4f5d63] : [0xff8a2a, 0xf2f0ea, 0xff6a2a, 0x3f86c9, 0xffc43a]).map((x) => srgb(T, x));
    for (const x of [this.parts[0], this.tail]) for (let i = 0; i < f.n; i++) x.setColorAt(i, colors[i % colors.length]);
    this.tick(0);
  }
  tick(t: number): void {
    const { size: [w, h, d], at, round: tub, long, n } = this.f, [m, tail] = this.m;
    for (let i = 0; i < n; i++) {
      const v = 0.32 + ((i * 5) % 4) * 0.07, a = t * v + i * 2.4, q = tub ? 0.55 + ((i * 3) % 5) * 0.1 : 1, wide = tub ? w * q : w, deep = tub ? d * q : d * (0.35 + ((i * 3) % 4) * 0.2), L = long * (0.75 + ((i * 7) % 5) * 0.11);
      const x = Math.cos(a) * wide * 0.5, z = Math.sin(tub ? a : a * 1.7 + i) * deep * 0.5, dx = -Math.sin(a) * wide, dz = tub ? Math.cos(a) * deep : Math.cos(a * 1.7 + i) * deep * 1.7;
      this.at.set(at[0] + x, at[1] + (((i * 0.618) % 1) - 0.5) * h + Math.sin(t * 0.5 + i * 1.3) * Math.min(1.6, h * 0.1), at[2] + z);
      m.compose(this.at, this.q.setFromEuler(this.turn.set(0, Math.atan2(-dz, dx), 0)), this.size.set(L, L, L));
      for (const p of this.parts) p.setMatrixAt(i, m);
      tail.compose(this.at.set(-0.42, 0, 0), this.q.setFromEuler(this.turn.set(0, Math.sin(t * 6 + i * 2) * 0.5, 0)), this.size.set(1, 1, 1));
      this.tail.setMatrixAt(i, m.multiply(tail));
    }
    for (const p of [...this.parts, this.tail]) p.instanceMatrix.needsUpdate = true;
  }
}

/** Height of a room's wall: pieces side by side make one. */
const WALL = 226;
/** The piece of wall something hangs on: from the floor to above it, with the opening of a window. */
function wallOf(c: BuildCtx, w: NonNullable<Shape["wall"]>, y: number): THREE.Group {
  const k = c.kit(), top = Math.max(w.up, WALL - y), foot = -y, half = w.w / 2;
  const slab = (x0: number, x1: number, y0: number, y1: number): void => { if (y1 - y0 > 0.2) k.box("wall", [x1 - x0, y1 - y0, 6], [(x0 + x1) / 2, (y0 + y1) / 2, -3]); };
  if (w.hole) {
    const [ow, oh] = w.hole, a = ow / 2;
    slab(-half, half, foot, -1); slab(-half, half, oh, top); slab(-half, -a, -1, oh); slab(a, half, -1, oh);
    // Frame, sash and pane; the sill in front.
    for (const s of [-1, 1]) k.soft("white", [3, oh + 2, 8], [s * (a - 1), oh / 2, -3], [0, 0, 0], 0.4); k.soft("white", [ow, 3, 8], [0, oh - 1, -3], [0, 0, 0], 0.4).soft("white", [ow + 10, 2.4, 13], [0, -1.2, -1], [0, 0, 0], 0.6);
    k.soft("white", [ow - 4, 3, 4], [0, 39.6, -3], [0, 0, 0], 0.4).soft("white", [ow - 4, 2.4, 4], [0, oh - 3.4, -3], [0, 0, 0], 0.4); k.box("glass", [ow - 5, oh - 44, 0.5], [0, 41 + (oh - 44) / 2, -3]);
  } else slab(-half, half, foot, top);
  k.box("white", [w.w, 7, 1.2], [0, foot + 3.5, 0.6]);
  // The channel that hides pipes and cable on their way down.
  if (w.pipe !== undefined && y > 12) k.soft("white", [7, y - 5, 4.6], [w.pipe, foot + 7 + (y - 7) / 2, 2.3], [0, 0, 0], 1, 2);
  return k.build();
}

export function buildDevice(c: BuildCtx): Part {
  const { T, M, item, tent } = c, k = c.kit(), s = drawingOf(item.model ?? "other", item.look)(k, c.low);
  const lamp = M.own({ color: 0x1c2126, emissive: OK, emissiveIntensity: 0, roughness: 0.4 });
  k.ball(lamp, 0.75, s.lamp, 1, 10, 6);
  let glow: THREE.MeshStandardMaterial | null = null;
  if (s.glow) { glow = M.own({ color: 0x23201e, emissive: s.glow.color, emissiveIntensity: 0, roughness: 0.6 }); s.glow.draw(k, glow); }
  const group = k.build(), body = new T.Group();
  // The body sits in its own group so a pump can hum without moving the item.
  for (const o of [...group.children]) body.add(o);
  group.add(body);
  const turning = (s.rotors ?? []).map((r) => {
    const holder = new T.Group(), rotor = new T.Group(), q = c.kit(); r.draw(q); q.build(rotor);
    holder.position.set(...(r.at as [number, number, number])); holder.rotation.set(...((r.rot ?? [0, 0, 0]) as [number, number, number])); holder.add(rotor); body.add(holder);
    return { rotor, rate: r.rate };
  });
  const flap = s.flap ? new T.Group() : null;
  if (flap && s.flap) { const q = c.kit(); s.flap.draw(q); q.build(flap); flap.position.set(...(s.flap.at as [number, number, number])); body.add(flap); }
  const puffs = s.puff ? new Puffs(T, c.low ? Math.ceil(s.puff.n / 2) : s.puff.n, s.puff.color, s.puff.at, s.puff.speed) : null;
  if (puffs) group.add(puffs.lines);
  const bubbles = s.bubbles ? new Bubbles(T, M, c.low ? Math.ceil(s.bubbles.n / 2) : s.bubbles.n, (i) => s.bubbles!.at[i % s.bubbles!.at.length]) : null;
  if (bubbles && s.bubbles) { bubbles.span(s.bubbles.lo, s.bubbles.hi); group.add(bubbles.points); }
  const shoal = s.fish ? new Shoal(c, s.fish) : null;
  if (shoal) group.add(shoal.group);
  const run = new Eased(0, 2), held = new T.Group();
  if (s.wall || s.cords) group.add(held);
  let alert = false, hung = "";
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
      for (const r of turning) r.rotor.rotation.z += f.dt * r.rate * v;
      if (flap && s.flap) flap.rotation.x = s.flap.open * Math.min(1, v * 1.6);
      puffs?.tick(f.t, f.air ? v : 0);
      bubbles?.tick(f.t, v);
      if (shoal && f.air) shoal.tick(f.t);
    },
    // Fish swim while the picture shows moving air and something of their tank runs.
    busy: () => run.moving || alert || (run.v > 0 && !!(s.hum || s.puff || s.rotors || s.bubbles || s.fish)),
    ...(s.wall || s.cords ? {
      moved: (p: { x: number; y: number; z: number }) => {
        const inside = tent.style === "room" || (Math.abs(p.x) < tent.w / 2 && Math.abs(p.z) < tent.d / 2), up = inside ? tent.h - 3 - p.y : Math.max(14, Math.min(60, tent.h + 12 - p.y)), key = s.wall ? p.y.toFixed(1) : `${up.toFixed(1)}|${inside}`;
        if (key === hung) return;
        hung = key;
        held.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); held.clear();
        if (s.wall) { held.add(wallOf(c, s.wall, p.y)); return; }
        if (up < 1.5) return;
        const q = c.kit(); held.add(q.lines("rope", s.cords!.flatMap(([x, y, z]) => [x, y, z, x * 0.9, up, z * 0.9])));
        // Outside the tent there is no roof to be seen: a hook ends the cord.
        if (!inside) { q.cyl("steel", 1.6, 1.6, 0.6, [0, up, 0], [0, 0, 0], 16).ring("wire", 0.9, 0.2, [0, up - 1.2, 0], [0, 0, 0], 14); q.build(held as THREE.Group); }
        held.traverse((o) => { if ((o as THREE.LineSegments).isLineSegments) o.userData.nopick = true; });
      },
    } satisfies Partial<Part> : {}),
    dispose: () => puffs?.dispose(),
  };
}
