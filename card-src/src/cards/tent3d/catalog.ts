// Everything that can be put into the picture besides what the controllers report: which
// kinds of devices there are, the looks each kind comes in (the first is the usual one),
// how much floor a look takes, where it goes when nobody has placed it, and where hoses
// join it. Pure: names are in names.ts, the models in models/*.ts.
import type { Mouth } from "./duct";
import type { P3 } from "./layout";
import type { LoadKind } from "./settings";

/**
 * Where something goes by itself: free floor inside the tent ("in") or beside it ("out"),
 * in the row before the tank ("water"), over the tank's rim ("rim"), in the first pot
 * ("pot"), hung over the plants ("hang") or under the roof ("roof"), on a wall outside
 * ("wall") or on a pole of the tent ("pole").
 */
export type Spot = "in" | "out" | "water" | "rim" | "pot" | "hang" | "roof" | "wall" | "pole";
export interface Look {
  /** Floor it takes, w x d (cm). */
  foot: readonly [number, number];
  spot: Spot;
  /** Height of its zero, for what hangs on a wall. */
  y?: number;
  /** Where hoses to the tank leave it. */
  ports?: readonly P3[];
  /** Collars for ducts that lead into the tent: where air is drawn in, and where it comes out. */
  ducts?: { in: Mouth; out: Mouth };
}
export type Group = "climate" | "water" | "fish" | "soil" | "start" | "control" | "harvest";
interface Kind { group: Group; looks: Readonly<Record<string, Look>> }

const at = (spot: Spot, w: number, d: number, more: Partial<Look> = {}): Look => ({ foot: [w, d], spot, ...more });

/** Every kind of load that has a model of its own, in the order of the menus. */
export const CATALOG = {
  // ── air ──
  heater: { group: "climate", looks: { ceramic: at("in", 24, 18), oil: at("in", 50, 28), tube: at("in", 70, 14), blower: at("in", 24, 16), panel: at("out", 66, 24), mat: at("in", 72, 32) } },
  humidifier: { group: "climate", looks: { round: at("in", 26, 26), tower: at("in", 24, 24), drop: at("in", 20, 20), hose: at("out", 34, 46), bucket: at("out", 40, 50) } },
  dehumidifier: { group: "climate", looks: { cabinet: at("in", 36, 28), mini: at("in", 18, 16), pro: at("out", 58, 62), duct: at("out", 78, 46, { ducts: { in: { at: [-38, 19.5, 0], out: [-1, 0, 0], r: 10, sucks: true }, out: { at: [38, 19.5, 0], out: [1, 0, 0], r: 10, sucks: false } } }) } },
  ac: { group: "climate", looks: { portable: at("out", 40, 36), split: at("wall", 104, 24, { y: 178 }), window: at("wall", 108, 50, { y: 84 }), cooler: at("out", 34, 34) } },
  purifier: { group: "climate", looks: { round: at("in", 28, 28), square: at("in", 38, 20), scrubber: at("in", 32, 32), ozone: at("out", 22, 20) } },
  sulfur: { group: "climate", looks: { lamp: at("hang", 14, 14) } },
  // ── water ──
  airpump: { group: "water", looks: { box: at("water", 16, 12), piston: at("water", 18, 14), mini: at("water", 13, 14) } },
  waterheater: { group: "water", looks: { rod: at("rim", 8, 12), titanium: at("rim", 12, 14), inline: at("water", 38, 16, { ports: [[-13.6, 17.6, 0], [13.6, 17.6, 0]] }) } },
  chiller: { group: "water", looks: { box: at("water", 30, 38, { ports: [[6, 39, 6], [6, 39, -6]] }), tower: at("water", 38, 38, { ports: [[-8, 68.9, -13], [8, 68.9, -13]] }), mini: at("water", 24, 20, { ports: [[-8, 5, -11.6], [8, 5, -11.6]] }) } },
  doser: { group: "water", looks: { rack: at("water", 24, 14, { ports: [[0, 20, -3]] }), station: at("water", 48, 24, { ports: [[0, 30, -9.6]] }), inline: at("water", 26, 18, { ports: [[-12, 27, 0], [12, 27, 0]] }), single: at("water", 22, 12, { ports: [[-4.6, 19.4, -2]] }) } },
  uv: { group: "water", looks: { tube: at("water", 50, 28, { ports: [[-15, 17.2, 0], [15, 17.2, 0]] }) } },
  osmosis: { group: "water", looks: { frame: at("water", 40, 24, { ports: [[15.4, 41.6, -1.6]] }), tank: at("water", 66, 30, { ports: [[23, 41, 0]] }) } },
  filter: { group: "water", looks: { cartridge: at("water", 26, 18, { ports: [[-12.4, 35.4, 0], [12.4, 35.4, 0]] }), disc: at("water", 26, 14, { ports: [[-12.2, 12, 0], [12.2, 12, 0]] }) } },
  mixer: { group: "water", looks: { shaft: at("rim", 12, 20) } },
  meter: { group: "water", looks: { monitor: at("rim", 20, 14) } },
  valve: { group: "water", looks: { solenoid: at("water", 20, 16, { ports: [[0, 48.2, 0]] }) } },
  // ── fish ──
  fishtank: { group: "fish", looks: { glass: at("out", 86, 46, { ports: [[-34, 89.2, -16], [-27, 89.2, -16]] }), round: at("out", 100, 100, { ports: [[-44, 61, -8], [-44, 61, 0]] }) } },
  fishfilter: { group: "fish", looks: { swirl: at("water", 62, 62, { ports: [[32, 48, 14], [0, 70, -33.4]] }), bio: at("water", 46, 46, { ports: [[-15, 66.5, -6], [-15, 66.5, 3]] }), canister: at("water", 28, 28, { ports: [[-4.6, 45.4, -3], [4.6, 45.4, -3]] }) } },
  feeder: { group: "fish", looks: { drum: at("rim", 12, 20) } },
  // ── soil ──
  worms: { group: "soil", looks: { trays: at("out", 46, 50), bag: at("out", 54, 54) } },
  brewer: { group: "soil", looks: { bucket: at("out", 60, 36), cone: at("out", 78, 64) } },
  cones: { group: "soil", looks: { clay: at("pot", 6, 6) } },
  tensiometer: { group: "soil", looks: { dial: at("pot", 7, 7) } },
  sprayer: { group: "soil", looks: { bottle: at("out", 72, 34), backpack: at("out", 56, 50) } },
  trap: { group: "soil", looks: { sticky: at("hang", 12, 4) } },
  // ── seedlings ──
  propagator: { group: "start", looks: { dome: at("out", 60, 32) } },
  cloner: { group: "start", looks: { box: at("out", 54, 44) } },
  // ── control and safety ──
  controller: { group: "control", looks: { digital: at("pole", 12, 6), timer: at("pole", 10, 9), cabinet: at("wall", 58, 22, { y: 120 }) } },
  sensor: { group: "control", looks: { display: at("in", 14, 8), co2: at("in", 12, 8), probe: at("hang", 6, 6) } },
  ups: { group: "control", looks: { tower: at("out", 14, 40) } },
  safety: { group: "control", looks: { smoke: at("roof", 12, 12), extinguisher: at("out", 22, 18), leak: at("water", 10, 10) } },
  // ── harvest ──
  dryer: { group: "harvest", looks: { net: at("hang", 56, 56) } },
  scale: { group: "harvest", looks: { platform: at("out", 36, 48) } },
  trimmer: { group: "harvest", looks: { bowl: at("out", 48, 48) } },
} as const satisfies Record<string, Kind>;

