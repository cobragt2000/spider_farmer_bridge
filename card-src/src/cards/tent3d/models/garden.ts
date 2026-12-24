// Fish, living soil, seedlings, controls, safety and harvest: the rest of what is found
// around plants that grow indoors. All face +z; what hangs has its zero where it is held.
import { Local, seeded, type Kit, type Vec } from "../kit";
import { across, dashes, display, dome, feet, lead, spin, type Draw } from "./cabinet";
import { gauge, hoop, knob, louvres, round, stand } from "./shapes";
import { tail } from "./gear";

const HALF = Math.PI / 2, TAU = Math.PI * 2, BRASS = "*c79a4b";
/** Pebbles over a rectangle (or a round, r = w / 2) at height y. */
function pebbles(k: Kit, m: readonly string[], w: number, d: number, y: number, size: number, n: number, isRound = false): void {
  const r = seeded(17), one = new k.T.IcosahedronGeometry(size, 0);
  for (let i = 0; i < n; i++) {
    let x = (r() - 0.5) * w, z = (r() - 0.5) * d;
    if (isRound) { const a = r() * TAU, q = Math.sqrt(r()) * w * 0.5; x = Math.cos(a) * q; z = Math.sin(a) * q; }
    k.add(m[i % m.length], one, k.matrix([x, y + r() * size * 0.6, z], [r() * 3, r() * 3, 0], [0.8 + r() * 0.5, 0.6 + r() * 0.4, 0.8 + r() * 0.5]));
  }
}
/** A tiny plant: a stem and pairs of leaves. */
function sprout(k: Kit, x: number, y: number, z: number, h: number, seed: number, pairs = 2): void {
  const r = seeded(seed + 3), leaf = new k.T.SphereGeometry(1, 8, 4); k.rod("stem", [x, y, z], [x, y + h, z], 0.13, 0.1, 5);
  for (let p = 0; p < pairs; p++) { const a = p * HALF + r() * 0.6, l = h * (0.34 - p * 0.05), q = y + h * (0.55 + (0.45 * p) / Math.max(1, pairs - 1 || 1)); for (const s of [0, Math.PI]) { const b = a + s; k.add("=4d9638", leaf, k.matrix([x + Math.cos(b) * l * 0.9, q + l * 0.22, z + Math.sin(b) * l * 0.9], [0, -b, 0.4], [l, 0.12, l * 0.5])); } }
}

/** A trimmed flower lying down, `l` long. */
function nug(k: Kit, [x, y, z]: Vec, l: number, seed: number, parts = 7): void {
  const r = seeded(seed), turn = r() * TAU, n = k.low ? 3 : parts, one = new k.T.SphereGeometry(1, 7, 5);
  for (let i = 0; i < n; i++) { const q = i / (n - 1), w = l * (0.3 - 0.17 * q) * (0.9 + r() * 0.2), a = r() * TAU, off = w * 0.42; k.add("husk", one, k.matrix([x + Math.cos(turn) * (q - 0.5) * l * 0.8 + Math.cos(a) * off, y + w * 0.8, z + Math.sin(turn) * (q - 0.5) * l * 0.8 + Math.sin(a) * off], [r() * 3, r() * 3, r() * 3], [w, w * 0.82, w])); }
}

export const fishTanks: Record<"glass" | "round", Draw> = {
  glass(k, low) {
    // Aquarium on its stand: gravel, plants, a light bar on top, fish.
    const W = 80, D = 40, H = 42, y0 = 42; k.soft("black", [W + 2, 2.4, D + 2], [0, y0 - 1.4, 0], [0, 0, 0], 0.5);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.soft("black", [3, y0 - 2, 3], [x * (W / 2 - 1), (y0 - 2) / 2, z * (D / 2 - 1)], [0, 0, 0], 0.4); for (const z of [-1, 1]) k.box("black", [W - 4, 2, 2], [0, 9, z * (D / 2 - 1)]); for (const x of [-1, 1]) k.box("black", [2, 2, D - 4], [x * (W / 2 - 1), 9, 0]); k.soft("wood", [W - 2, 1.4, D - 2], [0, 10.6, 0], [0, 0, 0], 0.3);
    // Glass with polished edges, water, black trim.
    k.box("glass", [W, H, D], [0, y0 + H / 2, 0]).box("waterClear", [W - 1.2, H - 6, D - 1.2], [0, y0 + (H - 6) / 2 + 0.6, 0]);
    for (const y of [y0 + 0.6, y0 + H]) { for (const z of [-1, 1]) k.box("black", [W + 0.8, 1.6, 0.9], [0, y, z * D / 2]); for (const x of [-1, 1]) k.box("black", [0.9, 1.6, D + 0.8], [x * W / 2, y, 0]); }
    k.box("clay", [W - 1.6, 3, D - 1.6], [0, y0 + 1.8, 0]); pebbles(k, ["clay", "*8d7d68", "#5b5148"], W - 4, D - 4, y0 + 3.2, 1, low ? 60 : 220);
    k.ball("grey", 5, [22, y0 + 5, -8], [1.5, 0.9, 1], 12, 8).ball("steel", 3.6, [30, y0 + 4.4, -4], [1.2, 0.8, 1], 10, 7);
    const r = seeded(5); for (let i = 0; i < (low ? 8 : 20); i++) { const x = -34 + r() * 26, z = -14 + r() * 20, h = 10 + r() * 20, a = r() * 0.5 - 0.25; k.tube(i % 3 ? "=4d9638" : "=8cbc4c", [[x, y0 + 3, z], [x + a * 8, y0 + 3 + h * 0.5, z + 1], [x + a * 22, y0 + 3 + h, z - 1]], 0.42, 10, 4); }
    k.soft("alu", [W - 8, 1.6, 10], [0, y0 + H + 5, 0], [0, 0, 0], 0.5, 2); for (const x of [-1, 1]) k.box("alu", [1.4, 5, 8], [x * (W / 2 - 4.6), y0 + H + 2.6, 0]); tail(k, [-W / 2 + 6, y0 + H + 0.6, -D / 2 + 4]); tail(k, [-W / 2 + 13, y0 + H + 0.6, -D / 2 + 4]);
    return {
      top: y0 + H + 16, lamp: [W / 2 - 6, y0 + H + 5, 5.4], glow: { color: 0xeaf6ff, max: 1.6, draw: (g, m) => g.box(m, [W - 12, 0.3, 7], [0, y0 + H + 4.1, 0]) },
      bubbles: { n: 26, at: [[28, 10]], lo: y0 + 4, hi: y0 + H - 6 }, fish: { n: low ? 4 : 8, size: [W - 22, H - 24, D - 18], at: [2, y0 + 19, 1], long: 8 },
    };
  },
  round(k, low) {
    // Round tub with a net against jumping fish and its standpipe.
    const R = 46, H = 56, seg = low ? 30 : 60; stand(k, "blue", [[0, 0], [0, R - 4], [1.6, R - 2.4], [H - 4, R], [H - 4, R + 1.6], [H, R + 1.6], [H + 0.6, R + 0.6], [H + 0.2, R - 0.8], [H - 5, R - 1], [2, R - 3.6], [2, 0]], seg); for (const q of [0.3, 0.6]) hoop(new Local(k, k.matrix([0, H * q, 0], [HALF, 0, 0])), "blue", R - 2.2 + q * 2, 0.7, 0.9, seg);
    k.cyl("waterClear", R - 1.4, R - 1.4, 0.5, [0, H - 8, 0], [0, 0, 0], seg).cyl("water", R - 3, R - 1.6, H - 11, [0, (H - 11) / 2 + 2.2, 0], [0, 0, 0], seg, true); stand(k, "pvc", [[2, 2.4], [H - 7, 2.4], [H - 7, 2]], 18, [-20, 0, -14]); for (let i = 0; i < 6; i++) k.box("rubber", [0.6, 3, 5.4], [-20, H - 14, -14], [0, (i / 6) * Math.PI, 0]);
    const n = low ? 9 : 17; for (let i = 1; i < n; i++) { const x = (i / n - 0.5) * 2 * R, l = Math.sqrt(R * R - x * x); for (const [a, b] of [[[x, H + 0.8, -l], [x, H + 0.8, l]], [[-l, H + 0.8, x], [l, H + 0.8, x]]] as [Vec, Vec][]) k.rod("white", a, b, 0.1, 0.1, 4); } k.ring("black", R + 0.2, 0.7, [0, H + 0.8, 0], [HALF, 0, 0], seg);
    k.cyl("pvc", 1.6, 1.6, 20, [R - 4, H + 2, -10], [0, 0, 0], 16).tube("pvc", [[R - 4, H + 11, -10], [R - 4, H + 15, -10], [R - 8, H + 16, -10], [R - 12, H + 15, -10], [R - 13, H + 8, -10]], 1.6, 22, 12); tail(k, [-R + 2, H + 0.4, -8]); tail(k, [-R + 2, H + 0.4, 0]);
    return { top: H + 22, lamp: [0, H - 2, R + 1.8], bubbles: { n: 34, at: [[12, 16], [-10, 20]], lo: 5, hi: H - 7 }, fish: { n: low ? 4 : 9, size: [R * 1.3, 4, R * 1.3], at: [0, H - 14, 0], long: 13, round: true } };
  },
};

