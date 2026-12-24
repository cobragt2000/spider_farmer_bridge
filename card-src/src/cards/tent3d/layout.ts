// Where everything stands: turns the settings and the equipment into a list of
// scene items with positions (cm). Works for any tent size and any number of
// devices; a position the user chose always wins over the computed one. Pure.
//
// Default rules: plants on a grid that fits the floor, lights on a grid above
// them, fans in the corners, exhaust at the top back. Floor devices go inside when
// a wall spot is really free, else in a row outside (watering on the left, climate
// on the right), so nothing overlaps whatever the setup.
import { lightOf, PPFD_LIGHTS, type PpfdLight } from "../ppfd/lights";
import { lookInfo, lookOf } from "./catalog";
import { PIECES, type Holiday } from "./decor";
import { ductEnd, entryEnd, type Mouth } from "./duct";
import { isHidden, type Device, type Equipment } from "./equipment";
import { LONGER } from "./models/air";
import { gasSize, type Gas } from "./models/co2";
import { FANS, isStanding, WALL_FAN } from "./models/fans";
import { STRAINS, type Detail, type Room } from "./models/foliage";
import { roofBars } from "./models/light";
import { SPECIES } from "./models/species";
import {
  clamp, MAX_PLANTS, OVERHEAD, type DuctKind, type FanKind, type LoadKind, type Place, type PlantKind, type PotColor, type PotKind, type Settings, type StrainKind, type System, type TankKind,
} from "./settings";

export type ItemKind = "pot" | "light" | "fan" | "blower" | "duct" | "device" | "air" | "ppfd" | "panel" | "strip" | "station" | "tank" | "camera" | "bed" | "ring" | "decor";

/** Where the duct of an exhaust fan ends until the user moves it: clear of the bars under the roof. */
export const ductHome = (fan: Place, tent: Settings["tent"], mouth?: Mouth): Place => (mouth ? entryEnd(fan, mouth, tent) : ductEnd(fan, tent, tent.style === "room" ? [] : roofBars(tent.d)));

export interface LightSpec { model: string; w: number; l: number; bars: number }
export interface PotSpec {
  n: number; pot: PotKind; color: PotColor; r: number; h: number; plant: PlantKind; strain: StrainKind; height: number; flat: boolean; ripe: number;
  spread: number; probes: number; soil: string;
  /** How finely the plant is modelled, and how high above its foot a net hangs (cm, 0 = none). */
  detail: Detail; net: number;
  /** How far it may reach to each side. */
  room: Room;
  /** What holds the plant: a pot, a bucket of water, or a net cup in a channel, raft or lid. */
  site: "pot" | "bucket" | "cup";
  /** How far the roots hang down (cm, 0 = not seen). */
  roots: number;
  /** Stands in a tray that fills by itself: how far it reaches beyond the pot (cm), 0 = none. */
  tray: number;
}
/** The body many plants share: channels, flood table, tub with a raft, or mist box. */
export interface BedSpec {
  system: Extract<System, "nft" | "flood" | "raft" | "aero">;
  /** Extent along x and z, height of the body and of its underside above the floor. */
  w: number; d: number; h: number; y: number;
  /** Channels: which way they run, their offsets across, width, and fall along their length. */
  along: "x" | "z"; lanes: number[]; wide: number; drop: number;
}
export type P3 = [number, number, number];
/** How a device model looks (several devices share a model). */
export type LoadModel = Exclude<LoadKind, "camera" | "fan" | "exhaust">;

export interface Item {
  id: string;
  kind: ItemKind;
  place: Place;
  /** Rebuild key: same key = same geometry. */
  build: string;
  /** Live data (label, on/off, speed); several for a pot with more than one probe. */
  devices: Device[];
  /** Axes the user may move it along. */
  moves: { xz: boolean; y: boolean; turn: boolean };
  light?: LightSpec;
  pot?: PotSpec;
  fan?: FanKind;
  model?: LoadModel;
  /** Which of the looks of its kind it has. */
  look?: string;
  tank?: { kind: TankKind; litres: number; air: boolean };
  bed?: BedSpec;
  /** CO₂ supply: its cylinders; and the ring that spreads the gas, along x and z. */
  gas?: Gas;
  ring?: { w: number; d: number };
  /** A holiday decoration on the floor: the n-th one of its kind (1 = the big one), and its size. */
  decor?: { name: Holiday; n: number; w: number; d: number; h: number };
  outlets?: number;
  /** Exhaust fans: length of the carbon filter in front, 0 = none; and whether a duct is on. */
  filter?: number;
  ducted?: boolean;
  /** A duct is placed by its end: its look, the machine it comes from (with its collar, when that is not an exhaust fan), and whether the end still goes where that machine goes. */
  duct?: DuctKind;
  mouth?: Mouth;
  of?: string;
  tied?: boolean;
}
/**
 * A cable from a strip to its load, or water and air on their way: a hose from a pump,
 * a rigid pipe (between buckets, or back into the tank), an air line. `from` can be
 * "tray", the tray or table under the pots.
 */
export interface Link {
  from: string; to: string; kind: "hose" | "cable" | "pipe" | "air";
  /** What makes it run: a device, PUMPS (any of the water pumps) or "" (not known). */
  device: string;
  /** Joins the pot at its side, this high (cm); else it comes in over the rim. */
  low?: number;
  /** Where it joins a bed or tray (cm). */
  at?: P3;
}
export const PUMPS = "@pumps";

export interface Spec {
  tent: Settings["tent"];
  /** Height the pots stand on. */
  baseY: number;
  base: Settings["plants"]["base"];
  net: number;
  items: Item[];
  links: Link[];
  /** The holiday it is decorated for, "" = none. */
  decor: Holiday | "";
}