export type CatalogKind = keyof typeof CATALOG;
/** What is always at work in a tent that has it: shown running while no entity says otherwise. */
export const RUNS_ALONE: readonly LoadKind[] = ["airpump", "fishtank", "fishfilter", "brewer", "cloner", "uv", "meter", "controller", "sensor", "ups", "propagator"];
/** Kinds that can follow a sensor with a number instead of a switch. */
export const READS: readonly LoadKind[] = ["meter", "sensor", "tensiometer", "scale", "ups", "safety", "controller", "waterheater", "chiller", "fishtank", "worms", "dryer", "propagator", "other"];
/** Looks of things that are drawn by models of their own. */
export const PUMP_LOOKS = ["surface", "diaphragm", "pressure"] as const;
export const EXHAUST_LOOKS = ["inline", "radial", "quiet", "box", "axial"] as const;
export const LIGHT_LOOKS: Readonly<Record<string, Look>> = { bar: at("hang", 44, 8), t5: at("hang", 64, 28), reflector: at("hang", 50, 50) };

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** The looks a kind comes in; [] = only one. */
export function looksOf(kind: string): readonly string[] {
  if (kind === "pump") return PUMP_LOOKS;
  if (kind === "exhaust" || kind === "blower") return EXHAUST_LOOKS;
  if (kind === "light") return Object.keys(LIGHT_LOOKS);
  return has(CATALOG, kind) ? Object.keys(CATALOG[kind as CatalogKind].looks) : [];
}
/** A look this kind really has: the one asked for, else its first. */
export const lookOf = (kind: string, want: string | undefined): string => { const all = looksOf(kind); return want !== undefined && all.includes(want) ? want : all[0] ?? ""; };
/** What the layout needs to know about a look. */
export function lookInfo(kind: string, look: string): Look | null {
  const all = kind === "light" ? LIGHT_LOOKS : has(CATALOG, kind) ? (CATALOG[kind as CatalogKind].looks as Readonly<Record<string, Look>>) : {};
  return has(all, look) ? all[look] : null;
}