export const fishFilters: Record<"swirl" | "bio" | "canister", Draw> = {
  swirl(k, low) {
    // Swirl filter: the water comes in at the side and turns; what is heavy sinks into the cone.
    const seg = low ? 24 : 46, R = 21; stand(k, "tank", [[12, 1.8], [13, 2.4], [34, R - 0.6], [35.4, R], [78, R], [78, R + 1.2], [79.6, R + 1.2], [79.6, R - 0.6]], seg); stand(k, "waterClear", [[13.4, 0], [13.4, 1.6], [34, R - 1.4], [35.4, R - 0.8], [70, R - 0.8], [70, 0]], seg);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.78; k.rod("steel", [Math.cos(a) * (R + 1), 40, Math.sin(a) * (R + 1)], [Math.cos(a) * (R + 4), 0, Math.sin(a) * (R + 4)], 1.1, 1.1, 10); } for (const y of [20, 39]) k.ring("steel", y < 30 ? R + 2.6 : R + 1, 0.8, [0, y, 0], [HALF, 0, 0], seg);
    k.cyl("pvc", 2.2, 2.2, 9, [0, 9, 0], [0, 0, 0], 16).rod("pvc", [0, 6, 0], [0, 6, 12], 2.2, 2.2, 16).cyl("#c8372d", 1, 1, 5, [0, 9.6, 8], [0, 0, HALF], 12); k.soft("pvc", [5, 5, 5], [0, 6, 8], [0, 0, 0], 0.8);
    k.rod("pvc", [R + 5, 48, 14], [-4, 48, 14], 2.2, 2.2, 16).cyl("pvc", 3.6, 3.6, 26, [0, 60, 0], [0, 0, 0], 20, true).rod("pvc", [0, 70, 0], [0, 70, -R - 6], 2.4, 2.4, 16); tail(k, [R + 4.6, 48, 14], [0, 0, -HALF], 1.6); tail(k, [0, 70, -R - 5], [-HALF, 0, 0], 1.6);
    return { top: 88, lamp: [0, 74, R + 0.6], glow: { color: 0x30c8ff, max: 1, draw: (g, m) => g.ring(m, R + 0.3, 0.22, [0, 76, 0], [HALF, 0, 0], seg) } };
  },
  bio(k, low) {
    // Biofilter: small plastic wheels that tumble in the bubbles; the bacteria live on them.
    const seg = low ? 24 : 46, R = 20, H = 58; stand(k, "tank", [[0, 0], [0, R - 1.4], [1.4, R], [H, R], [H, R + 1.2], [H + 1.6, R + 1.2], [H + 1.6, R - 0.4]], seg); stand(k, "waterClear", [[1.6, 0], [1.6, R - 1], [H - 6, R - 1], [H - 6, 0]], seg); stand(k, "black", [[0, R + 0.6], [2.4, R + 0.8], [2.4, R]], seg);
    const r = seeded(9), one = new k.T.TorusGeometry(1.15, 0.38, low ? 3 : 4, low ? 6 : 8); for (let i = 0; i < (low ? 60 : 170); i++) { const a = r() * TAU, q = Math.sqrt(r()) * (R - 2.6), y = 5 + r() ** 0.8 * (H - 14); k.add(i % 4 ? "white" : "black", one, k.matrix([Math.cos(a) * q, y, Math.sin(a) * q], [r() * 3, r() * 3, 0])); }
    k.tube("rubber", [[R - 2, H + 2, 0], [R - 3, H - 4, 0], [R - 3.4, 8, 0], [R - 8, 3, 0], [0, 2.4, 0]], 0.5, 30, 6).cyl("blue", 5, 5, 2, [0, 3, 0], [0, 0, 0], 20); tail(k, [-R + 5, H + 1.6, -6], [0, 0, 0], 1.5); tail(k, [-R + 5, H + 1.6, 3], [0, 0, 0], 1.5); k.soft("black", [16, 1.4, 10], [-R + 6, H + 1, -2], [0, 0, 0], 0.4);
    return { top: H + 14, lamp: [0, H + 0.8, R + 1.3], bubbles: { n: low ? 26 : 70, at: [[-8, -5], [7, 5], [0, 9], [2, -9], [-9, 6], [10, -4], [0, 0]], lo: 4, hi: H - 6 } };
  },
  canister(k) {
    // Canister filter as used for aquariums.
    feet(k, 16, 16); k.soft("black", [23, 26, 23], [0, 14.4, 0], [0, 0, 0], 3.4, 4).soft("steel", [23.8, 1.6, 23.8], [0, 27.4, 0], [0, 0, 0], 0.7, 2).soft("black", [23, 11, 23], [0, 33.4, 0], [0, 0, 0], 3.6, 4); for (const s of [-1, 1]) k.soft("grey", [1.4, 9, 6], [s * 12, 27, 0], [0, 0, 0], 0.5).soft("grey", [6, 9, 1.4], [0, 27, s * 12], [0, 0, 0], 0.5);
    k.soft("smoke", [11, 13, 0.6], [0, 14, 11.6], [0, 0, 0], 0.3); for (const x of [-4.6, 4.6]) { k.soft("grey", [4.4, 3, 6], [x, 39.6, -3], [0, 0, 0], 0.8); tail(k, [x, 40.4, -3], [0, 0, 0], 1.1); k.box("#c8372d", [1.4, 0.8, 4.4], [x, 41.4, 1.4]); } knob(k, "grey", 1.6, 1.2, [0, 39.4, 5]); lead(k, [8, 34, -11.6]);
    return { top: 54, lamp: [7, 34, 11.8], hum: true, glow: { color: 0x30c8ff, max: 1.1, draw: (g, m) => g.box(m, [9, 0.4, 0.2], [0, 33, 11.6]) } };
  },
};