export const POT_TALL: Record<PotKind, number> = { fabric: 0.95, plastic: 1.05, square: 1.1, bucket: 1.15, block: 0.7 };
/** Radius of a pot holding `litres`; its height is `POT_TALL * 2r`. */
export function potRadius(kind: PotKind, litres: number): number {
  return Math.cbrt((litres * 1000) / (2 * Math.PI * POT_TALL[kind]));
}

/** Columns x rows for n things on a w x d floor, cells as square as possible. */
export function gridFor(n: number, w: number, d: number): [number, number] {
  let best: [number, number] = [1, n], score = Infinity;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const cell = Math.min(w / c, d / r);
    const s = -cell + (c * r - n) * 0.05 * cell;
    if (s < score - 1e-9) { score = s; best = [c, r]; }
  }
  return best;
}

/** How far plant `i` may reach to each side: to the walls, half way to the next plant, and no further than `most`. */
export function roomOf(i: number, at: readonly (readonly [number, number])[], w: number, d: number, most: number): Room {
  const [x, z] = at[i], r = [-most, most, -most, most];
  if (Math.abs(x) < w / 2 && Math.abs(z) < d / 2) { r[0] = Math.max(r[0], 2 - w / 2 - x); r[1] = Math.min(r[1], w / 2 - 2 - x); r[2] = Math.max(r[2], 2 - d / 2 - z); r[3] = Math.min(r[3], d / 2 - 2 - z); }
  at.forEach(([a, b], k) => {
    const dx = a - x, dz = b - z;
    if (k === i) return;
    if (Math.abs(dx) >= Math.abs(dz)) { if (dx > 0) r[1] = Math.min(r[1], dx / 2 + 1); else r[0] = Math.max(r[0], dx / 2 - 1); }
    else if (dz > 0) r[3] = Math.min(r[3], dz / 2 + 1); else r[2] = Math.max(r[2], dz / 2 - 1);
  });
  return [Math.round(Math.min(-5, r[0])), Math.round(Math.max(5, r[1])), Math.round(Math.min(-5, r[2])), Math.round(Math.max(5, r[3]))];
}

/** n points on that grid (or one with `rows` rows), front row first, left to right; a short last row is centred. */
export function gridPoints(n: number, w: number, d: number, rows = 0): [number, number][] {
  if (n < 1) return [];
  const [c, r] = rows ? [Math.ceil(n / rows), rows] : gridFor(n, w, d), out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / c), inRow = Math.min(c, n - row * c);
    out.push([((i % c) + 0.5 - inRow / 2) * (w / c), d / 2 - (row + 0.5) * (d / r)]);
  }
  return out;
}

/** Plants sit in net cups, at the places the channels, raft or lid give them. */
export const inCups = (s: System): boolean => s === "nft" || s === "raft" || s === "aero";
/** Water runs in a circle through these: they are nothing without a tank. */
const FROM_TANK: readonly System[] = ["valve", "rdwc", "nft", "flood", "aero"];

/** Number of plants: the user's, else one per probe, else by floor area. */
export function plantCount(settings: Settings, probes: number): number {
  if (settings.plants.count > 0) return settings.plants.count;
  if (inCups(settings.plants.system)) {
    const small = tallOf(settings.plants.kind), gap = small > 0 && small < 40 ? 22 : 40, fit = (v: number) => Math.max(1, Math.floor((v - 6) / gap));
    return Math.min(MAX_PLANTS, fit(settings.tent.w) * fit(settings.tent.d));
  }
  if (probes > 0) return Math.min(MAX_PLANTS, probes);
  const m2 = (settings.tent.w * settings.tent.d) / 10000;
  return clamp(Math.round(m2 * 3), 1, 12);
}

/** Largest fixture that fits a w x d cell with some air around it. */
export function autoLight(w: number, d: number): string {
  const lo = Math.min(w, d) / 100, hi = Math.max(w, d) / 100;
  let best = "SF1000", area = 0;
  for (const k of Object.keys(PPFD_LIGHTS)) {
    const m = PPFD_LIGHTS[k], a = Math.min(m.lW, m.lL), b = Math.max(m.lW, m.lL);
    if (a <= lo * 0.86 && b <= hi * 0.86 && a * b > area) { area = a * b; best = k; }
  }
  return best;
}

function lightSpec(model: string, w: number, d: number): LightSpec {
  const m: PpfdLight = lightOf(model) ?? PPFD_LIGHTS[autoLight(w, d)];
  const long = Math.max(m.lW, m.lL) * 100, short = Math.min(m.lW, m.lL) * 100;
  // w / l are the extents along x / z with the long side along the cell's long side.
  return { model: m.name, w: w >= d ? long : short, l: w >= d ? short : long, bars: m.isBar ? m.barCount : 0 };
}

interface Box { x: number; z: number; w: number; d: number }
/** What grows in pot n: the same as in the others, unless it was given something else. */
export function plantOf(P: Settings["plants"], n: number): { kind: PlantKind; strain: StrainKind } {
  const own = P.mix[String(n)];
  if (!own) return { kind: P.kind, strain: P.strain };
  return own in STRAINS ? { kind: P.kind === "veg" ? "veg" : "flower", strain: own as StrainKind } : { kind: own as PlantKind, strain: P.strain };
}
/** How high a kind of plant grows at most; 0 = as high as the user says. */
export const tallOf = (k: PlantKind): number => (k in SPECIES ? SPECIES[k as keyof typeof SPECIES].tall : 0);

const overlaps = (a: Box, b: Box, gap: number): boolean =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + gap;

/** Footprint (w x d, cm) of what is not in the catalog. */
export const FOOT: Record<"pump" | "pressure" | "other" | "tank" | "strip" | "station" | "pedestal" | "tower" | "box" | "floor", [number, number]> = {
  pump: [14, 18], pressure: [20, 34], other: [16, 12], tank: [60, 56], strip: [36, 14], station: [12, 12], pedestal: [40, 40], tower: [30, 30], box: [40, 22], floor: [44, 32],
};
/** Floor a device takes in its look. */
export const sizeOf = (model: string, look = ""): [number, number] => { const l = lookInfo(model, look); return l ? [...l.foot] : model === "pump" ? (look === "pressure" ? FOOT.pressure : FOOT.pump) : FOOT.other; };

