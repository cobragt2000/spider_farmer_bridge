// Settings of <spider-tent-3d-card>: what the user chose (tent, lights, plants,
// watering, outlet loads, extra devices, positions). Everything read back from
// card_options / localStorage / YAML goes through `sanitize`, so an old, foreign
// or damaged blob can never break the scene: unknown keys are dropped, numbers
// are clamped, lists are capped.
//
// Lengths are centimetres. x runs along the tent's width, z along its depth
// (towards the door), y up; the tent's centre on the floor is the origin.
import { lightOf } from "../ppfd/lights";
import { DECORS, type Decor } from "./decor";

export const TENT_STYLES = ["dark", "light", "room"] as const;
/**
 * How the plants are grown: pots; pots in trays that fill by themselves; a bubbling
 * bucket each; buckets joined by pipes; channels with a film of water; a table that is
 * flooded and drains; a raft on one tub; a closed box with a mist on the roots.
 */
export const SYSTEMS = ["pots", "valve", "dwc", "rdwc", "nft", "flood", "raft", "aero"] as const;
export const PLANT_KINDS = [
  "flower", "veg", "tomato", "pepper", "chilli", "aubergine", "cucumber", "strawberry", "lettuce", "redLettuce", "kale", "basil", "mint",
  "orchid", "monstera", "cactus", "sprouts", "mushrooms", "seedling", "none",
] as const;
/** Varieties of the flowering plant: they differ in shape and colour. */
export const STRAIN_KINDS = ["hybrid", "indica", "sativa", "purple", "white", "auto"] as const;
export const POT_KINDS = ["fabric", "plastic", "square", "bucket", "block"] as const;
export const BASES = ["none", "tray", "table"] as const;
export const TANK_KINDS = ["box", "drum", "can", "bucket", "ibc"] as const;
/** Clip fans hold on to a pole of the tent; "axial" is the square kind known from computers. */
export const FAN_KINDS = ["clip", "clip20", "mini", "axial", "wall", "pedestal", "tower", "box", "floor"] as const;
/** Duct of the exhaust fan: black, black and padded against noise, bare aluminium. */
export const DUCT_KINDS = ["black", "quiet", "alu"] as const;
/** Colour of pots that hold soil. */
export const POT_COLORS = ["black", "beige", "white"] as const;
/** Sizes of CO₂ cylinders (kg of gas). */
export const CYLINDER_KG = [2, 5, 10, 20] as const;
export const QUALITIES = ["auto", "low", "high"] as const;
/** What can be plugged into an outlet or added by hand. */
export const LOAD_KINDS = [
  "pump", "heater", "humidifier", "dehumidifier", "ac", "fan", "exhaust", "light",
  "co2", "purifier", "airpump", "chiller", "doser", "camera", "other",
  "sulfur", "waterheater", "uv", "osmosis", "filter", "mixer", "meter", "valve", "fishtank", "fishfilter", "feeder",
  "worms", "brewer", "cones", "tensiometer", "sprayer", "trap", "propagator", "cloner",
  "controller", "sensor", "ups", "safety", "dryer", "scale", "trimmer",
] as const;

export type TentStyle = (typeof TENT_STYLES)[number];
export type System = (typeof SYSTEMS)[number];
export type PlantKind = (typeof PLANT_KINDS)[number];
export type StrainKind = (typeof STRAIN_KINDS)[number];
/** What a single pot can hold instead of what the others do: a kind of plant or a variety of the flowering one. */
export type PotPlant = PlantKind | StrainKind;
export type PotKind = (typeof POT_KINDS)[number];
export type BaseKind = (typeof BASES)[number];
export type TankKind = (typeof TANK_KINDS)[number];
export type FanKind = (typeof FAN_KINDS)[number];
export type DuctKind = (typeof DUCT_KINDS)[number];
export type PotColor = (typeof POT_COLORS)[number];
export type Quality = (typeof QUALITIES)[number];
export type LoadKind = (typeof LOAD_KINDS)[number];