export const feeders: Record<"drum", Draw> = {
  drum(k, low) {
    // Automatic fish feeder clamped to the rim: a drum that turns over the water.
    const seg = low ? 20 : 34; k.soft("white", [9, 9, 9], [0, 7, -1], [0, 0, 0], 1.8, 3); display(k, 5.6, 2.8, [0, 8.6, 3.55]); for (let i = 0; i < 3; i++) k.cyl("grey", 0.6, 0.6, 0.4, [-2 + i * 2, 5, 3.6], [HALF, 0, 0], 12); k.soft("black", [4, 3, 8], [0, 1.6, -1], [0, 0, 0], 0.5).soft("black", [4, 7, 0.8], [0, -2, 1.2], [0, 0, 0], 0.3).cyl("wire", 0.6, 0.6, 4, [0, -3, 3], [HALF, 0, 0], 10).cyl("black", 1.4, 1.4, 0.9, [0, -3, 5], [HALF, 0, 0], 14);
    return { top: 20, lamp: [2.6, 11, 3.4], rotors: [{ at: [0, 7, -10.4], rate: 1.4, draw: (q) => { round(q, "smoke", [[-5, 0], [-5, 3.8], [-4.4, 4.4], [4.4, 4.4], [5, 3.8], [5, 0]], seg); round(q, "clay", [[-4, 0], [-4, 3.4], [2, 3.4], [2, 0]], 18); q.soft("grey", [4, 1.4, 4], [0, 4.2, -1.4], [0, 0, 0], 0.4); round(q, "grey", [[4.6, 0], [4.6, 2], [6.2, 2], [6.2, 0]], 16); } }] };
  },
};

export const wormBins: Record<"trays" | "bag", Draw> = {
  trays(k, low) {
    // Worm bin: trays on top of each other, the lid, a tap for the liquid.
    const seg = low ? 24 : 46, R = 20; for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.78; k.soft("black", [3.4, 17, 3.4], [Math.cos(a) * 15.6, 8.6, Math.sin(a) * 15.6], [0, -a, 0], 0.8); }
    stand(k, "black", [[15, 0], [15, R - 3], [16, R - 1.6], [26, R], [26, R + 0.9], [27.4, R + 0.9]], seg); for (let j = 0; j < 3; j++) { const y = 26.4 + j * 13; stand(k, j % 2 ? "#4a5a3f" : "#56684a", [[y, R - 2], [y + 0.6, R - 0.8], [y + 11, R + 0.2], [y + 11, R + 1.1], [y + 13, R + 1.1], [y + 13, R - 0.4]], seg); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; k.cyl("rubber", 0.55, 0.55, 0.3, [Math.cos(a) * (R - 0.1), y + 7, Math.sin(a) * (R - 0.1)], [0, -a, HALF], 8); } }
    stand(k, "black", [[65, R + 1.4], [66, R + 1.6], [67.4, R + 1], [69.6, R * 0.6], [70, 0]], seg); k.soft("black", [9, 1.4, 2.4], [0, 71, 0], [0, 0, 0], 0.6); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; k.cyl("rubber", 0.7, 0.7, 0.3, [Math.cos(a) * 12, 69.3, Math.sin(a) * 12], [0.1, 0, 0], 8); }
    k.rod("black", [0, 18.4, R - 2], [0, 18.4, R + 3], 1.1, 1.1, 12).cyl("black", 1, 1, 3, [0, 17.4, R + 3], [0, 0, 0], 12).soft("#c8372d", [4, 0.7, 1.2], [0, 20.4, R + 2.6], [0, 0, 0], 0.3);
    return { top: 80, lamp: [0, 62, R + 1.3] };
  },
  bag(k, low) {
    // Cloth bag on a frame that is emptied from below.
    const seg = low ? 26 : 48; for (const x of [-1, 1]) for (const z of [-1, 1]) k.rod("wood", [x * 24, 0, z * 24], [x * 22, 76, z * 22], 1.4, 1.4, 10); for (const y of [14, 75]) for (const s of [-1, 1]) { const q = y > 40 ? 22 : 23.6; k.rod("wood", [-q, y, s * q], [q, y, s * q], 1.2, 1.2, 10).rod("wood", [s * q, y, -q], [s * q, y, q], 1.2, 1.2, 10); }
    stand(k, "felt-black", [[18, 5], [20, 6.4], [40, 15.4], [60, 20], [74, 20.8]], seg); stand(k, "hem-black", [[72, 21.1], [75.6, 21.1]], seg); k.cyl("soil", 20, 20, 1, [0, 70, 0], [0, 0, 0], seg); stand(k, "felt-beige", [[75.6, 21.4], [77, 21], [79.4, 14], [80, 0]], seg); k.ring("cable", 6, 0.5, [0, 19.6, 0], [HALF, 0, 0], 24); for (const a of [0.78, 2.36, 3.93, 5.5]) k.box("black", [0.5, 5, 2.4], [Math.cos(a) * 21.6, 73, Math.sin(a) * 21.6], [0, -a, 0]);
    return { top: 90, lamp: [0, 73.4, 21.4] };
  },
};