const TANKS = {
  box: { w: 44, h: 46, d: 54 }, drum: { w: 44, h: 62, d: 44 }, can: { w: 26, h: 38, d: 20 }, bucket: { w: 32, h: 36, d: 32 }, ibc: { w: 62, h: 60, d: 62 },
} as const;

/** Sizes follow the litres (the table holds each kind's shape), within what fits a card. */
export function tankSize(spec: NonNullable<Item["tank"]>): { w: number; h: number; d: number } {
  const base = TANKS[spec.kind], vol = (base.w * base.h * base.d * (spec.kind === "box" || spec.kind === "ibc" || spec.kind === "can" ? 1 : 0.785)) / 1000;
  const f = Math.max(0.55, Math.min(1.5, Math.cbrt(spec.litres / vol)));
  return { w: base.w * f, h: base.h * f, d: base.d * f };
}

/** Finds free floor: inside along the walls, else rows outside. */
class Floor {
  private readonly taken: Box[] = [];
  constructor(private readonly w: number, private readonly d: number) {}
  block(b: Box): void {
    this.taken.push(b);
  }
  private free(b: Box, gap: number): boolean {
    return !this.taken.some((t) => overlaps(t, b, gap));
  }
  /** A corner or wall spot inside the tent, facing its centre. */
  inside(size: [number, number]): Place | null {
    const s = Math.max(...size), hx = this.w / 2 - s / 2 - 3, hz = this.d / 2 - s / 2 - 3;
    if (hx < 0 || hz < 0) return null;
    for (const [x, z] of [[-hx, -hz], [hx, -hz], [0, -hz], [-hx, 0], [hx, 0], [-hx, hz], [hx, hz]]) {
      const b = { x, z, w: s, d: s };
      if (!this.free(b, 1)) continue;
      this.block(b);
      return { x, y: 0, z, ry: Math.atan2(-x, -z) || 0 };
    }
    return null;
  }
  /** Free floor on the left that the tent does not hide in the first view (from the front right). */
  beside([w, d]: [number, number], from = 14): Place {
    const top = Math.max(this.d / 2, 60);
    for (let out = from; out < 600; out += 6) {
      const x = -(this.w / 2 + out + w / 2), last = Math.max(-top + d / 2, this.d / 2 - (out + w * 0.35) * 1.6);
      for (let z = top - d / 2; z >= last; z -= 4) if (this.free({ x, z, w, d }, 7)) { this.block({ x, z, w, d }); return { x, y: 0, z, ry: 0 }; }
    }
    return this.outside(-1, [w, d]);
  }
  /** The next place in one row in front of the tank, from the tent outwards. */
  before([w, d]: [number, number]): Place {
    const top = Math.max(this.d / 2, 60), z = top + 8 + d / 2;
    for (let out = 14; out < 900; out += 1) {
      const x = -(this.w / 2 + out + w / 2);
      if (this.free({ x, z, w, d }, 3)) { this.block({ x, z, w, d }); return { x, y: 0, z, ry: 0 }; }
    }
    return this.outside(-1, [w, d]);
  }
  /** A place for something tall that hides nothing in the first view and widens the picture little. */
  clear([w, d]: [number, number]): Place {
    const [c, s] = LOOK, across = (x: number, z: number) => x * c - z * s, top = Math.max(this.d / 2, 60), half = (b: { w: number; d: number }) => (b.w * c + b.d * s) / 2, edge = half({ w: this.w, d: this.d });
    const near = (x: number, z: number) => x * s + z * c, all = this.taken.map((t) => ({ a: across(t.x, t.z), r: half(t), n: near(t.x, t.z) }));
    const left = Math.min(-edge, ...all.map((t) => t.a - t.r)), right = Math.max(edge, ...all.map((t) => t.a + t.r));
    let best: Box | null = null, least = Infinity;
    for (const side of [1, -1]) for (let out = 8; out < 420; out += 5) for (let z = top + 12; z >= -top; z -= 8) {
      const x = side * (this.w / 2 + out + w / 2), a = across(x, z), r = half({ w, d }), b = { x, z, w, d };
      if (side * a < edge + r * 0.86) continue;
      // Neither behind something nor in front of it.
      const covered = all.reduce((q, t) => q + Math.max(0, Math.min(a + r, t.a + t.r) - Math.max(a - r, t.a - t.r)) * (t.n > near(x, z) ? 2 : 0.8), 0);
      const cost = covered + Math.max(0, a + r - right) + Math.max(0, left - a + r) + out * 0.05 + Math.abs(z - this.d / 4) * 0.08;
      if (cost < least && this.free(b, 6)) { least = cost; best = b; }
    }
    if (!best) return this.outside(1, [w, d]);
    this.block(best);
    return { x: best.x, y: 0, z: best.z, ry: 0 };
  }
  /** The next stretch of the room's wall: one row on the right, just behind the back of the tent. */
  wall([w, d]: [number, number]): Place {
    const z = 2 - Math.max(this.d / 2, 60);
    for (let out = 8; out < 1500; out += 1) {
      const b = { x: this.w / 2 + out + w / 2, z, w, d };
      if (this.free(b, 0)) { this.block(b); return { x: b.x, y: 0, z, ry: 0 }; }
    }
    return this.outside(1, [w, d]);
  }
  /** The nearest free floor beside the tent, whichever side that is (the right one when it is a close thing), for something turned by `ry`. */
  around([w, d]: [number, number], ry = 0): Place {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry)), size: [number, number] = [w * c + d * s, w * s + d * c];
    const right = this.outside(1, size), r = this.taken.pop()!, left = this.beside(size), l = this.taken.pop()!, pick = Math.abs(left.x) + 40 < Math.abs(right.x);
    this.block(pick ? l : r);
    return { ...(pick ? left : right), ry };
  }
  /** Low things in front of the tent, near `x` first. */
  front([w, d]: [number, number], x: number): Place {
    const z = this.d / 2 + 13 + d / 2;
    for (let i = 0; i < 60; i++) {
      const b = { x: x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 6, z: z + Math.floor(i / 30) * 30, w, d };
      if (this.free(b, 4)) { this.block(b); return { x: b.x, y: 0, z: b.z, ry: 0 }; }
    }
    return this.outside(1, [w, d]);
  }
  /** Next free spot in the columns beside the tent (side -1 left, 1 right). */
  outside(side: -1 | 1, size: [number, number]): Place {
    const [w, d] = size;
    const lane = 70, top = Math.max(this.d / 2, 60);
    for (let col = 0; col < 12; col++) {
      const x = side * (this.w / 2 + 14 + w / 2 + col * lane);
      for (let q = -top + d / 2; q <= top - d / 2 + 0.01; q += 4) {
        // Seen from the front right: the left column fills from the front, the right one from the back.
        const z = side < 0 ? -q : q, b = { x, z, w, d };
        if (this.free(b, 8)) { this.block(b); return { x, y: 0, z, ry: 0 }; }
      }
    }
    const x = side * (this.w / 2 + 14 + 12 * lane);
    this.block({ x, z: 0, w, d });
    return { x, y: 0, z: 0, ry: 0 };
  }
}