export interface Place { x: number; y: number; z: number; ry: number }
export interface OutletSetting { kind: LoadKind | "auto" | "none"; pots: number[] }
export interface ExtraSetting { id: string; kind: LoadKind; entity: string; name: string }

export interface Settings {
  tent: { w: number; d: number; h: number; style: TentStyle };
  light: { model: string; height: number; models: Record<string, string> };
  plants: {
    system: System;
    /** Channels of the "nft" system, 0 = automatic. */
    channels: number;
    /** 0 = automatic (one per soil probe, else by floor area). */
    count: number;
    kind: PlantKind; strain: StrainKind; flat: boolean; height: number;
    /** Pots with another plant than the rest: number -> plant. */
    mix: Record<string, PotPlant>;
    /** Ripeness 0…100, -1 = from the running planting plan. */
    stage: number;
    pot: PotKind; color: PotColor; litres: number; base: BaseKind; baseHeight: number;
    net: boolean; netHeight: number;
    /** Heights of single plants: plant number -> cm. */
    heights: Record<string, number>;
  };
  fans: Record<string, FanKind>;
  filter: boolean;
  duct: DuctKind;
  tank: {
    show: "auto" | "yes" | "no"; kind: TankKind; litres: number;
    /** What drips from pots on a tray or table runs back into the tank. */
    back: boolean;
    /** Entities with the readings of the water. */
    level: string; ph: string; ec: string; temp: string;
  };
  /**
   * The CO₂ supply: its cylinders, what flows through the open valve (L/min, 0 = not
   * known), the reading of the tent above which it warns (ppm), and the ring over the plants.
   */
  co2: { bottles: number; kg: number; flow: number; limit: number; ring: boolean };
  outlets: Record<string, OutletSetting>;
  extras: ExtraSetting[];
  /** Which look a device has: its id -> one of the looks of its kind (catalog.ts). */
  looks: Record<string, string>;
  hidden: string[];
  /** Devices to show although their port looks empty. */
  shown: string[];
  pos: Record<string, Place>;
  labels: boolean; air: boolean; quality: Quality;
  /** Holiday decorations. */
  decor: Decor;
}

export const MAX_PLANTS = 36;
export const MAX_EXTRAS = 16;
export const MAX_CHANNELS = 12;
export const MAX_CYLINDERS = 4;
/** How far above the tent a duct may end (cm). */
export const OVERHEAD = 60;
const MAX_KEYS = 160;

/** Common tent footprints, cm (width x depth x height). */
export const TENT_PRESETS: readonly (readonly [number, number, number])[] = [
  [60, 60, 160], [70, 70, 160], [80, 80, 160], [90, 90, 180], [100, 100, 200], [120, 60, 180], [120, 120, 200],
  [150, 150, 200], [240, 120, 200], [240, 240, 200], [300, 150, 200], [300, 300, 200],
];