export const brewers: Record<"bucket" | "cone", Draw> = {
  bucket(k, low) {
    // Compost tea: a bucket, a bag of compost in it, and air that bubbles through for a day.
    const seg = low ? 26 : 46, R = 15; stand(k, "tank", [[0, 0], [0, R * 0.86], [0.8, R * 0.88], [36, R], [36, R + 0.9], [37.4, R + 0.9], [37.4, R - 0.3]], seg); stand(k, "#4a3018", [[1, 0], [1, R * 0.85], [29, R * 0.965], [29, 0]], seg);
    // Foam on top, the bag on its stick.
    const r = seeded(3); for (let i = 0; i < (low ? 34 : 120); i++) { const a = r() * TAU, q = Math.sqrt(r()) * (R - 1.6); k.ball("#cdb48c", 0.7 + r() * 1.1, [Math.cos(a) * q, 29 + r() * 0.8, Math.sin(a) * q], 1, 7, 5); }
    k.rod("wood", [-R - 3, 38.2, 2], [R + 3, 38.2, 2], 0.8, 0.8, 10); k.rod("~cdbb92", [0, 38, 2], [0, 31, 2], 0.2, 0.2, 5); stand(k, "felt-beige", [[20, 0], [20.4, 3.6], [24, 5], [29, 4], [31.4, 1.2], [32.4, 2]], 22, [0, 0, 2]);
    k.tube("clear", [[R + 11, 5, -4], [R + 8, 14, -5], [R + 3, 34, -5], [R + 0.6, 40, -4], [R - 2.6, 38, -3], [R - 3, 20, -2], [R - 7, 3, 0]], 0.42, 44, 6); k.soft("blue", [11, 5.4, 7.6], [R + 11, 3.8, -5], [0, 0.3, 0], 1.4, 3); for (const x of [-3, 3]) k.cyl("rubber", 0.9, 0.8, 1, [R + 11 + x, 0.6, -5], [0, 0, 0], 10);
    return { top: 48, lamp: [R + 11, 6.8, -3], bubbles: { n: low ? 24 : 60, at: [[-5, 3], [5, 4], [0, -6], [7, -2], [-7, -3]], lo: 26, hi: 33 } };
  },
  cone(k, low) {
    // Brewer with a cone foot on a frame, for bigger amounts.
    const seg = low ? 26 : 48, R = 25; stand(k, "tank", [[15, 1.8], [16, 2.6], [36, R - 0.6], [37, R], [84, R], [84, R + 1.2], [85.6, R + 1.2], [85.6, R - 0.8]], seg); stand(k, "#4a3018", [[16.4, 0], [16.4, 2], [36, R - 1.4], [37, R - 0.9], [76, R - 0.9], [76, 0]], seg);
    const r = seeded(4); for (let i = 0; i < (low ? 44 : 150); i++) { const a = r() * TAU, q = Math.sqrt(r()) * (R - 2.4); k.ball("#cdb48c", 0.9 + r() * 1.4, [Math.cos(a) * q, 76 + r(), Math.sin(a) * q], 1, 7, 5); }
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + HALF; k.rod("steel", [Math.cos(a) * (R + 1), 46, Math.sin(a) * (R + 1)], [Math.cos(a) * (R + 5), 0, Math.sin(a) * (R + 5)], 1.2, 1.2, 10).cyl("rubber", 1.8, 1.8, 1, [Math.cos(a) * (R + 5), 0.5, Math.sin(a) * (R + 5)], [0, 0, 0], 12); } for (const [y, q] of [[18, R + 3.4], [45, R + 1]] as const) k.ring("steel", q, 0.8, [0, y, 0], [HALF, 0, 0], seg);
    k.cyl("pvc", 2, 2, 8, [0, 12, 0], [0, 0, 0], 16).soft("pvc", [5, 5, 5], [0, 8.4, 0], [0, 0, 0], 0.8).cyl("#c8372d", 0.9, 0.9, 6, [0, 11.4, 3], [0, 0, HALF], 10).rod("pvc", [0, 7, 2], [0, 4.4, 8], 1.8, 1.8, 14); k.tube("clear", [[R + 12, 6, -6], [R + 9, 30, -6], [R + 3, 82, -4], [R, 88, -3], [R - 4, 84, -2], [R - 5, 50, -1], [4, 22, 0]], 0.6, 46, 6); k.soft("blue", [14, 8, 10], [R + 13, 4.6, -6], [0, 0.3, 0], 1.8, 3);
    return { top: 96, lamp: [R + 13, 9, -3], bubbles: { n: low ? 26 : 70, at: [[-10, 6], [9, 7], [0, -12], [13, -3], [-13, -5], [0, 0]], lo: 72, hi: 80 } };
  },
};

