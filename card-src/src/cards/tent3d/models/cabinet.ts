// What the models of devices are made of besides plain shapes: castors, panels with a
// display, grips; and what a model tells about itself (what glows, turns, opens or blows).
import type * as THREE from "three";
import type { Kit, Vec } from "../kit";
import type { Puff } from "../part";

const HALF = Math.PI / 2;

export interface Shape {
  /** Where the label points (cm above the item). */
  top: number;
  /** Rises with the device's level. */
  glow?: { color: number; max: number; draw: (k: Kit, m: THREE.Material) => void };
  lamp: Vec;
  puff?: { color: number; n: number; speed: number; at: (ph: number, i: number) => Puff };
  /** Small shake while running (pumps). */
  hum?: boolean;
  /** Propellers and rollers that turn while it runs: drawn round z, put at `at` and turned by `rot`. */
  rotors?: { at: Vec; rot?: Vec; rate: number; draw: (k: Kit) => void }[];
  /** A flap that opens while it runs: `open` radians round x at `at`. */
  flap?: { at: Vec; open: number; draw: (k: Kit) => void };
  /** Air bubbles that rise from these spots (x, z), between two heights. */
  bubbles?: { n: number; at: [number, number][]; lo: number; hi: number };
  /** Fish: how many, in a box of this size round this point; `round`: a round tub. */
  fish?: { n: number; size: Vec; at: Vec; long: number; round?: boolean };
  /** Hangs from the roof by cords that start here. */
  cords?: Vec[];
  /** Hangs on a wall: how wide that piece of wall is and how far it goes above the item; `hole`: the window it sits in (w x h); `pipe`: where its lines run down (x). */
  wall?: { w: number; up: number; hole?: [number, number]; pipe?: number };
}
/** Draws one look of a device; the front faces +z. */
export type Draw = (k: Kit, low: boolean) => Shape;

/** Angle of point `i` of an even spread round a circle. */
export const spin = (i: number): number => i * 2.39996;
/** An even, unordered spread over -0.5…0.5 (stroke `i` of the moving air). */
export const across = (i: number, k = 5, n = 9): number => ((i * k) % n) / n - 0.45;

/** Swivel castors in the corners of a `w` x `d` footprint. */
export function castors(k: Kit, w: number, d: number): void {
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl("rubber", 1.7, 1.7, 1.4, [x * (w / 2 - 3), 1.7, z * (d / 2 - 3)], [0, 0, HALF], 16).box("grey", [2.6, 0.6, 2.6], [x * (w / 2 - 3), 3.5, z * (d / 2 - 3)]).cyl("grey", 0.6, 0.6, 1.7, [x * (w / 2 - 3), 1.7, z * (d / 2 - 3)], [0, 0, HALF], 10);
}
/** A dark glass panel: two lit dashes (the real value is on the label) and touch marks. */
export function display(k: Kit, w: number, h: number, at: Vec, light = "+9fd8ff"): void {
  const [x, y, z] = at;
  k.soft("lens", [w, h, 0.5], at, [0, 0, 0], 0.22);
  for (let i = 0; i < 2; i++) k.box(light, [h * 0.26, h * 0.09, 0.06], [x - w * 0.32 + i * h * 0.42, y, z + 0.24]);
  for (let i = 0; i < 3; i++) k.box(i ? "grey" : light, [h * 0.16, h * 0.16, 0.06], [x + w * (0.12 + i * 0.14), y, z + 0.24]);
}
/** Places for figures on a big display: dashes, as the real value is on the label. */
export function dashes(k: Kit, m: string, n: number, w: number, at: Vec): void {
  for (let i = 0; i < n; i++) k.box(m, [w, w * 0.24, 0.08], [at[0] + (i - (n - 1) / 2) * w * 1.5, at[1], at[2]]);
}
/** Outline of a dome: r at the foot (y0), closed at y0 + h. */
export const dome = (r: number, y0: number, h: number, n = 9, open = 0): [number, number][] => Array.from({ length: n + 1 }, (_, i) => { const a = ((i / n) * HALF) * (1 - open); return [y0 + Math.sin(a) * h, Math.cos(a) * r]; });
/** A moulded grip in a side wall. */
export const grip = (k: Kit, x: number, y: number, w: number): void => { for (const s of [-1, 1]) k.soft("rubber", [0.8, 2.6, w], [s * x, y, 0], [0, 0, 0], 0.35).soft("white", [1, 0.7, w + 1.2], [s * (x + 0.05), y + 1.7, 0], [0, 0, 0], 0.3); };
/** Rubber feet under a `w` x `d` body. */
export function feet(k: Kit, w: number, d: number, h = 1.2, r = 1.5): void {
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl("rubber", r, r * 0.86, h, [x * w / 2, h / 2, z * d / 2], [0, 0, 0], 14);
}
/** The mains lead, from `at` at the back down to the floor and along the wall behind it. */
export const lead = (k: Kit, [x, y, z]: Vec, r = 0.35): void => { k.tube("cable", [[x, y, z], [x, Math.max(0.8, y * 0.45), z - 1.5], [x + 1.6, 0.5, z - 2.8], [x + 9, 0.4, z - 3.2]], r, 18, 6); };