/** Where the first view looks from (radians round from the front): cosine and sine. */
const LOOK: readonly [number, number] = [Math.cos(0.52), Math.sin(0.52)];
const CHANNEL_CM = 6.5;
/** Channels, table, tub or box of the systems that have one, sized for the tent. */
export function bedFor(settings: Settings, count: number): BedSpec | null {
  const P = settings.plants, { h } = settings.tent, w = settings.tent.w - 6, d = settings.tent.d - 6, sys = P.system;
  const stand = Math.min(P.baseHeight, h - 60), none = { along: "x" as const, lanes: [], wide: 0, drop: 0 };
  if (sys === "flood") return { system: sys, w, d, h: 14, y: Math.max(4, stand), ...none };
  if (sys === "raft" || sys === "aero") return { system: sys, w, d, h: Math.round(clamp(h * 0.16, 14, 28)), y: P.base === "table" ? Math.max(0, stand) : 0, ...none };
  if (sys !== "nft") return null;
  // The channels run along the longer side and fall towards the left (or the front), where the tank stands.
  const along = w >= d ? "x" : "z", len = Math.max(w, d), across = Math.min(w, d);
  const n = P.channels || gridFor(count, len - 10, across)[1];
  return {
    system: sys, w, d, h: CHANNEL_CM, y: Math.max(8, stand), along, drop: Math.min(6, len * 0.025), wide: Math.min(12, (across / n) * 0.72),
    lanes: Array.from({ length: n }, (_, i) => across / 2 - (i + 0.5) * (across / n)),
  };
}
/** Places of the cups on a bed, plant 1 first: [x, y, z]. */
export function cupPlaces(bed: BedSpec, count: number): P3[] {
  if (bed.system !== "nft") return gridPoints(count, bed.w, bed.d).map(([x, z]) => [x, bed.y + bed.h, z]);
  const x = bed.along === "x", len = (x ? bed.w : bed.d) - 10;
  return gridPoints(count, len, x ? bed.d : bed.w, bed.lanes.length).map(([u, v]) => {
    const y = bed.y + bed.h + bed.drop * (u / len + 0.5);
    return x ? [u, y, v] : [-v, y, -u];
  });
}
/** Where hoses join a bed: water in, water out, air. */
export function bedPorts(b: BedSpec): { in: P3; out: P3; air: P3 } {
  const X = b.w / 2, Z = b.d / 2;
  if (b.system === "nft") {
    const top = b.y + b.h + b.drop + 1;
    return b.along === "x" ? { in: [X - 3, top, Z - 2], out: [3 - X, b.y - 4, Z * 0.5], air: [0, 0, 0] } : { in: [2 - X, top, 3 - Z], out: [-X * 0.5, b.y - 4, Z - 3], air: [0, 0, 0] };
  }
  if (b.system === "flood") return { in: [16 - X, b.y - 1.5, Math.min(9, Z * 0.4)], out: [16 - X, b.y - 1.5, -Math.min(9, Z * 0.4)], air: [0, 0, 0] };
  const rim = b.y + b.h + 1;
  return { in: b.system === "aero" ? [-X, b.y + b.h * 0.45, Z * 0.25] : [2 - X, rim, Z * 0.25], out: [-X, b.y + 4, -Z * 0.25], air: [2 - X, rim, Z * 0.6] };
}
/** The buckets in the order the water passes them: row by row, there and back. */
export function snake(count: number, cols: number): number[] {
  const out: number[] = [];
  for (let r = 0; r * cols < count; r++) {
    const row = Array.from({ length: Math.min(cols, count - r * cols) }, (_, i) => r * cols + i + 1);
    out.push(...(r % 2 ? row.reverse() : row));
  }
  return out;
}