export const cones: Record<"clay", Draw> = {
  clay(k, low) {
    // Clay cone that lets water out when the soil gets dry, with its thin tube. Zero: the soil.
    const seg = low ? 14 : 24; stand(k, "clay", [[-13, 0], [-12.6, 0.7], [-8, 1.3], [-1, 1.9], [1.4, 2]], seg); stand(k, "#3f7d3a", [[1, 2.1], [3, 2.3], [4.4, 2.2], [5, 1.6], [5, 0]], seg); knob(k, "#3f7d3a", 1.4, 1, [0, 5.4, 0]); k.rod("#3f7d3a", [0, 3.4, 1.6], [0, 3.4, 4], 0.6, 0.5, 10);
    k.tube("black", [[0, 3.4, 4], [0.6, 3.8, 6], [3.4, 3, 8], [8, 1, 9], [13, -0.4, 9]], 0.24, 22, 6).tube("black", [[-1.4, 5, 0], [-4, 8, 0], [-9, 7, -2], [-14, 1, -4]], 0.24, 22, 6); k.ball("water", 0.4, [13.4, -0.8, 9], 1, 8, 6);
    return { top: 12, lamp: [0, 6.1, 1] };
  },
};
export const tensiometers: Record<"dial", Draw> = {
  dial(k, low) {
    // Tensiometer: a clear tube with a clay tip in the soil and a dial that shows how hard the roots must pull.
    const seg = low ? 14 : 24; stand(k, "clay", [[-20, 0], [-19.6, 0.8], [-18, 1.1], [-14, 1.1]], seg); stand(k, "clear2", [[-14, 1], [9, 1], [9, 0]], seg); stand(k, "water", [[-13, 0], [-13, 0.7], [7, 0.7], [7, 0]], 14); stand(k, "blue", [[8.4, 1.4], [9, 1.9], [12, 1.9], [13, 1.4], [13, 0]], seg); k.rod("black", [0, 6, 0], [0, 6, 2.6], 0.8, 0.8, 12); gauge(k, 3.1, [0, 6, 4], 2.1);
    return { top: 20, lamp: [0, 13.2, 0.6] };
  },
};
export const sprayers: Record<"bottle" | "backpack", Draw> = {
  bottle(k, low) {
    // Pressure sprayer with its lance.
    const seg = low ? 22 : 40; stand(k, "tank", [[0.6, 0], [0.6, 8], [1.6, 9], [22, 9], [26, 7.8], [28.6, 5], [29.4, 3.6]], seg); stand(k, "waterClear", [[1.4, 0], [1.4, 8.4], [15, 8.4], [15, 0]], seg); stand(k, "black", [[0, 8.6], [0, 9.4], [2, 9.6], [2.6, 9]], seg); stand(k, "#e07b27", [[29, 3.6], [29, 4.4], [32.4, 4.4], [33.4, 3.4], [33.4, 0]], seg);
    k.rod("wire", [0, 33, 0], [0, 38, 0], 0.7, 0.7, 10).soft("#e07b27", [15, 2.6, 2.8], [0, 39, 0], [0, 0, 0], 1.2, 2).tube("black", [[-8.6, 22, 0], [-14, 34, 0], [-6, 37, -4], [6, 37, -4], [14, 34, 0], [8.6, 22, 0]], 0.36, 34, 6); for (let i = 0; i < 5; i++) k.box("black", [1.6, 0.18, 0.1], [0, 5 + i * 3.4, 9.02]);
    k.tube("black", [[3.4, 30, 2], [9, 29, 5], [13, 18, 8], [13, 6, 9], [16, 1.6, 8], [20, 2.6, 5]], 0.5, 40, 7).rod("#e07b27", [20, 2.6, 5], [28, 4.4, 1], 1.1, 0.9, 12).rod("wire", [28, 4.4, 1], [50, 9, -10], 0.45, 0.45, 8).rod(BRASS, [50, 9, -10], [52, 10, -10.8], 0.7, 0.5, 8);
    return { top: 48, lamp: [0, 33.6, 3.2], puff: { color: 0xd8f2ff, n: 16, speed: 0.8, at: (p, i) => { const a = spin(i), q = p * 9; return { pos: [52 + p * 24 + Math.cos(a) * q * 0.3, 10 + p * 7 - p * p * 12 + Math.sin(a) * q, -10.8 - p * 12 + Math.cos(a) * q], dir: [2.6, 0.6 - p * 2, -1.3] }; } } };
  },
  backpack(k) {
    // Knapsack sprayer.
    k.soft("tank", [34, 38, 18], [0, 22, 0], [0, 0, 0], 4, 4).soft("waterClear", [31, 20, 15], [0, 14, 0], [0, 0, 0], 3.4, 3).soft("#e07b27", [36, 3, 20], [0, 1.6, 0], [0, 0, 0], 1.2, 2); stand(k, "#e07b27", [[41, 6.4], [41, 7.4], [44.6, 7.4], [45.6, 6.4], [45.6, 0]], 32); for (let i = 0; i < 6; i++) k.box("black", [i % 2 ? 1.4 : 2.4, 0.2, 0.1], [12, 8 + i * 4.6, 9]);
    for (const s of [-1, 1]) k.tube("black", [[s * 8, 40, -8], [s * 9, 39, -14], [s * 10, 26, -18], [s * 11, 12, -14], [s * 12, 5, -9]], 1.2, 30, 6); k.rod("wire", [18, 8, 0], [21, 8, 0], 0.8, 0.8, 10).rod("wire", [21, 8, 0], [22, 9, 22], 0.8, 0.8, 10).cyl("rubber", 1.3, 1.3, 9, [22.4, 9.4, 26], [HALF, 0, 0], 14);
    k.tube("black", [[-16, 5, 4], [-22, 4, 8], [-25, 14, 12], [-24, 30, 13], [-23, 40, 11]], 0.55, 34, 7).rod("#e07b27", [-23, 40, 11], [-21, 47, 8], 1.2, 1, 12).rod("wire", [-21, 47, 8], [-8, 76, -6], 0.5, 0.5, 8).rod(BRASS, [-8, 76, -6], [-6.6, 78, -7], 0.8, 0.6, 8);
    return { top: 56, lamp: [0, 45.8, 5], puff: { color: 0xd8f2ff, n: 16, speed: 0.8, at: (p, i) => { const a = spin(i), q = p * 9; return { pos: [-6.6 + p * 14 + Math.cos(a) * q * 0.5, 78 + p * 16 - p * p * 16, -7 - p * 14 + Math.sin(a) * q], dir: [1.4, 1.4 - p * 3, -1.4] }; } } };
  },
};
export const traps: Record<"sticky", Draw> = {
  sticky(k) {
    // Yellow card that flies and thrips stick to. Zero: its upper edge.
    k.box("=ffd21f", [11, 23, 0.14], [0, -12, 0]).box("=f4c400", [11.02, 0.5, 0.16], [0, -0.9, 0]); const r = seeded(6); for (let i = 0; i < 26; i++) k.ball("black", 0.16 + r() * 0.14, [(r() - 0.5) * 10, -2 - r() * 20, i % 2 ? 0.12 : -0.12], [1, 1.5, 0.6], 6, 4); for (let i = 1; i < 4; i++) k.box("=e2b400", [0.1, 21, 0.16], [-5.5 + i * 2.75, -12, 0]).box("=e2b400", [10.6, 0.1, 0.16], [0, -0.9 - i * 5.6, 0]); k.ring("wire", 0.5, 0.1, [0, 0.2, 0], [0, 0, 0], 12);
    return { top: 5, lamp: [0, 0.8, 0], cords: [[0, 0.6, 0]] };
  },
};
export const sulfurs: Record<"lamp", Draw> = {
  lamp(k, low) {
    // Sulphur vaporiser: a small hanging oven with its cup on top. Zero: the upper hook.
    const seg = low ? 20 : 36; stand(k, "white", [[-27, 0], [-27, 5], [-26, 5.8], [-16, 5.8], [-15, 5.2]], seg); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; k.box("rubber", [0.5, 6.4, 0.3], [Math.cos(a) * 5.75, -21, Math.sin(a) * 5.75], [0, HALF - a, 0]); } stand(k, "alu", [[-16, 4.2], [-15.4, 5.4], [-12, 6.2], [-11.4, 6.2], [-14.6, 4.6], [-14.6, 0]], seg); stand(k, "#f0d23a", [[-14.4, 0], [-14.4, 4.4], [-13.2, 5], [-13, 0]], seg);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; k.rod("wire", [Math.cos(a) * 5.9, -17, Math.sin(a) * 5.9], [Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6], 0.18, 0.18, 6); } k.ring("wire", 1, 0.2, [0, 0.6, 0], [0, 0, 0], 16); k.tube("cable", [[5.6, -25, 0], [9, -23, 0], [10, -10, 0], [6, 3, 0], [2, 8, 0]], 0.3, 26, 6);
    return { top: 8, lamp: [0, -25, 5.6], cords: [[0, 1.4, 0]], glow: { color: 0xff7a2a, max: 1.4, draw: (g, m) => g.cyl(m, 5.5, 5.5, 6, [0, -21, 0], [0, 0, 0], seg, true) }, puff: { color: 0xf3e6a8, n: 20, speed: 0.3, at: (p, i) => { const a = spin(i), q = 3 + p * 12 * (0.3 + ((i * 3) % 7) / 9); return { pos: [Math.cos(a) * q, -12 + p * 30, Math.sin(a) * q], dir: [Math.cos(a) * 1.2, 2.2, Math.sin(a) * 1.2] }; } } };
  },
};

export const propagators: Record<"dome", Draw> = {
  dome(k, low) {
    // Seed tray under a clear dome with its vents.
    k.soft("black", [58, 5.4, 30], [0, 2.9, 0], [0, 0, 0], 1.4, 2); k.box("soil", [54, 0.6, 26], [0, 5.5, 0]); const nx = low ? 6 : 9, nz = low ? 3 : 4, r = seeded(8); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = ((i + 0.5) / nx - 0.5) * 52, z = ((j + 0.5) / nz - 0.5) * 24; k.cyl("clay", 1.7, 1.9, 2.4, [x, 6.2, z], [0, 0, 0], 10); sprout(k, x, 7.2, z, 3.6 + r() * 3, i * 7 + j, 2); }
    k.soft("glass", [57, 17, 29], [0, 14.6, 0], [0, 0, 0], 4, 4); k.soft("glass", [59, 0.8, 31], [0, 6.4, 0], [0, 0, 0], 0.3); for (const x of [-14, 14]) { k.cyl("clear2", 3.2, 3.2, 0.8, [x, 23.3, 0], [0, 0, 0], 24); for (let i = 0; i < 4; i++) k.box("rubber", [0.6, 0.1, 2.4], [x + Math.cos(i * HALF) * 1.8, 23.8, Math.sin(i * HALF) * 1.8], [0, -i * HALF, 0]); }
    return { top: 32, lamp: [27, 5.4, 15.2], glow: { color: 0xffd9f0, max: 1.1, draw: (g, m) => g.box(m, [50, 0.2, 0.5], [0, 22.6, -9]).box(m, [50, 0.2, 0.5], [0, 22.6, 9]) } };
  },
};
export const cloners: Record<"box", Draw> = {
  box(k, low) {
    // Cloner: cuttings in soft collars, their stems in the mist inside the box.
    k.soft("black", [50, 22, 36], [0, 11.6, 0], [0, 0, 0], 2.4, 3).soft("white", [52, 2.6, 38], [0, 23.6, 0], [0, 0, 0], 1.1, 2); const nx = low ? 4 : 6, nz = low ? 3 : 4; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = ((i + 0.5) / nx - 0.5) * 45, z = ((j + 0.5) / nz - 0.5) * 31; k.cyl("blue", 2.3, 2.3, 0.9, [x, 25.2, z], [0, 0, 0], 16); sprout(k, x, 25, z, 7 + ((i * 5 + j * 3) % 4), i * 11 + j * 3, 3); }
    k.soft("smoke", [2, 14, 5], [25.4, 11, 8], [0, 0, 0], 0.4); k.soft("grey", [7, 6, 4], [-14, 9, 19], [0, 0, 0], 0.8, 2); knob(k, "black", 1.3, 1, [-14, 9.4, 21.4], HALF); lead(k, [16, 6, -18]);
    return { top: 48, lamp: [-10.8, 11, 21], hum: true, puff: { color: 0xeaf6ff, n: 14, speed: 0.4, at: (p, i) => ({ pos: [across(i, 7, 11) * 42, 25.4 + p * 5, across(i, 3, 7) * 28], dir: [0, 1, 0] }) } };
  },
};