export function defaultSettings(): Settings {
  return {
    tent: { w: 120, d: 120, h: 200, style: "dark" },
    light: { model: "", height: 0, models: {} },
    plants: {
      system: "pots", channels: 0, count: 0, kind: "flower", strain: "hybrid", mix: {}, flat: false, height: 60, stage: -1, pot: "fabric", color: "black", litres: 11,
      base: "none", baseHeight: 40, net: false, netHeight: 60, heights: {},
    },
    fans: {}, filter: true, duct: "black",
    tank: { show: "auto", kind: "box", litres: 50, back: false, level: "", ph: "", ec: "", temp: "" },
    co2: { bottles: 1, kg: 10, flow: 0, limit: 2000, ring: true },
    outlets: {}, extras: [], looks: {}, hidden: [], shown: [], pos: {},
    labels: true, air: true, quality: "auto", decor: "none",
  };
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const rec = (v: unknown): Rec => (isRec(v) ? v : {});
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function num(v: unknown, dflt: number, lo: number, hi: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? clamp(n, lo, hi) : dflt;
}
function pick<T extends string>(v: unknown, list: readonly T[], dflt: T): T {
  return list.includes(v as T) ? (v as T) : dflt;
}
const whole = (v: unknown, lo: number, hi: number): number => Math.round(num(v, 0, lo, hi)) || 0;
const flag = (v: unknown, dflt: boolean): boolean => (typeof v === "boolean" ? v : dflt);
const text = (v: unknown, max = 120): string => (typeof v === "string" ? v.slice(0, max) : "");
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;
export const entityText = (v: unknown): string => (typeof v === "string" && ENTITY.test(v) ? v : "");
/** Own keys that are safe to copy into a plain object. */
const entries = (v: unknown): [string, unknown][] =>
  Object.entries(rec(v)).filter(([k]) => k.length <= 60 && k !== "__proto__" && k !== "constructor").slice(0, MAX_KEYS);
/** Another plant in single pots: { number: a kind of plant or a variety of the flowering one }. */
function mixOf(v: unknown): Record<string, PotPlant> {
  const all: readonly string[] = [...PLANT_KINDS, ...STRAIN_KINDS];
  return Object.fromEntries(entries(v).filter(([k, x]) => /^\d{1,2}$/.test(k) && +k >= 1 && +k <= MAX_PLANTS && all.includes(x as string)) as [string, PotPlant][]);
}
const modelText = (v: unknown): string => (typeof v === "string" && lightOf(v) ? v : "");

export function sanitize(raw: unknown, base: Settings = defaultSettings()): Settings {
  const r = rec(raw), t = rec(r.tent), l = rec(r.light), p = rec(r.plants), k = rec(r.tank), g = rec(r.co2);
  const h = num(t.h, base.tent.h, 60, 400);
  const out: Settings = {
    tent: {
      w: num(t.w, base.tent.w, 40, 600), d: num(t.d, base.tent.d, 40, 600), h,
      style: pick(t.style, TENT_STYLES, base.tent.style),
    },
    light: {
      model: "model" in l ? modelText(l.model) : base.light.model,
      height: num(l.height, base.light.height, 0, 400), models: {},
    },
    plants: {
      system: pick(p.system, SYSTEMS, base.plants.system), channels: Math.round(num(p.channels, base.plants.channels, 0, MAX_CHANNELS)),
      count: Math.round(num(p.count, base.plants.count, 0, MAX_PLANTS)),
      kind: pick(p.kind, PLANT_KINDS, base.plants.kind), strain: pick(p.strain, STRAIN_KINDS, base.plants.strain), mix: mixOf(p.mix), flat: flag(p.flat, base.plants.flat),
      height: num(p.height, base.plants.height, 5, 300), stage: num(p.stage, base.plants.stage, -1, 100),
      pot: pick(p.pot, POT_KINDS, base.plants.pot), color: pick(p.color, POT_COLORS, base.plants.color), litres: num(p.litres, base.plants.litres, 0.5, 100),
      base: pick(p.base, BASES, base.plants.base), baseHeight: num(p.baseHeight, base.plants.baseHeight, 10, 150),
      net: flag(p.net, base.plants.net), netHeight: num(p.netHeight, base.plants.netHeight, 10, 350), heights: {},
    },
    fans: {}, filter: flag(r.filter, base.filter), duct: pick(r.duct, DUCT_KINDS, base.duct),
    tank: {
      show: pick(k.show, ["auto", "yes", "no"] as const, base.tank.show), kind: pick(k.kind, TANK_KINDS, base.tank.kind),
      litres: num(k.litres, base.tank.litres, 1, 2000), back: flag(k.back, base.tank.back),
      level: entityText(k.level), ph: entityText(k.ph), ec: entityText(k.ec), temp: entityText(k.temp),
    },
    co2: {
      bottles: Math.round(num(g.bottles, base.co2.bottles, 1, MAX_CYLINDERS)), kg: CYLINDER_KG.find((x) => x === num(g.kg, 0, 0, 99)) ?? base.co2.kg,
      flow: Math.round(num(g.flow, base.co2.flow, 0, 60) * 10) / 10, limit: Math.round(num(g.limit, base.co2.limit, 400, 5000)), ring: flag(g.ring, base.co2.ring),
    },
    outlets: {}, extras: [], looks: {}, hidden: [], shown: [], pos: {},
    labels: flag(r.labels, base.labels), air: flag(r.air, base.air), quality: pick(r.quality, QUALITIES, base.quality),
    decor: pick(r.decor, DECORS, base.decor),
  };
  for (const [id, v] of entries(l.models)) { const m = modelText(v); if (m) out.light.models[id] = m; }
  for (const [n, v] of entries(p.heights)) if (/^\d{1,2}$/.test(n)) out.plants.heights[n] = num(v, base.plants.height, 5, 300);
  for (const [id, v] of entries(r.fans)) out.fans[id] = pick(v, FAN_KINDS, "clip");
  for (const [id, v] of entries(r.looks)) if (typeof v === "string" && /^[a-z0-9]{1,16}$/.test(v)) out.looks[id] = v;
  for (const [id, v] of entries(r.outlets)) {
    const o = rec(v);
    const pots = Array.isArray(o.pots) ? o.pots : [];
    out.outlets[id] = {
      kind: pick(o.kind, ["auto", "none", ...LOAD_KINDS] as const, "auto"),
      pots: [...new Set(pots.map((n) => Math.round(num(n, 0, 0, MAX_PLANTS))).filter((n) => n > 0))],
    };
  }
  const seen = new Set<string>();
  for (const v of Array.isArray(r.extras) ? r.extras : []) {
    if (out.extras.length >= MAX_EXTRAS) break;
    const e = rec(v), id = text(e.id, 20);
    if (!/^[a-z0-9]+$/.test(id) || seen.has(id) || !LOAD_KINDS.includes(e.kind as LoadKind)) continue;
    seen.add(id);
    out.extras.push({ id, kind: e.kind as LoadKind, entity: entityText(e.entity), name: text(e.name, 40) });
  }
  const keys = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 60))].slice(0, MAX_KEYS) : []);
  out.hidden = keys(r.hidden); out.shown = keys(r.shown);
  for (const [id, v] of entries(r.pos)) {
    const o = rec(v);
    // Whole centimetres and hundredths of a radian: the stored value stays short.
    out.pos[id] = { x: whole(o.x, -900, 900), y: whole(o.y, 0, 400 + OVERHEAD), z: whole(o.z, -900, 900), ry: Math.round(num(o.ry, 0, -7, 7) * 100) / 100 };
  }
  return out;
}

/** Height of the default pot. */
const POT_CM = 26;
/**
 * First-run defaults taken from the PPFD card's saved settings (same panel): most
 * users already entered their tent, light and plant count there.
 */
export function fromPpfd(raw: unknown, base: Settings = defaultSettings()): Settings {
  const b = rec(raw);
  const w = num(b.tW, 0, 0, 6) * 100, d = num(b.tL, 0, 0, 6) * 100, h = num(b.tH, 0, 0, 4) * 100;
  if (w < 40 || d < 40 || h < 60) return base;
  // Both are measured from the floor there.
  const hin = num(b.hin, 0, 0, 157) * 2.54, canopy = num(b.plantIn, 0, 0, 157) * 2.54;
  return sanitize({
    ...base, tent: { ...base.tent, w: Math.round(w), d: Math.round(d), h: Math.round(h) },
    light: { ...base.light, model: modelText(b.model), height: hin > 20 ? Math.round(hin) : 0 },
    plants: { ...base.plants, height: canopy > POT_CM + 5 ? Math.round(canopy - POT_CM) : base.plants.height },
  }, base);
}

export const newExtraId = (): string => Math.random().toString(36).slice(2, 8) || "x";