export function buildSpec(settings: Settings, eq: Equipment, decor: Holiday | "" = ""): Spec {
  const { w, d, h } = settings.tent, P = settings.plants;
  const hidden = new Set([...settings.hidden, ...eq.devices.filter((x) => isHidden(settings, x)).map((x) => x.id)]);
  const items: Item[] = [], links: Link[] = [];
  const floor = new Floor(w, d);
  const devices = eq.devices.filter((x) => !hidden.has(x.id));
  const of = (k: Device["kind"]) => devices.filter((x) => x.kind === k);
  const put = (it: Omit<Item, "place" | "build"> & { place: Place }): Item => {
    const was = settings.pos[it.id], p = was && it.moves.xz ? { ...was } : was && it.moves.y ? { ...it.place, y: was.y } : { ...it.place };
    if (!it.moves.y) p.y = it.place.y;
    p.y = clamp(p.y, 0, it.duct ? h + OVERHEAD : Math.max(h, it.place.y));
    const { id: _i, place: _p, devices: _d, moves: _m, tied: _t, ...shape } = it;
    const item: Item = { ...it, place: p, build: JSON.stringify(shape) };
    items.push(item);
    return item;
  };
  const ALL = { xz: true, y: true, turn: true }, FLOOR = { xz: true, y: false, turn: true }, FIXED = { xz: false, y: false, turn: false };

  // ── plants ──────────────────────────────────────────────────────────────────
  const sys = P.system, probes = eq.devices.filter((x) => x.kind === "soil"), count = plantCount(settings, probes.length);
  const bed = bedFor(settings, count), cups = !!bed && inCups(sys), bucket = sys === "dwc" || sys === "rdwc";
  const baseY = bed ? (cups ? bed.y + bed.h + bed.drop : bed.y + 1.4) : P.base === "table" ? Math.min(P.baseHeight, h - 60) : P.base === "tray" ? 3 : 0;
  const [gc, gr] = gridFor(count, w - 6, d - 6);
  const pts: P3[] = cups ? cupPlaces(bed, count) : gridPoints(count, w - 6, d - 6).map(([x, z]) => [x, baseY, z]);
  let cell = Math.min((w - 6) / gc, (d - 6) / gr);
  if (sys === "nft") {
    const x = bed!.along === "x", n = bed!.lanes.length;
    cell = Math.min(((x ? bed!.w : bed!.d) - 10) / Math.ceil(count / n), (x ? bed!.d : bed!.w) / n);
  }
  const vessel: PotKind = bucket ? "bucket" : P.pot;
  // Buckets leave room for the pipes between them, trays for their rim.
  const most = sys === "rdwc" ? cell * 0.38 : sys === "valve" ? Math.max(cell * 0.3, Math.min(cell * 0.47, cell / 2 - 4)) : cell * 0.47;
  const r = cups ? clamp(Math.min(cell * 0.16, sys === "nft" ? bed.wide / 2 - 0.8 : 9), Math.min(0.8, cell * 0.47), 4.2) : Math.min(potRadius(vessel, P.litres), most);
  const potH = cups ? 0 : r * 2 * POT_TALL[vessel];
  const ripe = P.stage >= 0 ? P.stage / 100 : eq.plan ?? 0.5, net = P.net ? clamp(P.netHeight, baseY + potH + 2, h - 12) : 0;
  if (bed) put({ id: "bed", kind: "bed", devices: [], moves: FIXED, place: { x: 0, y: 0, z: 0, ry: 0 }, bed });
  // Where they really stand: the user may have moved them.
  const feet = pts.map(([x, , z], i): [number, number] => { const s = cups ? undefined : settings.pos[`pot:${i + 1}`]; return s ? [s.x, s.z] : [x, z]; });
  pts.forEach(([x, y, z], i) => {
    const n = i + 1, mine = probes.filter((_, k) => k % count === i);
    const { kind, strain } = plantOf(P, n), most = tallOf(kind);
    // The plant never grows through the roof, nor higher than its kind does.
    const tall = clamp(Math.min(P.heights[String(n)] ?? P.height, most || Infinity), 5, Math.max(5, h - baseY - potH - 8));
    put({
      id: `pot:${n}`, kind: "pot", devices: mine.filter((q) => !hidden.has(q.id)), moves: cups ? FIXED : { xz: true, y: false, turn: true },
      place: { x, y, z, ry: 0 },
      pot: {
        n, pot: vessel, color: P.color, r, h: potH, plant: kind, strain, height: tall, flat: P.flat, ripe: Math.round(ripe * 10) / 10,
        spread: Math.round(clamp(cell * 0.56, 8, 70)), detail: count < 5 ? 2 : count < 13 ? 1 : 0, net: net ? Math.round(net - y - potH * 0.9) : 0, room: roomOf(i, feet, w, d, clamp(cell * 0.64, 6, 70)), probes: mine.length, soil: mine[0]?.substrate ?? "",
        site: cups ? "cup" : bucket ? "bucket" : "pot", tray: sys === "valve" ? clamp(cell / 2 - r - 0.3, 0.6, 3.5) : 0,
        roots: kind === "none" ? 0 : Math.round(bucket ? potH * 0.55 : sys === "raft" ? bed!.h * 0.6 : sys === "aero" ? bed!.h * 0.62 : 0),
      },
    });
  });
  if (bed) floor.block({ x: 0, z: 0, w, d });
  else for (const it of items) floor.block({ x: it.place.x, z: it.place.z, w: r * 2, d: r * 2 });

  // ── lights ──────────────────────────────────────────────────────────────────
  const lights = of("light"), [lc, lr] = gridFor(Math.max(1, lights.length), w, d);
  const spots = gridPoints(lights.length, w, d);
  const canopy = baseY + potH + Math.max(0, ...items.map((i) => i.pot?.height ?? 0));
  const hang = settings.light.height > 0 ? settings.light.height : Math.max(canopy + 30, h - 45);
  lights.forEach((dev, i) => {
    const spec = lightSpec(settings.light.models[dev.id] || settings.light.model, w / lc, d / lr);
    put({
      id: dev.id, kind: "light", devices: [dev], moves: ALL, light: spec,
      place: { x: spots[i][0], y: clamp(hang, 20, h - 8), z: spots[i][1], ry: 0 },
    });
  });

  // ── air: fans, exhaust ──────────────────────────────────────────────────────
  const fans = devices.filter((x) => x.kind === "fan" || x.load === "fan");
  const corners: [number, number][] = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
  fans.forEach((dev, i) => {
    const fan = settings.fans[dev.id] ?? "clip", [sx, sz] = corners[i % 4];
    let place: Place;
    if (isStanding(fan)) {
      place = floor.inside(FOOT[fan]) ?? { ...floor.outside(1, FOOT[fan]), ry: -Math.PI / 2 };
      if (fan === "pedestal") place.y = Math.min(110, h * 0.6);
    } else {
      // On a pole in the corner, so far from it that the head can swing; a wall fan flat on the side wall. Below the lamp.
      const { r } = FANS[fan], y = clamp(Math.min(h * (0.72 - 0.16 * (Math.floor(i / 4) % 3)), hang - r - 5), Math.min(30, h / 2), h - 15);
      const x = sx * Math.max(0, w / 2 - r - 1.8), z = sz * Math.max(0, d / 2 - r - 1.8);
      place = fan === "wall" ? { x: sx * Math.max(0, w / 2 - WALL_FAN), y, z: sz * d * 0.18, ry: -sx * (Math.PI / 2) } : { x, y, z, ry: Math.atan2(-x, -z) };
    }
    put({ id: dev.id, kind: "fan", devices: [dev], moves: ALL, fan, place });
  });
  const blowers = devices.filter((x) => x.kind === "blower" || x.load === "exhaust");
  blowers.forEach((dev, i) => {
    const side = i % 2 ? -1 : 1, down = Math.floor(i / 2) * 30;
    // The fan body lies along x near the back wall; its duct leaves through the roof
    // on the outer side, the filter fills what room is left towards the middle.
    const look = lookOf("blower", settings.looks[dev.id]), off = Math.min(w / 2 - 32, w * 0.24), room = Math.min(30, w / 2 + off - 14 - (LONGER[look] ?? 0)), end = `duct:${dev.id}`, ducted = !hidden.has(end);
    const fan = put({
      id: dev.id, kind: "blower", devices: [dev], moves: ALL, look, filter: settings.filter && room >= 12 ? Math.round(room) : 0, ducted,
      place: { x: side * off, y: Math.max(Math.min(40, h * 0.7), h - 18 - down), z: -d / 2 + Math.min(15, d / 4), ry: side > 0 ? 0 : Math.PI },
    });
    if (ducted) put({ id: end, kind: "duct", devices: [dev], moves: { xz: true, y: true, turn: false }, duct: settings.duct, of: dev.id, tied: !settings.pos[end], place: ductHome(fan.place, settings.tent) });
  });

  // ── sensors ─────────────────────────────────────────────────────────────────
  of("air").forEach((dev, i) => put({
    id: dev.id, kind: "air", devices: [dev], moves: ALL,
    place: { x: w * (0.18 + 0.12 * (i % 3)) * (i % 2 ? -1 : 1), y: clamp(Math.min(canopy + 12, hang - 14), 25, h - 15), z: d * 0.12 * (i - 0.5), ry: 0 },
  }));
  of("ppfd").forEach((dev, i) => put({
    id: dev.id, kind: "ppfd", devices: [dev], moves: ALL,
    place: { x: -w * 0.08 * (i + 1), y: clamp(Math.min(canopy + 3, hang - 10), 10, h - 15), z: d * 0.05, ry: 0 },
  }));

  // ── water and air: tank, pumps, pipes ───────────────────────────────────────
  const loads = devices.filter((x) => x.kind === "load" && x.load !== "fan" && x.load !== "exhaust" && x.load !== "camera");
  const shape = (x: Device): { look: string; foot: [number, number]; info: ReturnType<typeof lookInfo> } => { const model = x.kind === "load" ? x.load! : x.kind, look = lookOf(model, settings.looks[x.id]); return { look, foot: sizeOf(model, look), info: lookInfo(model, look) }; };
  const pumps = loads.filter((x) => x.load === "pump"), airs = loads.filter((x) => x.load === "airpump"), water = devices.filter((x) => x.kind === "water");
  const wet = sys !== "pots", T = settings.tank, find = (id: string) => items.find((i) => i.id === id);
  const helped = loads.some((x) => { const { info } = shape(x); return !!info?.ports || (info?.spot === "rim" && x.load !== "feeder"); }) || (water.length > 0 && !["dwc", "raft"].includes(sys)), ports = bed && bedPorts(bed);
  let tank: Item | null = null, room = FOOT.tank;
  if (!hidden.has("tank") && (T.show === "yes" || (T.show === "auto" && (pumps.length > 0 || helped || FROM_TANK.includes(sys))))) {
    const air = airs.length > 0 && sys !== "dwc" && sys !== "raft";
    const tankSpec = { kind: T.kind, litres: T.litres, air }, size = tankSize(tankSpec);
    room = [size.w + 6, size.d + 6];
    tank = put({ id: "tank", kind: "tank", devices: water, moves: FLOOR, place: floor.beside(room), tank: tankSpec });
  } else if (water.length) {
    // Without a tank the readings belong to the water the roots are in.
    const it = find("bed") ?? (bucket ? find("pot:1") : undefined);
    if (it) it.devices = [...water, ...it.devices];
  }
  const order = snake(count, gc), first = `pot:${order[0]}`;
  /** From a pump (or straight from the tank when no pump is known) to where the water goes. */
  const feed = (from: string, device: string, pots: number[]): void => {
    if (ports) links.push({ from, to: "bed", kind: "hose", device, at: ports.in });
    else if (sys === "rdwc") links.push({ from, to: first, kind: "hose", device, low: 6 });
    else for (const n of pots) links.push({ from, to: `pot:${n}`, kind: "hose", device, ...(sys === "valve" ? { low: 2.2 } : {}) });
  };
  const all = pts.map((_, i) => i + 1), beside = tank !== null || wet, serves = (x: Device): number[] => (x.pots?.length ? x.pots.filter((n) => n <= count) : all);
  // One row before the tank, in the order of the plants they serve: their hoses never cross.
  const helpers = loads.filter((x) => x.load === "pump" || (x.load === "airpump" && beside) || x.load === "doser");
  const rank = (x: Device): number => (x.load === "pump" ? Math.min(...serves(x), 99) : x.load === "airpump" && (bucket || sys === "raft") ? Math.min(...airs.map((_, i) => i + 1).filter((i) => airs[i % airs.length] === x), 99) + 0.5 : -1);
  const stands = new Map<string, Place>();
  for (const x of [...helpers].sort((p, q) => rank(q) - rank(p) || helpers.indexOf(q) - helpers.indexOf(p))) stands.set(x.id, tank ? floor.before(shape(x).foot) : floor.beside(shape(x).foot));
  pumps.forEach((dev) => {
    put({ id: dev.id, kind: "device", model: "pump", look: shape(dev).look, devices: [dev], moves: FLOOR, place: stands.get(dev.id)! });
    if (tank) links.push({ from: "tank", to: dev.id, kind: "hose", device: dev.id });
    feed(dev.id, dev.id, serves(dev));
  });
  if (tank && !pumps.length && FROM_TANK.includes(sys)) feed("tank", "", all);
  if (sys === "rdwc") {
    for (let i = 1; i < order.length; i++) links.push({ from: `pot:${order[i - 1]}`, to: `pot:${order[i]}`, kind: "pipe", device: PUMPS, low: 6 });
    if (tank) links.push({ from: `pot:${order[order.length - 1]}`, to: "tank", kind: "pipe", device: PUMPS, low: 6 });
  } else if (tank && ports && (sys !== "raft" || pumps.length)) links.push({ from: "bed", to: "tank", kind: "pipe", device: PUMPS, at: ports.out });
  else if (tank && !bed && T.back && P.base !== "none") links.push({ from: "tray", to: "tank", kind: "pipe", device: PUMPS, at: [8 - w / 2, Math.max(1.2, baseY - 1.5), -Math.min(14, d * 0.2)] });
  for (const dev of loads) {
    const model = dev.load as LoadModel, { look, foot, info } = shape(dev);
    if (model === "pump" || info?.spot !== "water" || (model === "airpump" && !beside)) continue;
    put({ id: dev.id, kind: "device", model, look, devices: [dev], moves: FLOOR, place: stands.get(dev.id) ?? floor.beside(foot, tank ? 22 + room[0] : 14) });
    if (model !== "airpump") { if (tank && info.ports) links.push({ from: dev.id, to: "tank", kind: "hose", device: dev.id }); continue; }
    if (sys === "raft") links.push({ from: dev.id, to: "bed", kind: "air", device: dev.id, at: ports!.air });
    else if (tank && sys !== "dwc") links.push({ from: dev.id, to: "tank", kind: "air", device: dev.id });
    // Several air pumps share the buckets.
    if (bucket) for (const n of all) if (n % airs.length === airs.indexOf(dev)) links.push({ from: dev.id, to: `pot:${n}`, kind: "air", device: dev.id });
  }

  /** A place on the rim of a tank, its front first: zero at the rim, facing out. */
  const rim = (t: Item | null | undefined, n: number): Place | null => {
    if (!t) return null;
    const spec = t.tank, glass = t.model === "fishtank" && t.look === "glass", size = spec ? tankSize(spec) : glass ? { w: 80, h: 84, d: 40 } : { w: 94, h: 57, d: 94 };
    const top = t.place.y + size.h + (spec ? (spec.kind === "ibc" ? 13 : spec.kind === "box" ? 4 : 3) : 0), side = [0.3, -0.3, 0, 0.16, -0.16][n % 5], c = Math.cos(t.place.ry), s = Math.sin(t.place.ry);
    const isRound = spec ? spec.kind === "drum" || spec.kind === "bucket" : !glass, a = side * 2.4, x = isRound ? Math.sin(a) * (size.w / 2 + 1) : side * (size.w - 8), z = isRound ? Math.cos(a) * (size.d / 2 + 1) : size.d / 2 + 1.6;
    return { x: t.place.x + x * c + z * s, y: Math.round(top), z: t.place.z - x * s + z * c, ry: t.place.ry + (isRound ? a : 0) };
  };

  // ── climate and everything else on the floor: the pieces of wall first, one row behind the rest ──
  const climate = [...devices.filter((x) => x.kind === "heater" || x.kind === "humidifier" || x.kind === "dehumidifier"), ...loads.filter((x) => x.load !== "pump" && !items.some((i) => i.id === x.id))];
  const walls = new Map(climate.filter((x) => shape(x).info?.spot === "wall").map((x): [string, Place] => [x.id, floor.wall(shape(x).foot)]));

  // ── controllers ─────────────────────────────────────────────────────────────
  of("panel").forEach((dev, i) => put({
    id: dev.id, kind: "panel", devices: [dev], moves: ALL,
    place: { x: w / 2 + 3, y: Math.min(125, h * 0.68), z: d / 2 - 16 - i * 26, ry: Math.PI / 2 },
  }));
  for (const dev of devices.filter((x) => x.kind === "strip" || x.kind === "station")) {
    const kind = dev.kind as "strip" | "station", at = floor.outside(1, kind === "strip" ? [14, 50] : FOOT.station);
    put({ id: dev.id, kind, devices: [dev], moves: ALL, outlets: dev.outlets?.length ?? 1, place: { ...at, ry: kind === "strip" ? -Math.PI / 2 : Math.PI / 2 } });
  }

  // ── what stands inside or beside the tent, hangs in it or on something ──────
  const nth = new Map<string, number>(), next = (k: string): number => { const n = nth.get(k) ?? 0; nth.set(k, n + 1); return n; }, panels = of("panel").length;
  let bar = 0, ring = "";
  for (const dev of climate) {
    const model = (dev.kind === "load" ? dev.load : dev.kind) as LoadModel;
    const { look, foot, info } = shape(dev);
    if (model === "light" && look === "bar") {
      // An extra light: a slim bar hung between the plants.
      put({ id: dev.id, kind: "device", model, look, devices: [dev], moves: ALL, place: { x: 0, y: baseY + potH + 14, z: (bar++ % 2 ? -1 : 1) * d * 0.22 * bar / 2, ry: 0 } });
      continue;
    }
    if (model === "co2") {
      // Cylinders stand outside, away from the heat of the lamps; one ring serves them all.
      const { bottles, kg, ring: spread } = settings.co2, gas = { bottles, kg }, { foot } = gasSize(gas);
      put({ id: dev.id, kind: "device", model, devices: [dev], moves: FLOOR, gas, place: { ...floor.outside(1, [foot[0] + 4, foot[1] + 4]), ry: 0 } });
      if (!spread) continue;
      const id = `ring:${dev.id}`;
      if (!ring && !hidden.has(id)) put({ id: (ring = id), kind: "ring", devices: [dev], of: dev.id, moves: { xz: false, y: true, turn: false }, ring: { w: Math.round(w * 0.6), d: Math.round(d * 0.6) }, place: { x: 0, y: clamp(Math.min(canopy + 14, hang - 9), 20, h - 8), z: 0, ry: 0 } });
      if (ring) links.push({ from: dev.id, to: ring, kind: "air", device: dev.id });
      continue;
    }
    // Whatever has hoses to the tank stands on its side, the rest where there is room.
    const beside1 = (): Place => (tank && info?.ports ? floor.beside(foot) : floor.around(foot, info?.ports ? 0 : 0.35)), fish = find(loads.find((x) => x.load === "fishtank")?.id ?? "");
    let place: Place | null = null;
    switch (info?.spot) {
      case "in": place = floor.inside(foot); break;
      // What belongs to the fish hangs on their tank, the rest on that of the feed.
      case "rim": place = rim(model === "feeder" && fish ? fish : tank ?? fish, next(model === "feeder" && fish ? "fish" : "rim")); break;
      case "pot": {
        const n = next("pot"), pot = find(`pot:${(n % Math.max(1, count)) + 1}`), a = 0.7 + n * 2.1;
        if (pot?.pot) place = { x: pot.place.x + Math.sin(a) * pot.pot.r * 0.62, y: Math.round(pot.place.y + pot.pot.h * 0.92), z: pot.place.z + Math.cos(a) * pot.pot.r * 0.62, ry: 0 };
        break;
      }
      case "hang": {
        const n = next("hang"), s = n % 2 ? -1 : 1;
        if (model === "dryer") { const o = floor.outside(-1, foot); place = { ...o, y: Math.max(104, h - 4) }; }
        else if (model === "light") place = { x: 0, y: clamp(hang + 2, 20, h - 6), z: lights.length ? s * Math.max(0, Math.min(d * 0.3, d / 2 - foot[1] / 2 - 2)) : 0, ry: 0 };
        else place = { x: s * w * (0.2 + 0.1 * (n % 3)), y: clamp(model === "sulfur" ? canopy + 46 : canopy + 20, 25, h - 8), z: d * (0.3 - 0.14 * (n % 4)), ry: 0 };
        break;
      }
      case "roof": { const n = next("roof"); place = { x: (n % 2 ? -0.3 : 0.3) * w, y: h - 1.6, z: d * 0.26, ry: 0 }; break; }
      case "wall": place = { ...walls.get(dev.id)!, y: info.y ?? 0 }; break;
      case "pole": { const n = panels + next("pole"); place = { x: w / 2 + 1.4, y: Math.min(118, h * 0.66), z: d / 2 - 16 - n * 26, ry: Math.PI / 2 }; break; }
      default:
    }
    if (info?.ducts) { const p = floor.around(foot, Math.PI / 2); place = { ...p, ry: Math.sign(p.x || 1) * p.ry }; } // its long side along the tent
    const it = put({ id: dev.id, kind: "device", model, look, devices: [dev], moves: ALL, place: place ?? beside1() });
    if (info?.ducts) for (const [side, mouth] of Object.entries(info.ducts)) {
      const end = `duct:${dev.id}:${side}`;
      put({ id: end, kind: "duct", devices: [dev], moves: { xz: true, y: true, turn: false }, duct: settings.duct, mouth, of: dev.id, tied: !settings.pos[end], place: ductHome(it.place, settings.tent, mouth) });
    }
  }
  devices.filter((x) => x.kind === "camera" || x.load === "camera").forEach((dev, i) => {
    const sx = i % 2 ? -1 : 1, x = sx * (w / 2 - 6), z = d / 2 - 6;
    put({ id: dev.id, kind: "camera", devices: [dev], moves: ALL, place: { x, y: Math.max(30, h - 32 - Math.floor(i / 2) * 20), z, ry: Math.atan2(-x, -z) } });
  });
  for (const dev of devices) {
    if (dev.feed && !hidden.has(dev.feed) && items.some((i) => i.id === dev.feed)) links.push({ from: dev.feed, to: dev.id, kind: "cable", device: dev.id });
  }
  // ── holiday decorations ─────────────────────────────────────────────────────
  if (decor) {
    const scale = clamp(Math.max(w, d) / 120, 0.75, 1.5);
    PIECES[decor].forEach(([pw, pd, ph], i) => {
      const n = i + 1, id = `decor:${decor}:${n}`;
      if (hidden.has(id)) return;
      const f = i ? Math.min(scale, 1.2) : Math.min(scale, Math.max(0.5, (h * 0.62) / ph)), size: [number, number] = [Math.round(pw * f), Math.round(pd * f)];
      const at = i ? floor.front(size, (i === 1 ? -0.2 : 0.26) * w) : floor.clear(size);
      put({ id, kind: "decor", devices: [], moves: FLOOR, decor: { name: decor, n, w: size[0], d: size[1], h: Math.round(ph * f) }, place: { ...at, ry: 0.3 } });
    });
  }
  return { tent: { ...settings.tent }, baseY, base: bed ? "none" : P.base, net, items, links, decor };
}