/** What hangs on a pole or wall: a small plate behind it. */
const plate = (k: Kit, w: number, h: number): void => { k.soft("grey", [w, h, 0.8], [0, 0, 0.4], [0, 0, 0], 0.3); };
export const controllers: Record<"digital" | "timer" | "cabinet", Draw> = {
  digital(k) {
    // Thermostat or humidistat with two displays and two sockets.
    plate(k, 9, 10); k.soft("white", [12, 21, 4.6], [0, 0, 3], [0, 0, 0], 1.4, 3); k.soft("lens", [9, 8.4, 0.5], [0, 4.8, 5.3], [0, 0, 0], 0.3); for (const [y, m] of [[6.8, "+ff5a3c"], [3, "+7ee0a0"]] as const) dashes(k, m, 3, 1.7, [0, y, 5.6]);
    for (let i = 0; i < 3; i++) k.soft("grey", [2.2, 1.3, 0.5], [-3 + i * 3, -1.6, 5.4], [0, 0, 0], 0.4); for (const x of [-2.9, 2.9]) { k.cyl("rubber", 2.5, 2.5, 0.4, [x, -6.4, 5.3], [HALF, 0, 0], 22); for (const s of [-1, 1]) k.cyl("black", 0.35, 0.35, 0.3, [x + s * 0.95, -6.4, 5.5], [HALF, 0, 0], 8); }
    k.tube("black", [[-4, -10.4, 3], [-4.6, -16, 4], [-7, -26, 6], [-7, -34, 7]], 0.22, 24, 6).cyl("wire", 0.45, 0.45, 5, [-7, -36, 7], [0, 0, 0], 10).tube("cable", [[3, -10.4, 3], [3.4, -18, 2.4], [4, -30, 1.4], [4, -44, 1]], 0.34, 22, 6);
    return { top: 16, lamp: [4.4, 9.6, 5.3] };
  },
  timer(k, low) {
    // Plug-in timer with its dial of pins.
    plate(k, 7, 8); k.soft("white", [9.6, 14, 6], [0, 0, 3.6], [0, 0, 0], 1.6, 3); round(k, "grey", [[6.4, 0], [6.4, 4.2], [7.4, 4.2], [7.6, 3.8], [7.6, 0]], 34, [0, 2, 0]); const n = low ? 24 : 48; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; k.box(i % 3 ? "blue" : "white", [0.32, 0.8, 0.9], [Math.cos(a) * 3.9, 2 + Math.sin(a) * 3.9, 7.4], [0, 0, a - HALF]); } round(k, "white", [[7.4, 0], [7.4, 2.8], [8, 2.6], [8, 0]], 28, [0, 2, 0]); k.box("#c8372d", [0.4, 1.6, 0.2], [0, 4.2, 8.1]); k.soft("grey", [1, 2.4, 0.8], [4.4, -4.6, 6.4], [0, 0, 0], 0.3);
    k.cyl("rubber", 2.2, 2.2, 0.5, [0, -8.4, 3.6], [0, 0, 0], 20).soft("black", [4.4, 5, 4.4], [0, -9.4, 3.6], [0, 0, 0], 1, 2).tube("cable", [[0, -11.6, 3.6], [0.6, -17, 3.4], [2, -28, 2], [2, -40, 1]], 0.34, 22, 6);
    return { top: 13, lamp: [-3.6, -4.6, 6.6], glow: { color: 0x39d98a, max: 1.4, draw: (g, m) => g.box(m, [1, 0.5, 0.1], [0, -4.6, 6.66]) } };
  },
  cabinet(k) {
    // Control cabinet: breakers and contactors behind a clear door.
    k.soft("#d7dbde", [36, 46, 14], [0, 0, 7.4], [0, 0, 0], 1.2, 2); k.box("steel", [31, 41, 0.6], [0, 0, 14.2]); for (const y of [11, -2, -14]) k.box("alu", [28, 1.6, 0.8], [0, y, 14.8]);
    for (let i = 0; i < 8; i++) k.soft("white", [3, 8, 2.6], [-11.4 + i * 3.25, 11, 15.6], [0, 0, 0], 0.3).box(i % 3 ? "black" : "blue", [1.2, 2.4, 1.2], [-11.4 + i * 3.25, 11.6, 17.2]); for (let i = 0; i < 4; i++) k.soft("black", [5.6, 8.6, 3.4], [-10 + i * 6.7, -2, 16], [0, 0, 0], 0.4).box("+ff8a3a", [1.4, 0.5, 0.1], [-10 + i * 6.7, 0.4, 17.75]); for (let i = 0; i < 12; i++) k.box(i % 4 ? "grey" : "gas", [1.6, 4.4, 2.2], [-11 + i * 2, -14, 15.6]);
    k.soft("glass", [33, 43, 0.6], [0, 0, 18.8], [0, 0, 0], 0.3); for (const s of [-1, 1]) k.soft("#d7dbde", [1.8, 45, 6], [s * 17, 0, 16.4], [0, 0, 0], 0.5).soft("#d7dbde", [35, 1.8, 6], [0, s * 22, 16.4], [0, 0, 0], 0.5); k.cyl("black", 1.5, 1.5, 0.8, [14.6, 0, 19.4], [HALF, 0, 0], 16); for (let i = 0; i < 4; i++) { const x = -9 + i * 6; k.cyl("black", 1.2, 1.2, 1.6, [x, -23.8, 8], [0, 0, 0], 14).tube("cable", [[x, -24, 8], [x, -34, 7], [x * 0.7, -50, 3], [x * 0.7, -66, 2]], 0.5, 20, 6); }
    return { top: 30, lamp: [14.6, 18, 19], wall: { w: 58, up: 40 } };
  },
};
export const sensors: Record<"display" | "co2" | "probe", Draw> = {
  display(k) {
    // Thermometer and hygrometer with a big display on a small foot.
    k.soft("white", [13, 11, 2.4], [0, 6.4, 0], [-0.14, 0, 0], 1.4, 3); const q = new Local(k, k.matrix([0, 6.4, 1.3], [-0.14, 0, 0])); q.soft("#c9d3c4", [10.6, 7.6, 0.3], [0, 0.6, 0], [0, 0, 0], 0.14); dashes(q, "black", 2, 2.1, [-1.8, 2.4, 0.18]); dashes(q, "black", 2, 1.7, [-1.8, -1, 0.18]); q.ring("black", 0.34, 0.09, [2, 3.3, 0.18], [0, 0, 0], 12).box("black", [1.1, 0.16, 0.06], [3, 2.4, 0.18]); for (const s of [-1, 1]) q.ring("black", 0.24, 0.08, [2.9 + s * 0.42, -1 + s * 0.42, 0.18], [0, 0, 0], 10); q.box("black", [1.5, 0.14, 0.06], [2.9, -1, 0.18], [0, 0, 0.9]);
    k.soft("white", [8, 0.8, 5], [0, 0.5, -1.4], [0, 0, 0], 0.3);
    return { top: 18, lamp: [5, 11, 0.6] };
  },
  co2(k) {
    // Air quality monitor with its row of lights from green to red.
    k.soft("white", [11, 12, 6.4], [0, 6.4, 0], [0, 0, 0], 2, 4); k.soft("lens", [8.4, 6.4, 0.4], [0, 7.8, 3.1], [0, 0, 0], 0.3); dashes(k, "+9fd8ff", 4, 1.2, [0, 8.2, 3.34]); ["+39d98a", "+ffc93a", "+ff8a3a", "+ff4a3a"].forEach((m, i) => k.cyl(m, 0.5, 0.5, 0.3, [-2.7 + i * 1.8, 3.4, 3.2], [HALF, 0, 0], 12)); for (let i = 0; i < 6; i++) k.box("rubber", [0.3, 5, 0.3], [5.45, 6.4, -1.6 + i * 0.7]); lead(k, [0, 2.4, -3.2], 0.22);
    return { top: 18, lamp: [3.6, 11.6, 2.8] };
  },
  probe(k, low) {
    // Capsule with louvres on its cable, zero where it hangs.
    const seg = low ? 16 : 28; for (let i = 0; i < 6; i++) stand(k, "white", [[-4.4 - i * 1.7, 0], [-4 - i * 1.7, 2], [-5 - i * 1.7, 3], [-5.4 - i * 1.7, 3], [-5 - i * 1.7, 0]], seg); stand(k, "white", [[-4, 0], [-4, 2.4], [-3, 1.8], [-1.4, 0.8], [0, 0.5], [0, 0]], seg); k.cyl("grey", 1.1, 1.1, 9, [0, -9, 0], [0, 0, 0], 14); k.ring("+9fd8ff", 2.2, 0.12, [0, -3.6, 0], [HALF, 0, 0], 22);
    return { top: 6, lamp: [0, -14.6, 0.6], cords: [[0, 0, 0]] };
  },
};
export const upses: Record<"tower", Draw> = {
  tower(k) {
    // Battery that keeps the controller going when the mains fails.
    k.soft("black", [12, 22, 32], [0, 11.6, 0], [0, 0, 0], 1.2, 3); k.soft("lens", [8.6, 6, 0.5], [0, 17.4, 16], [0, 0, 0], 0.3); for (let i = 0; i < 4; i++) k.box("+7ee0a0", [0.9, 0.9 + i * 0.7, 0.1], [-2.6 + i * 1.7, 16.4 + i * 0.35, 16.3]); k.cyl("grey", 1.2, 1.2, 0.6, [0, 11.6, 16.2], [HALF, 0, 0], 18); louvres(k, 9, 6, [0, 5.4, 16], 7, "steel", 0.5); feet(k, 9, 27, 0.8, 1.2);
    const b = new Local(k, k.matrix([0, 0, -16], [0, Math.PI, 0])); for (let i = 0; i < 4; i++) { const x = i % 2 ? 2.7 : -2.7, y = i < 2 ? 16.4 : 11; b.cyl("rubber", 2.2, 2.2, 0.4, [x, y, 0.1], [HALF, 0, 0], 18); } lead(k, [0, 4.6, -16]);
    return { top: 30, lamp: [4, 11.6, 16.2], glow: { color: 0x39d98a, max: 1.3, draw: (g, m) => g.ring(m, 1.7, 0.16, [0, 11.6, 16.2], [0, 0, 0], 24) } };
  },
};
export const safety: Record<"smoke" | "extinguisher" | "leak", Draw> = {
  smoke(k, low) {
    // Smoke detector, zero where it is screwed on.
    const seg = low ? 22 : 40; stand(k, "white", [[0, 0], [0, 5.6], [-1, 6], [-2.2, 5.8], [-3.2, 4.4], [-3.8, 3.2], [-4.2, 0]], seg); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; k.box("rubber", [0.9, 0.5, 0.2], [Math.cos(a) * 5.75, -1.8, Math.sin(a) * 5.75], [0, HALF - a, 0]); } k.cyl("grey", 1, 1, 0.3, [2, -4, 0], [0, 0, 0], 14);
    return { top: 3, lamp: [-2, -4, 0], cords: [[-4, 0, 0], [4, 0, 0]] };
  },
  extinguisher(k, low) {
    // Fire extinguisher.
    const seg = low ? 20 : 36; stand(k, "#c22a22", [[0.4, 0], [0.4, 6], [1.2, 6.8], [32, 6.8], [36, 5.8], [38.4, 3.6], [39.4, 2]], seg); stand(k, "black", [[0, 6.4], [0, 7.1], [2, 7.2], [2.6, 6.8]], seg); k.cyl(BRASS, 1.9, 1.9, 3, [0, 40.6, 0], [0, 0, 0], 18).soft("black", [2, 1.4, 12], [0, 43.4, 2], [-0.12, 0, 0], 0.5).soft("#c22a22", [2, 1.2, 12], [0, 46, 2.4], [-0.3, 0, 0], 0.5); gauge(k, 1.7, [2.6, 40.6, 1.4], 1.6);
    k.tube("black", [[-1.6, 41, 0], [-6, 42, 1], [-8.6, 36, 2], [-8.8, 20, 2], [-8.4, 11, 2]], 0.8, 34, 8).cyl("black", 1.5, 1, 6, [-8.3, 8.6, 2], [0, 0, 0], 14); k.cyl("white", 6.86, 6.86, 14, [0, 20, 0], [0, 0, 0], seg, true); k.soft("#c22a22", [6, 3, 0.1], [0, 24, 6.84], [0, 0, 0], 0.05); for (let i = 0; i < 3; i++) k.box("black", [5 - i, 0.4, 0.06], [0, 20.6 - i * 1.3, 6.9]); k.ring("wire", 1, 0.16, [2.6, 44.6, 3], [0, HALF, 0], 16);
    return { top: 54, lamp: [0, 42, 6.4] };
  },
  leak(k, low) {
    // Water alarm: lies on the floor and calls when its feet get wet.
    const seg = low ? 20 : 36; stand(k, "white", [[0.5, 0], [0.5, 4], [1.2, 4.6], [2.4, 4.4], [3, 3], [3.2, 0]], seg); for (const x of [-2, 2]) k.cyl(BRASS, 0.5, 0.5, 0.5, [x, 0.3, 0], [0, 0, 0], 10); k.ring("+9fd8ff", 2, 0.12, [0, 3.2, 0], [HALF, 0, 0], 24); k.ball("water", 0.8, [0, 3.2, 0], [1, 0.3, 1.3], 10, 6);
    return { top: 10, lamp: [0, 3.3, 2.8] };
  },
};

export const dryers: Record<"net", Draw> = {
  net(k, low) {
    // Drying net with its floors, hung from the roof. Zero: the ring at the top.
    const R = 27, n = 5, gap = 17, seg = low ? 24 : 44, r = seeded(12); for (let i = 0; i <= n; i++) { const y = -16 - i * gap; k.ring("wire", R, 0.35, [0, y, 0], [HALF, 0, 0], seg); if (i === n || i === 0) { if (i) k.disc("net", R, [0, y, 0], [-HALF, 0, 0], seg); continue; } k.disc("net", R, [0, y, 0], [-HALF, 0, 0], seg); }
    k.cyl("smoke", R, R, n * gap, [0, -16 - (n * gap) / 2, 0], [0, 0, 0], seg, true); stand(k, "clothDark", [[-16, R], [-9, R * 0.62], [-4, R * 0.24], [-2, 1.4]], seg); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + 0.4; k.box("zip", [1.4, n * gap, 0.4], [Math.cos(a) * R, -16 - (n * gap) / 2, Math.sin(a) * R], [0, HALF - a, 0]); } k.ring("wire", 1.6, 0.3, [0, -0.6, 0], [0, 0, 0], 20);
    // What dries on the floors.
    for (let i = 1; i <= n; i++) for (let j = 0; j < (low ? 5 : 10); j++) { const a = j * 2.39996 + i, q = Math.sqrt((j + 0.5) / 10) * (R - 5); nug(k, [Math.cos(a) * q, -15.7 - i * gap, Math.sin(a) * q], 4.4 + r() * 3.2, i * 17 + j, 4); }
    return { top: 6, lamp: [0, -7, R * 0.55], cords: [[0, 1, 0]] };
  },
};
export const scales: Record<"platform", Draw> = {
  platform(k) {
    // Flat scale to weigh pots: what is missing is the water they drank.
    k.soft("steel", [34, 2.4, 34], [0, 2.2, 0], [0, 0, 0], 0.8, 2).soft("glass", [35, 0.8, 35], [0, 3.9, 0], [0, 0, 0], 0.4); feet(k, 27, 27, 1, 1.4); k.soft("black", [16, 1.4, 7], [0, 3.6, 21], [0.5, 0, 0], 0.5, 2); const q = new Local(k, k.matrix([0, 4.3, 21.3], [0.5 - HALF, 0, 0])); display(q, 10, 4, [0, 0, 0.1]);
    return { top: 14, lamp: [6.6, 4.6, 21] };
  },
};
export const trimmers: Record<"bowl", Draw> = {
  bowl(k, low) {
    // Bowl trimmer: a grid with a blade below, soft fingers above, a clear dome and a crank.
    const seg = low ? 28 : 52, R = 21; stand(k, "steel", [[4, 0], [4, 9], [6, 15], [12, R - 1], [15, R], [15, R + 1.4], [16.4, R + 1.4], [16.4, R - 0.6]], seg); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; k.rod("steel", [Math.cos(a) * 12, 7, Math.sin(a) * 12], [Math.cos(a) * 16, 0.6, Math.sin(a) * 16], 0.8, 0.8, 10).cyl("rubber", 1.4, 1.4, 1, [Math.cos(a) * 16, 0.5, Math.sin(a) * 16], [0, 0, 0], 12); }
    for (let i = 0; i < (low ? 16 : 34); i++) k.box("alu", [0.4, 0.3, 2 * Math.sqrt(Math.max(1, (R - 1) ** 2 - ((i / (low ? 15 : 33) - 0.5) * 2 * (R - 1)) ** 2))], [(i / (low ? 15 : 33) - 0.5) * 2 * (R - 1), 14.6, 0]); stand(k, "clear", [[16.2, R + 0.6], ...dome(R + 0.4, 17, 19.6, 12)], seg); k.cyl("steel", 2.4, 2.4, 3, [0, 37.4, 0], [0, 0, 0], 20).rod("steel", [0, 39.6, 0], [13, 39.6, 4], 0.7, 0.7, 10).cyl("black", 1.5, 1.7, 6, [13, 43, 4], [0, 0, 0], 16);
    const r = seeded(14); for (let i = 0; i < (low ? 6 : 13); i++) { const a = r() * TAU, q = 5 + Math.sqrt(r()) * 11; nug(k, [Math.cos(a) * q, 16.2, Math.sin(a) * q], 4 + r() * 2.4, i + 3); }
    return { top: 52, lamp: [0, 16, R + 1.5], rotors: [{ at: [0, 17.6, 0], rot: [-HALF, 0, 0], rate: 3, draw: (q) => { for (let i = 0; i < 4; i++) q.soft("rubber", [16, 2, 0.8], [9.4 * Math.cos(i * HALF), 9.4 * Math.sin(i * HALF), 1.6], [0, 0, i * HALF], 0.3); } }] };
  },
};

export const lightsMore: Record<"t5" | "reflector", Draw> = {
  t5(k) {
    // Fluorescent tubes for seedlings and cuttings, seen from the side they shine to (down). Zero: the hangers.
    k.soft("white", [62, 3.4, 26], [0, -4, 0], [0, 0, 0], 1.1, 2); for (const s of [-1, 1]) k.soft("black", [2.4, 4.6, 27], [s * 31, -4.4, 0], [0, 0, 0], 0.6).tube("wire", [[s * 24, -2.4, -8], [s * 24, 0, 0], [s * 24, -2.4, 8]], 0.18, 12, 5); for (let i = 0; i < 4; i++) k.soft("alu", [58, 0.5, 5.6], [0, -5.9, -9 + i * 6], [0, 0, 0], 0.2);
    return { top: 5, lamp: [28, -2.2, 11], cords: [[-24, 0, 0], [24, 0, 0]], glow: { color: 0xeaf2ff, max: 1.8, draw: (g, m) => { for (let i = 0; i < 4; i++) g.cyl(m, 0.8, 0.8, 57, [0, -6.7, -9 + i * 6], [0, 0, HALF], 12); } } };
  },
  reflector(k, low) {
    // Discharge lamp in an open reflector (HPS, CMH). Zero: the hangers.
    const T = k.T, seg = low ? 10 : 20; for (const s of [-1, 1]) { const pos: number[] = [], idx: number[] = [], nx = 8; for (let i = 0; i <= nx; i++) for (let j = 0; j <= seg; j++) { const q = j / seg; pos.push((i / nx - 0.5) * 48, -5 - q * q * 9, s * (2 + q * 24)); if (i && j) { const o = i * (seg + 1) + j; idx.push(o - seg - 2, o - 1, o, o - seg - 2, o, o - seg - 1); } } const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); k.add("alu2", g); }
    k.soft("alu", [48, 1, 5], [0, -4.6, 0], [0, 0, 0], 0.4); k.soft("white", [8, 6, 7], [-20, -8.4, 0], [0, 0, 0], 1, 2); k.cyl("grey", 2, 2, 5, [-14, -9, 0], [0, 0, HALF], 16); for (const x of [-18, 18]) k.tube("wire", [[x, -5, -8], [x, 0, 0], [x, -5, 8]], 0.2, 14, 5); k.tube("cable", [[-23, -7, 0], [-28, -5, 0], [-30, 6, 0]], 0.4, 14, 6); k.cyl("clear", 2.1, 2.1, 20, [-2, -9, 0], [0, 0, HALF], 18).ball("clear", 2.1, [8, -9, 0], [1.6, 1, 1], 14, 10);
    return { top: 5, lamp: [-20, -5, 3.6], cords: [[-18, 0, 0], [18, 0, 0]], glow: { color: 0xffc56a, max: 2.6, draw: (g, m) => g.cyl(m, 0.7, 0.7, 14, [-2, -9, 0], [0, 0, HALF], 12) } };
  },
};
